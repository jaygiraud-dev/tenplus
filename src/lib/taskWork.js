
import { splitSub } from "./subtaskDue.js";

export const PEOPLE = ["hendra", "dylan"];
export const NAME = { hendra: "Hendra", dylan: "Dylan" };
export const STATUSES = ["review", "approval", "approved", "changes", "replaced"];
const nameOf = (p) => NAME[p] || "someone";

export const otherOf = (p) => (p === "hendra" ? "dylan" : p === "dylan" ? "hendra" : null);

export function subKey(text) {
  const t = String(text ?? "").trim().replace(/^[□☑✓✅☐]\s*/, "");
  return splitSub(t).text.toLowerCase().replace(/\s+/g, " ").trim();
}

export const isForSub = (item, text) => item.sub_text != null && subKey(item.sub_text) === subKey(text);
export const isForProject = (item) => item.sub_text == null || String(item.sub_text).trim() === "";

export function defaults({ owner, me } = {}) {
  const who = PEOPLE.includes(me) ? me : PEOPLE.includes(owner) ? owner : "dylan";
  const other = otherOf(who);
  return { reviewer: other, approver: other, notify: [other] };
}

export function startStatus({ reviewer, approver } = {}) {
  if (PEOPLE.includes(reviewer) && reviewer === approver) return "approval";
  if (PEOPLE.includes(reviewer)) return "review";
  if (PEOPLE.includes(approver)) return "approval";
  return null;
}

export function postError({ note, files, links } = {}) {
  const has = String(note ?? "").trim() || (files || []).length || (links || []).length;
  return has ? null : "Write a note or add a file or a link first";
}

export const isComment = (item) => !item || !item.status;
export const hasWork = (item) => !!item && (!!item.status || (item.files || []).length > 0 || (item.links || []).length > 0);
export const isOpen = (item) => !isComment(item) && item.status !== "approved" && item.status !== "replaced";
export const isReplaced = (item) => !!item && item.status === "replaced";

export function canAct(item, who) {
  const none = { good: false, approve: false, changes: false, resend: false, request: false, remove: false, edit: false };
  if (!item || !PEOPLE.includes(who)) return none;
  return {
    good: item.status === "review" && item.reviewer === who,
    approve: item.status === "approval" && item.approver === who,
    changes: (item.status === "review" && item.reviewer === who) || (item.status === "approval" && item.approver === who),
    resend: item.status === "changes" && item.added_by === who,
    request: isComment(item) && item.added_by === who,
    remove: item.added_by === who,
    edit: item.added_by === who,
  };
}

export function nextStatus(item, action, who, note = "") {
  const can = canAct(item, who);
  if (action === "good" && can.good) return item.approver && item.approver !== item.reviewer && PEOPLE.includes(item.approver) ? "approval" : "approved";
  if (action === "approve" && can.approve) return "approved";
  if (action === "changes" && can.changes) return String(note).trim() ? "changes" : null;
  if (action === "resend" && can.resend) return startStatus(item);
  return null;
}

export function patchFor(item, action, who, note = "", now = new Date().toISOString()) {
  const status = nextStatus(item, action, who, note);
  if (!status) return null;
  if (action === "good") return { status, reviewed_by: who, reviewed_at: now, review_note: null, ...(status === "approved" ? { approved_by: who, approved_at: now } : {}) };
  if (action === "approve") return { status, approved_by: who, approved_at: now, review_note: null };
  if (action === "changes") return { status, review_note: String(note).trim(), reviewed_by: who, reviewed_at: now };
  return { status, review_note: null, reviewed_by: null, reviewed_at: null, approved_by: null, approved_at: null };
}

export function requestPatch(item, who, { reviewer, approver } = {}) {
  if (!canAct(item, who).request) return null;
  const status = startStatus({ reviewer, approver });
  if (!status) return null;
  return { status, reviewer: PEOPLE.includes(reviewer) ? reviewer : null, approver: PEOPLE.includes(approver) ? approver : null,
    review_note: null, reviewed_by: null, reviewed_at: null, approved_by: null, approved_at: null };
}

export function statusLine(item) {
  if (!item || isComment(item)) return "";
  if (item.status === "review") return `Waiting on ${nameOf(item.reviewer)}'s review`;
  if (item.status === "approval") return `Waiting on ${nameOf(item.approver)}'s approval`;
  if (item.status === "replaced") return "Replaced by a newer version";
  if (item.status === "changes") return `Changes asked by ${nameOf(item.reviewed_by)}${item.review_note ? ": " + item.review_note : ""}`;
  return item.approved_by ? `Approved by ${nameOf(item.approved_by)}` : "Approved";
}

export function chipFor(item) {
  if (isComment(item)) return { label: "", tone: null };
  return { review: { label: "In review", tone: "amber" }, approval: { label: "Awaiting approval", tone: "amber" },
    changes: { label: "Changes asked", tone: "rose" }, replaced: { label: "Older version", tone: null }, approved: { label: "Approved", tone: "teal" } }[item.status] || { label: "", tone: null };
}

export function summary(items) {
  const all = items || [];
  const open = all.filter((i) => !isComment(i) && !isReplaced(i));
  const pick = ["changes", "review", "approval"].map((s) => open.find((i) => i.status === s)).find(Boolean)
    || open.find((i) => i.status === "approved");
  return { n: all.filter(hasWork).length, comments: all.filter((i) => !hasWork(i)).length, chip: pick ? chipFor(pick) : null, waiting: open.some((i) => i.status !== "approved") };
}

export const forSub = (work, taskId, text) => (work || []).filter((w) => w.task_id === taskId && isForSub(w, text));
export const forProject = (work, taskId) => (work || []).filter((w) => w.task_id === taskId && isForProject(w));

export function excerpt(note, max = 140) {
  const t = String(note ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}
const attachments = (item) => {
  const f = (item.files || []).length, l = (item.links || []).length;
  return [f && `${f} file${f === 1 ? "" : "s"}`, l && `${l} link${l === 1 ? "" : "s"}`].filter(Boolean).join(" and ");
};

export function notificationsFor(item, action, who, ctx = {}) {
  const from = nameOf(who);
  const project = ctx.project || "a project";
  const where = `On ${project}${ctx.sub ? " › " + ctx.sub : ""}.`;
  const note = excerpt(item.note);
  const out = new Map();
  const add = (target, ask, title, body) => {
    if (!PEOPLE.includes(target) || target === who || out.has(target)) return;
    out.set(target, { target_user: target, source_user: who, type: "task_work", title, body,
      link: "Gantt › List", payload: { task_id: item.task_id, work_id: item.id, ask } });
  };
  const quoted = note ? ` “${note}”` : "";
  if (action === "request") {
    if (item.status === "review") add(item.reviewer, "review", `${from} sent work for review on ${project}`, `${where} Needs your review.${quoted}`);
    else if (item.status === "approval") add(item.approver, "approval", `${from} sent work for approval on ${project}`, `${where} Needs your approval.${quoted}`);
  } else if (action === "post" || action === "resend") {
    const verb = action === "post" ? (item.replaces ? "sent a new version on" : "attached work on") : "sent again";
    if (isComment(item)) {
      const body = [note || `Shared ${attachments(item)}.`, ctx.sub ? `On ${ctx.sub}.` : ""].filter(Boolean).join(" ");
      for (const p of item.notify || []) add(p, "fyi", `${from} commented on ${project}`, body);
    } else {
      if (item.status === "review") add(item.reviewer, "review", `${from} ${verb} ${project}`, `${where} Needs your review.${quoted}`);
      else if (item.status === "approval") add(item.approver, "approval", `${from} ${verb} ${project}`, `${where} Needs your approval.${quoted}`);
      for (const p of item.notify || []) add(p, "fyi", `${from} ${verb} ${project}`, `${where} FYI, no action needed.${quoted}`);
    }
  } else if (action === "good") {
    if (item.status === "approval") add(item.approver, "approval", `${from} reviewed work on ${project}`, `${where} Looks good — needs your final approval.${quoted}`);
    else add(item.added_by, "done", `${from} approved work on ${project}`, `${where} Reviewed and approved.${quoted}`);
  } else if (action === "approve") {
    add(item.added_by, "done", `${from} approved work on ${project}`, `${where} Approved.${quoted}`);
    add(item.reviewer, "done", `${from} approved work on ${project}`, `${where} Approved.${quoted}`);
  } else if (action === "changes") {
    add(item.added_by, "changes", `${from} asked for changes on ${project}`, `${where} ${item.review_note || ""}`.trim());
  }
  return [...out.values()];
}

export const notificationFor = (item, action, who, ctx, target) =>
  notificationsFor(item, action, who, ctx).find((n) => n.target_user === target) || null;

export const ASKS_TODAY = new Set(["review", "approval", "changes"]);
export const priorityOfNote = (n) => (ASKS_TODAY.has(n?.payload?.ask) ? "today" : "week");

export const stillWaiting = (items) => (items || []).some(isOpen);

export function editPatch(item, who, text) {
  if (!canAct(item, who).edit) return null;
  const note = String(text ?? "").trim();
  if (note === String(item.note || "").trim()) return null;
  const bad = postError({ note, files: item.files || [], links: item.links || [] });
  if (bad) return { error: bad };
  return { note };
}

export function newVersion(item, who, note = "") {
  if (!canAct(item, who).resend) return null;
  const status = startStatus(item);
  if (!status) return null;
  return {
    oldPatch: { status: "replaced" },
    base: { task_id: item.task_id, sub_text: item.sub_text ?? null, note: String(note || "").trim(), added_by: who,
      notify: (item.notify || []).filter((p) => p !== who), reviewer: item.reviewer ?? null, approver: item.approver ?? null,
      status, replaces: item.id },
  };
}

export function versionOf(item, all) {
  const byId = new Map((all || []).map((w) => [w.id, w]));
  let n = 1, cur = item, guard = 0;
  while (cur && cur.replaces && byId.has(cur.replaces) && guard++ < 50) { n++; cur = byId.get(cur.replaces); }
  return n;
}

const TODO_WORDS = 60;
const todoClean = (s, max = TODO_WORDS) => excerpt(String(s ?? "")
  .replace(/[□☑✓✅☐❗📅]/gu, "").replace(/@(hendra|dylan)\b/gi, "$1"), max);

export function todoFor(item) {
  if (!item || isComment(item)) return null;
  const note = todoClean(item.note);
  const what = note ? `“${note}”` : (attachments(item) || "work");
  const on = item.sub_text ? ` · on ${todoClean(item.sub_text, 40)}` : "";
  const from = nameOf(item.added_by);
  let t = null;
  if (item.status === "review") t = { kind: "review", owner: item.reviewer, text: `Review ${from}'s ${what}${on}` };
  else if (item.status === "approval") t = { kind: "approval", owner: item.approver, text: `Approve ${from}'s ${what}${on}` };
  else if (item.status === "changes") {
    const asked = todoClean(item.review_note);
    t = { kind: "changes", owner: item.added_by, text: `Make changes: ${asked || what}${on}` };
  }
  return t && PEOPLE.includes(t.owner) ? t : null;
}

export const isTodoLine = (text) => /^(Review|Approve) (Hendra|Dylan)'s |^Make changes: /.test(splitSub(String(text ?? "").replace(/^[□☑✓✅☐]\s*/, "")).text);

export const todayIso = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

export function todoPlan(subs, before, after, { today = todayIso(), remove = false } = {}) {
  const was = todoFor(before), next = remove ? null : todoFor(after);
  if (!was && !next) return subs || [];
  let out = [...(subs || [])];
  const find = (t) => out.findIndex((s) => !s.done && s.owner === t.owner && subKey(s.text) === subKey(t.text));
  if (was && next && was.owner === next.owner && subKey(was.text) === subKey(next.text)) return subs || [];
  if (was && next && was.owner === next.owner && was.kind === next.kind) {
    const i = find(was);
    if (i >= 0) { out[i] = { ...out[i], text: next.text }; return out; }
  }
  if (was) {
    const i = find(was);
    if (i >= 0) out = remove ? out.filter((_, j) => j !== i) : out.map((s, j) => (j === i ? { ...s, done: true } : s));
  }
  if (next && find(next) < 0) out = [...out, { text: next.text, done: false, due: today, owner: next.owner }];
  return out;
}
