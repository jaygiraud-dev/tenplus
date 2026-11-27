import { withDue, dueDay, subtasksOf } from "./subtaskDue.js";
import { guessKind, KIND_KEYS } from "./workKind.js";
import { SIZES } from "./workload.js";

const DAY = 86400000;
export const WS_KEYS = ["product", "finance", "brand", "events", "tech", "affiliates", "growth"];
const WS_HELP = {
  product: "Product & Supply — formula, ingredients, cans, co-packer, production, shipping stock",
  finance: "Finance & Ops — money, bookkeeping, legal, admin, the raise",
  brand: "Brand & Content — content, social posts, reels, design, packaging look",
  events: "Events & Activation — trade shows, sampling, trips, pop-ups",
  tech: "Tech & Store — the website, Shopify, email/Klaviyo, apps, TenPlus OS",
  affiliates: "Affiliates & Influence — creators, influencers, ambassadors, PR",
  growth: "Paid & Growth — ads, retail accounts, distribution, growth tests",
};

const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && dueDay(s) != null;
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const isoDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const isDone = (t) => (t?.s || "todo") === "done";
const isFolded = (t) => /^(Merged into|Closed:)/m.test(t?.n || "");

export const URL_RE = /https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)]/gi;
export const linksIn = (s) => [...new Set(String(s || "").match(URL_RE) || [])];
export const withoutLinks = (s) => String(s || "").replace(URL_RE, " ").replace(/\s{2,}/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();

export const QUICK_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["placement", "project_id", "name", "ws", "kind", "size", "owner", "why"],
  properties: {
    placement: { type: "string", enum: ["into", "own"] },
    project_id: { type: "string", description: "into: the id of the project from the list, else empty" },
    name: { type: "string", description: "The task's name: short, imperative, in her words, no links" },
    ws: { type: "string", enum: WS_KEYS },
    kind: { type: "string", enum: KIND_KEYS },
    size: { type: "string", enum: Object.keys(SIZES) },
    owner: { type: "string", enum: ["dylan", "hendra", "both"] },
    why: { type: "string", description: "Under 12 words: why it goes there" },
  },
};

export const QUICK_SYSTEM = `You file a quick task a founder typed on her phone into the right place on the company's Gantt chart.
The company is TenPlus, a kava-based sparkling drink brand, pre-launch, run by two founders: Dylan (brand, content, marketing, the TenPlus OS app) and Hendra (product, supply, production, finance). "TenPlus OS" (also "the OS") is the company's own internal app: the Gantt, the Dashboard, Mail, the Content Studio / content module, the Scoreboard, the phone app.

You get JSON: what she typed ("typed"), the due date and optional start, who is adding it ("me"), today's date, the workstreams, and the open projects (id, name, workstream, owner, due, a few of their open tasks).

Decide ONE placement:
- into: the task is clearly one step of an open project's work — the same deliverable or the same piece of the business (e.g. a fix to the website's chat widget goes into an open project about the website or the store's chat; a reel goes into an open project about that series, that campaign or that batch of posts). Put that project's id in project_id. Only pick a project when a reader would agree at a glance. Prefer an active project (dated, due soon) over a backlog one. Never a campaign unless the task names that campaign or its date.
- own: no open project is clearly the same work. Make it its own project.
When in doubt, choose own.

name: short and imperative, keep her words and meaning, fix obvious typos, drop the link (it's kept separately) — e.g. "Fix overlay on chat widget on site", "Make a reel like this one".
ws: the workstream it belongs to (for into, the project's own).
kind: "os" for work on TenPlus OS itself; "content" for making social posts, reels, videos, captions, shoots; "other" for everything else (a fix to the public website is "other", not "os").
size: S about an hour, M half a day, L about two days, XL about a week. Most quick tasks are S or M.
owner: "me" unless she names someone else ("Hendra", "both of us").
why: under 12 words, plain, e.g. "Same work as Website chat setup".`;

export function quickContext({ gantt = [], me = "dylan", now = Date.now() } = {}) {
  const d = new Date(now);
  const open = (gantt || []).filter((t) => t && t.id && t.name && !isDone(t) && !isFolded(t) && !t.ms);
  open.sort((a, b) => (a.backlog ? 1 : 0) - (b.backlog ? 1 : 0) || (a.end ?? Infinity) - (b.end ?? Infinity));
  return {
    today: `${isoDay(now)} (${d.toLocaleDateString("en-US", { weekday: "long" })})`,
    me,
    workstreams: WS_HELP,
    projects: open.slice(0, 160).map((t) => ({
      id: t.id, name: clip(t.name, 110), ws: t.ws || "", owner: t.o || "",
      due: t.backlog || t.end == null ? "no date" : isoDay(t.end),
      ...(t.campaign ? { campaign: true } : {}),
      open_tasks: subtasksOf(t.n).filter((s) => !s.done).slice(0, 6).map((s) => clip(s.text, 60)),
    })),
  };
}

export function fallbackDecision({ text = "", me = "dylan" } = {}) {
  const name = clip(withoutLinks(text), 140) || "New task";
  const kind = guessKind(name);
  return { placement: "own", project_id: "", name, ws: kind === "content" ? "brand" : kind === "os" ? "tech" : "brand", kind, size: "M", owner: me, why: "", fallback: true };
}

export function normalizeQuick(raw, ctx = {}, input = {}) {
  const fb = fallbackDecision({ text: input.text, me: ctx.me || input.me });
  if (!raw || typeof raw !== "object") return fb;
  const projects = new Map((ctx.projects || []).map((p) => [p.id, p]));
  const out = {
    placement: raw.placement === "into" && projects.has(raw.project_id) ? "into" : "own",
    project_id: projects.has(raw.project_id) ? raw.project_id : "",
    name: clip(withoutLinks(raw.name), 140) || fb.name,
    ws: WS_KEYS.includes(raw.ws) ? raw.ws : fb.ws,
    kind: KIND_KEYS.includes(raw.kind) ? raw.kind : fb.kind,
    size: SIZES[raw.size] ? raw.size : "M",
    owner: ["dylan", "hendra", "both"].includes(raw.owner) ? raw.owner : (ctx.me || fb.owner),
    why: clip(raw.why, 120),
  };
  if (out.placement === "own") out.project_id = "";
  return out;
}

export function placeQuick(input = {}, decision = {}, { project = null, now = Date.now() } = {}) {
  const due = isDay(input.due) ? input.due : "";
  const start = isDay(input.start) ? input.start : "";
  const links = linksIn(input.text);
  const owner = decision.owner || "dylan";
  if (decision.placement === "into" && project) {
    const tag = owner === "dylan" || owner === "hendra" ? ` @${owner}` : "";
    const text = [decision.name, ...links].join(" ");
    const line = `□ ${withDue(text + tag, due)}`;
    const dueMs = due ? dueDay(due) : null, startMs = start ? dueDay(start) : null;
    return {
      mode: "into", projectId: project.id, line,
      apply: (t) => {
        const base = String(t.n || "").replace(/\s+$/, "");
        const next = { ...t, n: base ? `${base}\n${line}` : line };
        if (!t.backlog && t.end != null) {
          if (dueMs != null && dueMs > t.end) next.end = dueMs;
          if (startMs != null && t.start != null && startMs < t.start) next.start = startMs;
        }
        return next;
      },
      undo: (t) => {
        const lines = String(t.n || "").split("\n");
        const i = lines.lastIndexOf(line);
        if (i >= 0) lines.splice(i, 1);
        return { ...t, n: lines.join("\n"), start: project.start ?? t.start, end: project.end ?? t.end };
      },
    };
  }
  const end = due ? dueDay(due) : null;
  let s = start ? dueDay(start) : null;
  if (end != null && (s == null || s > end)) s = Math.min(startOfDay(now), end);
  if (end == null) s = null;
  const note = links.length ? links.map((u) => `Link: ${u}`).join("\n") : "";
  return {
    mode: "own",
    task: {
      id: input.id, ws: WS_KEYS.includes(decision.ws) ? decision.ws : "brand", name: decision.name || clip(withoutLinks(input.text), 140),
      start: s, end, backlog: end == null,
      deps: [], crit: false, s: "todo", o: owner, n: note, src: "quick",
      kind: KIND_KEYS.includes(decision.kind) ? decision.kind : null, size: SIZES[decision.size] ? decision.size : null,
    },
  };
}

export function placedText(decision, project) {
  if (decision.placement === "into" && project) return `Added to ${project.name}`;
  return "Added as its own project";
}

export function dueChips(now = Date.now()) {
  const t = startOfDay(now);
  const dow = new Date(t).getDay();
  const fri = t + ((5 - dow + 7) % 7 || 7) * DAY;
  const mon = t + ((8 - dow) % 7 || 7) * DAY;
  return [
    { label: "Today", day: isoDay(t) },
    { label: "Tomorrow", day: isoDay(t + DAY + 3600000 * 3) },
    { label: dow === 5 ? "Next Fri" : "Friday", day: isoDay(fri + 3600000 * 3) },
    { label: "Next Mon", day: isoDay(mon + 3600000 * 3) },
  ];
}
