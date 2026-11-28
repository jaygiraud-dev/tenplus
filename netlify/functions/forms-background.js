
const { Readable } = require("stream");
const { google } = require("googleapis");
const Anthropic = require("@anthropic-ai/sdk");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const { gmailFor } = require("./_lib/gmail-account");
const MB = require("./_lib/mailbox");
const FF = require("./_lib/form-fill");
const { vendorFolder } = require("./_lib/vendor-folder");
const { b64url, toMime } = require("./_lib/gmail-mime");
const CP = require("../../src/lib/companyProfile.js");
const T = require("../../src/lib/mailTasks.js");
const L = require("../../src/lib/mailbox.js");

const ACCOUNTS = ["hendra", "dylan"];
const BUCKET = "vendor-docs";
const MAX_PER_RUN = 3;
const DEFAULT_IMPORT_DOC = "victoria_dale_credit_app";

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return resp(204, "", cors);
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" }, cors);
  const user = await requireAuth(event, { allowServiceKey: true });
  if (!user || user.agent) return resp(401, { error: "Not signed in" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  if (body.action === "import_profile" && user.service) return resp(403, { error: "A person imports the profile" }, cors);
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, ANTHROPIC_API_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  if (!ANTHROPIC_API_KEY) return resp(503, { error: "ANTHROPIC_API_KEY is not set" }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

  try {
    if (body.action === "import_profile") {
      const out = await importProfile(sb, anthropic, { docId: body.doc_id || DEFAULT_IMPORT_DOC, by: user.email || user.id });
      return resp(200, out, cors);
    }
    if (body.action === "fill") {
      const account = user.service ? String(body.account || "") : await accountFor(sb, user);
      if (!ACCOUNTS.includes(account)) return resp(403, { error: "No mailbox for this caller" }, cors);
      const out = await fillForms(sb, anthropic, { account, threadId: body.threadId || null, taskId: body.taskId || null });
      return resp(200, out, cors);
    }
    return resp(400, { error: `Unknown action: ${body.action}` }, cors);
  } catch (err) {
    console.error(`forms ${body.action}:`, err?.message || err);
    return resp(500, { error: String(err?.message || err).slice(0, 300) }, cors);
  }
};

async function accountFor(sb, user) {
  const email = String(user?.email || "").toLowerCase();
  if (!email) return null;
  const { data } = await sb.from("settings").select("key,value").in("key", ACCOUNTS.map((a) => `gmail_email_${a}`));
  const row = (data || []).find((r) => String(r.value || "").toLowerCase() === email);
  return row ? row.key.replace("gmail_email_", "") : null;
}

async function loadProfile(sb) {
  const { data, error } = await sb.from("company_profile").select("key,value");
  if (error) throw new Error(error.message);
  return CP.profileValues(data || []);
}

async function importProfile(sb, anthropic, { docId, by }) {
  const status = (s) => sb.from("company_profile").upsert({ key: "_import", value: JSON.stringify({ ...s, doc_id: docId, at: new Date().toISOString() }), updated_by: by });
  await status({ state: "working" });
  try {
    const { data } = await sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle();
    const doc = (JSON.parse(data?.tasks || "{}").documents || []).find((d) => d.id === docId);
    if (!doc?.storage_path) throw new Error("That document has no file in the vendor-docs bucket");
    const f = await sb.storage.from(BUCKET).download(doc.storage_path);
    if (f.error) throw new Error(f.error.message);
    const found = await FF.extractProfile(anthropic, { pdfBase64: Buffer.from(await f.data.arrayBuffer()).toString("base64") });
    const { data: rows } = await sb.from("company_profile").select("key,value");
    const patch = CP.importPatch(Object.fromEntries((rows || []).map((r) => [r.key, r.value])), found);
    const now = new Date().toISOString();
    const up = Object.entries(patch).map(([key, value]) => ({ key, value, updated_at: now, updated_by: `import:${docId}` }));
    if (up.length) { const { error } = await sb.from("company_profile").upsert(up); if (error) throw new Error(error.message); }
    const out = { state: "done", filled: Object.keys(patch), title: doc.title || doc.file || docId };
    await status(out);
    return out;
  } catch (err) {
    const out = { state: "error", error: String(err?.message || err).slice(0, 200) };
    await status(out);
    return out;
  }
}

async function fillForms(sb, anthropic, { account, threadId, taskId }) {
  const { data: rows, error } = await sb.from("mail_threads").select("thread_id,subject,counterpart_name,counterpart_email,vendor_id,vendor_name,tasks")
    .eq("account", account).contains("tasks", JSON.stringify([{ kind: "sign" }]));
  if (error) throw new Error(error.message);
  const due = (rows || []).flatMap((r) => T.openTasks(r).filter((t) => t.kind === "sign" && (threadId ? r.thread_id === threadId && t.id === taskId : untried(t))).map((t) => ({ r, t }))).slice(0, MAX_PER_RUN);
  if (!due.length) return { tried: 0 };
  const profile = await loadProfile(sb);
  const g = await gmailFor(sb, account);
  const me = await MB.sendAs(g.gmail);
  const mine = new Set([...(me.aliases || []), me.email, g.from].filter(Boolean).map((e) => String(e).toLowerCase()));
  const out = [];
  for (const { r, t } of due) {
    await setForm(sb, account, r.thread_id, t.id, { status: "working", at: new Date().toISOString() });
    let form;
    try { form = await fillOne({ sb, g, me, mine, anthropic, profile, account, row: r, task: t }); }
    catch (err) { form = { status: "error", error: String(err?.message || err).slice(0, 200), at: new Date().toISOString() }; }
    await setForm(sb, account, r.thread_id, t.id, form);
    out.push({ thread: r.thread_id, status: form.status });
  }
  return { tried: out.length, out };
}

const untried = (t) => !t.form || (t.form.status === "working" && Date.now() - new Date(t.form.at || 0).getTime() > 20 * 60000);

async function setForm(sb, account, threadId, taskId, form) {
  const { data } = await sb.from("mail_threads").select("tasks").eq("account", account).eq("thread_id", threadId).maybeSingle();
  const tasks = (data?.tasks || []).map((t) => (t.id === taskId ? { ...t, form } : t));
  await sb.from("mail_threads").update({ tasks }).eq("account", account).eq("thread_id", threadId);
}

const isPdf = (a) => /pdf/i.test(a.mimeType || "") || /\.pdf$/i.test(a.filename || "");
const firstName = (s) => { const w = String(s || "").replace(/".*?"/g, "").trim().split(/\s+/); return /,$/.test(w[0] || "") && w[1] ? w[1] : (w[0] || "").replace(/[^A-Za-zÀ-ÿ'-]/g, ""); };
const today = () => new Date().toISOString().slice(0, 10);

async function fillOne({ sb, g, me, mine, anthropic, profile, account, row, task }) {
  const { data } = await g.gmail.users.threads.get({ userId: "me", id: row.thread_id, format: "full" });
  const msgs = (data.messages || []).filter((m) => !(m.labelIds || []).includes("DRAFT")).map(MB.readMessage).reverse();
  const theirs = msgs.filter((m) => !mine.has(((L.parseAddresses(m.from)[0] || {}).email || "").toLowerCase()));

  let chosen = null, sawPdf = false, sawLocked = false;
  for (const m of theirs) {
    for (const a of m.attachments.filter(isPdf)) {
      sawPdf = true;
      const bytes = Buffer.from(await MB.attachmentData(g.gmail, m.id, a.attachmentId), "base64");
      let loaded;
      try { loaded = await FF.loadForm(bytes); } catch { continue; }
      if (loaded.locked) { sawLocked = true; continue; }
      if (FF.isForm(loaded.fields)) { chosen = { m, a, bytes, ...loaded }; break; }
    }
    if (chosen) break;
  }
  const at = new Date().toISOString();
  if (!chosen) return { status: !sawPdf ? "no_pdf" : sawLocked ? "locked" : "flat", at };

  const { m, a, bytes, pdf, fields } = chosen;
  const map = await FF.mapFields(anthropic, { pdfBase64: bytes.toString("base64"), fields });
  const plan = FF.planFill(fields, map.mapping, profile);
  const { bytes: filled, written } = await FF.writeFill(pdf, plan.fill);
  const buf = Buffer.from(filled);
  const base = String(a.filename || "form.pdf").replace(/\.pdf$/i, "").slice(0, 80);
  const filename = `${base} - TenPlus ${today()}.pdf`;
  const title = map.title || base;
  const left = plan.left.map((l) => l.label).slice(0, 20);

  let drive_file_id = null, drive_link = null, drive_error = null;
  try {
    const drive = google.drive({ version: "v3", auth: g.auth });
    const folder = await vendorFolder(sb, drive, { vendorId: row.vendor_id, fromHeader: m.from });
    if (!folder) throw new Error("no Drive folder for this vendor — not copied");
    const { data: f } = await drive.files.create({ requestBody: { name: filename, parents: [folder.id] }, media: { mimeType: "application/pdf", body: Readable.from(buf) }, fields: "id,webViewLink", supportsAllDrives: true });
    drive_file_id = f.id; drive_link = f.webViewLink || null;
  } catch (err) { drive_error = String(err?.message || err).slice(0, 120); }

  let card_doc_id = null, storage_path = null, card_error = null;
  if (row.vendor_id) {
    try {
      card_doc_id = `doc_mail_${task.id}`;
      storage_path = `${row.vendor_id}/${card_doc_id}_${filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120)}`;
      const up = await sb.storage.from(BUCKET).upload(storage_path, buf, { contentType: "application/pdf", upsert: true });
      if (up.error) throw new Error(up.error.message);
      await addCardDoc(sb, {
        id: card_doc_id, supplier_id: row.vendor_id,
        type: /credit|account|application|set.?up|onboard/i.test(`${title} ${task.what}`) ? "credit_application" : "order_form",
        title, file: filename, url: "", storage_path, drive_file_id, status: "ready_to_sign",
        notes: `Filled by Mail ${today()} from ${row.counterpart_name || row.counterpart_email || "their"} email. Left for you: ${left.join(", ") || "nothing"}.`,
        created_at: at,
      });
    } catch (err) { card_error = String(err?.message || err).slice(0, 120); card_doc_id = null; }
  }

  const name = (me.name || "").split(/\s+/)[0] || (account === "dylan" ? "Dylan" : "Hendra");
  const hi = firstName(row.counterpart_name) || "there";
  const text = `Hi ${hi},\n\nPlease find our completed ${title} attached.\n\nThanks,\n${name}`;
  const html = text.split("\n").map((l) => `<div>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;") || "<br>"}</div>`).join("") + (me.signature ? `<div><br></div><div class="gmail_signature">${me.signature}</div>` : "");
  const from = me.name ? L.formatAddress({ name: me.name, email: me.email || g.from }) : (me.email || g.from);
  const raw = b64url(toMime({
    to: m.replyTo || m.from, from, subject: L.replySubject(m.subject, "reply"), body: text, html,
    attachments: [{ filename, mime: "application/pdf", content_base64: buf.toString("base64") }],
    inReplyTo: m.messageId || undefined, references: [m.references, m.messageId].filter(Boolean).join(" ") || undefined,
  }));
  const { data: d } = await g.gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw, threadId: row.thread_id } } });

  return {
    status: "filled", title, file: filename, filled: written, left,
    drive_file_id, drive_link, card_doc_id, storage_path, draft_id: d.id,
    from_message: m.id, at, ...(drive_error ? { drive_error } : {}), ...(card_error ? { card_error } : {}),
  };
}

async function addCardDoc(sb, doc) {
  for (let i = 0; i < 4; i++) {
    const { data, error } = await sb.from("tenplus").select("tasks, updated_at").eq("id", 3).maybeSingle();
    if (error || !data) throw new Error(error?.message || "vendor cards unreadable");
    const d = JSON.parse(data.tasks || "{}");
    if ((d.documents || []).some((x) => x.id === doc.id)) return;
    const next = JSON.stringify({ ...d, documents: [...(d.documents || []), doc] });
    const { data: rows, error: wErr } = await sb.from("tenplus").update({ tasks: next }).eq("id", 3).eq("updated_at", data.updated_at).select("id");
    if (wErr) throw new Error(wErr.message);
    if (rows?.length) return;
  }
  throw new Error("Someone is saving the vendor cards — try Fill again in a moment");
}

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: typeof body === "string" ? body : JSON.stringify(body) };
}

module.exports.fillOne = fillOne;
