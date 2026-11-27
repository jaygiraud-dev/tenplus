import { useCallback, useEffect, useState } from "react";
import { pushSupport, pushWhy, currentSubscription, turnOn, turnOff, sendTest } from "../../lib/pushClient";
import { REMIND_MIN } from "../../lib/calendarPush";
import { TAP, iconBtn } from "./kit";

const HIDE_KEY = "tenplus_push_prompt_off";

export function usePush() {
  const [state, setState] = useState(() => { const s = pushSupport(); return s === "ready" ? "checking" : s; });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const check = useCallback(async () => {
    const s = pushSupport();
    if (s !== "ready") { setState(s); return; }
    const late = new Promise((res) => setTimeout(() => res("late"), 6000));
    try {
      const sub = await Promise.race([currentSubscription({ resync: true }), late]);
      setState(sub && sub !== "late" ? "on" : "off");
    } catch { setState("off"); }
  }, []);
  useEffect(() => { check(); }, [check]);
  const run = (fn, done) => async () => {
    setBusy(true); setMsg("");
    try { await fn(); if (done) setMsg(done); } catch (e) { setMsg(e.message || String(e)); }
    setBusy(false);
    check();
  };
  return {
    state, busy, msg,
    on: run(turnOn, "Reminders are on for this phone"),
    off: run(turnOff, "Reminders are off for this phone"),
    test: run(async () => { const r = await sendTest(); if (!r.sent) throw new Error("The test didn't reach this phone — try turning reminders off and on"); }, "Test sent — it should show in a few seconds"),
  };
}

const readHidden = () => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };

export function PushPrompt({ C, push }) {
  const [hidden, setHidden] = useState(readHidden);
  if (hidden || !["off", "install", "denied", "unsupported"].includes(push.state)) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem(HIDE_KEY, "1"); } catch {  } };
  const text = push.state === "install"
    ? `Add TenPlus to your Home Screen (Share › Add to Home Screen) to get a reminder ${REMIND_MIN} min before your meetings.`
    : push.state === "denied"
      ? "Meeting reminders are blocked — turn notifications on in Settings › Notifications › TenPlus."
      : push.state === "unsupported" ? pushWhy()
      : `Get a reminder ${REMIND_MIN} min before each of your meetings, even with the app closed.`;
  return (
    <div role="region" aria-label="Meeting reminders" style={{ display: "flex", alignItems: "center", gap: 8, background: C.card, border: "1px solid " + C.border, borderRadius: 14, boxShadow: C.shadow, padding: "8px 4px 8px 12px", marginBottom: 12 }}>
      <span style={{ flex: 1, fontSize: 14, color: C.text, lineHeight: 1.35 }}>{push.msg || text}</span>
      {push.state === "off" && (
        <button onClick={push.on} disabled={push.busy}
          style={{ flex: "none", height: 36, padding: "0 14px", borderRadius: 999, border: "none", background: C.roseFill, color: "#fff", font: "inherit", fontSize: 14, fontWeight: 800, cursor: "pointer", opacity: push.busy ? 0.6 : 1 }}>
          {push.busy ? "Turning on…" : "Turn on"}
        </button>
      )}
      <button onClick={hide} aria-label="Hide the reminders note" style={{ ...iconBtn(C), width: 36, height: 36 }}>✕</button>
    </div>
  );
}

export function PushRow({ C, push }) {
  const on = push.state === "on";
  const btn = (primary) => ({ flex: "none", height: TAP, padding: "0 14px", borderRadius: 12, border: primary ? "none" : "1px solid " + C.border, background: primary ? C.text : C.card, color: primary ? C.bg : C.text, font: "inherit", fontSize: 14.5, fontWeight: 800, cursor: "pointer", opacity: push.busy ? 0.6 : 1 });
  return (
    <div style={{ paddingTop: 12, marginTop: 8, borderTop: "1px solid " + C.border }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15.5, fontWeight: 800, color: C.text }}>Meeting reminders</div>
          <div style={{ fontSize: 13, color: C.text2 }}>
            {push.state === "unsupported" ? pushWhy()
              : push.state === "install" ? "Open TenPlus from its Home Screen icon (Share › Add to Home Screen) to turn these on"
              : push.state === "denied" ? "Blocked in Settings › Notifications › TenPlus"
                : push.state === "checking" ? "Checking…"
                  : on ? `On · ${REMIND_MIN} min before your own meetings` : "Off on this phone"}
          </div>
        </div>
        {on && <button onClick={push.test} disabled={push.busy} style={btn(false)}>Send a test</button>}
        {(on || push.state === "off") && (
          <button onClick={on ? push.off : push.on} disabled={push.busy} style={btn(!on)}>{on ? "Turn off" : "Turn on"}</button>
        )}
      </div>
      {push.msg && <div role="status" style={{ fontSize: 13.5, color: C.text2, marginTop: 6 }}>{push.msg}</div>}
    </div>
  );
}
