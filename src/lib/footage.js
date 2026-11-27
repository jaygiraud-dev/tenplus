
export const FOLDER_SETTING = "content_broll_folder";
export const STATUS_SETTING = "content_footage_status";
export const DRIVE_PREFIX = "drive-";
const DAY = 86400000;

export function folderIdFrom(input) {
  const s = String(input || "").trim();
  if (!s) return null;
  const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  if (/^[\w-]{10,}$/.test(s)) return s;
  return null;
}

export const isSidecar = (f) => /^\._/.test(String(f?.name ?? f?.file ?? ""));
export const isVideo = (f) => !isSidecar(f) && /^video\//.test(String(f?.mimeType || ""));
export const isPhoto = (f) => !isSidecar(f) && /^image\/(jpeg|png|heic|heif|webp)$/i.test(String(f?.mimeType || ""));
export const isMedia = (f) => isVideo(f) || isPhoto(f);
export const isPhotoRow = (r) => r?.detail?.kind === "photo";

export function orientationOf(w, h) {
  const W = Number(w), H = Number(h);
  if (!(W > 0) || !(H > 0)) return null;
  if (Math.abs(W - H) / Math.max(W, H) < 0.05) return "square";
  return H > W ? "vertical" : "horizontal";
}

const noExt = (n) => String(n || "").replace(/\.[^.]+$/, "");

export function driveClipRow(file, folder, rootName) {
  const photo = isPhoto(file);
  const v = (photo ? file.imageMediaMetadata : file.videoMediaMetadata) || {};
  const where = folder && folder.name && folder.name !== rootName ? `${rootName}/${folder.name}` : rootName || "";
  return {
    clip_id: DRIVE_PREFIX + file.id,
    file: file.name || null,
    path: where ? `${where}/${file.name}` : file.name || null,
    shot_at: null,
    shot_day: null,
    duration_s: v.durationMillis ? Math.round(Number(v.durationMillis) / 10) / 100 : null,
    orientation: orientationOf(v.width, v.height),
    tags: null,
    usable: null,
    used: false,
    source: "drive",
    detail: { title: noExt(file.name), review: "untagged", status: "active", used: [], drive: driveInfo(file, folder), ...(photo ? { kind: "photo" } : {}) },
  };
}

export function driveInfo(file, folder) {
  return {
    id: file.id,
    link: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
    folder: folder?.name || null,
    folder_id: folder?.id || null,
    added: file.createdTime || null,
    size: file.size ? Number(file.size) : null,
  };
}

export function newClips(files, known, takenNames) {
  const have = new Set(known || []);
  const taken = new Set(takenNames || []);
  const seen = new Set();
  const out = [];
  for (const { file, folder } of files || []) {
    if (!file?.id || !isMedia(file)) continue;
    const id = DRIVE_PREFIX + file.id;
    if (have.has(id) || seen.has(id) || taken.has(file.name)) continue;
    seen.add(id);
    out.push({ file, folder });
  }
  return out;
}

export const NAS_DIR = "Inbox/TenPlus";
const isNasName = (s) => (typeof s === "string" && s.trim() ? s.trim() : null);

export function takenNamesOf(rows) {
  return (rows || []).filter((r) => r && r.source !== "drive" && isNasName(r.file)).map((r) => r.file.trim());
}

const NAS_PHOTO = /\.(jpe?g|png|heic|heif|webp)$/i;
export const isNasPhoto = (entry) => entry?.type === "photo" || (!entry?.type && NAS_PHOTO.test(String(entry?.file || "")));
export function nasClipRow(entry) {
  if (!entry?.clip_id || !isNasName(entry.file)) return null;
  const photo = isNasPhoto(entry);
  if (!photo && entry.type && entry.type !== "video") return null;
  const shotAt = typeof entry.shot_at === "string" ? entry.shot_at : null;
  const day = shotAt && /^\d{4}-\d{2}-\d{2}/.test(shotAt) ? shotAt.slice(0, 10) : null;
  return {
    clip_id: entry.clip_id,
    file: entry.file,
    path: `${NAS_DIR}/${entry.file}`,
    shot_at: shotAt,
    shot_day: day,
    duration_s: photo ? null : num(entry.duration_s),
    orientation: ["vertical", "horizontal", "square"].includes(entry.orientation) ? entry.orientation : null,
    tags: null,
    usable: null,
    used: false,
    source: "nas",
    detail: { title: noExt(entry.file), review: "untagged", status: "active", used: [], nas_path: `${NAS_DIR}/${entry.file}`, ...(photo ? { kind: "photo" } : {}) },
  };
}
export const ATTACH_EXT = /\.(mov|mp4|m4v|jpe?g|png|heic|heif|webp)$/i;
export const isImageName = (n) => /\.(jpe?g|png|heic|heif|webp)$/i.test(String(n || ""));

export function nasPathPatch(row) {
  const d = row?.detail && typeof row.detail === "object" ? row.detail : {};
  if (d.nas_path || !isNasName(row?.file)) return null;
  const p = typeof row.path === "string" && row.path.startsWith(NAS_DIR + "/") ? row.path : `${NAS_DIR}/${row.file}`;
  return { ...d, nas_path: p };
}

export function attachDrive(row, drive) {
  const d = row?.detail && typeof row.detail === "object" ? row.detail : {};
  if (!drive?.id || d.drive?.id) return null;
  return { ...d, drive: { ...drive, working_copy: true } };
}

export function nasTagInput(t) {
  if (!t || typeof t !== "object") return null;
  const bm = t.best_moment && typeof t.best_moment === "object"
    ? `${t.best_moment.id || ""} ${t.best_moment.start_s ?? ""}-${t.best_moment.end_s ?? ""}s ${t.best_moment.why || ""}`.trim()
    : t.best_moment;
  return {
    ...t,
    best_moment: bm,
    moments: Array.isArray(t.moments) ? t.moments.map((m) => ({ start: m?.start ?? m?.start_s, end: m?.end ?? m?.end_s, note: m?.note ?? m?.what })) : undefined,
    tagged_by: t.tagged_by || "nas-tagger",
  };
}

const str = (v, max = 400) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const strs = (v, max = 30) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, 80)).filter(Boolean).map((x) => x.toLowerCase()))].slice(0, max) : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const TEXT = ["title", "description", "shot_type", "setting", "mood", "time_of_day", "product", "look", "why", "use_for", "best_moment", "audio_note"];
const LISTS = ["people", "subjects", "notable_objects", "quality_flags"];

export function tagPatch(input, current) {
  const t = input && typeof input === "object" ? input : null;
  if (!t) return { error: "Tags must be a JSON object" };
  const tags = strs(t.tags);
  if (!tags.length) return { error: "No tags" };
  if (!str(t.description)) return { error: "No description" };
  const detail = { ...(current?.detail && typeof current.detail === "object" ? current.detail : {}) };
  for (const k of TEXT) { const v = str(t[k], k === "description" ? 1200 : 400); if (v) detail[k] = v; }
  for (const k of LISTS) if (Array.isArray(t[k])) detail[k] = strs(t[k]);
  if (typeof t.is_self === "boolean") detail.is_self = t.is_self;
  if (typeof t.has_people === "boolean") detail.has_people = t.has_people;
  if (Array.isArray(t.moments)) {
    detail.moments = t.moments
      .map((m) => ({ start: num(m?.start), end: num(m?.end), note: str(m?.note, 300) }))
      .filter((m) => m.start != null && m.end != null && m.end > m.start && m.note)
      .slice(0, 40);
  }
  if (num(t.best_start) != null) detail.best_start = num(t.best_start);
  detail.review = "tagged";
  detail.tagged_at = new Date().toISOString();
  if (str(t.tagged_by, 40)) detail.tagged_by = str(t.tagged_by, 40);
  const patch = { tags, detail };
  if (typeof t.usable === "boolean") patch.usable = t.usable;
  else if (current?.usable == null) patch.usable = true;
  if (num(t.duration_s) != null && current?.duration_s == null) patch.duration_s = num(t.duration_s);
  if (str(t.orientation, 20) && !current?.orientation) patch.orientation = str(t.orientation, 20);
  if (str(t.shot_day, 10) && /^\d{4}-\d{2}-\d{2}$/.test(t.shot_day) && !current?.shot_day) patch.shot_day = t.shot_day;
  return { patch };
}

export const isTagged = (c) => Array.isArray(c?.tags) && c.tags.length > 0;
export const addedAt = (c) => c?.detail?.drive?.added || c?.detail?.working?.added || c?.created_at || null;
export const clipTitle = (c) => c?.detail?.title || noExt(c?.file) || c?.clip_id || "Clip";

export function librarySummary(clips, now = new Date()) {
  const list = (clips || []).filter((c) => c?.detail?.status !== "removed");
  const t = now.getTime();
  const untagged = list.filter((c) => !isTagged(c));
  const times = list.map((c) => Date.parse(addedAt(c) || "")).filter(Number.isFinite);
  const last = times.length ? new Date(Math.max(...times)).toISOString() : null;
  const oldestWaiting = untagged.map((c) => Date.parse(addedAt(c) || "")).filter(Number.isFinite);
  return {
    total: list.length,
    untagged: untagged.length,
    fromDrive: list.filter((c) => c.source === "drive").length,
    thisWeek: times.filter((x) => t - x < 7 * DAY).length,
    lastAdded: last,
    daysSinceLast: last ? Math.floor((t - Date.parse(last)) / DAY) : null,
    waitingDays: oldestWaiting.length ? Math.floor((t - Math.min(...oldestWaiting)) / DAY) : 0,
  };
}

const fold = (s) => String(s || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
function haystack(c) {
  const d = c?.detail || {};
  return fold([c.file, c.path, ...(c.tags || []), d.title, d.description, d.setting, d.mood, d.shot_type, d.look,
    ...(d.people || []), ...(d.subjects || []), ...(d.notable_objects || []), ...((d.moments || []).map((m) => m?.note))].filter(Boolean).join(" "));
}
export function searchClips(clips, q) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return clips || [];
  return (clips || []).filter((c) => { const h = haystack(c); return words.every((w) => h.includes(w)); });
}

export function sortClips(clips, waitingFirst = true) {
  const at = (c) => Date.parse(addedAt(c) || "") || 0;
  return [...(clips || [])].sort((a, b) => (waitingFirst ? Number(isTagged(a)) - Number(isTagged(b)) : 0) || at(b) - at(a));
}

export const WORKING_SUFFIX = "__wc";
export const TAGS_SETTING = "content_footage_tags_import";
export const isWorkingCopy = (name) => new RegExp(`${WORKING_SUFFIX}\\.(mp4|mov|m4v)$`, "i").test(String(name || ""));
export const isTagsFile = (f) => /^tags[\w.-]*\.json$/i.test(String(f?.name || "")) && !isMedia(f);
export function stemOf(name) {
  const base = String(name || "").split("/").pop().replace(/\.[^.]+$/, "");
  return base.replace(new RegExp(`${WORKING_SUFFIX}$`, "i"), "").trim().toLowerCase();
}
export const rowStem = (r) => stemOf(r?.file || r?.path || "");
const fromNas = (r) => (!!r?.source && r.source !== "drive") || !!r?.detail?.nas_path;

export function whereItLives(c) {
  const d = c?.detail || {};
  const driveIsCopy = !!d.drive?.working_copy;
  const inDrive = !!(d.drive?.id && !d.drive.trashed_at && !driveIsCopy), onNas = !!d.nas_path;
  const working = !!(d.working?.id && !d.working.trashed_at) || !!(driveIsCopy && d.drive.id && !d.drive.trashed_at);
  return { original: inDrive && onNas ? "both" : inDrive ? "drive" : onNas ? "nas" : null, working, inDrive, onNas };
}
export function originalOf(c) {
  const d = c?.detail || {}, dr = d.drive;
  if (dr && (dr.id || dr.link) && !dr.working_copy && !dr.trashed_at) return { where: "drive", link: dr.link || null, id: dr.id || null };
  if (d.nas_path) return { where: "nas", nas_path: d.nas_path };
  return null;
}
export function whereText(c) {
  const w = whereItLives(c);
  return [w.working ? "Working copy in Drive" : null, w.original === "both" ? "Original in Drive and on the NAS" : w.original === "drive" ? "Original in Drive" : w.original === "nas" ? "Original on the NAS" : null].filter(Boolean).join(" · ") || "Not stored here";
}

export function syncPlan(listed, rows, rootName) {
  const byStem = new Map();
  for (const r of rows || []) { const s = rowStem(r); if (s && !byStem.has(s)) byStem.set(s, r); }
  const byDriveId = new Set((rows || []).flatMap((r) => [r?.detail?.drive?.id, r?.detail?.working?.id]).filter(Boolean));
  const inserts = [], updates = new Map(), thumbs = {};
  for (const { file, folder } of listed || []) {
    if (!file?.id || !isMedia(file)) continue;
    const wc = isWorkingCopy(file.name);
    const s = stemOf(file.name);
    const info = driveInfo(file, folder);
    const known = byStem.get(s);
    if (known) {
      if (file.thumbnailLink) thumbs[known.clip_id] = file.thumbnailLink;
      if (byDriveId.has(file.id)) continue;
      const slot = wc ? "working" : "drive";
      if (known.__new) {
        if (!(known.detail[slot]?.id)) known.detail[slot] = info;
        byDriveId.add(file.id);
        continue;
      }
      const cur = updates.get(known.clip_id)?.detail || known.detail || {};
      if (fromNas(known)) {
        const next = attachDrive({ detail: cur }, info);
        if (next) updates.set(known.clip_id, { clip_id: known.clip_id, detail: next });
        byDriveId.add(file.id);
        continue;
      }
      if (cur[slot]?.id && !cur[slot].trashed_at) continue;
      updates.set(known.clip_id, { clip_id: known.clip_id, detail: { ...cur, [slot]: info } });
      byDriveId.add(file.id);
      continue;
    }
    const row = driveClipRow(file, folder, rootName);
    if (wc) { row.file = file.name.replace(new RegExp(`${WORKING_SUFFIX}(\\.[^.]+)$`, "i"), "$1"); row.detail.title = noExt(row.file); row.detail.working = info; delete row.detail.drive; }
    inserts.push(row);
    byStem.set(s, Object.defineProperty(row, "__new", { value: true, enumerable: false })); byDriveId.add(file.id);
    if (file.thumbnailLink) thumbs[row.clip_id] = file.thumbnailLink;
  }
  return { inserts, updates: [...updates.values()], thumbs };
}

export function tagsImportPlan(tagsJson, rows) {
  const list = Array.isArray(tagsJson) ? tagsJson : tagsJson && typeof tagsJson === "object" ? Object.entries(tagsJson).map(([k, v]) => ({ clip_id: k, ...(v || {}) })) : [];
  const byStem = new Map((rows || []).map((r) => [rowStem(r), r]).filter(([s]) => s));
  const byId = new Map((rows || []).map((r) => [r.clip_id, r]));
  const writes = [], waiting = [], skipped = [];
  for (const t of list) {
    const s = stemOf(t?.file || t?.path || "");
    const row = (t?.clip_id && byId.get(t.clip_id)) || (s && byStem.get(s)) || null;
    if (!s && !row) { skipped.push({ why: "no file name", t }); continue; }
    if (!row) { waiting.push(t.file || t.path); continue; }
    const nas = typeof t.path === "string" && t.path.trim() ? t.path.trim() : row.detail?.nas_path || null;
    if (isTagged(row)) {
      if (nas && row.detail?.nas_path !== nas) writes.push({ clip_id: row.clip_id, detail: { ...(row.detail || {}), nas_path: nas } });
      continue;
    }
    const { patch, error } = tagPatch({ ...(nasTagInput(t) || t), tagged_by: t.tagged_by || "nas tags.json" }, row);
    if (error) { skipped.push({ why: error, file: t.file || t.path }); continue; }
    writes.push({ clip_id: row.clip_id, ...patch, detail: { ...patch.detail, ...(nas ? { nas_path: nas } : {}) } });
  }
  return { writes, waiting, skipped };
}

export const CLEANUP_SETTING = "content_footage_cleanup";
export const DEFAULT_CLEANUP = { original_days: 30 };
export function leaveDrivePlan(rows, { now = new Date(), days = DEFAULT_CLEANUP.original_days } = {}) {
  const out = [];
  for (const r of rows || []) {
    const w = whereItLives(r);
    if (!w.inDrive || !w.working || !w.onNas) continue;
    const added = Date.parse(r.detail.drive.added || r.created_at || "");
    if (!Number.isFinite(added) || (now - added) / 86400000 < days) continue;
    out.push({ clip_id: r.clip_id, title: clipTitle(r), file_id: r.detail.drive.id, size: Number(r.detail.drive.size) || 0, nas_path: r.detail.nas_path });
  }
  return { items: out, bytes: out.reduce((s, x) => s + x.size, 0) };
}
export const gb = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(bytes / 1e6))} MB`);

export const CHUNK = 4 * 1024 * 1024;
export const isUploadable = (f) => /^(video|image)\//.test(String(f?.type || "")) || /\.(mov|mp4|m4v|heic|jpe?g|png)$/i.test(String(f?.name || ""));
export function isDriveSession(url) {
  try {
    const u = new URL(String(url || ""));
    return u.protocol === "https:" && u.hostname === "www.googleapis.com" && u.pathname === "/upload/drive/v3/files" && !!u.searchParams.get("upload_id");
  } catch { return false; }
}
export function chunksOf(size, chunk = CHUNK) {
  const out = [];
  for (let s = 0; s < size; s += chunk) out.push({ start: s, end: Math.min(size, s + chunk) });
  return out;
}

export function statusRow(state, message, at, extra = {}) {
  return { state, message: String(message || "").slice(0, 300), at, ...extra };
}

const isRec = (v) => v && typeof v === "object" && !Array.isArray(v);
export const usesOf = (c) => (Array.isArray(c?.detail?.used) ? c.detail.used : []).filter((u) => isRec(u) && u.card);
export function usePatch(row, { card, at, label = null } = {}) {
  if (!card) return null;
  const d = isRec(row?.detail) ? row.detail : {};
  const list = Array.isArray(d.used) ? d.used : [];
  const i = list.findIndex((u) => isRec(u) && u.card === card);
  if (i >= 0 && (list[i].label || null) === (label || null) && row?.used === true) return null;
  const entry = { card, at: at || new Date().toISOString(), label: label || null };
  const used = i >= 0 ? list.map((u, j) => (j === i ? entry : u)) : [...list, entry];
  return { used: true, detail: { ...d, used } };
}
export function recentCards(clips, posts = 10) {
  const last = new Map();
  for (const c of clips || []) for (const u of usesOf(c)) last.set(u.card, Math.max(last.get(u.card) || 0, Date.parse(u.at || "") || 0));
  return new Set([...last.entries()].sort((a, b) => b[1] - a[1]).slice(0, posts).map(([card]) => card));
}
export function recencyRank(clips, { posts = 10 } = {}) {
  const recent = recentCards(clips, posts);
  return (c) => {
    const us = usesOf(c);
    if (!us.length) return { tier: 0, last: 0 };
    return { tier: us.some((u) => recent.has(u.card)) ? 2 : 1, last: Math.max(...us.map((u) => Date.parse(u.at || "") || 0)) };
  };
}
export function byUse(rank) {
  return (a, b) => {
    const ra = rank(a.c), rb = rank(b.c);
    return ra.tier - rb.tier || ra.last - rb.last || b.score - a.score;
  };
}
export function clipByName(clips, name) {
  const n = String(name || "").trim();
  if (!n) return null;
  const list = clips || [];
  const stem = stemOf(n);
  return list.find((c) => c.clip_id === n)
    || list.find((c) => [c.file, c.path, c.detail?.drive?.name, c.detail?.working?.name].some((x) => x && stemOf(x) === stem)) || null;
}

export const isCardId = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
export function ownClipIds(card) {
  const takes = Array.isArray(card?.plan?.build?.takes) ? card.plan.build.takes : [];
  return new Set(takes.map((t) => (isRec(t) ? t.clip_id : t)).filter(Boolean).map(String));
}
export function forCardsOf(c) {
  const d = isRec(c?.detail) ? c.detail : {};
  return [...new Set([d.for_card, ...(Array.isArray(d.for_cards) ? d.for_cards : [])].filter(isCardId))];
}
export const isOwnClip = (c, card) => !!c && (ownClipIds(card).has(c.clip_id) || (!!card?.id && forCardsOf(c).includes(card.id)));
export function forCardRow(row, cardId) {
  if (!row || !isCardId(cardId)) return row;
  return { ...row, detail: { ...(isRec(row.detail) ? row.detail : {}), for_card: cardId } };
}
export function linkCardPatch(row, cardId) {
  if (!isCardId(cardId)) return null;
  const d = isRec(row?.detail) ? row.detail : {};
  if (forCardsOf(row).includes(cardId)) return null;
  if (!isCardId(d.for_card)) return { ...d, for_card: cardId };
  return { ...d, for_cards: [...(Array.isArray(d.for_cards) ? d.for_cards : []).filter(isCardId), cardId] };
}

const COPY_TAIL = /(?:\s+\(\d{1,3}\)|\s+\d{1,3}|\s+copy(?:\s+\d{1,3})?)$/i;
export const copyStem = (name) => stemOf(name).replace(COPY_TAIL, "").trim();
const sizesOf = (r) => [r?.detail?.drive?.size, r?.detail?.size].map(Number).filter((n) => n > 0);
const namesOf = (r) => [r?.file, r?.path, r?.detail?.drive?.name, r?.detail?.working?.name].filter(Boolean);
export function findExisting(rows, { name, size } = {}) {
  const stem = stemOf(name);
  if (!stem) return null;
  const bytes = Number(size) > 0 ? Number(size) : null;
  const live = (rows || []).filter((r) => r && r.detail?.status !== "removed");
  let taken = false;
  for (const r of live) {
    if (!namesOf(r).some((n) => stemOf(n) === stem)) continue;
    const known = sizesOf(r);
    if (!bytes || !known.length || known.includes(bytes)) return { row: r, how: "name" };
    taken = true;
  }
  const cs = copyStem(name);
  if (bytes && cs) {
    for (const r of live) {
      if (sizesOf(r).includes(bytes) && namesOf(r).some((n) => copyStem(n) === cs)) return { row: r, how: "copy" };
    }
  }
  return taken ? { row: null, rename: uniqueName(name, live) } : null;
}
export function uniqueName(name, rows) {
  const n = String(name || "");
  const ext = (n.match(/\.[^.]+$/) || [""])[0];
  const base = n.slice(0, n.length - ext.length);
  const stems = new Set((rows || []).flatMap(namesOf).map(stemOf));
  for (let i = 2; i < 1000; i++) { const t = `${base}_${i}${ext}`; if (!stems.has(stemOf(t))) return t; }
  return `${base}_${Date.now()}${ext}`;
}

export function forCardPatch(row, cardId) {
  if (!isCardId(cardId)) return null;
  const d = isRec(row?.detail) ? row.detail : {};
  return d.for_card === cardId ? null : { ...d, for_card: cardId };
}

export const SHEET_DIR = "footage-sheets";
export const sheetPath = (clipId) => `${SHEET_DIR}/${String(clipId || "").replace(/[^\w.-]+/g, "-")}.jpg`;
export function sheetPatch(row, path, at = new Date().toISOString()) {
  if (!row || !path) return null;
  const d = isRec(row.detail) ? row.detail : {};
  return { ...d, sheet: { path, at } };
}

export function takeGroups(clips, card, { now = Date.now(), days = 21 } = {}) {
  const at = (c) => Date.parse(addedAt(c) || "") || 0;
  const seen = new Set();
  const live = (clips || []).filter((c) => c && c.detail?.status !== "removed" && !isPhotoRow(c) && !seen.has(c.clip_id) && seen.add(c.clip_id));
  const own = live.filter((c) => isOwnClip(c, card)).sort((a, b) => at(a) - at(b));
  const ownIds = new Set(own.map((c) => c.clip_id));
  const from = now - days * 86400000;
  const rest = live.filter((c) => !ownIds.has(c.clip_id) && at(c) >= from).sort((a, b) => at(b) - at(a));
  return { own, rest, picked: own.map((c) => c.clip_id) };
}

export const PAGE_ROWS = 1000;
export async function pageAll(make, size = PAGE_ROWS) {
  const out = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await make(from, from + size - 1);
    if (error) return { data: out, error };
    out.push(...(data || []));
    if (!data || data.length < size) return { data: out, error: null };
  }
}
const sameLength = (a, b) => a == null || b == null || Math.abs(Number(a) - Number(b)) <= 1;
export function nasImportPlan(entries, rows, { tags = {}, toTagInput = (t) => t } = {}) {
  const live = (rows || []).filter((r) => !isSidecar(r));
  const byId = new Map(live.map((r) => [r.clip_id, r]));
  const byName = new Map(live.filter((r) => r.file).map((r) => [r.file, r]));
  const byStem = new Map();
  for (const r of live) { const s = rowStem(r); if (s) byStem.set(s, [...(byStem.get(s) || []), r]); }
  const add = [], paths = [], tagged = [];
  let skipped = 0, sameName = 0, unsure = 0, byStemN = 0;
  for (const e of entries || []) {
    const row = nasClipRow(e);
    if (!row) { skipped++; continue; }
    let cur = byId.get(e.clip_id) || byName.get(e.file) || null;
    if (!cur) {
      const kin = (byStem.get(stemOf(e.file)) || []).filter((r) => isPhotoRow(r) === isPhotoRow(row) && sameLength(r.duration_s, row.duration_s));
      if (kin.length === 1) { cur = kin[0]; byStemN++; }
      else if (kin.length > 1) { unsure++; continue; }
    }
    const t = tags[e.clip_id] ? toTagInput(tags[e.clip_id]) : null;
    if (!cur) {
      if (t) { const { patch } = tagPatch(t, row); if (patch) { Object.assign(row, patch); tagged.push(e.clip_id); } }
      add.push(row);
      byStem.set(stemOf(e.file), [...(byStem.get(stemOf(e.file)) || []), row]);
      continue;
    }
    const d = isRec(cur.detail) ? cur.detail : {};
    const detail = d.nas_path ? null : { ...d, nas_path: row.path };
    if (cur.source === "drive" && !detail && d.nas_path !== row.path) sameName++;
    const patch = {};
    if (detail) patch.detail = detail;
    if (t && !isTagged(cur)) { const r = tagPatch(t, { ...cur, detail: detail || cur.detail }); if (r.patch) { Object.assign(patch, r.patch); tagged.push(e.clip_id); } }
    if (Object.keys(patch).length) paths.push({ clip_id: cur.clip_id, patch });
  }
  return { add, paths, tagged, skipped, sameName, unsure, byStem: byStemN };
}
export function sidecarRows(rows) {
  return (rows || []).filter((r) => isSidecar(r) && !isTagged(r) && !usesOf(r).length && !r.detail?.for_card
    && !(Array.isArray(r.detail?.for_cards) && r.detail.for_cards.length) && !r.detail?.sheet);
}
