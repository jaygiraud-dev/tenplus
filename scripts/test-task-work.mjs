import assert from "node:assert/strict";
import { subKey, defaults, startStatus, canAct, nextStatus, patchFor, statusLine, chipFor, summary, notificationsFor, notificationFor, priorityOfNote, forSub, forProject, isComment, hasWork, isOpen, postError, excerpt, requestPatch, editPatch, newVersion, versionOf, stillWaiting } from "../src/lib/taskWork.js";

let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok  ", name); };
const item = (o = {}) => ({ id: "w1", task_id: "t1", sub_text: "Get vendor pricing for tape", note: "", files: [{ name: "tape.png", url: "u", path: "p", size: 1, type: "image/png" }], links: [], added_by: "ann", reviewer: "joe", approver: "ann", notify: [], status: "review", ...o });

ok("subKey drops the box, date and owner and ignores case", () => {
  assert.equal(subKey("□ Get Vendor pricing 📅 2026-11-16 @joe"), "get vendor pricing");
  assert.equal(subKey("get vendor   pricing"), "get vendor pricing");
  assert.equal(subKey(null), "");
});

ok("rows find their sub-task or the project", () => {
  const w = [item(), item({ id: "w2", sub_text: null }), item({ id: "w3", task_id: "t2" })];
  assert.deepEqual(forSub(w, "t1", "□ GET vendor pricing for tape 📅 2026-11-20 @joe").map((x) => x.id), ["w1"]);
  assert.deepEqual(forProject(w, "t1").map((x) => x.id), ["w2"]);
});

ok("defaults: whoever posts sends it to the other person to review, approve and know", () => {
  assert.deepEqual(defaults({ owner: "joe", me: "ann" }), { reviewer: "joe", approver: "joe", notify: ["joe"] });
  assert.deepEqual(defaults({ owner: "ann", me: "joe" }), { reviewer: "ann", approver: "ann", notify: ["ann"] });
  assert.deepEqual(defaults({ owner: "joe" }), { reviewer: "ann", approver: "ann", notify: ["ann"] }, "no me → the owner");
});

ok("where it starts: review, else approval, else information only", () => {
  assert.equal(startStatus({ reviewer: "joe", approver: "ann" }), "review");
  assert.equal(startStatus({ reviewer: "joe", approver: "joe" }), "approval", "same person → one step");
  assert.equal(startStatus({ reviewer: "joe", approver: null }), "review");
  assert.equal(startStatus({ reviewer: null, approver: "ann" }), "approval");
  assert.equal(startStatus({}), null, "nobody asked → a plain comment");
  assert.ok(!isOpen({ status: "approved" }) && !isOpen({ status: null }));
});

ok("the full road: review → approval → approved", () => {
  let i = item();
  assert.equal(statusLine(i), "Waiting on Joe's review");
  assert.equal(nextStatus(i, "good", "joe"), "approval");
  i = { ...i, ...patchFor(i, "good", "joe") };
  assert.equal(i.status, "approval"); assert.equal(i.reviewed_by, "joe");
  assert.equal(statusLine(i), "Waiting on Ann's approval");
  i = { ...i, ...patchFor(i, "approve", "ann") };
  assert.equal(i.status, "approved"); assert.equal(statusLine(i), "Approved by Ann");
  assert.equal(chipFor(i).label, "Approved");
});

ok("only the right person can press each button", () => {
  const i = item();
  assert.deepEqual(canAct(i, "joe"), { good: true, approve: false, changes: true, resend: false, request: false, remove: false, edit: false });
  assert.deepEqual(canAct(i, "ann"), { good: false, approve: false, changes: false, resend: false, request: false, remove: true, edit: true });
  assert.equal(nextStatus(i, "good", "ann"), null, "the adder can't review it");
  assert.equal(nextStatus(i, "approve", "joe"), null, "not at approval yet");
  const a = item({ status: "approval" });
  assert.equal(canAct(a, "ann").approve, true); assert.equal(canAct(a, "joe").approve, false);
  assert.equal(canAct(a, "both").good, false);
});

ok("needs changes takes a note, then the adder sends it again", () => {
  let i = item();
  assert.equal(nextStatus(i, "changes", "joe", "  "), null, "a note is required");
  i = { ...i, ...patchFor(i, "changes", "joe", "Logo is too small") };
  assert.equal(i.status, "changes");
  assert.equal(statusLine(i), "Changes asked by Joe: Logo is too small");
  assert.equal(nextStatus(i, "resend", "joe"), null);
  i = { ...i, ...patchFor(i, "resend", "ann") };
  assert.equal(i.status, "review"); assert.equal(i.review_note, null); assert.equal(i.reviewed_by, null);
  const late = item({ status: "approval", reviewed_by: "joe" });
  assert.equal(nextStatus(late, "changes", "ann", "colour"), "changes", "the approver can ask too");
});

ok("no approver: reviewing finishes it; the same person signs off once with Approve", () => {
  assert.equal(nextStatus(item({ approver: null }), "good", "joe"), "approved");
  const same = item({ reviewer: "ann", approver: "ann", added_by: "joe", status: startStatus({ reviewer: "ann", approver: "ann" }) });
  assert.equal(same.status, "approval");
  assert.deepEqual(canAct(same, "ann"), { good: false, approve: true, changes: true, resend: false, request: false, remove: false, edit: false });
  assert.equal(statusLine(same), "Waiting on Ann's approval");
  const p = patchFor(same, "approve", "ann");
  assert.equal(p.status, "approved"); assert.equal(p.approved_by, "ann");
  const back = { ...same, ...patchFor(same, "changes", "ann", "x") };
  assert.equal(nextStatus(back, "resend", "joe"), "approval", "sent again goes straight back to their one step");
  const legacy = item({ reviewer: "ann", approver: "ann", added_by: "joe", status: "review" });
  assert.equal(nextStatus(legacy, "good", "ann"), "approved", "a row still at review finishes in one press");
  const none = item({ reviewer: null, approver: "ann", status: "approval" });
  assert.equal(nextStatus(none, "approve", "ann"), "approved");
});

ok("a post needs a note, a file or a link", () => {
  assert.ok(postError({ note: "  ", files: [], links: [] }));
  assert.ok(postError({}));
  assert.equal(postError({ note: "hi" }), null);
  assert.equal(postError({ files: [{}] }), null);
  assert.equal(postError({ links: [{ url: "https://x.co" }] }), null);
});

ok("a plain comment (status null): no buttons, nothing waiting, no chip", () => {
  const c = item({ files: [], note: "Colours look off", reviewer: null, approver: null, status: null, notify: ["joe"] });
  assert.ok(isComment(c) && !hasWork(c) && !isOpen(c));
  assert.equal(statusLine(c), ""); assert.equal(chipFor(c).label, "");
  assert.deepEqual(canAct(c, "joe"), { good: false, approve: false, changes: false, resend: false, request: false, remove: false, edit: false });
  assert.equal(canAct(c, "ann").remove, true, "its author can remove it");
  assert.equal(summary([c]).chip, null); assert.equal(summary([c]).waiting, false);
  assert.deepEqual([summary([c]).n, summary([c]).comments], [0, 1], "comments are counted apart");
  const f = item({ status: null, reviewer: null, approver: null });
  assert.ok(hasWork(f) && isComment(f), "files without review: counted as work, still waits for nobody");
});

ok("summary shows the most pressing state", () => {
  const s = summary([item({ status: "approved", approved_by: "ann" }), item({ status: "approval" }), item({ status: "changes", reviewed_by: "joe" }), item({ files: [], note: "hi", status: null })]);
  assert.equal(s.chip.label, "Changes asked"); assert.equal(s.n, 3); assert.equal(s.comments, 1); assert.equal(s.waiting, true);
  assert.equal(summary([]).chip, null);
});

ok("a review post tells the reviewer to review and the others FYI, never the person who did it", () => {
  const i = item({ notify: ["joe", "ann"], note: "Here is the tape design v2" });
  const out = notificationsFor(i, "post", "ann", { project: "Tape card", sub: "Design the tape" });
  assert.deepEqual(out.map((x) => x.target_user), ["joe"], "one for Joe (review beats FYI), none for Ann");
  assert.equal(out[0].title, "Ann attached work on Tape card");
  assert.equal(out[0].body, "On Tape card › Design the tape. Needs your review. “Here is the tape design v2”");
  assert.deepEqual(out[0].payload, { task_id: "t1", work_id: "w1", ask: "review" });
  assert.equal(out[0].type, "task_work"); assert.equal(priorityOfNote(out[0]), "today");
  const two = notificationsFor(item({ reviewer: "joe", notify: ["joe"], status: "review" }), "post", "ann", {});
  assert.equal(two.length, 1, "deduped");
});

ok("a plain comment tells the let-know people: title, excerpt, task; This week", () => {
  const long = "x".repeat(300);
  const c = item({ files: [], note: long, status: null, reviewer: null, approver: null, notify: ["joe"] });
  const out = notificationsFor(c, "post", "ann", { project: "Tape card", sub: "Design the tape" });
  assert.equal(out.length, 1); assert.equal(out[0].target_user, "joe");
  assert.equal(out[0].title, "Ann commented on Tape card");
  assert.equal(out[0].body, excerpt(long) + " On Design the tape.");
  assert.ok(excerpt(long).length <= 140 && excerpt(long).endsWith("…"));
  assert.equal(out[0].payload.ask, "fyi"); assert.equal(priorityOfNote(out[0]), "week");
  assert.equal(notificationsFor(c, "post", "joe", {}).length, 0, "never the actor");
  const files = item({ note: "", status: null, reviewer: null, approver: null, notify: ["joe"], links: [{ url: "https://a.co" }] });
  assert.equal(notificationsFor(files, "post", "ann", {})[0].body, "Shared 1 file and 1 link.");
});

ok("each step tells the next person, never the one who acted", () => {
  const ctx = { project: "P", sub: "S" };
  const toAnn = notificationsFor(item({ status: "approval" }), "good", "joe", ctx);
  assert.deepEqual(toAnn.map((x) => x.target_user), ["ann"]); assert.equal(toAnn[0].payload.ask, "approval");
  const done = notificationsFor(item({ status: "approved", approver: null }), "good", "joe", ctx);
  assert.deepEqual(done.map((x) => x.target_user), ["ann"]); assert.equal(done[0].payload.ask, "done");
  const appr = notificationsFor(item({ status: "approved", reviewer: "joe" }), "approve", "ann", ctx);
  assert.deepEqual(appr.map((x) => x.target_user), ["joe"], "Ann added and approved it — only Joe hears");
  const ch = notificationsFor(item({ status: "changes", review_note: "Bigger logo", reviewed_by: "joe" }), "changes", "joe", ctx);
  assert.deepEqual(ch.map((x) => x.target_user), ["ann"]); assert.match(ch[0].body, /Bigger logo/); assert.equal(priorityOfNote(ch[0]), "today");
  const again = notificationsFor(item({ status: "review" }), "resend", "ann", ctx);
  assert.deepEqual(again.map((x) => x.target_user), ["joe"]); assert.match(again[0].title, /sent again/);
  for (const a of ["post", "good", "approve", "changes", "resend"]) for (const who of ["joe", "ann"])
    for (const x of notificationsFor(item({ notify: ["joe", "ann"] }), a, who, ctx)) assert.notEqual(x.target_user, who);
  assert.equal(notificationFor(item(), "post", "ann", ctx, "ann"), null);
  assert.equal(notificationFor(item(), "post", "ann", ctx, "joe").target_user, "joe");
});

ok("a saved post can be sent for review later, by whoever posted it", () => {
  const c = item({ status: null, reviewer: null, approver: null });
  assert.equal(canAct(c, "ann").request, true); assert.equal(canAct(c, "joe").request, false);
  assert.equal(canAct(item(), "ann").request, false, "already in review");
  const p = requestPatch(c, "ann", { reviewer: "joe", approver: "joe" });
  assert.equal(p.status, "approval"); assert.equal(p.reviewer, "joe");
  assert.equal(requestPatch(c, "ann", { reviewer: null, approver: null }), null);
  assert.equal(requestPatch(c, "joe", { reviewer: "ann", approver: "ann" }), null);
  const ns = notificationsFor({ ...c, ...p }, "request", "ann", { project: "Tape" });
  assert.deepEqual(ns.map((x) => x.target_user), ["joe"]); assert.equal(ns[0].payload.ask, "approval");
});

ok("whoever posted it can edit its note, never empty it", () => {
  const c = item({ status: null, note: "first", files: [], links: [] });
  assert.deepEqual(editPatch(c, "ann", "  better  "), { note: "better" });
  assert.equal(editPatch(c, "ann", "first"), null, "unchanged");
  assert.equal(editPatch(c, "joe", "x"), null, "not theirs");
  assert.ok(editPatch(c, "ann", "  ").error, "a note-only post can't go empty");
  assert.deepEqual(editPatch({ ...c, files: [{}] }, "ann", ""), { note: "" });
});

ok("a new version replaces the post that needed changes", () => {
  const old = item({ id: "w1", status: "changes", reviewer: "joe", approver: "joe", review_note: "darker", notify: ["joe"] });
  const nv = newVersion(old, "ann", " v2 ");
  assert.deepEqual(nv.oldPatch, { status: "replaced" });
  assert.equal(nv.base.status, "approval"); assert.equal(nv.base.replaces, "w1"); assert.equal(nv.base.note, "v2");
  assert.equal(nv.base.reviewer, "joe"); assert.equal(newVersion(old, "joe"), null, "only the poster");
  assert.equal(newVersion(item({ status: "review" }), "ann"), null, "only after changes");
  const replaced = { ...old, status: "replaced" }, v2 = { ...nv.base, id: "w2" };
  assert.equal(stillWaiting([replaced]), false, "an older version never waits");
  assert.equal(stillWaiting([replaced, { ...v2, status: "approved" }]), false);
  assert.equal(versionOf(v2, [replaced, v2]), 2); assert.equal(versionOf(replaced, [replaced, v2]), 1);
  const n = notificationsFor(v2, "post", "ann", { project: "Tape" });
  assert.deepEqual(n.map((x) => x.target_user), ["joe"]); assert.equal(n[0].payload.ask, "approval");
});

console.log(`\ntask-work: all ${n} passed`);
