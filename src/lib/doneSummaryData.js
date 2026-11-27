import { supabase } from "./supabase";
import { authFetch } from "./authFetch";
import { postedItems } from "./contentCards.js";

export const summaryApi = {
  async get(key) {
    const { data } = await supabase.from("settings").select("value").eq("key", key).maybeSingle();
    try { return data?.value ? JSON.parse(data.value) : null; } catch { return null; }
  },
  async set(key, value) {
    const { error } = await supabase.from("settings").upsert({ key, value: JSON.stringify(value) }, { onConflict: "key" });
    if (error) console.error("done summary cache:", error.message);
  },
  async write(digest) {
    const r = await authFetch("/.netlify/functions/done-summary", { method: "POST", body: JSON.stringify({ digest }) });
    let j = null;
    try { j = await r.json(); } catch {  }
    if (!r.ok || !j?.summary) throw new Error(j?.error || `The summary couldn't be written (${r.status})`);
    return j.summary;
  },
};

export async function loadPostedContent() {
  try {
    const { data, error } = await supabase.from("content_cards").select("id,title,schedule,publish_date,archived,destinations,format_id");
    if (error || !Array.isArray(data)) return [];
    return postedItems(data);
  } catch { return []; }
}
