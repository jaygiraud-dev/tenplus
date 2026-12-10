
const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const { folderSafeName, vendorFolderClash, SUPPLIERS_FOLDER_ID, findFolder } = require("./_lib/drive-folders");
const { buildPoDocument } = require("./_lib/po-document");
const R = require("../../src/lib/resources.js");
const S = require("../../src/lib/driveShare.js");

const FOLDER_MIME = "application/vnd.google-apps.folder";

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST")    return resp(405, { error: "Method not allowed" });

  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Not signed in" });

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }
  const { action } = body;
  if (!action) return resp(400, { error: "action required" });

  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return resp(500, { error: "Google OAuth env vars missing" });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY)      return resp(500, { error: "Supabase env vars missing" });

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  const handle = (body.account === "dylan") ? "dylan" : "hendra";
  const { data: rows } = await supabase
    .from("settings")
    .select("key, value")
    .in("key", [
      `gmail_refresh_token_${handle}`,
      "gmail_refresh_token_hendra",
      "gmail_refresh_token_dylan",
    ]);
  const settings = {};
  (rows || []).forEach((r) => { settings[r.key] = r.value; });
  const refreshToken = settings[`gmail_refresh_token_${handle}`]
                    || settings.gmail_refresh_token_hendra
                    || settings.gmail_refresh_token_dylan;
  if (!refreshToken) return resp(400, { error: "No Google account connected yet. Connect Gmail under Payables (the same OAuth grants Drive)." });

  const oauth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: refreshToken });
  const drive = google.drive({ version: "v3", auth: oauth });

  const sharedDriveParams = {
    corpora: "allDrives",
    includeItemsFromAllDrives: true,
    supportsAllDrives: true,
  };

  try {
    switch (action) {
      case "list_drives": {
        const { data } = await drive.drives.list({ pageSize: 100, fields: "drives(id,name,createdTime)" });
        return resp(200, {
          drives: [
            { id: "root", name: "My Drive", kind: "personal" },
            ...((data.drives || []).map((d) => ({ id: d.id, name: d.name, kind: "shared" }))),
          ],
        });
      }

      case "list_files": {
        const parent = body.parent || (body.drive_id && body.drive_id !== "root" ? body.drive_id : "root");
        const driveId = body.drive_id && body.drive_id !== "root" ? body.drive_id : null;
        const q = `'${escapeQ(parent)}' in parents and trashed=false`;
        const params = {
          q,
          pageSize: 200,
          orderBy: "folder,modifiedTime desc,name",
          fields: "files(id,name,mimeType,modifiedTime,size,iconLink,webViewLink,thumbnailLink,owners(displayName,emailAddress),parents)",
          ...sharedDriveParams,
        };
        if (driveId) { params.corpora = "drive"; params.driveId = driveId; }
        const { data } = await drive.files.list(params);
        return resp(200, { files: data.files || [], parent });
      }

      case "recents": {
        const limit = Math.min(parseInt(body.limit, 10) || 25, 100);
        const { data } = await drive.files.list({
          q: "trashed=false and mimeType != 'application/vnd.google-apps.folder'",
          orderBy: "modifiedTime desc",
          pageSize: limit,
          fields: "files(id,name,mimeType,modifiedTime,iconLink,webViewLink,parents,owners(displayName))",
          ...sharedDriveParams,
        });
        return resp(200, { files: data.files || [] });
      }

      case "search": {
        const term = String(body.q || "").trim();
        if (!term) return resp(400, { error: "q required" });
        const params = {
          q: `name contains '${escapeQ(term)}' and trashed=false`,
          pageSize: 50,
          orderBy: "modifiedTime desc",
          fields: "files(id,name,mimeType,modifiedTime,iconLink,webViewLink,parents)",
          ...sharedDriveParams,
        };
        if (body.drive_id && body.drive_id !== "root") { params.corpora = "drive"; params.driveId = body.drive_id; }
        const { data } = await drive.files.list(params);
        return resp(200, { files: data.files || [] });
      }

      case "upload": {
        const { filename, mime, data_b64, parent } = body;
        if (!filename || !data_b64) return resp(400, { error: "filename + data_b64 required" });
        const buf = Buffer.from(data_b64, "base64");
        const { Readable } = require("stream");
        const stream = Readable.from(buf);
        const requestBody = { name: filename };
        if (parent) requestBody.parents = [parent];
        const { data } = await drive.files.create({
          requestBody,
          media: { mimeType: mime || "application/octet-stream", body: stream },
          fields: "id,name,mimeType,modifiedTime,webViewLink,iconLink,thumbnailLink,parents",
          supportsAllDrives: true,
        });
        return resp(200, { file: data });
      }

      case "start_chunked_upload": {
        const { filename, mime, parent_folder_id, total_size, chunk_b64, start_byte = 0 } = body;
        if (!filename || !parent_folder_id || !chunk_b64 || !total_size)
          return resp(400, { error: "filename + parent_folder_id + chunk_b64 + total_size required" });

        const { token } = await oauth.getAccessToken();
        const metadata = JSON.stringify({ name: filename, parents: [parent_folder_id] });
        const initRes = await fetch(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,webViewLink,thumbnailLink",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json; charset=UTF-8",
              "X-Upload-Content-Type": mime || "application/octet-stream",
              "X-Upload-Content-Length": String(total_size),
            },
            body: metadata,
          }
        );
        if (!initRes.ok) {
          const txt = await initRes.text().catch(() => "");
          return resp(502, { error: "Drive session init failed", detail: txt });
        }
        const sessionUrl = initRes.headers.get("location");
        if (!sessionUrl) return resp(502, { error: "Drive did not return upload session URL" });

        const chunkBuf = Buffer.from(chunk_b64, "base64");
        const endByte = start_byte + chunkBuf.length - 1;
        const uploadRes = await fetch(sessionUrl, {
          method: "PUT",
          headers: {
            "Content-Type": mime || "application/octet-stream",
            "Content-Range": `bytes ${start_byte}-${endByte}/${total_size}`,
          },
          body: chunkBuf,
        });
        if (uploadRes.status === 200 || uploadRes.status === 201) {
          const file = await uploadRes.json().catch(() => null);
          return resp(200, { done: true, file, session_url: sessionUrl });
        }
        if (uploadRes.status === 308) {
          const range = uploadRes.headers.get("range");
          const bytesReceived = range ? parseInt(range.split("-")[1]) + 1 : chunkBuf.length;
          return resp(200, { done: false, session_url: sessionUrl, bytes_received: bytesReceived });
        }
        const errTxt = await uploadRes.text().catch(() => "");
        return resp(502, { error: "Chunk upload failed", detail: errTxt });
      }

      case "continue_chunked_upload": {
        const { session_url, chunk_b64, start_byte, total_size } = body;
        if (!session_url || !chunk_b64 || start_byte == null || !total_size)
          return resp(400, { error: "session_url + chunk_b64 + start_byte + total_size required" });

        const chunkBuf = Buffer.from(chunk_b64, "base64");
        const endByte = start_byte + chunkBuf.length - 1;
        const uploadRes = await fetch(session_url, {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Range": `bytes ${start_byte}-${endByte}/${total_size}`,
          },
          body: chunkBuf,
        });
        if (uploadRes.status === 200 || uploadRes.status === 201) {
          const file = await uploadRes.json().catch(() => null);
          return resp(200, { done: true, file, session_url });
        }
        if (uploadRes.status === 308) {
          const range = uploadRes.headers.get("range");
          const bytesReceived = range ? parseInt(range.split("-")[1]) + 1 : start_byte + chunkBuf.length;
          return resp(200, { done: false, session_url, bytes_received: bytesReceived });
        }
        const errTxt = await uploadRes.text().catch(() => "");
        return resp(502, { error: "Chunk upload failed", detail: errTxt });
      }

      case "get_file_meta": {
        const { file_id } = body;
        if (!file_id) return resp(400, { error: "file_id required" });
        const { data } = await drive.files.get({
          fileId: file_id,
          fields: "id,name,mimeType,webViewLink,thumbnailLink",
          supportsAllDrives: true,
        });
        return resp(200, { file: data });
      }

      case "download": {
        const { file_id } = body;
        if (!file_id) return resp(400, { error: "file_id required" });
        const { data: meta } = await drive.files.get({
          fileId: file_id, fields: "id,name,mimeType,size", supportsAllDrives: true,
        });
        const size = Number(meta.size || 0);
        if (size > 4 * 1024 * 1024) {
          return resp(413, { error: `File is ${(size / 1048576).toFixed(1)} MB; the 4 MB base64 ceiling would blow Netlify's 6 MB response cap` });
        }
        const { data: buf } = await drive.files.get(
          { fileId: file_id, alt: "media", supportsAllDrives: true },
          { responseType: "arraybuffer" },
        );
        return resp(200, {
          file: { id: meta.id, name: meta.name, mime: meta.mimeType, size },
          content_base64: Buffer.from(buf).toString("base64"),
        });
      }

      case "export_file": {
        const { file_id } = body;
        if (!file_id) return resp(400, { error: "file_id required" });
        const { data: meta } = await drive.files.get({
          fileId: file_id, fields: "id,name,mimeType,size,webViewLink", supportsAllDrives: true,
        });
        const file = { id: meta.id, name: meta.name, mime: meta.mimeType, link: meta.webViewLink || null };
        const plan = R.driveExportPlan(meta.mimeType, meta.name);
        if (!plan) return resp(415, { error: `${meta.name}: that kind of file can't become a page` });
        const CAP = 4 * 1024 * 1024;
        if (plan.as === "file" && Number(meta.size || 0) > CAP) return resp(413, { error: `${meta.name} is ${(Number(meta.size) / 1048576).toFixed(1)} MB — files from Drive up to 4 MB` });
        const { data: buf } = plan.exportMime
          ? await drive.files.export({ fileId: file_id, mimeType: plan.exportMime }, { responseType: "arraybuffer" })
          : await drive.files.get({ fileId: file_id, alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
        const bytes = Buffer.from(buf);
        if (bytes.length > CAP) return resp(413, { error: `${meta.name} comes out at ${(bytes.length / 1048576).toFixed(1)} MB — up to 4 MB from Drive` });
        if (plan.as === "html") return resp(200, { file, as: "html", html: bytes.toString("utf8") });
        return resp(200, { file, as: plan.as, content_base64: bytes.toString("base64") });
      }

      case "mkdir": {
        const { name, parent } = body;
        if (!name) return resp(400, { error: "name required" });
        const requestBody = { name, mimeType: FOLDER_MIME };
        if (parent) requestBody.parents = [parent];
        const { data } = await drive.files.create({
          requestBody,
          fields: "id,name,mimeType,modifiedTime,webViewLink,parents",
          supportsAllDrives: true,
        });
        return resp(200, { folder: data });
      }

      case "rename": {
        const { file_id, name } = body;
        if (!file_id || !name) return resp(400, { error: "file_id + name required" });
        const { data } = await drive.files.update({
          fileId: file_id,
          requestBody: { name },
          fields: "id,name,modifiedTime",
          supportsAllDrives: true,
        });
        return resp(200, { file: data });
      }

      case "delete": {
        const { file_id } = body;
        if (!file_id) return resp(400, { error: "file_id required" });
        await drive.files.update({
          fileId: file_id,
          requestBody: { trashed: true },
          supportsAllDrives: true,
        });
        return resp(200, { ok: true });
      }

      case "get": {
        const { file_id } = body;
        if (!file_id) return resp(400, { error: "file_id required" });
        const { data } = await drive.files.get({
          fileId: file_id,
          fields: "id,name,mimeType,modifiedTime,size,iconLink,webViewLink,thumbnailLink,owners(displayName,emailAddress),parents",
          supportsAllDrives: true,
        });
        return resp(200, { file: data });
      }

      case "share_status":
      case "share_link": {
        const { file_id } = body;
        if (!file_id) return resp(400, { error: "file_id required" });
        const status = async () => {
          if (file_id === "root") return { link: S.folderLink("root"), ...S.shareSummary([], { id: "root" }) };
          const { data: meta } = await drive.files.get({ fileId: file_id, fields: "id,name,driveId,webViewLink,capabilities(canShare)", supportsAllDrives: true });
          let perms = [];
          try {
            const { data } = await drive.permissions.list({ fileId: file_id, supportsAllDrives: true, fields: "permissions(id,type,role,domain,permissionDetails(inherited))" });
            perms = data.permissions || [];
          } catch {  }
          return { name: meta.name, link: S.folderLink(meta.id, meta.webViewLink), ...S.shareSummary(perms, meta) };
        };
        if (action === "share_status") return resp(200, await status());
        const before = await status();
        if (!before.canToggle) return resp(400, { error: before.why });
        try {
          if (body.on === true && before.access !== "anyone") {
            await drive.permissions.create({ fileId: file_id, supportsAllDrives: true, requestBody: { type: "anyone", role: "reader", allowFileDiscovery: false } });
          } else if (body.on === false) {
            for (const id of before.anyoneIds) await drive.permissions.delete({ fileId: file_id, permissionId: id, supportsAllDrives: true });
          }
        } catch (e) {
          return resp(400, { error: S.shareError(`${e?.errors?.[0]?.reason || ""} ${e?.message || e}`) });
        }
        return resp(200, await status());
      }

      case "sync_supplier_folders": {
        const { parent_folder_id, suppliers } = body;
        if (!parent_folder_id) return resp(400, { error: "parent_folder_id required" });
        if (!Array.isArray(suppliers) || !suppliers.length) return resp(400, { error: "suppliers[] required" });
        {
          const parentMeta = await drive.files.get({ fileId: parent_folder_id, fields: "id,name", supportsAllDrives: true }).then((r) => r.data).catch(() => null);
          const owner = vendorFolderClash(parent_folder_id, parentMeta?.name, [...suppliers, ...(Array.isArray(body.known_suppliers) ? body.known_suppliers : [])]);
          if (owner) return resp(409, { error: `That folder${parentMeta?.name ? ` ("${parentMeta.name}")` : ""} is ${owner}'s own vendor folder — paste the Suppliers folder that holds every vendor's folder instead.` });
        }

        const results = [];
        for (const s of suppliers) {
          const name = (s.name || "").trim();
          if (!name) continue;
          try {
            const found = await findFolder(drive, parent_folder_id, folderSafeName(name));
            if (!found) { results.push({ supplier_id: s.id, name, status: "missing" }); continue; }
            const folderId = found.id;
            const status = s.drive_folder_id === folderId ? "exists" : "linked";
            await supabase
              .from("vendors")
              .update({ drive_folder_id: folderId })
              .ilike("name", `%${name.split(/\s+/)[0]}%`);
            results.push({ supplier_id: s.id, name, folder_id: folderId, status });
          } catch (e) {
            results.push({ supplier_id: s.id, name, error: e.message });
          }
        }
        return resp(200, {
          parent_folder_id,
          synced: results.filter((r) => !r.error && r.folder_id).length,
          missing: results.filter((r) => r.status === "missing").map((r) => r.name),
          errors: results.filter((r) => r.error).length,
          results,
        });
      }

      case "list_unused_folders": {
        const { parent_folder_id, keep_names } = body;
        if (!parent_folder_id) return resp(400, { error: "parent_folder_id required" });
        const keep = new Set((keep_names || []).map((n) => n.toLowerCase().trim()));
        const params = {
          q: `'${escapeQ(parent_folder_id)}' in parents and mimeType = '${FOLDER_MIME}' and trashed=false`,
          pageSize: 1000,
          fields: "files(id,name,modifiedTime)",
          orderBy: "name",
          ...sharedDriveParams,
        };
        const { data } = await drive.files.list(params);
        const unused = (data.files || []).filter((f) => !keep.has((f.name || "").toLowerCase().trim()));
        return resp(200, { unused, all_count: (data.files || []).length });
      }

      case "trash_folders": {
        const { file_ids } = body;
        if (!Array.isArray(file_ids) || !file_ids.length) return resp(400, { error: "file_ids[] required" });
        const trashed = [];
        for (const id of file_ids) {
          try {
            await drive.files.update({ fileId: id, requestBody: { trashed: true }, supportsAllDrives: true });
            trashed.push({ id, ok: true });
          } catch (e) { trashed.push({ id, error: e.message }); }
        }
        return resp(200, { trashed, count: trashed.filter((t) => t.ok).length });
      }

      case "breadcrumbs": {
        const { file_id } = body;
        if (!file_id) return resp(400, { error: "file_id required" });
        const chain = [];
        let cursor = file_id;
        for (let i = 0; i < 12 && cursor; i++) {
          const { data } = await drive.files.get({
            fileId: cursor,
            fields: "id,name,parents,driveId",
            supportsAllDrives: true,
          }).catch(() => ({ data: null }));
          if (!data) break;
          chain.unshift({ id: data.id, name: data.name, driveId: data.driveId || null });
          cursor = (data.parents && data.parents[0]) || null;
        }
        return resp(200, { chain });
      }

      case "save_po_to_drive": {
        const { po_id } = body;
        if (!po_id) return resp(400, { error: "po_id required" });

        const { data: po, error: poErr } = await supabase
          .from("purchase_orders").select("*").eq("id", po_id).single();
        if (poErr || !po) return resp(404, { error: "PO not found", detail: poErr?.message });

        if (po.drive_file_id) {
          const still = await drive.files.get({ fileId: po.drive_file_id, fields: "id,trashed,webViewLink", supportsAllDrives: true })
            .then(r => r.data && !r.data.trashed ? r.data : null).catch(() => null);
          if (still) return resp(200, { file_id: still.id, link: still.webViewLink || po.drive_link, reused: true });
        }

        const built = await buildPoDocument(supabase, po);

        const supplierName = folderSafeName(built.supplier?.name || po.vendor_name || "") || "Unnamed supplier";
        let vendorFolder = built.supplier?.drive_folder_id || null;
        let vendorMatched = vendorFolder ? built.supplier.name : null;
        if (!vendorFolder) {
          const found = await findFolder(drive, SUPPLIERS_FOLDER_ID, supplierName);
          if (!found) return resp(409, { error: `${supplierName} has no Drive folder under SUPPLIERS — make it in Drive (or link it on the Vendors card), then file the PO again.` });
          vendorFolder = found.id;
          vendorMatched = `${supplierName} (SUPPLIERS)`;
        }

        const poFolderId = (await findFolder(drive, vendorFolder, "Purchase Orders"))?.id || vendorFolder;

        const pdfBytes = built.pdf;
        const { Readable } = require("stream");
        const fileName = built.filename;
        const { data: file } = await drive.files.create({
          requestBody: { name: fileName, parents: [poFolderId], mimeType: "application/pdf" },
          media: { mimeType: "application/pdf", body: Readable.from(Buffer.from(pdfBytes)) },
          fields: "id,name,webViewLink",
          supportsAllDrives: true,
        });

        await supabase.from("purchase_orders")
          .update({ drive_file_id: file.id, drive_link: file.webViewLink, drive_folder_id: poFolderId })
          .eq("id", po_id);

        return resp(200, { file_id: file.id, link: file.webViewLink, folder_id: poFolderId, vendor_matched: vendorMatched });
      }

      default:
        return resp(400, { error: `Unknown action '${action}'` });
    }
  } catch (err) {
    const detail = err?.errors?.[0]?.message || err?.response?.data?.error?.message || err.message || String(err);
    return resp(502, { error: "Drive op failed", detail, action });
  }
};

function escapeQ(s) { return String(s || "").replace(/'/g, "\\'"); }

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function money(n) { const v = Number(n) || 0; return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function unitPrice(n) { const v = Number(n) || 0; return "$" + v.toLocaleString("en-US", { minimumFractionDigits: v < 1 ? 3 : 2, maximumFractionDigits: v < 1 ? 4 : 2 }); }


function renderPoHtml(po, lines) {
  const rows = (lines || []).map((l) => `
    <tr>
      <td style="padding:8px 10px;border-bottom:1px solid #eee;font-family:monospace;font-size:11px;color:#888">${esc(l.code)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #eee">${esc(l.description)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #eee;text-align:right">${esc(Number(l.qty).toLocaleString())} ${esc(l.unit || "")}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #eee;text-align:right">${unitPrice(l.unit_price)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #eee;text-align:right;font-weight:600">${money(l.line_total)}</td>
    </tr>`).join("");
  const subtotal = (lines || []).reduce((a, l) => a + (Number(l.line_total) || 0), 0);
  const orderDate = po.order_date || (po.created_at ? String(po.created_at).slice(0, 10) : "");
  return `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;max-width:720px;margin:0 auto;padding:24px">
  <table style="width:100%;border-collapse:collapse;margin-bottom:24px">
    <tr>
      <td style="vertical-align:top">
        <div style="font-size:30px;font-weight:800;letter-spacing:2px;color:#D7262B">TenPlus</div>
        <div style="font-size:11px;color:#666;letter-spacing:1px;margin-top:2px">BEVERAGE CO.</div>
      </td>
      <td style="vertical-align:top;text-align:right">
        <div style="font-size:22px;font-weight:700;letter-spacing:1px">PURCHASE ORDER</div>
        <div style="font-family:monospace;font-size:14px;color:#D7262B;font-weight:700;margin-top:4px">${esc(po.po_number)}</div>
        <div style="font-size:12px;color:#666;margin-top:4px">Order date: ${esc(orderDate)}</div>
        ${po.delivery_by ? `<div style="font-size:12px;color:#666">Deliver by: ${esc(po.delivery_by)}</div>` : ""}
      </td>
    </tr>
  </table>

  <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:12px">
    <tr>
      <td style="vertical-align:top;width:50%;padding-right:16px">
        <div style="font-size:10px;font-weight:700;letter-spacing:1px;color:#999;text-transform:uppercase;margin-bottom:4px">Vendor</div>
        <div style="font-weight:700;font-size:14px">${esc(po.vendor_name || "")}</div>
        ${po.contact_email ? `<div style="color:#666;margin-top:2px">${esc(po.contact_email)}</div>` : ""}
      </td>
      <td style="vertical-align:top;width:50%">
        <div style="font-size:10px;font-weight:700;letter-spacing:1px;color:#999;text-transform:uppercase;margin-bottom:4px">Ship to</div>
        <div style="font-weight:700;font-size:14px">${esc(po.ship_to_name || "")}</div>
        <div style="color:#666;margin-top:2px">${esc(po.ship_to || "")}</div>
      </td>
    </tr>
  </table>

  <table style="width:100%;border-collapse:collapse;font-size:12px">
    <thead>
      <tr style="background:#faf3f5">
        <th style="padding:8px 10px;text-align:left;font-size:10px;letter-spacing:1px;color:#999;text-transform:uppercase">Code</th>
        <th style="padding:8px 10px;text-align:left;font-size:10px;letter-spacing:1px;color:#999;text-transform:uppercase">Description</th>
        <th style="padding:8px 10px;text-align:right;font-size:10px;letter-spacing:1px;color:#999;text-transform:uppercase">Qty</th>
        <th style="padding:8px 10px;text-align:right;font-size:10px;letter-spacing:1px;color:#999;text-transform:uppercase">Unit</th>
        <th style="padding:8px 10px;text-align:right;font-size:10px;letter-spacing:1px;color:#999;text-transform:uppercase">Total</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr>
        <td colspan="4" style="padding:12px 10px;text-align:right;font-weight:700;font-size:13px">Subtotal</td>
        <td style="padding:12px 10px;text-align:right;font-weight:800;font-size:15px;color:#D7262B">${money(po.subtotal || subtotal)}</td>
      </tr>
    </tfoot>
  </table>

  <div style="margin-top:28px;font-size:11px;color:#888;border-top:1px solid #eee;padding-top:12px;line-height:1.6">
    <div>Prices in ${esc(po.currency || "USD")}. This purchase order is a commitment to purchase the goods listed above at the stated prices. Please confirm receipt, pricing, and delivery date.</div>
    ${po.notes ? `<div style="margin-top:8px">${esc(po.notes)}</div>` : ""}
    <div style="margin-top:12px">Questions: hendra@gherbal.com</div>
  </div>
</body></html>`;
}

const resp = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
