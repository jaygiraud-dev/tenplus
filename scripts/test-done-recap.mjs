import assert from "node:assert/strict";
import { stampSubDone, projectDoneAt, tickedSubs, buildRecap, rangeLabel, whenLabel, periodOf, DAY, recapDigest, digestKey, summaryKey, normalizeSummary, SUMMARY_SCHEMA } from "../src/lib/doneRecap.js";

const NOW = new Date(2026, 10, 5, 17).getTime();
const at = (m, d, h = 12) => new Date(2026, m - 1, d, h).getTime();

const before = { id: "a", n: "□ Write copy @dylan\n□ Pick app\n☑ Old one" };
const after = stampSubDone(before, { ...before, n: "☑ Write copy @dylan\n□ Pick app\n☑ Old one" }, NOW);
assert.deepEqual(after.sub_done, { "write copy": NOW }, "newly ticked gets now; already-ticked isn't backdated");
const untick = stampSubDone(after, { ...after, n: "□ Write copy @dylan\n□ Pick app\n☑ Old one" }, NOW + 1);
assert.deepEqual(untick.sub_done, {}, "unticking drops the stamp");
const same = { ...before };
assert.equal(stampSubDone(before, same, NOW), same, "no change → same object");
const dated = stampSubDone({ n: "□ Send 📅 2026-11-09 @hendra" }, { n: "☑ Send 📅 2026-11-09 @hendra" }, NOW);
assert.deepEqual(Object.keys(dated.sub_done), ["send"], "the date and owner aren't part of the key");
const gone = stampSubDone(after, { ...after, n: "□ Pick app" }, NOW);
assert.deepEqual(gone.sub_done, {}, "a deleted line drops its stamp");

assert.deepEqual(projectDoneAt({ s: "done", done_at: at(11, 3), end: at(11, 1) }), { at: at(11, 3), approx: false });
assert.deepEqual(projectDoneAt({ s: "done", end: at(10, 20) }), { at: at(10, 20), approx: true });
assert.equal(projectDoneAt({ s: "todo", done_at: at(11, 3) }), null);
assert.equal(projectDoneAt({ s: "done", done_at: at(11, 3), n: "Merged into Email signup" }), null, "merged isn't work done");

const tk = tickedSubs({ n: "☑ A\n☑ B 📅 2026-11-02\n☑ C\n□ D", sub_done: { a: at(11, 4) } });
assert.deepEqual(tk.map((s) => [s.text, s.approx]), [["A", false], ["B", true]], "C has no stamp or date → left out");

const T = [
  { id: "deck", name: "Sell sheet", ws: "brand", o: "dylan", s: "done", done_at: at(11, 4), n: "☑ Draft\n☑ Print", sub_done: { draft: at(11, 2), print: at(11, 4) } },
  { id: "old", name: "Old project", ws: "product", o: "hendra", s: "done", done_at: at(10, 25) },
  { id: "q", name: "Quarter ago", ws: "product", o: "hendra", s: "done", end: at(9, 1) },
  { id: "sign", name: "Email signup", ws: "tech", o: "dylan", s: "in_progress",
    n: "☑ Pick app @dylan\n☑ Write copy @hendra\n□ Build", sub_done: { "pick app": at(11, 5, 9), "write copy": at(11, 3) } },
  { id: "idle", name: "Nothing this week", ws: "events", o: "hendra", n: "☑ Old @hendra", sub_done: { old: at(10, 1) } },
  { id: "merged", name: "Merged", ws: "brand", o: "dylan", s: "done", done_at: at(11, 4), n: "Merged into Email signup" },
];

const wk = buildRecap(T, { period: "week", now: NOW });
assert.equal(new Date(wk.from).getDate(), 30, "week = Oct 30 → today (7 days with today)");
assert.deepEqual(wk.finished.map((f) => f.task.id), ["deck"]);
assert.equal(wk.finished[0].subs.length, 2, "the finished project's tasks ticked this week ride under it");
assert.deepEqual(wk.moved.map((m) => m.task.id), ["sign"], "open project with ticks this week is 'moved forward'; idle isn't");
assert.deepEqual(wk.counts, { projects: 1, tasks: 4, posts: 0 });
assert.deepEqual(wk.prev, { projects: 1, tasks: 0, posts: 0 }, "the week before: Old project");
assert.equal(wk.byWs[0].ws, "brand", "a finished project weighs more than a ticked task");
assert.equal(wk.days, 4, "Nov 2, 3, 4, 5");

const qt = buildRecap(T, { period: "quarter", now: NOW });
assert.deepEqual(qt.finished.map((f) => f.task.id), ["deck", "old", "q"], "newest first; an undated old one counts on its end date");
assert.equal(qt.finished[2].approx, true);
assert.deepEqual(qt.moved.map((m) => m.task.id), ["sign", "idle"]);

const dylan = buildRecap(T, { period: "week", now: NOW, who: "dylan" });
assert.deepEqual(dylan.finished.map((f) => f.task.id), ["deck"]);
assert.deepEqual(dylan.moved[0].subs.map((s) => s.text), ["Pick app"], "Hendra's task on Dylan's project is Hendra's");
const hendra = buildRecap(T, { period: "week", now: NOW, who: "hendra" });
assert.deepEqual(hendra.finished, [], "Dylan's finished project isn't Hendra's");
assert.deepEqual(hendra.moved.map((m) => [m.task.id, m.subs.map((s) => s.text)]), [["sign", ["Write copy"]]], "but his task on it is");
assert.deepEqual(hendra.counts, { projects: 0, tasks: 1, posts: 0 });

assert.equal(rangeLabel(wk.from, NOW), "Oct 30 – Nov 5");
assert.equal(whenLabel(at(11, 5, 9), NOW), "Today");
assert.equal(whenLabel(at(11, 4), NOW), "Yesterday");
assert.equal(whenLabel(at(11, 2), NOW), "Mon, Nov 2");
assert.equal(periodOf("nope").key, "week");
assert.equal(DAY, 86400000);

{
  const WSL = { brand: { label: "Brand & Content" }, tech: { label: "Tech & Store" }, product: { label: "Product & Supply" } };
  const extra = [...T,
    { id: "soon", name: "Retail sell-in deck", ws: "brand", o: "dylan", crit: true, start: at(11, 1), end: at(11, 9), n: "Private notes: never sent" },
    { id: "late", name: "Late thing", ws: "tech", o: "hendra", start: at(10, 1), end: at(11, 1) },
  ];
  const R = buildRecap(extra, { period: "week", now: NOW });
  const d = recapDigest(R, { tasks: extra, ws: WSL, now: NOW });
  assert.equal(d.projects_finished, 1);
  assert.deepEqual(d.period_before, { projects_finished: 1, tasks_ticked: 0 });
  assert.equal(d.finished[0].area, "Brand & Content", "areas go by their names");
  assert.deepEqual(d.finished[0].tasks_ticked, ["Print", "Draft"]);
  assert.deepEqual(d.coming_up.map((x) => [x.name, x.priority]), [["Retail sell-in deck", "high"]]);
  assert.equal(d.overdue_projects, 1, "Late thing: open, its end before today");
  assert.equal(JSON.stringify(d).includes("Private notes"), false, "notes never go to Claude");
  assert.equal(digestKey(d), digestKey(recapDigest(R, { tasks: extra, ws: WSL, now: NOW + 3600000 })), "same day, same key");
  const R2 = buildRecap(extra.map((t) => (t.id === "sign" ? { ...t, n: t.n.replace("□ Build", "☑ Build"), sub_done: { ...t.sub_done, build: NOW } } : t)), { period: "week", now: NOW });
  assert.notEqual(digestKey(d), digestKey(recapDigest(R2, { tasks: extra, ws: WSL, now: NOW })), "a new tick changes the key");
  assert.equal(summaryKey("week", "dylan"), "done_summary_week_dylan");
  assert.deepEqual(SUMMARY_SCHEMA.required, ["headline", "highlights", "drivers", "pace", "pace_line", "watch", "next"]);
  assert.equal(normalizeSummary({ headline: "" }), null);
  const n = normalizeSummary({ headline: " A  week ", highlights: ["a", "", "b", "c", "d", "e"], pace: "wild", drivers: "x" });
  assert.deepEqual([n.headline, n.highlights, n.pace, n.watch], ["A week", ["a", "b", "c", "d"], "same", ""]);
}

console.log("ok — done recap");

{
  const posts = [
    { card: { id: "p1", title: "Episode 3" }, on: "2026-11-04" },
    { card: { id: "p2", title: "Dry truth" }, on: "2026-11-01" },
    { card: { id: "p3", title: "Last week" }, on: "2026-10-28" },
  ];
  const tasks = [
    { id: "os1", name: "Gantt quick add", ws: "tech", o: "dylan", s: "done", done_at: at(11, 4), size: "S" },
    { id: "c1", name: "Pay Kalani", ws: "finance", o: "hendra", s: "done", done_at: at(11, 3), size: "M", kind: "other" },
    { id: "r1", name: "Reels batch", ws: "brand", o: "dylan", n: "☑ Script\n□ Shoot", sub_done: { script: at(11, 2) }, size: "L" },
  ];
  const R = buildRecap(tasks, { period: "week", now: NOW, posts, perPost: 3 });
  assert.deepEqual(R.posts.map((p) => p.card.id), ["p1", "p2"], "posts in the window, newest first");
  assert.equal(R.counts.posts, 2);
  assert.equal(R.prev.posts, 1, "the week before");
  const t = Object.fromEntries(R.time.kinds.map((k) => [k.kind, k.hours]));
  assert.deepEqual(t, { content: 2 * 3 + 8, os: 1, other: 4 }, "posts × 3 h + half of an L; S = 1 h; M = 4 h");
  assert.equal(R.finished.find((f) => f.task.id === "os1").kind, "os");
  assert.equal(R.moved[0].kind, "content");
  const J = buildRecap(tasks, { period: "week", now: NOW, posts, who: "hendra" });
  assert.equal(J.counts.posts, 0, "posts are Dylan's — not in Hendra's view");
  const d = recapDigest(R, { tasks, ws: {}, now: NOW });
  assert.equal(d.posts_published, 2);
  assert.deepEqual(d.estimated_hours_by_kind.map((k) => k.kind), ["Content", "OS improvements", "Everything else"]);
  assert.equal(d.finished.find((f) => f.name === "Gantt quick add").kind, "OS improvements");
  assert.equal(R.days, 4, "post days count as days with progress (Nov 1, 2, 3, 4)");
}
console.log("done recap: content + time ok");
