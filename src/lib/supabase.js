import { createClient } from "@supabase/supabase-js";

const URL  = import.meta.env.VITE_SUPABASE_URL  || "https://your-project-ref.supabase.co";
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || "YOUR_SUPABASE_ANON_KEY";

export const supabase = createClient(URL, ANON);
export const SUPABASE_URL = URL;
export const SUPABASE_ANON_KEY = ANON;
export default supabase;
