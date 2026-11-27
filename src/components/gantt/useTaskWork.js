import { useCallback, useEffect, useState } from "react";
import { loadWork, watchWork } from "../../lib/taskWorkData.js";

export function useTaskWork(supabase, enabled = true) {
  const [state, setState] = useState({ work: [], missing: false });
  const reload = useCallback(async () => {
    const r = await loadWork(supabase);
    setState({ work: r.rows, missing: r.missing });
  }, [supabase]);
  useEffect(() => {
    if (!enabled || !supabase) return undefined;
    reload();
    let off = () => {};
    try { off = watchWork(supabase, reload); } catch {  }
    return () => off();
  }, [supabase, enabled, reload]);
  return { work: state.work, missing: state.missing, reload };
}
