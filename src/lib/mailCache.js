import { mailCall } from "./mailApi";
import { rangeFor, weekDays, monthDays, ymd, isCalShown } from "./calendar";

const store = new Map();
const key = (folder, q) => `list|${folder}|${q || ""}`;

export const cachedBoot = () => store.get("boot") || null;
export const cachedList = (folder, q) => store.get(key(folder, q)) || null;
export const putBoot = (b) => { if (b) store.set("boot", b); return b; };
export const putList = (folder, q, l) => { if (l && !l.more) store.set(key(folder, q), l); return l; };
const SHOWN_KEY = "tenplus_cal_shown";
const shownPref = () => { try { return JSON.parse(localStorage.getItem(SHOWN_KEY)) || {}; } catch { return {}; } };
export const tickedCals = (boot, shown = shownPref()) => (boot?.calendars || []).filter((c) => isCalShown(c, shown, boot?.groups));
const calKey = (days, cals) => `cal|${days[0]}|${days[days.length - 1]}|${cals.map((c) => c.id).join(",")}`;
export const cachedCalBoot = () => store.get("calboot") || null;
export const putCalBoot = (b) => { if (b) store.set("calboot", b); return b; };
export const cachedCalEvents = (days, cals) => store.get(calKey(days, cals)) || null;
export const putCalEvents = (days, cals, d) => { if (d) store.set(calKey(days, cals), d); return d; };
export const calEventsCall = (days, cals) => {
  const meta = Object.fromEntries(cals.map((c) => [c.id, { name: c.name, color: c.color, primary: c.primary, writable: c.writable }]));
  return mailCall("cal_events", { calendars: cals.map((c) => c.id), meta, ...rangeFor(days) });
};

export const clearMailCache = () => store.clear();

const EVERY = 120000;
let timer = null;
let busy = false;
let calBusy = false;

async function warmCal() {
  if (calBusy) return;
  calBusy = true;
  try {
    const boot = putCalBoot(await mailCall("cal_boot"));
    const cals = tickedCals(boot);
    const today = ymd(Date.now());
    for (const days of [weekDays(today), monthDays(today)]) {
      const d = await calEventsCall(days, cals);
      putCalEvents(days, cals, { ...d, key: days[0] + "|" + days[days.length - 1] });
    }
  } catch {  }
  finally { calBusy = false; }
}

async function warm() {
  if (busy) return;
  busy = true;
  try {
    const boot = putBoot(await mailCall("boot"));
    const d = await mailCall("list", { folder: "INBOX", q: "" });
    putList("INBOX", "", { folder: "INBOX", q: "", rows: d.rows, next: d.nextPageToken });
    return boot;
  } catch {  }
  finally { busy = false; }
}

export function startMailPrefetch() {
  if (timer) return stopMailPrefetch;
  warm(); warmCal();
  timer = setInterval(() => { if (document.visibilityState === "visible") { warm(); warmCal(); } }, EVERY);
  return stopMailPrefetch;
}
export function stopMailPrefetch() {
  clearInterval(timer);
  timer = null;
  clearMailCache();
}
