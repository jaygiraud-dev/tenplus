import { useEffect, useRef, useState } from "react";
import GrowthEngine from "./finance/GrowthEngine";
import UnitEconomics from "./finance/UnitEconomics";
import { authFetch } from "../lib/authFetch";
import { MODEL_STAMP, modelStale } from "../lib/prodCogs";

const LOCK = "tenplus_model_refresh_lock";
const FIRST_CHECK_MS = 15 * 1000;
const CHECK_MS = 5 * 60 * 1000;
const RUN_MS = 2 * 60 * 1000;
const POLL_MS = 5 * 1000;

const lockedElsewhere = () => { try { const t = Number(localStorage.getItem(LOCK)); return Number.isFinite(t) && Date.now() - t < RUN_MS; } catch { return false; } };
const setLock = (on) => { try { if (on) localStorage.setItem(LOCK, String(Date.now())); else localStorage.removeItem(LOCK); } catch {  } };

export default function ModelRefresher({ C, supabase }) {
  const [running, setRunning] = useState(null);
  const busy = useRef(false);
  const failed = useRef({});

  const savedAt = async () => {
    const { data } = await supabase.from("growth_forecast").select("updated_at").order("updated_at", { ascending: false }).limit(1);
    return data?.[0]?.updated_at || null;
  };

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const check = async () => {
      if (busy.current || document.hidden || lockedElsewhere()) return;
      busy.current = true;
      try {
        const [{ data: st }, saved] = await Promise.all([
          supabase.from("settings").select("value").eq("key", MODEL_STAMP).maybeSingle(),
          savedAt(),
        ]);
        const stamp = st?.value || null;
        if (!alive || !modelStale(stamp, saved) || (failed.current[stamp] || 0) >= 2) { busy.current = false; return; }
        setLock(true);
        try { await authFetch("/.netlify/functions/cogs-refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); } catch {  }
        if (alive) setRunning(stamp); else busy.current = false;
      } catch { busy.current = false; }
    };
    const first = setTimeout(check, FIRST_CHECK_MS);
    const every = setInterval(check, CHECK_MS);
    return () => { alive = false; clearTimeout(first); clearInterval(every); };
  }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const stop = (ok) => {
      if (!ok) failed.current[running] = (failed.current[running] || 0) + 1;
      setLock(false); busy.current = false; setRunning(null);
    };
    const t = setInterval(async () => {
      setLock(true);
      try { if (!modelStale(running, await savedAt())) { clearInterval(t); stop(true); return; } } catch {  }
      if (Date.now() - started > RUN_MS) { clearInterval(t); stop(false); }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!running) return null;
  return <><GrowthEngine C={C} supabase={supabase} headless /><UnitEconomics C={C} supabase={supabase} headless /></>;
}
