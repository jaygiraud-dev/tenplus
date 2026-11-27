import { newToken, linkUrl, fileKind, fileToPage, summaryFrom, titleFromName, googleDocPage, titleFromDriveName, fileFromB64 } from "./resources.js";
import { authFetch } from "./authFetch.js";

const must = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
const insertPage = async (supabase, row) => {
  const q = (r) => supabase.from("company_resources").insert(r).select(RES_COLS).single();
  const { data, error } = await q(row);
  if (error && row.source === "drive" && /source_check/.test(error.message)) return must(q({ ...row, source: "upload" }));
  if (error) throw new Error(error.message);
  return data;
};
const RES_COLS = "id,title,summary,source,source_url,file_name,size_bytes,convert_status,convert_error,created_by,created_at,updated_at";

export async function loadResources(supabase) {
  const [resources, links, views] = await Promise.all([
    must(supabase.from("company_resources").select(RES_COLS).order("updated_at", { ascending: false })),
    must(supabase.from("resource_links").select("*").order("created_at", { ascending: false }).limit(2000)),
    must(supabase.from("resource_views").select("id,link_id,opened_at,confirmed_at,last_seen_at,visible_seconds,device,place").not("confirmed_at", "is", null).order("opened_at", { ascending: false }).limit(10000)),
  ]);
  const viewsByLink = {};
  for (const v of views || []) (viewsByLink[v.link_id] ||= []).push(v);
  return { resources: resources || [], links: links || [], viewsByLink };
}

export const pageHtml = async (supabase, id) =>
  (await must(supabase.from("company_resources").select("html").eq("id", id).single())).html;

export const renameResource = (supabase, id, title) =>
  must(supabase.from("company_resources").update({ title }).eq("id", id));
export const deleteResource = (supabase, id) =>
  must(supabase.from("company_resources").delete().eq("id", id));

const b64Of = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] || "");
  r.onerror = () => reject(new Error("Couldn't read the file"));
  r.readAsDataURL(file);
});

export async function addFile(supabase, file, { by } = {}) {
  const kind = fileKind(file.name);
  if (!kind) throw new Error(`${file.name}: add HTML, Markdown, text, Word (.docx) or PDF`);
  if (kind === "pdf") {
    if (file.size > 24 * 1024 * 1024) throw new Error(`${file.name}: PDFs up to 24 MB`);
    const row = await must(supabase.from("company_resources").insert({
      title: titleFromName(file.name), source: "upload", file_name: file.name, html: "",
      pending_b64: await b64Of(file), convert_status: "pending", created_by: by || null,
    }).select(RES_COLS).single());
    return { row, needsConvert: true };
  }
  const page = await fileToPage(file);
  if (page.html.length > 5.5 * 1024 * 1024) throw new Error(`${file.name}: pages up to 5.5 MB (images inside count)`);
  const row = await must(supabase.from("company_resources").insert({
    title: page.title, summary: summaryFrom(page.html), source: "upload", file_name: file.name,
    html: page.html, convert_status: "done", created_by: by || null,
  }).select(RES_COLS).single());
  return { row, needsConvert: false };
}

export async function addDriveFile(supabase, file, { by } = {}) {
  const r = await authFetch("/.netlify/functions/drive", { method: "POST", body: JSON.stringify({ action: "export_file", file_id: file.id }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `${file.name}: Drive said ${r.status}`);
  const base = { source: "drive", source_url: j.file?.link || file.webViewLink || null, file_name: file.name, created_by: by || null };
  const title = titleFromDriveName(file.name, file.mimeType);
  if (j.as === "pdf") {
    const row = await insertPage(supabase, {
      ...base, title: title.replace(/\.pdf$/i, ""), html: "", pending_b64: j.content_base64, convert_status: "pending",
    });
    return { row, needsConvert: true };
  }
  let page;
  if (j.as === "html") {
    const html = googleDocPage(j.html, title);
    page = { html, title };
  } else {
    page = await fileToPage(fileFromB64(j.content_base64, file.name, file.mimeType));
    if (!page) throw new Error(`${file.name}: that kind of file can't become a page`);
  }
  if (page.html.length > 5.5 * 1024 * 1024) throw new Error(`${file.name}: pages up to 5.5 MB`);
  const row = await insertPage(supabase, {
    ...base, title: page.title, summary: summaryFrom(page.html), html: page.html, convert_status: "done",
  });
  return { row, needsConvert: false };
}

export async function createShares(supabase, { recipients, resources, origin, by }) {
  const out = [];
  const rows = [];
  for (const p of recipients) {
    const batch_id = globalThis.crypto.randomUUID();
    const items = resources.map((r) => {
      const token = newToken();
      rows.push({ token, resource_id: r.id, batch_id, recipient_email: p.email.toLowerCase(), recipient_name: p.name || null, created_by: by || null });
      return { title: r.title, url: linkUrl(origin, token) };
    });
    out.push({ ...p, batch_id, items });
  }
  if (rows.length) await must(supabase.from("resource_links").insert(rows));
  return out;
}

export const markSent = (supabase, batchId) =>
  must(supabase.from("resource_links").update({ sent_at: new Date().toISOString() }).eq("batch_id", batchId).is("sent_at", null));
export const turnOffLink = (supabase, id) =>
  must(supabase.from("resource_links").update({ revoked_at: new Date().toISOString() }).eq("id", id));
export const turnOnLink = (supabase, id) =>
  must(supabase.from("resource_links").update({ revoked_at: null }).eq("id", id));
