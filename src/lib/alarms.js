
import { priorityOfNote } from "./taskWork.js";
import { hardDeadlines } from "./subtaskDue.js";
import { TENTATIVE_ALARM_DAYS, shortCopacker } from "./productionDate.js";
export const DAY = 86400000;
export const STATE_SETTING = "alarm_state";
export const PAYABLE_DAYS = 14;
export const RECON_DAYS = 12;
export const NOTE_DAYS = 14;
export const DEADLINE_DAYS = 10;
export const HARD_DAYS = 7;

export const OWNERS = { supply: "hendra", money: "hendra", content: "dylan", marketing: "dylan", data: "both" };

const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const fmt = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
const dayMs = (iso) => { if (!iso) return null; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return y ? new Date(y, m - 1, d).getTime() : null; };

export function buildAlarms({ supply = null, prodStart = null, prodTentative = false, copackerName = null, invoices = [], scan = null, notes = [], reviews = [], contentYours = 0, flags = [], lowConfidence = [], deadlines = [], tasks = [], now = Date.now() } = {}) {
  const today = startOfDay(now);
  const out = [];
  const add = (a) => out.push({ priority: "week", owner: "both", ...a });

  if (prodStart == null) {
    add({ key: "prod_unset", area: "Production", owner: OWNERS.supply, priority: "today", title: "No production date set",
      why: "Set the target production date on Purchasing so every order-by date can be worked out", open: { tab: "powerman", target: { layer: "supply", supplySub: "purchasing" } } });
  } else if (prodStart <= today) {
    add({ key: `prod_stale_${prodStart}`, area: "Production", owner: OWNERS.supply, priority: "today", title: `The production date (${fmt(prodStart)}) has passed`,
      why: "Every order-by date is measured from it — update it on Purchasing", open: { tab: "powerman", target: { layer: "supply", supplySub: "purchasing" } } });
  } else if (supply) {
    if (supply.dueNow?.length) {
      const when = supply.plan ?? supply.dueNow[0].latestOrderBy;
      const d = Math.round((when - today) / DAY);
      add({ key: `order_due_${when}_${supply.dueNow.map((r) => r.id).sort().join(",")}`, area: "Production", owner: OWNERS.supply,
        priority: d <= 1 ? "today" : "week",
        title: `Place the materials orders — ${supply.dueNow.length} vendor${supply.dueNow.length === 1 ? "" : "s"}`,
        why: `${supply.plan ? "Planned for" : "Order by"} ${fmt(when)}${d < 0 ? ` (${-d}d ago)` : d === 0 ? " (today)" : ` (in ${d}d)`} · Run 1 waits on them`,
        vendors: supply.dueNow, open: { tab: "powerman", target: { layer: "supply", supplySub: "purchasing" } } });
    }
    if (supply.infeasible?.length) {
      const w = supply.infeasible[0];
      add({ key: `order_infeasible_${supply.plan}_${prodStart}_${supply.infeasible.length}`, area: "Production", owner: OWNERS.supply, priority: "today",
        title: `${supply.infeasible.length} lead time${supply.infeasible.length === 1 ? " doesn't" : "s don't"} fit the ${fmt(prodStart)} run`,
        why: `Ordering on ${fmt(supply.plan)} is ${w.shortDays}d too late for ${w.supplier} (${w.leadDays}d lead) — move the order earlier or the run later`,
        open: { tab: "powerman", target: { layer: "supply", supplySub: "purchasing" } } });
    }
  }

  if (prodStart != null && prodTentative && prodStart > today && prodStart - today <= TENTATIVE_ALARM_DAYS * DAY) {
    const d = Math.round((prodStart - today) / DAY);
    const who = shortCopacker(copackerName);
    add({ key: `prod_tentative_${prodStart}`, area: "Production", owner: OWNERS.supply, priority: d <= 3 ? "today" : "week",
      title: `Get the production date confirmed by ${who}`,
      why: `${fmt(prodStart)} (in ${d}d) is tentative — flights and the launch are booked on it · tick "Confirmed by the co-packer" on Purchasing once ${who} confirms`,
      open: { tab: "powerman", target: { layer: "supply", supplySub: "purchasing" } } });
  }

  for (const r of invoices) {
    const due = dayMs(r.due_date);
    if (due == null || due > today + PAYABLE_DAYS * DAY) continue;
    const d = Math.round((due - today) / DAY);
    const amt = Number(r.amount_usd ?? r.amount) || 0;
    add({ key: `inv_${r.id}_${r.due_date}`, area: "Money", owner: OWNERS.money, priority: d <= 1 ? "today" : "week",
      title: `Pay ${r.vendor || "a vendor"}${amt ? ` — ${money(amt)}` : ""}${r.invoice_number ? ` (${r.invoice_number})` : ""}`,
      why: d < 0 ? `${-d}d overdue` : d === 0 ? "Due today" : `Due ${fmt(due)} · in ${d}d`,
      invoice: r, open: { tab: "powerman", target: { layer: "financial", financialSub: "payables" } } });
  }
  const monthEnd = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 0);
  const since = Math.round((today - startOfDay(monthEnd.getTime())) / DAY);
  if (since >= 0 && since <= RECON_DAYS) {
    const name = monthEnd.toLocaleDateString("en-US", { month: "long" });
    add({ key: `recon_${monthEnd.getFullYear()}_${monthEnd.getMonth()}`, area: "Money", owner: OWNERS.money, priority: "week",
      title: `Month-end reconciliation — ${name}`, why: `${name} closed ${since === 0 ? "today" : `${since}d ago`} · reconcile before it drifts`,
      done: true, open: { tab: "powerman", target: { layer: "financial", financialSub: "budget" } } });
  }
  const newInv = (scan?.new_rows || []).filter((r) => r.type === "invoice" || r.type === "quote");
  if (scan && newInv.length && scan.scanned_at && now - Date.parse(scan.scanned_at) < 7 * DAY) {
    add({ key: `scan_${scan.scanned_at}`, area: "Money", owner: OWNERS.money, priority: "week",
      title: `${newInv.length} new invoice${newInv.length === 1 ? "" : "s"} from the inbox scan`,
      why: newInv.slice(0, 3).map((r) => r.vendor || r.title || "invoice").join(", ") + " · check and enter them in Finance",
      open: { tab: "powerman", target: { layer: "financial", financialSub: "payables" } } });
  }

  if (contentYours > 0) {
    add({ key: `content_yours_${contentYours}`, area: "Content", owner: OWNERS.content, priority: "week",
      title: contentYours === 1 ? "1 post needs you" : `${contentYours} posts need you`, why: "Approve a plan, watch a cut or film something",
      open: { tab: "powerman", target: { layer: "marketing", marketingSub: "content" } } });
  }
  for (const n of [...notes, ...reviews]) {
    if (n.created_at && now - Date.parse(n.created_at) > NOTE_DAYS * DAY) continue;
    if (n.type === "task_work") {
      add({ key: `note_${n.id}`, area: "Tasks", owner: n.target_user || "both", priority: priorityOfNote(n),
        title: n.title || "Work attached to a task", why: n.body || (n.source_user ? `From ${n.source_user}` : ""),
        note: n, open: n.payload?.task_id ? { tab: "timeline", target: { view: "list", task: n.payload.task_id } } : { tab: "timeline", target: { view: "list" } } });
      continue;
    }
    const review = n.type === "review_request" || reviews.includes(n);
    add({ key: `note_${n.id}`, area: review ? "Content" : "Notes", owner: n.target_user || "both", priority: review ? "today" : "week",
      title: n.title || (review ? "Review requested on a content card" : "A note for you"), why: n.body || (review ? "Someone is waiting on your review" : (n.source_user ? `From ${n.source_user}` : "")),
      note: n, open: review ? { tab: "powerman", target: { layer: "marketing", marketingSub: "content" } } : null });
  }

  for (const e of deadlines) {
    const dd = dayMs(e.application_deadline);
    if (dd == null || dd < today || dd > today + DEADLINE_DAYS * DAY) continue;
    const d = Math.round((dd - today) / DAY);
    add({ key: `apply_${e.id}_${e.application_deadline}`, area: "Events", owner: "both", priority: d <= 3 ? "today" : "week",
      title: `Apply for ${e.name || "an event"}`, why: d === 0 ? "Applications close today" : d === 1 ? "Applications close tomorrow" : `Applications close ${fmt(dd)} · in ${d}d`,
      link: e.link || null, open: { tab: "powerman", target: { layer: "marketing", marketingSub: "events" } } });
  }

  for (const t of tasks) {
    if (!t || t.s === "done" || t.ms) continue;
    for (const h of hardDeadlines(t.n)) {
      const dd = dayMs(h.due);
      if (dd == null || dd > today + HARD_DAYS * DAY) continue;
      const d = Math.round((dd - today) / DAY);
      const who = h.assignee || (["hendra", "dylan", "both"].includes(t.o) ? t.o : "both");
      add({ key: `hard_${t.id}_${h.text}_${h.due}`, area: "Deadline", owner: who, priority: d <= 2 ? "today" : "week",
        title: `${h.text}`, why: (d < 0 ? `Missed by ${-d}d` : d === 0 ? "Due today" : d === 1 ? "Due tomorrow" : `Due ${fmt(dd)} · in ${d}d`) + ` · hard deadline (fine or penalty) · ${t.name}`,
        open: { tab: "timeline", target: { view: "list", task: t.id } } });
    }
  }

  if (lowConfidence.length) {
    add({ key: `verify_${lowConfidence.map((r) => r.id).sort().join(",")}`, area: "Money", owner: OWNERS.money, priority: "week",
      title: `Check ${lowConfidence.length} receipt${lowConfidence.length === 1 ? "" : "s"} the scanner wasn't sure about`,
      why: lowConfidence.slice(0, 3).map((r) => `${r.vendor || "unknown"} ${money(r.amount)}`).join(", ") + (lowConfidence.length > 3 ? ` and ${lowConfidence.length - 3} more` : ""),
      open: { tab: "powerman", target: { layer: "financial", financialSub: "receipts" } } });
  }

  const FLAG = {
    stock: { owner: OWNERS.supply, priority: "today", area: "Production" },
    over20: { owner: OWNERS.marketing, priority: "today", area: "Marketing" },
    broke: { owner: OWNERS.marketing, priority: "today", area: "Marketing" },
    more: { owner: OWNERS.marketing, priority: "week", area: "Marketing" },
    source: { owner: OWNERS.data, priority: "week", area: "Data" },
  };
  for (const f of flags) {
    const m = FLAG[f.kind] || { owner: "both", priority: "week", area: "Marketing" };
    const open = f.open?.supplySub ? { layer: "supply", supplySub: f.open.supplySub } : { layer: "marketing", marketingSub: f.open?.marketingSub || "scoreboard" };
    add({ key: `plan_${f.key}`, flagKey: f.key, area: m.area, owner: m.owner, priority: m.priority, title: f.title, why: f.detail, open: { tab: "powerman", target: open } });
  }

  const rank = { today: 0, week: 1 };
  return out.sort((a, b) => rank[a.priority] - rank[b.priority]);
}

export const forPerson = (alarms, who) => (who === "hendra" || who === "dylan" ? alarms.filter((a) => a.owner === who || a.owner === "both") : alarms);

export function visible(alarms, state = {}, now = Date.now()) {
  return alarms.filter((a) => {
    const s = state[a.key];
    if (!s) return true;
    if (s.until == null) return false;
    return Date.parse(s.until) <= now;
  });
}
export const snoozeUntil = (a, now = Date.now()) => {
  const d = new Date(startOfDay(now) + (a.priority === "today" ? 1 : 7) * DAY + 8 * 3600000);
  return d.toISOString();
};
export const snoozeLabel = (a) => (a.priority === "today" ? "Snooze to tomorrow" : "Snooze a week");
export function pruneState(state = {}, liveKeys = new Set(), now = Date.now()) {
  const out = {};
  for (const [k, v] of Object.entries(state || {})) if (liveKeys.has(k) || now - Date.parse(v.at || 0) < 60 * DAY) out[k] = v;
  return out;
}
