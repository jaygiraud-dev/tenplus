
const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const { gmailFor, accountFor } = require("./_lib/gmail-account");
const MF = require("./_lib/mail-files");
const MB = require("./_lib/mailbox");
const { vendorCard } = require("./_lib/vendor-folder");
const F = require("../../src/lib/mailFiles.js");
const L = require("../../src/lib/mailbox.js");

const DRIVE_FIELDS = "files(id,name,mimeType,size,modifiedTime,iconLink,webViewLink,owners(displayName))";
const ALL_DRIVES = { corpora: "allDrives", includeItemsFromAllDrives: true, supportsAllDrives: true };

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return resp(204, "", cors);
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" }, cors);
  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Not signed in" }, cors);

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  const account = await accountFor(sb, user);
  if (!account) return resp(403, { error: "Your Google account isn't connected to TenPlus — connect it from the profile menu (top right)." }, cors);

  let g;
  try { g = await gmailFor(sb, account); } catch (err) { return resp(409, { error: err.message }, cors); }
  const gmail = g.gmail;
  const drive = google.drive({ version: "v3", auth: g.auth });
  const people = String(body.people || "").slice(0, 2000);

  try {
    switch (body.action) {
      case "drive_files": {
        const q = String(body.q || "").trim();
        const list = async (params) => ((await drive.files.list({ pageSize: 30, fields: DRIVE_FIELDS, ...params })).data.files || []).map(driveRow);
        if (q) return resp(200, { files: await list({ q: F.driveQuery(q), ...ALL_DRIVES }) }, cors);
        let folder = null;
        if (people) {
          const card = await vendorCard(sb, { fromHeader: people }).catch(() => null);
          if (card?.drive_folder_id) {
            const id = card.drive_folder_id;
            const files = await list({ q: `'${F.escapeDriveQ(id)}' in parents and trashed=false and mimeType != 'application/vnd.google-apps.folder'`, orderBy: "modifiedTime desc", supportsAllDrives: true, includeItemsFromAllDrives: true }).catch(() => []);
            folder = { name: card.name, link: `https://drive.google.com/drive/folders/${id}`, files };
          }
        }
        const recent = await list({ q: F.driveQuery(""), orderBy: "modifiedTime desc", ...ALL_DRIVES });
        return resp(200, { folder, files: recent }, cors);
      }

      case "email_files": {
        const q = String(body.q || "").trim();
        const seen = new Set();
        const row = (m) => {
          seen.add(m.id);
          return { id: m.id, threadId: m.threadId, from: m.from, subject: m.subject, date: m.date, files: F.messageFiles(m) };
        };
        let thread = [];
        if (body.threadId && !q) {
          const { data } = await gmail.users.threads.get({ userId: "me", id: String(body.threadId), format: "full", fields: `messages(${MF.PARTS_FIELDS})` });
          thread = (data.messages || []).filter((m) => !(m.labelIds || []).includes("DRAFT")).map(MB.readMessage).reverse().map(row).filter((m) => m.files.length);
        }
        const { data } = await gmail.users.messages.list({ userId: "me", q: F.emailFilesQuery(q, L.parseAddresses(people).map((a) => a.email)), maxResults: 15 });
        const found = await Promise.all((data.messages || []).filter((m) => !seen.has(m.id)).map((m) => MF.messageParts(gmail, m.id).catch(() => null)));
        const results = found.filter((m) => m && !(m.labelIds || []).includes("DRAFT")).map(row).filter((m) => m.files.length);
        return resp(200, { thread, results }, cors);
      }

      case "to_drive": {
        if (!body.messageId) return resp(400, { error: "messageId required" }, cors);
        return resp(200, await MF.saveMessageFiles({ sb, gmail, drive, messageId: body.messageId, partIds: body.partIds, vendorId: body.vendorId || null, people }), cors);
      }

      case "drive_folders":
        return resp(200, await MF.driveFolders(drive, { parent: body.parent || null, q: body.q || "" }), cors);

      case "move_files":
        return resp(200, await MF.moveFiles(drive, { fileIds: body.fileIds, folderId: body.folderId }), cors);

      case "copy_files":
        return resp(200, await MF.copyFiles(drive, { fileIds: body.fileIds, folderId: body.folderId }), cors);

      case "upload": {
        const file = body.file || {};
        const bytes = Math.ceil(String(file.content_base64 || "").length * 0.75);
        if (!bytes) return resp(400, { error: "file.content_base64 required" }, cors);
        if (bytes > F.UPLOAD_MAX_BYTES) return resp(413, { error: `${F.fileSize(bytes)} is more than one upload carries (${F.fileSize(F.UPLOAD_MAX_BYTES)}). Put it in Drive and attach it from there.` }, cors);
        if (body.to === "drive") return resp(200, await MF.saveUpload({ sb, drive, file, vendorId: body.vendorId || null, people }), cors);
        if (body.to === "draft") {
          if (!body.draftId) return resp(400, { error: "draftId required" }, cors);
          return resp(200, await MF.appendToDraft({ gmail, drive, draftId: body.draftId, refs: [{ ...file, kind: "upload" }] }), cors);
        }
        return resp(400, { error: 'to must be "drive" or "draft"' }, cors);
      }

      case "preview": {
        const ref = F.fileRefs([body.file])[0];
        if (!ref || ref.kind === "upload") return resp(400, { error: "file required (a Gmail or Drive file)" }, cors);
        if (ref.size > F.PREVIEW_MAX_BYTES) return resp(413, { error: `${F.fileSize(ref.size)} is too big to show here — download it instead.` }, cors);
        const [f] = await MF.resolveFiles({ gmail, drive }, [ref]);
        if (Math.ceil(String(f.content_base64 || "").length * 0.75) > F.PREVIEW_MAX_BYTES) return resp(413, { error: "Too big to show here — download it instead." }, cors);
        return resp(200, { filename: f.filename, mime: f.mime, content_base64: f.content_base64 }, cors);
      }

      case "attach": {
        if (!body.draftId) return resp(400, { error: "draftId required" }, cors);
        const refs = F.fileRefs(body.files).filter((r) => r.kind !== "upload");
        if (!refs.length) return resp(400, { error: "files required (Gmail or Drive files; uploads go through upload)" }, cors);
        return resp(200, await MF.appendToDraft({ gmail, drive, draftId: body.draftId, refs }), cors);
      }

      default:
        return resp(400, { error: `Unknown action: ${body.action}` }, cors);
    }
  } catch (err) {
    if (err instanceof MF.FileError) return resp(err.status, { error: err.message }, cors);
    const msg = err?.errors?.[0]?.message || err?.message || String(err);
    const scope = /insufficient|scope/i.test(msg);
    console.error(`mail-files ${body.action}:`, msg);
    return resp(scope ? 409 : 500, { error: scope ? "Google needs one more permission — reconnect it from the profile menu." : msg }, cors);
  }
};

function driveRow(f) {
  return {
    kind: "drive", fileId: f.id, filename: F.exportName(f.name, f.mimeType), name: f.name, mime: f.mimeType, size: Number(f.size) || 0,
    modified: f.modifiedTime || null, icon: f.iconLink || null, link: f.webViewLink || null, owner: f.owners?.[0]?.displayName || null,
    exportAs: F.exportFor(f.mimeType)?.mime || null, attachable: F.attachable(f.mimeType),
  };
}

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: typeof body === "string" ? body : JSON.stringify(body) };
}
