const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const F = require("../../src/lib/footage.js");

const FOLDER_MIME = "application/vnd.google-apps.folder";
const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const resp = (code, body) => ({ statusCode: code, headers: cors(), body: JSON.stringify(body) });
const parse = (v) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };
const FILE_FIELDS = "nextPageToken, files(id,name,mimeType,createdTime,modifiedTime,size,webViewLink,thumbnailLink,videoMediaMetadata,imageMediaMetadata)";

async function setting(supabase, key) {
  const { data } = await supabase.from("settings").select("value").eq("key", key).maybeSingle();
  return parse(data?.value);
}
async function putSetting(supabase, key, value) {
  try { await supabase.from("settings").upsert({ key, value: JSON.stringify(value), updated_at: new Date().toISOString() }, { onConflict: "key" }); }
  catch {  }
}

async function driveFor(supabase, account) {
  const handle = account === "hendra" ? "hendra" : "dylan";
  const keys = [`gmail_refresh_token_${handle}`, "gmail_refresh_token_dylan", "gmail_refresh_token_hendra"];
  const { data: rows } = await supabase.from("settings").select("key, value").in("key", keys);
  const got = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
  const pick = keys.find((k) => got[k]);
  if (!pick) return null;
  const oauth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: got[pick] });
  return { drive: google.drive({ version: "v3", auth: oauth }), oauth, account: pick.replace("gmail_refresh_token_", "") };
}

async function listAll(drive, q, fields) {
  const out = [];
  let pageToken;
  do {
    const { data } = await drive.files.list({ q, fields, pageSize: 1000, pageToken, supportsAllDrives: true, includeItemsFromAllDrives: true });
    out.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken && out.length < 5000);
  return out;
}

async function sync(supabase, folder) {
  const g = await driveFor(supabase, folder.account);
  if (!g) throw new Error("No Google account connected (Mail › connect Google)");
  const root = { id: folder.id, name: folder.name };
  const inRoot = await listAll(g.drive, `'${folder.id}' in parents and trashed=false`, FILE_FIELDS.replace("files(", "files(parents,"));
  const listed = inRoot.filter(F.isMedia).map((file) => ({ file, folder: root }));
  for (const sub of inRoot.filter((f) => f.mimeType === FOLDER_MIME).slice(0, 200)) {
    const kids = await listAll(g.drive, `'${sub.id}' in parents and trashed=false and (mimeType contains 'video/' or mimeType contains 'image/')`, FILE_FIELDS);
    for (const file of kids.filter(F.isMedia)) listed.push({ file, folder: { id: sub.id, name: sub.name } });
  }
  let rows = await loadRows(supabase);
  const plan = F.syncPlan(listed, rows, root.name);
  if (plan.inserts.length) {
    const { error } = await supabase.from("content_footage").upsert(plan.inserts, { onConflict: "clip_id", ignoreDuplicates: true });
    if (error) throw new Error("add clips: " + error.message);
  }
  if (plan.updates.length) {
    const { error } = await supabase.from("content_footage").upsert(plan.updates, { onConflict: "clip_id" });
    if (error) throw new Error("link copies: " + error.message);
  }
  let tags = null;
  const tagsFile = inRoot.filter(F.isTagsFile).sort((a, b) => String(b.modifiedTime || "").localeCompare(String(a.modifiedTime || "")))[0];
  const seen = await setting(supabase, F.TAGS_SETTING);
  if (tagsFile && !(seen?.file_id === tagsFile.id && seen?.modified === tagsFile.modifiedTime)) {
    try {
      const { data: raw } = await g.drive.files.get({ fileId: tagsFile.id, alt: "media", supportsAllDrives: true }, { responseType: "text" });
      const json = typeof raw === "string" ? JSON.parse(raw) : raw;
      rows = await loadRows(supabase);
      const ip = F.tagsImportPlan(json, rows);
      const cur = new Map(rows.map((r) => [r.clip_id, r]));
      const writes = ip.writes.map((w) => { const r = cur.get(w.clip_id) || {}; return { clip_id: w.clip_id, tags: w.tags ?? r.tags ?? null, usable: w.usable ?? r.usable ?? null, detail: w.detail ?? r.detail ?? {}, duration_s: w.duration_s ?? r.duration_s ?? null, orientation: w.orientation ?? r.orientation ?? null, shot_day: w.shot_day ?? r.shot_day ?? null }; });
      for (let i = 0; i < writes.length; i += 300) {
        const { error } = await supabase.from("content_footage").upsert(writes.slice(i, i + 300), { onConflict: "clip_id" });
        if (error) throw new Error("tags: " + error.message);
      }
      tags = { applied: writes.length, waiting: ip.waiting.length, skipped: ip.skipped.length };
      if (!ip.waiting.length) await putSetting(supabase, F.TAGS_SETTING, { file_id: tagsFile.id, modified: tagsFile.modifiedTime, at: new Date().toISOString(), ...tags });
    } catch (e) { tags = { error: String(e.message || e) }; }
  }
  let quota = null;
  try { const { data } = await g.drive.about.get({ fields: "storageQuota" }); quota = data.storageQuota || null; } catch {  }
  return { seen: listed.length, added: plan.inserts.length, linked: plan.updates.length, thumbs: plan.thumbs, tags, quota };
}

async function loadRows(supabase) {
  const { data, error } = await F.pageAll((a, b) => supabase.from("content_footage").select("clip_id,file,path,source,tags,usable,detail,created_at,duration_s,orientation,shot_day").order("clip_id").range(a, b));
  if (error) throw new Error("read content_footage: " + error.message);
  return data || [];
}

async function checkExisting(supabase, name, size, cardId) {
  const hit = F.findExisting(await loadRows(supabase), { name, size });
  if (!hit) return {};
  if (!hit.row) return { rename: hit.rename };
  const r = hit.row;
  let linked = false;
  const detail = F.isCardId(cardId) ? F.linkCardPatch(r, cardId) : null;
  if (detail) {
    const { error } = await supabase.from("content_footage").update({ detail }).eq("clip_id", r.clip_id);
    if (error) throw new Error("link clip: " + error.message);
    linked = true;
  } else if (F.isCardId(cardId)) linked = true;
  return { existing: { clip_id: r.clip_id, title: F.clipTitle(r), how: hit.how, linked } };
}

async function clearOriginals(supabase, folder, ids, restore) {
  const g = await driveFor(supabase, folder.account);
  if (!g) throw new Error("No Google account connected");
  const rows = (await loadRows(supabase)).filter((r) => ids.includes(r.clip_id));
  const cleanup = { ...F.DEFAULT_CLEANUP, ...((await setting(supabase, F.CLEANUP_SETTING)) || {}) };
  const allowed = restore
    ? rows.filter((r) => r.detail?.drive?.id && r.detail.drive.trashed_at && !r.detail.drive.working_copy)
    : rows.filter((r) => F.leaveDrivePlan([r], { days: Number(cleanup.original_days) || 30 }).items.length);
  const done = [];
  for (const r of allowed.slice(0, 100)) {
    await g.drive.files.update({ fileId: r.detail.drive.id, requestBody: { trashed: !restore }, supportsAllDrives: true });
    const drive = { ...r.detail.drive };
    if (restore) delete drive.trashed_at; else drive.trashed_at = new Date().toISOString();
    const { error } = await supabase.from("content_footage").update({ detail: { ...r.detail, drive } }).eq("clip_id", r.clip_id);
    if (error) throw new Error("record: " + error.message);
    done.push(r.clip_id);
  }
  return { done, refused: ids.filter((id) => !done.includes(id)) };
}

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (!event || event.httpMethod !== "POST") return resp(405, { error: "POST only" });
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return resp(500, { error: "Google OAuth env vars missing" });
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  let body = {};
  if (!tick) { try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); } }
  const action = tick ? "sync" : body.action || "sync";

  if (action === "set_folder") {
    const id = F.folderIdFrom(body.link);
    if (!id) return resp(400, { error: "That isn't a Drive folder link — open the folder in Drive and copy the address." });
    const g = await driveFor(supabase, body.account);
    if (!g) return resp(400, { error: "No Google account connected (Mail › connect Google)" });
    let meta;
    try { ({ data: meta } = await g.drive.files.get({ fileId: id, fields: "id,name,mimeType,trashed", supportsAllDrives: true })); }
    catch (e) { return resp(404, { error: "Drive can't find that folder from the connected Google account." }); }
    if (meta.mimeType !== FOLDER_MIME || meta.trashed) return resp(400, { error: "That link is a file, not a folder." });
    const folder = { id: meta.id, name: meta.name, account: g.account, by: user.email || null, at: new Date().toISOString() };
    await putSetting(supabase, F.FOLDER_SETTING, folder);
    return resp(200, { ok: true, folder });
  }
  if (action === "check_existing") {
    const name = String(body.filename || "").replace(/[\\/]/g, "-").trim().slice(0, 200);
    if (!name) return resp(400, { error: "filename required" });
    return resp(200, await checkExisting(supabase, name, Number(body.total_size), body.card_id));
  }
  if (action === "upload_start" || action === "upload_chunk") {
    const folder = await setting(supabase, F.FOLDER_SETTING);
    if (!folder?.id) return resp(409, { error: "Pick the B-roll folder first (Content › Library on the desktop)." });
    const chunk = typeof body.chunk_b64 === "string" ? Buffer.from(body.chunk_b64, "base64") : null;
    const total = Number(body.total_size);
    const start = Number(body.start_byte || 0);
    if (!chunk?.length || !(total > 0) || !(start >= 0) || start + chunk.length > total) return resp(400, { error: "chunk_b64, start_byte and total_size required" });
    let session = body.session_url;
    if (action === "upload_start") {
      let name = String(body.filename || "").replace(/[\\/]/g, "-").trim().slice(0, 200);
      if (!name) return resp(400, { error: "filename required" });
      const seen = await checkExisting(supabase, name, total, body.card_id);
      if (seen.existing) return resp(200, { done: true, existing: seen.existing, folder: folder.name });
      if (seen.rename) name = seen.rename;
      const g = await driveFor(supabase, folder.account);
      if (!g) return resp(400, { error: "No Google account connected (Mail › connect Google)" });
      const { token } = await g.oauth.getAccessToken();
      const init = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,createdTime,modifiedTime,size,webViewLink", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": body.mime || "application/octet-stream", "X-Upload-Content-Length": String(total) },
        body: JSON.stringify({ name, parents: [folder.id] }),
      });
      session = init.ok ? init.headers.get("location") : null;
      if (!session) return resp(502, { error: "Drive wouldn't start the upload", detail: (await init.text().catch(() => "")).slice(0, 300) });
    } else if (!F.isDriveSession(session)) return resp(400, { error: "Not a Drive upload" });
    const put = await fetch(session, { method: "PUT", headers: { "Content-Type": body.mime || "application/octet-stream", "Content-Range": `bytes ${start}-${start + chunk.length - 1}/${total}` }, body: chunk });
    if (put.status === 308) {
      const range = put.headers.get("range");
      return resp(200, { done: false, session_url: session, bytes_received: range ? parseInt(range.split("-")[1], 10) + 1 : start + chunk.length });
    }
    if (put.status !== 200 && put.status !== 201) return resp(502, { error: "Drive refused a piece of the file", detail: (await put.text().catch(() => "")).slice(0, 300) });
    const file = await put.json().catch(() => null);
    if (file?.id && F.isMedia(file)) {
      const plan = F.syncPlan([{ file, folder: { id: folder.id, name: folder.name } }], await loadRows(supabase), folder.name);
      const inserts = F.isCardId(body.card_id) ? plan.inserts.map((r) => F.forCardRow(r, body.card_id)) : plan.inserts;
      if (inserts.length) await supabase.from("content_footage").upsert(inserts, { onConflict: "clip_id", ignoreDuplicates: true });
      if (plan.updates.length) await supabase.from("content_footage").upsert(plan.updates, { onConflict: "clip_id" });
    }
    return resp(200, { done: true, file: file ? { id: file.id, name: file.name, link: file.webViewLink } : null, folder: folder.name });
  }

  if (action === "photos") {
    const folder = await setting(supabase, F.FOLDER_SETTING);
    const rows = (await loadRows(supabase)).filter(F.isPhotoRow).filter((r) => r.detail?.drive?.id && !r.detail.drive.trashed_at)
      .sort((a, b) => String(b.detail.drive.added || b.created_at || "").localeCompare(String(a.detail.drive.added || a.created_at || ""))).slice(0, 120);
    const thumbs = {};
    if (folder?.id && rows.length) {
      const g = await driveFor(supabase, folder.account);
      if (g) {
        for (let i = 0; i < rows.length; i += 40) {
          await Promise.all(rows.slice(i, i + 40).map(async (r) => {
            try { const { data } = await g.drive.files.get({ fileId: r.detail.drive.id, fields: "thumbnailLink", supportsAllDrives: true }); if (data.thumbnailLink) thumbs[r.clip_id] = data.thumbnailLink; } catch {  }
          }));
        }
      }
    }
    return resp(200, { photos: rows.map((r) => ({ clip_id: r.clip_id, name: r.file, title: r.detail?.title || null, tags: r.tags || null, added: r.detail.drive.added || r.created_at || null, thumb: thumbs[r.clip_id] || null })), folder: folder?.name || null });
  }
  if (action === "thumbs") {
    const ids = (Array.isArray(body.clip_ids) ? body.clip_ids : []).map(String).filter((x) => /^[\w.-]+$/.test(x)).slice(0, 60);
    const folder = await setting(supabase, F.FOLDER_SETTING);
    const thumbs = {};
    if (ids.length && folder?.id) {
      const g = await driveFor(supabase, folder.account);
      const { data: rows } = await supabase.from("content_footage").select("clip_id,detail").in("clip_id", ids);
      if (g) {
        await Promise.all((rows || []).map(async (r) => {
          const fileId = r.detail?.drive?.id || r.detail?.working?.id;
          if (!fileId) return;
          try { const { data } = await g.drive.files.get({ fileId, fields: "thumbnailLink", supportsAllDrives: true }); if (data.thumbnailLink) thumbs[r.clip_id] = data.thumbnailLink.replace(/=s\d+$/, "=s400"); } catch {  }
        }));
      }
    }
    return resp(200, { thumbs });
  }
  if (action === "slide_photo") {
    const clipId = String(body.clip_id || "");
    const cardId = String(body.card_id || "");
    const index = Number(body.index);
    if (!/^drive-[\w-]+$/.test(clipId) || !/^[0-9a-f-]{36}$/i.test(cardId) || !Number.isInteger(index) || index < 0) return resp(400, { error: "clip_id, card_id and index required" });
    const { data: row } = await supabase.from("content_footage").select("clip_id,file,detail").eq("clip_id", clipId).maybeSingle();
    if (!row || !F.isPhotoRow(row) || !row.detail?.drive?.id) return resp(404, { error: "That photo isn't in the Library" });
    const folder = await setting(supabase, F.FOLDER_SETTING);
    const g = await driveFor(supabase, folder?.account);
    if (!g) return resp(400, { error: "No Google account connected (Mail › connect Google)" });
    let bytes;
    try {
      const { data: meta } = await g.drive.files.get({ fileId: row.detail.drive.id, fields: "thumbnailLink,mimeType", supportsAllDrives: true });
      const { token } = await g.oauth.getAccessToken();
      if (/^image\/jpeg$/i.test(meta.mimeType || "")) {
        const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.detail.drive.id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) throw new Error("Drive " + r.status);
        bytes = Buffer.from(await r.arrayBuffer());
      } else {
        if (!meta.thumbnailLink) throw new Error("Drive hasn't made a preview of this photo yet. Try again in a minute.");
        const r = await fetch(meta.thumbnailLink.replace(/=s\d+$/, "") + "=s2400", { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) throw new Error("Drive preview " + r.status);
        bytes = Buffer.from(await r.arrayBuffer());
      }
    } catch (e) { return resp(502, { error: "Couldn't fetch the photo from Drive: " + String(e.message || e) }); }
    if (!bytes?.length || bytes.length > 25 * 1024 * 1024) return resp(502, { error: "The photo came back empty or too big" });
    const path = `carousel/${cardId}/slide-${index + 1}-${Date.now()}.jpg`;
    const up = await supabase.storage.from("content-assets").upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (up.error) return resp(502, { error: "Couldn't store the photo: " + up.error.message });
    const url = supabase.storage.from("content-assets").getPublicUrl(path)?.data?.publicUrl;
    return resp(200, { ok: true, url, clip_id: clipId, name: row.file || null });
  }

  if (action === "clear_originals" || action === "restore_originals") {
    const ids = Array.isArray(body.clip_ids) ? body.clip_ids.filter((x) => typeof x === "string").slice(0, 100) : [];
    if (!ids.length) return resp(400, { error: "clip_ids required" });
    const folder = await setting(supabase, F.FOLDER_SETTING);
    if (!folder?.id) return resp(409, { error: "Pick the B-roll folder first." });
    try { return resp(200, { ok: true, ...(await clearOriginals(supabase, folder, ids, action === "restore_originals")) }); }
    catch (e) { return resp(502, { ok: false, error: String(e.message || e) }); }
  }
  if (action !== "sync") return resp(400, { error: "Unknown action" });

  const folder = await setting(supabase, F.FOLDER_SETTING);
  if (!folder?.id) {
    await putSetting(supabase, F.STATUS_SETTING, F.statusRow("not_configured", "No B-roll folder picked yet (Content › Library)", new Date().toISOString()));
    return tick ? resp(200, { ok: false }) : resp(409, { error: "Pick the B-roll folder first." });
  }
  try {
    const out = await sync(supabase, folder);
    await putSetting(supabase, F.STATUS_SETTING, F.statusRow("ok", `${out.seen} videos in Drive, ${out.added} new${out.linked ? `, ${out.linked} joined clips already here` : ""}${out.tags?.applied != null ? ` · tags.json: ${out.tags.applied} tagged${out.tags.waiting ? `, ${out.tags.waiting} waiting for their Drive copy` : ""}` : out.tags?.error ? ` · tags.json not read: ${out.tags.error}` : ""}`, new Date().toISOString(), { added: out.added, quota: out.quota }));
    return tick ? resp(200, { ok: true }) : resp(200, { ok: true, folder, ...out });
  } catch (e) {
    const msg = String(e.message || e);
    await putSetting(supabase, F.STATUS_SETTING, F.statusRow("error", msg, new Date().toISOString()));
    return tick ? resp(200, { ok: false }) : resp(502, { ok: false, error: msg });
  }
};
