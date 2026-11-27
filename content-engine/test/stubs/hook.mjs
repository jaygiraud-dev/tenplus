import { register } from "node:module";
const dir = new URL("./", import.meta.url).href;
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) {
  if (s === "@supabase/supabase-js") return { url: ${JSON.stringify(dir)} + "supabase.mjs", shortCircuit: true };
  if (s === "@anthropic-ai/sdk") return { url: ${JSON.stringify(dir)} + "anthropic.mjs", shortCircuit: true };
  return n(s, c); }`));
