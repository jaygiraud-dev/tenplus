
const FORM_RE = /credit[\s_-]*app|credit[\s_-]*application|customer[\s_-]*(account[\s_-]*)?set[\s_-]*-?up|new[\s_-]*customer|onboarding|customer[\s_-]*registration|supplier[\s_-]*registration|account[\s_-]*application/i;
const OURS_RE = /acme|evergreen/i;
const ATTACH_STATUSES = new Set(["ready_to_sign", "submitted", "on_file"]);
const STOP_STATUSES = new Set(["approved"]);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;

const MIME = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };
const mimeFor = (filename, fallback) => MIME[String(filename || "").split(".").pop().toLowerCase()] || fallback || "application/octet-stream";

const isFormDoc = (d) => d && (d.type === "credit_application" || FORM_RE.test(`${d.title || ""} ${d.file || ""}`));

function pickFormRecords(documents, supplierId) {
  return (documents || [])
    .filter((d) => d.supplier_id === supplierId && isFormDoc(d) && ATTACH_STATUSES.has(d.status) && (d.storage_path || d.drive_file_id))
    .map((d) => ({ id: d.id, title: d.title || d.file || "Account form", filename: d.file || `${d.title || "form"}.pdf`, storage_path: d.storage_path || null, drive_file_id: d.drive_file_id || null, status: d.status }));
}

const accountOpen = (documents, supplierId) => (documents || []).some((d) => d.supplier_id === supplierId && isFormDoc(d) && STOP_STATUSES.has(d.status));

function pickDriveForms(files, records, recordDocs = []) {
  const ids = new Set([...(records || []).map((r) => r.drive_file_id), ...(recordDocs || []).map((d) => d.drive_file_id)].filter(Boolean));
  const names = new Set((records || []).map((r) => String(r.filename || "").toLowerCase()));
  return (files || [])
    .filter((f) => f && f.id && f.mimeType !== "application/vnd.google-apps.folder" && !String(f.mimeType || "").startsWith("application/vnd.google-apps."))
    .filter((f) => FORM_RE.test(f.name || "") && OURS_RE.test(f.name || ""))
    .filter((f) => !ids.has(f.id) && !names.has(String(f.name || "").toLowerCase()))
    .map((f) => ({ id: `drive:${f.id}`, title: f.name, filename: f.name, storage_path: null, drive_file_id: f.id, status: "in Drive", size: Number(f.size) || null }));
}

function withinCaps(items) {
  const keep = [], skipped = [];
  let total = 0;
  for (const it of items) {
    const n = it.bytes ? it.bytes.length : 0;
    if (n > MAX_FILE_BYTES) { skipped.push({ title: it.title, reason: `${(n / 1048576).toFixed(1)} MB — too large to attach` }); continue; }
    if (total + n > MAX_TOTAL_BYTES) { skipped.push({ title: it.title, reason: "the email would pass Gmail's size limit" }); continue; }
    total += n; keep.push(it);
  }
  return { keep, skipped };
}

async function collectVendorForms({ supabase, drive, supplierId, bucket = "vendor-docs" }) {
  const out = { attachments: [], attached: [], skipped: [] };
  if (!supplierId) return out;
  const { data: row } = await supabase.from("acme").select("tasks").eq("id", 3).maybeSingle();
  const doc = row?.tasks ? (typeof row.tasks === "string" ? JSON.parse(row.tasks) : row.tasks) : {};
  const supplier = (doc.suppliers || []).find((s) => s.id === supplierId);
  const documents = doc.documents || [];
  if (!supplier || accountOpen(documents, supplierId)) return out;

  const records = pickFormRecords(documents, supplierId);
  let driveFiles = [];
  if (drive && supplier.drive_folder_id) {
    try {
      const { data } = await drive.files.list({
        q: `'${String(supplier.drive_folder_id).replace(/'/g, "\\'")}' in parents and trashed=false`,
        fields: "files(id,name,mimeType,size)", pageSize: 200, supportsAllDrives: true, includeItemsFromAllDrives: true,
      });
      driveFiles = data.files || [];
    } catch (e) { out.skipped.push({ title: `${supplier.name} Drive folder`, reason: e.message || String(e) }); }
  }
  const formDocs = documents.filter((d) => d.supplier_id === supplierId && isFormDoc(d));
  const wanted = [...records, ...pickDriveForms(driveFiles, records, formDocs)];

  const loaded = [];
  for (const it of wanted) {
    try {
      let bytes = null;
      if (it.storage_path) {
        const { data, error } = await supabase.storage.from(bucket).download(it.storage_path);
        if (error) throw error;
        bytes = Buffer.from(await data.arrayBuffer());
      } else if (it.drive_file_id && drive) {
        const r = await drive.files.get({ fileId: it.drive_file_id, alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
        bytes = Buffer.from(r.data);
      }
      if (!bytes) { out.skipped.push({ title: it.title, reason: "no file to attach" }); continue; }
      loaded.push({ ...it, bytes });
    } catch (e) { out.skipped.push({ title: it.title, reason: e.message || String(e) }); }
  }
  const { keep, skipped } = withinCaps(loaded);
  out.skipped.push(...skipped);
  for (const it of keep) {
    out.attachments.push({ filename: it.filename, mime: mimeFor(it.filename), content_base64: it.bytes.toString("base64") });
    out.attached.push({ title: it.title, status: it.status });
  }
  return out;
}

function formsNote(attached) {
  if (!attached || !attached.length) return "";
  const names = attached.map((a) => a.title).join("; ");
  return `Also attached for your accounts team: ${names}. Please use ${attached.length === 1 ? "it" : "them"} to set up our account if it isn't open yet.`;
}

module.exports = { collectVendorForms, pickFormRecords, pickDriveForms, accountOpen, withinCaps, formsNote, mimeFor, FORM_RE, MAX_FILE_BYTES, MAX_TOTAL_BYTES };
