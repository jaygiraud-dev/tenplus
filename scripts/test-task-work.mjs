import assert from "node:assert/strict";
import { subKey, defaults, startStatus, canAct, nextStatus, patchFor, statusLine, chipFor, summary, notificationsFor, notificationFor, priorityOfNote, forSub, forProject, isComment, hasWork, isOpen, postError, excerpt, requestPatch, editPatch, newVersion, versionOf, stillWaiting, todoFor, todoPlan, isTodoLine, todayIso } from "../src/lib/taskWork.js";
import { joinSub, splitSub } from "../src/lib/subtaskDue.js";

let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok  ", name); };
const item = (o = {}) => ({ id: "w1", task_id: "t1", sub_text: "Get vendor pricing for tape", note: "", files: [{ name: "tape.png", url: "u", path: "p", size: 1, type: "image/png" }], links: [], added_by: "dylan", reviewer: "hendra", approver: "dylan", notify: [], status: "review", ...o });

ok("subKey drops the box, date and owner and ignores case", () => {
  assert.equal(subKey("□ Get Vendor pricing 📅 2026-11-16 @hendra"), "get vendor pricing");
  assert.equal(subKey("get vendor   pricing"), "get vendor pricing");
  assert.equal(subKey(null), "");
});

ok("rows find their sub-task or the project", () => {
  const w = [item(), item({ id: "w2", sub_text: null }), item({ id: "w3", task_id: "t2" })];
  assert.deepEqual(forSub(w, "t1", "□ GET vendor pricing for tape 📅 2026-11-20 @hendra").map((x) => x.id), ["w1"]);
  assert.deepEqual(forProject(w, "t1").map((x) => x.id), ["w2"]);
});

ok("defaults: whoever posts sends it to the other person to review, approve and know", () => {
  assert.deepEqual(defaults({ owner: "hendra", me: "dylan" }), { reviewer: "hendra", approver: "hendra", notify: ["hendra"] });
  assert.deepEqual(defaults({ owner: "dylan", me: "hendra" }), { reviewer: "dylan", approver: "dylan", notify: ["dylan"] });
  assert.deepEqual(defaults({ owner: "hendra" }), { reviewer: "dylan", approver: "dylan", notify: ["dylan"] }, "no me → the owner");
});

ok("where it starts: review, else approval, else information only", () => {
  assert.equal(startStatus({ reviewer: "hendra", approver: "dylan" }), "review");
  assert.equal(startStatus({ reviewer: "hendra", approver: "hendra" }), "approval", "same person → one step");
  assert.equal(startStatus({ reviewer: "hendra", approver: null }), "review");
  assert.equal(startStatus({ reviewer: null, approver: "dylan" }), "approval");
  assert.equal(startStatus({}), null, "nobody asked → a plain comment");
  assert.ok(!isOpen({ status: "approved" }) && !isOpen({ status: null }));
});

ok("the full road: review → approval → approved", () => {
  let i = item();
  assert.equal(statusLine(i), "Waiting on Hendra's review");
  assert.equal(nextStatus(i, "good", "hendra"), "approval");
  i = { ...i, ...patchFor(i, "good", "hendra") };
  assert.equal(i.status, "approval"); assert.equal(i.reviewed_by, "hendra");
  assert.equal(statusLine(i), "Waiting on Dylan's approval");
  i = { ...i, ...patchFor(i, "approve", "dylan") };
  assert.equal(i.status, "approved"); assert.equal(statusLine(i), "Approved by Dylan");
  assert.equal(chipFor(i).label, "Approved");
});

ok("only the right person can press each button", () => {
  const i = item();
  assert.deepEqual(canAct(i, "hendra"), { good: true, approve: false, changes: true, resend: false, request: false, remove: false, edit: false });
  assert.deepEqual(canAct(i, "dylan"), { good: false, approve: false, changes: false, resend: false, request: false, remove: true, edit: true });
  assert.equal(nextStatus(i, "good", "dylan"), null, "the adder can't review it");
  assert.equal(nextStatus(i, "approve", "hendra"), null, "not at approval yet");
  const a = item({ status: "approval" });
  assert.equal(canAct(a, "dylan").approve, true); assert.equal(canAct(a, "hendra").approve, false);
  assert.equal(canAct(a, "both").good, false);
});

ok("needs changes takes a note, then the adder sends it again", () => {
  let i = item();
  assert.equal(nextStatus(i, "changes", "hendra", "  "), null, "a note is required");
  i = { ...i, ...patchFor(i, "changes", "hendra", "Logo is too small") };
  assert.equal(i.status, "changes");
  assert.equal(statusLine(i), "Changes asked by Hendra: Logo is too small");
  assert.equal(nextStatus(i, "resend", "hendra"), null);
  i = { ...i, ...patchFor(i, "resend", "dylan") };
  assert.equal(i.status, "review"); assert.equal(i.review_note, null); assert.equal(i.reviewed_by, null);
  const late = item({ status: "approval", reviewed_by: "hendra" });
  assert.equal(nextStatus(late, "changes", "dylan", "colour"), "changes", "the approver can ask too");
});

ok("no approver: reviewing finishes it; the same person signs off once with Approve", () => {
  assert.equal(nextStatus(item({ approver: null }), "good", "hendra"), "approved");
  const same = item({ reviewer: "dylan", approver: "dylan", added_by: "hendra", status: startStatus({ reviewer: "dylan", approver: "dylan" }) });
  assert.equal(same.status, "approval");
  assert.deepEqual(canAct(same, "dylan"), { good: false, approve: true, changes: true, resend: false, request: false, remove: false, edit: false });
  assert.equal(statusLine(same), "Waiting on Dylan's approval");
  const p = patchFor(same, "approve", "dylan");
  assert.equal(p.status, "approved"); assert.equal(p.approved_by, "dylan");
  const back = { ...same, ...patchFor(same, "changes", "dylan", "x") };
  assert.equal(nextStatus(back, "resend", "hendra"), "approval", "sent again goes straight back to their one step");
  const legacy = item({ reviewer: "dylan", approver: "dylan", added_by: "hendra", status: "review" });
  assert.equal(nextStatus(legacy, "good", "dylan"), "approved", "a row still at review finishes in one press");
  const none = item({ reviewer: null, approver: "dylan", status: "approval" });
  assert.equal(nextStatus(none, "approve", "dylan"), "approved");
});

ok("a post needs a note, a file or a link", () => {
  assert.ok(postError({ note: "  ", files: [], links: [] }));
  assert.ok(postError({}));
  assert.equal(postError({ note: "hi" }), null);
  assert.equal(postError({ files: [{}] }), null);
  assert.equal(postError({ links: [{ url: "https://x.co" }] }), null);
});

ok("a plain comment (status null): no buttons, nothing waiting, no chip", () => {
  const c = item({ files: [], note: "Colours look off", reviewer: null, approver: null, status: null, notify: ["hendra"] });
  assert.ok(isComment(c) && !hasWork(c) && !isOpen(c));
  assert.equal(statusLine(c), ""); assert.equal(chipFor(c).label, "");
  assert.deepEqual(canAct(c, "hendra"), { good: false, approve: false, changes: false, resend: false, request: false, remove: false, edit: false });
  assert.equal(canAct(c, "dylan").remove, true, "its author can remove it");
  assert.equal(summary([c]).chip, null); assert.equal(summary([c]).waiting, false);
  assert.deepEqual([summary([c]).n, summary([c]).comments], [0, 1], "comments are counted apart");
  const f = item({ status: null, reviewer: null, approver: null });
  assert.ok(hasWork(f) && isComment(f), "files without review: counted as work, still waits for nobody");
});

ok("summary shows the most pressing state", () => {
  const s = summary([item({ status: "approved", approved_by: "dylan" }), item({ status: "approval" }), item({ status: "changes", reviewed_by: "hendra" }), item({ files: [], note: "hi", status: null })]);
  assert.equal(s.chip.label, "Changes asked"); assert.equal(s.n, 3); assert.equal(s.comments, 1); assert.equal(s.waiting, true);
  assert.equal(summary([]).chip, null);
});

ok("a review post tells the reviewer to review and the others FYI, never the person who did it", () => {
  const i = item({ notify: ["hendra", "dylan"], note: "Here is the tape design v2" });
  const out = notificationsFor(i, "post", "dylan", { project: "Tape card", sub: "Design the tape" });
  assert.deepEqual(out.map((x) => x.target_user), ["hendra"], "one for Hendra (review beats FYI), none for Dylan");
  assert.equal(out[0].title, "Dylan attached work on Tape card");
  assert.equal(out[0].body, "On Tape card › Design the tape. Needs your review. “Here is the tape design v2”");
  assert.deepEqual(out[0].payload, { task_id: "t1", work_id: "w1", ask: "review" });
  assert.equal(out[0].type, "task_work"); assert.equal(priorityOfNote(out[0]), "today");
  const two = notificationsFor(item({ reviewer: "hendra", notify: ["hendra"], status: "review" }), "post", "dylan", {});
  assert.equal(two.length, 1, "deduped");
});

ok("a plain comment tells the let-know people: title, excerpt, task; This week", () => {
  const long = "x".repeat(300);
  const c = item({ files: [], note: long, status: null, reviewer: null, approver: null, notify: ["hendra"] });
  const out = notificationsFor(c, "post", "dylan", { project: "Tape card", sub: "Design the tape" });
  assert.equal(out.length, 1); assert.equal(out[0].target_user, "hendra");
  assert.equal(out[0].title, "Dylan commented on Tape card");
  assert.equal(out[0].body, excerpt(long) + " On Design the tape.");
  assert.ok(excerpt(long).length <= 140 && excerpt(long).endsWith("…"));
  assert.equal(out[0].payload.ask, "fyi"); assert.equal(priorityOfNote(out[0]), "week");
  assert.equal(notificationsFor(c, "post", "hendra", {}).length, 0, "never the actor");
  const files = item({ note: "", status: null, reviewer: null, approver: null, notify: ["hendra"], links: [{ url: "https://a.co" }] });
  assert.equal(notificationsFor(files, "post", "dylan", {})[0].body, "Shared 1 file and 1 link.");
});

ok("each step tells the next person, never the one who acted", () => {
  const ctx = { project: "P", sub: "S" };
  const toDylan = notificationsFor(item({ status: "approval" }), "good", "hendra", ctx);
  assert.deepEqual(toDylan.map((x) => x.target_user), ["dylan"]); assert.equal(toDylan[0].payload.ask, "approval");
  const done = notificationsFor(item({ status: "approved", approver: null }), "good", "hendra", ctx);
  assert.deepEqual(done.map((x) => x.target_user), ["dylan"]); assert.equal(done[0].payload.ask, "done");
  const appr = notificationsFor(item({ status: "approved", reviewer: "hendra" }), "approve", "dylan", ctx);
  assert.deepEqual(appr.map((x) => x.target_user), ["hendra"], "Dylan added and approved it — only Hendra hears");
  const ch = notificationsFor(item({ status: "changes", review_note: "Bigger logo", reviewed_by: "hendra" }), "changes", "hendra", ctx);
  assert.deepEqual(ch.map((x) => x.target_user), ["dylan"]); assert.match(ch[0].body, /Bigger logo/); assert.equal(priorityOfNote(ch[0]), "today");
  const again = notificationsFor(item({ status: "review" }), "resend", "dylan", ctx);
  assert.deepEqual(again.map((x) => x.target_user), ["hendra"]); assert.match(again[0].title, /sent again/);
  for (const a of ["post", "good", "approve", "changes", "resend"]) for (const who of ["hendra", "dylan"])
    for (const x of notificationsFor(item({ notify: ["hendra", "dylan"] }), a, who, ctx)) assert.notEqual(x.target_user, who);
  assert.equal(notificationFor(item(), "post", "dylan", ctx, "dylan"), null);
  assert.equal(notificationFor(item(), "post", "dylan", ctx, "hendra").target_user, "hendra");
});

ok("a saved post can be sent for review later, by whoever posted it", () => {
  const c = item({ status: null, reviewer: null, approver: null });
  assert.equal(canAct(c, "dylan").request, true); assert.equal(canAct(c, "hendra").request, false);
  assert.equal(canAct(item(), "dylan").request, false, "already in review");
  const p = requestPatch(c, "dylan", { reviewer: "hendra", approver: "hendra" });
  assert.equal(p.status, "approval"); assert.equal(p.reviewer, "hendra");
  assert.equal(requestPatch(c, "dylan", { reviewer: null, approver: null }), null);
  assert.equal(requestPatch(c, "hendra", { reviewer: "dylan", approver: "dylan" }), null);
  const ns = notificationsFor({ ...c, ...p }, "request", "dylan", { project: "Tape" });
  assert.deepEqual(ns.map((x) => x.target_user), ["hendra"]); assert.equal(ns[0].payload.ask, "approval");
});

ok("whoever posted it can edit its note, never empty it", () => {
  const c = item({ status: null, note: "first", files: [], links: [] });
  assert.deepEqual(editPatch(c, "dylan", "  better  "), { note: "better" });
  assert.equal(editPatch(c, "dylan", "first"), null, "unchanged");
  assert.equal(editPatch(c, "hendra", "x"), null, "not theirs");
  assert.ok(editPatch(c, "dylan", "  ").error, "a note-only post can't go empty");
  assert.deepEqual(editPatch({ ...c, files: [{}] }, "dylan", ""), { note: "" });
});

ok("a new version replaces the post that needed changes", () => {
  const old = item({ id: "w1", status: "changes", reviewer: "hendra", approver: "hendra", review_note: "darker", notify: ["hendra"] });
  const nv = newVersion(old, "dylan", " v2 ");
  assert.deepEqual(nv.oldPatch, { status: "replaced" });
  assert.equal(nv.base.status, "approval"); assert.equal(nv.base.replaces, "w1"); assert.equal(nv.base.note, "v2");
  assert.equal(nv.base.reviewer, "hendra"); assert.equal(newVersion(old, "hendra"), null, "only the poster");
  assert.equal(newVersion(item({ status: "review" }), "dylan"), null, "only after changes");
  const replaced = { ...old, status: "replaced" }, v2 = { ...nv.base, id: "w2" };
  assert.equal(stillWaiting([replaced]), false, "an older version never waits");
  assert.equal(stillWaiting([replaced, { ...v2, status: "approved" }]), false);
  assert.equal(versionOf(v2, [replaced, v2]), 2); assert.equal(versionOf(replaced, [replaced, v2]), 1);
  const n = notificationsFor(v2, "post", "dylan", { project: "Tape" });
  assert.deepEqual(n.map((x) => x.target_user), ["hendra"]); assert.equal(n[0].payload.ask, "approval");
});

const D = "2026-12-07";
const post = (o = {}) => item({ sub_text: null, note: "New logo files", files: [], status: "review", reviewer: "hendra", approver: "hendra", ...o });

ok("a post sent for review is a task for the reviewer; a plain comment is none", () => {
  assert.deepEqual(todoFor(post()), { kind: "review", owner: "hendra", text: "Review Dylan's “New logo files”" });
  assert.equal(todoFor(post({ status: null })), null);
  assert.equal(todoFor(post({ status: "approved" })), null);
  assert.equal(todoFor(post({ status: "replaced" })), null);
  assert.equal(todoFor(post({ status: "approval", approver: "dylan", added_by: "hendra" })).text, "Approve Hendra's “New logo files”");
  assert.equal(todoFor(post({ note: "", files: [{ name: "a" }, { name: "b" }] })).text, "Review Dylan's 2 files");
  assert.equal(todoFor(post({ sub_text: "Order tape" })).text, "Review Dylan's “New logo files” · on Order tape");
  assert.equal(todoFor(post({ reviewer: null, status: "review" })), null, "nobody to own it");
});

ok("the task line keeps no date, owner or box marks from the note", () => {
  const t = todoFor(post({ note: "□ see 📅 2026-12-01 @hendra ❗" }));
  const line = joinSub({ text: t.text, due: D, owner: t.owner });
  const back = splitSub(line);
  assert.equal(back.owner, "hendra"); assert.equal(back.due, D); assert.equal(back.hard, false);
  assert.ok(!/@hendra|📅 2026-12-01/.test(back.text));
});

ok("sent for review → the reviewer gets a task dated today", () => {
  const subs = [{ text: "Order tape", done: false, due: null, owner: "dylan" }];
  const out = todoPlan(subs, null, post(), { today: D });
  assert.equal(out.length, 2);
  assert.deepEqual(out[1], { text: "Review Dylan's “New logo files”", done: false, due: D, owner: "hendra" });
  assert.equal(todoPlan(out, null, post(), { today: D }).length, 2, "never twice");
  assert.equal(todoPlan(subs, null, post({ status: null }), { today: D }), subs, "a comment adds nothing");
});

ok("approved ticks it; Looks good hands a new one to the approver", () => {
  const a = post({ added_by: "dylan", reviewer: "hendra", approver: "dylan" });
  let s = todoPlan([], null, a, { today: D });
  s = todoPlan(s, a, { ...a, status: "approval" }, { today: D });
  assert.equal(s.length, 2);
  assert.equal(s[0].owner, "hendra"); assert.equal(s[0].done, true);
  assert.equal(s[1].owner, "dylan"); assert.equal(s[1].done, false); assert.ok(s[1].text.startsWith("Approve Dylan's"));
  s = todoPlan(s, { ...a, status: "approval" }, { ...a, status: "approved" }, { today: D });
  assert.ok(s.every((x) => x.done), "approved → ticked");
});

ok("needs changes ticks the review and gives the poster a task; the new version ticks that", () => {
  const p = post();
  let s = todoPlan([], null, p, { today: D });
  const ch = { ...p, status: "changes", review_note: "Bigger logo please" };
  s = todoPlan(s, p, ch, { today: D });
  assert.equal(s[0].done, true);
  assert.deepEqual(s[1], { text: "Make changes: Bigger logo please", done: false, due: D, owner: "dylan" });
  s = todoPlan(s, ch, { ...ch, status: "replaced" }, { today: D });
  assert.equal(s[1].done, true);
  s = todoPlan(s, null, { ...p, id: "w2", note: "Logo bigger now", replaces: p.id }, { today: D });
  assert.equal(s[2].owner, "hendra"); assert.equal(s[2].done, false);
});

ok("an edited note rewords the open task; removing the post takes it away; a ticked one stays", () => {
  const p = post();
  let s = todoPlan([], null, p, { today: "2026-12-05" });
  s = todoPlan(s, p, { ...p, note: "New logo files v2" }, { today: D });
  assert.deepEqual(s, [{ text: "Review Dylan's “New logo files v2”", done: false, due: "2026-12-05", owner: "hendra" }]);
  assert.deepEqual(todoPlan(s, { ...p, note: "New logo files v2" }, null, { remove: true }), []);
  const ticked = [{ ...s[0], done: true }];
  assert.deepEqual(todoPlan(ticked, { ...p, note: "New logo files v2" }, null, { remove: true }), ticked, "done by hand stays");
});

ok("a task ticked by hand is left alone, and the next step still arrives", () => {
  const a = post({ added_by: "dylan", reviewer: "hendra", approver: "dylan" });
  let s = todoPlan([], null, a, { today: D }).map((x) => ({ ...x, done: true }));
  s = todoPlan(s, a, { ...a, status: "approval" }, { today: D });
  assert.equal(s.length, 2); assert.equal(s[1].done, false);
});

ok("review task lines are recognised (kept out of About)", () => {
  assert.ok(isTodoLine("□ Review Dylan's “x” 📅 2026-12-07 @hendra"));
  assert.ok(isTodoLine("Make changes: bigger"));
  assert.ok(!isTodoLine("Review the contract"));
  assert.equal(todayIso(new Date(2026, 11, 7, 23, 30)), "2026-12-07");
});

console.log(`\ntask-work: all ${n} passed`);
