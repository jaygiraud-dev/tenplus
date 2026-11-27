import { authFetch } from "./authFetch.js";
import { notificationsFor, postError } from "./taskWork.js";

export const WORK_TABLE = "task_work";
export const WORK_BUCKET = "content-assets";
export const MAX_BYTES = 100 * 1024 * 1024;

export const isMissingTable = (err) =>
  !!err && (err.code === "42P01" || err.code === "PGRST205" || /does not exist|schema cache|could not find the table/i.test(err.message || ""));

export async function loadWork(supabase, taskIds = null) {
  let q = supabase.from(WORK_TABLE).select("*").order("created_at", { ascending: true });
  if (Array.isArray(taskIds)) { if (!taskIds.length) return { rows: [], missing: false }; q = q.in("task_id", taskIds); }
  const { data, error } = await q;
  if (error) return { rows: [], missing: isMissingTable(error), error: isMissingTable(error) ? null : error };
  return { rows: data || [], missing: false };
}

const safeName = (n) => String(n || "file").replace(/[^a-zA-Z0-9._-]/g, "_");

export async function addPost(supabase, base, { files = [], links = [] } = {}) {
  const bad = postError({ note: base.note, files, links });
  if (bad) return { error: new Error(bad) };
  for (const file of files) if (file.size > MAX_BYTES) return { error: new Error(`${file.name} is over 100 MB — paste a link to it instead`) };
  const stored = [];
  for (const file of files) {
    const path = `task-work/${base.task_id}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safeName(file.name)}`;
    const up = await supabase.storage.from(WORK_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (up.error) { await dropFiles(supabase, stored); return { error: new Error("Upload failed: " + up.error.message) }; }
    const { data: { publicUrl } } = supabase.storage.from(WORK_BUCKET).getPublicUrl(path);
    stored.push({ name: file.name, url: publicUrl, path, size: file.size, type: file.type || "" });
  }
  const row = { ...base, note: String(base.note || "").trim(), files: stored,
    links: links.map((l) => ({ ...l, url: /^https?:\/\//i.test(l.url) ? l.url : "https://" + l.url })) };
  const { data, error } = await supabase.from(WORK_TABLE).insert(row).select().maybeSingle();
  if (error) {
    await dropFiles(supabase, stored);
    return { missing: isMissingTable(error), error: isMissingTable(error) ? null : error };
  }
  return { row: data };
}

const dropFiles = (supabase, files) => {
  const paths = (files || []).map((f) => f.path).filter(Boolean);
  return paths.length ? supabase.storage.from(WORK_BUCKET).remove(paths).catch(() => {}) : Promise.resolve();
};

export async function updateWork(supabase, id, patch) {
  const { data, error } = await supabase.from(WORK_TABLE).update(patch).eq("id", id).select().maybeSingle();
  return { row: data, error };
}

export async function removeWork(supabase, item) {
  await dropFiles(supabase, item.files);
  return supabase.from(WORK_TABLE).delete().eq("id", item.id);
}

export async function renameSub(supabase, taskId, from, to) {
  if (!from || !to || from === to) return;
  await supabase.from(WORK_TABLE).update({ sub_text: to }).eq("task_id", taskId).eq("sub_text", from);
}

export async function sendNotifications(item, action, who, ctx) {
  const list = notificationsFor(item, action, who, ctx);
  await Promise.all(list.map((n) => authFetch("/.netlify/functions/notify", { method: "POST", body: JSON.stringify(n) }).catch(() => null)));
  return list.length;
}

export function watchWork(supabase, onChange) {
  const ch = supabase.channel("task_work_" + Math.random().toString(36).slice(2, 8))
    .on("postgres_changes", { event: "*", schema: "public", table: WORK_TABLE }, onChange).subscribe();
  return () => { supabase.removeChannel(ch); };
}

export const NOTES_READ_EVENT = "tenplus:notes-read";
export const announceNotesRead = () => { try { window.dispatchEvent(new CustomEvent(NOTES_READ_EVENT)); } catch {  } };
export async function markTaskNotesRead(supabase, taskId, me) {
  if (!supabase || !taskId || !me) return { count: 0 };
  const { data, error } = await supabase.from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("type", "task_work").eq("target_user", me).is("read_at", null)
    .eq("payload->>task_id", String(taskId))
    .select("id");
  if (!error && data?.length) announceNotesRead();
  return { count: data?.length || 0, error };
}
