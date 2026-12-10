import assert from "node:assert/strict";
import { nowOf, passTab, shortWhen, actionAllowed, tabsOf } from "../src/lib/cardNow.js";
import { canSend } from "../src/lib/scriptReview.js";
import { allLinesWritten } from "../src/lib/contentView.js";

const NOW = Date.parse("2026-11-22T20:00:00Z");
const ago = (h) => new Date(NOW - h * 3600000).toISOString();
const STRUCT = [{ beat: "Hook", move: "Say the number" }, { beat: "Turn", move: "The twist" }, { beat: "Ask", move: "One job for the comments" }];
const REFS = [{ url: "https://www.tiktok.com/@a/video/1", main: true, creator: "@a" }];
const base = (x = {}) => ({
  id: "c1", title: "7 days", owner: "dylan", versions: [],
  reference: { url: REFS[0].url, refs: REFS, structure: STRUCT },
  ...x,
  plan: { approval: { state: "yes" }, ...(x.plan || {}) },
});
const lines3 = { 0: "In 7 days our first cans get made.", 1: "Two people. Absolutely not under control.", 2: "Stick around." };
const reviewed = (extra = {}) => ({ at: ago(1), by: "claude", verdict: "Good.", notes: {}, lines: {}, broll: {}, missing: [], reviewed: lines3, reviewed_broll: {}, ...extra });
const run = (card, o = {}) => nowOf(card, { viewer: "dylan", now: NOW, ...o });
const check = (name, card, want, o) => {
  const n = run(card, o);
  for (const [k, v] of Object.entries(want)) {
    const got = k === "action" ? n.action && n.action.label : n[k];
    if (v instanceof RegExp) assert.match(String(got), v, `${name}: ${k} = ${JSON.stringify(got)}`);
    else assert.deepEqual(got, v, `${name}: ${k}`);
  }
  return n;
};
const allowed = (card, n) => {
  assert.ok(actionAllowed(card, n.action, NOW), "the page's guard lets the bar's button through");
  const d = n.action?.do;
  const final = !!card.plan?.script?.final_at;
  if (d === "send") assert.ok(canSend(card, NOW) && allLinesWritten(card) && !final, "send only when the page's Send shows");
  if (d === "approve_script") assert.ok(!final, "approve only before approval");
  if (d === "shot_plan") assert.ok(final && !card.plan?.build?.at, "the shot plan only after approval, before build");
};

let n = check("1 idea", base({ plan: { approval: null }, reference: { structure: [] } }), { row: 1, line: "This idea is waiting for your yes.", action: "Back to Ideas", tab: "write", pill: "With you", tone: "rose" });
assert.equal(n.action.do, "ideas");
check("1 said no", base({ plan: { approval: { state: "no", why: "too salesy" } }, reference: { structure: [] } }), { row: 1, line: "You said no to this idea: too salesy." });
check("1 not for a card with lines", base({ plan: { approval: null, script: { lines: { 0: "x" } } } }), { row: 4 });
n = check("2 no main", base({ reference: { refs: [{ url: "https://x.test/1" }] } }), { row: 2, line: "Pick the video this one copies.", action: "Pick the main reference" });
assert.equal(n.action.jump, "cc-refs");
check("3 mapping", base({ reference: { refs: REFS } }), { row: 3, who: "claude", pill: "With Claude", tone: "violet", line: /mapping the beats/, action: null });
n = check("4 none written", base(), { row: 4, line: "Write your 3 lines.", action: "Write my lines" });
assert.deepEqual([n.action.jump, n.action.beat], ["cc-beats", 0]);
n = check("4 some written", base({ plan: { script: { lines: { 0: "a", 2: "c" } } } }), { row: 4, line: "Write 1 more line." });
assert.equal(n.action.beat, 1, "goes to the first empty beat");
let c = base({ plan: { script: { lines: lines3 } } });
n = check("5 ready", c, { row: 5, line: "Your script is ready for a review.", action: "Send to Claude" }); allowed(c, n);
check("6 reviewing", base({ plan: { script: { lines: lines3, sent_at: ago(0.01) } } }), { row: 6, who: "claude", line: /reviewing your script, about a minute/, action: null });
c = base({ plan: { script: { lines: lines3, sent_at: ago(1) } } });
n = check("6b stuck", c, { row: "6b", line: "The review didn't come back. Send it again.", action: "Send it again" }); allowed(c, n);
c = base({ plan: { script: { lines: lines3, sent_at: ago(1), review_error: { at: ago(0.9), message: "Claude was busy" } } } });
n = check("6b error", c, { row: "6b", line: "The review didn't come back: Claude was busy." }); allowed(c, n);
n = check("7 rework", base({ plan: { script: { lines: lines3, sent_at: ago(2), review: reviewed({ missing: [{ index: 1 }, { index: 2 }] }) } } }), { row: 7, line: "Claude marked 2 beats to rework.", action: "Show me" });
assert.equal(n.action.beat, 1);
c = base({ plan: { script: { lines: lines3, sent_at: ago(2), review: reviewed() } } });
n = check("8 approve", c, { row: 8, line: "Claude's notes are in. Use what you like, then approve.", action: "Approve script" }); allowed(c, n);
c = base({ plan: { script: { lines: { ...lines3, 2: "Stick around, it gets wild." }, sent_at: ago(2), review: reviewed() } } });
n = check("9 stale", c, { row: 9, line: "You changed lines since the review.", action: "Send it again" }); allowed(c, n);
const final = { lines: lines3, sent_at: ago(5), review: reviewed(), final_at: ago(3) };
const job = (kind, status, x = {}) => ({ id: kind + status, card_id: "c1", kind, status, runs: kind === "edit" ? "worker" : "os", created_at: ago(0.5), ...x });
check("10 writing", base({ plan: { script: final } }), { row: 10, who: "claude", line: "With Claude · writing the shot plan.", tab: "plan" }, { jobs: [job("shot_plan", "running")] });
c = base({ plan: { script: final } });
n = check("10b failed", c, { row: "10b", line: "The shot plan didn't come back: timeout.", action: "Try again", tab: "plan" }, { jobs: [job("shot_plan", "failed", { note: "timeout" })] }); allowed(c, n);
c = base({ plan: { script: final }, workspace: { shots: ["Whiteboard first"] } });
n = check("10c a shot list on the card", c, { row: "10c", action: "Start filming" }); allowed(c, n);
assert.equal(n.action.do, "film", "PR 6: Start filming opens the filming view");
assert.equal(n.more, null, "no Pick your takes before there's a shot plan to build from");
c = base({ plan: { script: final } });
n = check("10d ask", c, { row: "10d", action: "Ask Claude for the shot plan", tab: "plan" }); allowed(c, n);
const shots = [{ clip: "A-roll", text: "Face to camera" }];
c = base({ plan: { script: { ...final, broll: { 0: "NONE. All you.", 1: "Pull back on the board" } }, shots } });
n = check("11 film it", c, { row: 11, line: "Film it. 3 lines, 1 cutaway.", action: "Start filming", tab: "film" }); allowed(c, n);
assert.deepEqual(n.more, { label: "Already filmed? Pick your takes", jump: "cc-done-filming" });
check("12 proposal", base({ plan: { script: final, shots, shot_proposal: { shots } } }), { row: 12, line: "Claude has a new version of the shot plan.", action: "Compare", tab: "plan" });
check("12b revising", base({ plan: { script: final, shots } }), { row: "12b", who: "claude", line: /revising the shot plan/ }, { jobs: [job("shot_plan", "queued")] });
const build = { at: ago(2), takes: [], note: "" };
n = check("13 editing", base({ plan: { script: final, shots, build } }), { row: 13, who: "claude", line: "With Claude · editing your video.", tab: "film" },
  { jobs: [job("edit", "running", { result: { session_url: "https://claude.ai/code/session_x" } })] });
assert.deepEqual(n.link, { label: "Watch the session ↗", href: "https://claude.ai/code/session_x" });
check("13 waiting", base({ plan: { script: final, shots, build } }), { row: 13, line: /waiting to start/ }, { jobs: [job("edit", "queued")] });
check("13b failed", base({ plan: { script: final, shots, build } }), { row: "13b", action: "Try again" }, { jobs: [job("edit", "failed", { note: "no takes" })] });
const cut = [{ id: "v1", label: "v1" }];
n = check("14 cut", base({ plan: { script: final, shots, build }, versions: cut }), { row: 14, line: "Your cut is ready.", action: "Watch the cut", tab: "approve" });
assert.equal(n.action.jump, "cc-review");
check("15 changes", base({ plan: { build }, versions: cut, review: { status: "changes", asks: ["a", "b", "c"] } }), { row: 15, who: "claude", line: "With Claude · making your 3 changes." });
check("15b edit failed", base({ plan: { build }, versions: cut, review: { status: "changes", asks: ["a"] } }), { row: "15b", action: "Try again" }, { jobs: [job("edit", "failed")] });
n = check("16 checks", base({ plan: { build }, versions: cut, review: { status: "approved" }, studio_extra: { qa: { items: [{ status: "pass" }, { status: "pass" }, { status: "you" }] } } }),
  { row: 16, line: "2 of 3 checks done. 1 needs your call.", action: "Show me", tab: "approve" });
assert.equal(n.action.jump, "cc-qa");
check("17 scheduling", base({ plan: { build }, versions: cut, review: { status: "approved" } }), { row: 17, who: "claude", line: "With Claude · scheduling it.", tab: "post" });
const later = "2026-11-23T09:30";
check("18 scheduled", base({ plan: { build }, versions: cut, review: { status: "approved" }, schedule: { instagram: { status: "scheduled", when: later, mode: "reminder" } } }),
  { row: 18, who: "going", pill: "Scheduled", tone: "teal", line: "Going out Mon, Nov 23 · 9:30am on Instagram. Your phone will buzz.", action: null });
n = check("19 did it go out", base({ plan: { build }, versions: cut, review: { status: "approved" }, schedule: { instagram: { status: "scheduled", when: "2026-11-20T09:30" } } }),
  { row: 19, line: "Did it go out on Instagram?", action: "Yes, posted", tab: "post" });
assert.deepEqual([n.action.do, n.action.platform, n.alt.label, n.alt.do], ["posted", "instagram", "No, it didn't", "not_posted"]);
check("20 posted", base({ plan: { build }, versions: cut, review: { status: "approved" }, schedule: { instagram: { status: "posted", url: "https://instagram.com/reel/x/", posted_at: ago(30) } } }),
  { row: 20, pill: "Posted", line: /^Posted \w{3}, Nov 21\. Numbers fill in at 24 hours, 72 hours and 7 days\.$/, action: null });
check("21 scoring", base({ plan: { build }, versions: cut, review: { status: "approved" }, schedule: { instagram: { status: "posted", url: "https://instagram.com/reel/x/", posted_at: ago(24 * 8) } } }),
  { row: 21, who: "claude", line: "With Claude · scoring the result." });
check("22 scored", base({ versions: cut, verdict: "Hit: 4x the median on follows. Do the series.", schedule: { instagram: { status: "posted", url: "https://instagram.com/reel/x/" } } }),
  { row: 22, pill: "Scored", line: "Hit: 4x the median on follows.", action: null });
n = check("23 cut", base({ archived: true, cut_reason: "Not true to how it went", review: { status: "declined", at: "2026-11-12T10:00:00Z", note: "Not true to how it went" } }),
  { row: 23, pill: "Cut", line: "Cut on Nov 12: Not true to how it went.", action: "Bring it back", tab: "approve" });
assert.equal(n.action.do, "restore");

const old = (x = {}) => ({ id: "o1", title: "Being your own boss", owner: "dylan", versions: [], reference: { url: REFS[0].url }, plan: {}, ...x });
check("old · cut waiting for her", old({ versions: cut }), { row: 14, line: "Your cut is ready.", action: "Watch the cut", tab: "approve" });
check("old · posted, a slot passed", old({ versions: cut, review: { status: "approved" }, schedule: { tiktok: { status: "scheduled", when: ago(30) } } }), { row: 19, tab: "post", action: "Yes, posted" });
n = check("11o old · plan approved, nothing cut", old({ plan: { approved_at: ago(48), shots } }), { row: "11o", tab: "film", line: "Your plan is approved. Film it from the shot plan.", action: "Open the shot plan" });
assert.equal(n.action.jump, "cc-plan");
assert.deepEqual(tabsOf(old({ versions: cut })), ["write", "film", "approve", "post"]);

const passed = base({ owner: "hendra", plan: { script: final, handoffs: [
  { from: "hendra", to: "dylan", note: "Lines 3-5 rewritten", at: ago(30) },
  { from: "dylan", to: "hendra", note: "Film me tomorrow at 10. Whiteboard needs writing first.", at: ago(2) },
] }, workspace: { shots: ["Whiteboard"] } });
n = run(passed, { viewer: "hendra" });
assert.equal(n.pill, "With you", "Hendra opens it: with you");
assert.equal(n.noteIsLine, true, "the note is the instruction");
assert.equal(n.line, "Film me tomorrow at 10. Whiteboard needs writing first.");
assert.match(n.from, /^From Dylan · \w{3} \d{1,2}:\d{2} [AP]M$/);
assert.equal(n.action.label, "Start filming", "with the step's button under it (PR 6: the filming view)");
assert.deepEqual(n.earlier.map((h) => h.note), ["Lines 3-5 rewritten"], "the rest are Earlier notes");
n = run(passed, { viewer: "dylan" });
assert.deepEqual([n.pill, n.tone, n.action, n.more], ["With Hendra", null, null, null], "Dylan opens Hendra's post: with Hendra, no main button");
assert.match(n.from, /^Since /);
assert.equal(n.line, "Film me tomorrow at 10. Whiteboard needs writing first.", "her own note under it");
const moved = base({ owner: "hendra", plan: { script: final, shots, build, handoffs: [{ from: "dylan", to: "hendra", note: "Write lines 2 and 3", at: ago(5), tab: "write" }] }, versions: cut });
n = run(moved, { viewer: "hendra" });
assert.deepEqual([n.row, n.line, n.noteIsLine, n.note.text], [14, "Your cut is ready.", false, "Write lines 2 and 3"], "an older step's note moves under the sentence");
const ahead = base({ owner: "hendra", plan: { script: { lines: lines3 }, handoffs: [{ from: "dylan", to: "hendra", note: "Film it tomorrow", at: ago(1), tab: "film" }] } });
n = run(ahead, { viewer: "hendra" });
assert.deepEqual([n.tab, n.noteIsLine, n.line, n.action.label, n.action.do], ["write", true, "Film it tomorrow", "Start filming", "film"], "a note from a tab ahead of the step: Start filming once a line is written");
assert.ok(actionAllowed(ahead, n.action, NOW));
n = run(base({ owner: "hendra", plan: { script: {}, handoffs: [{ from: "dylan", to: "hendra", note: "Film it tomorrow", at: ago(1), tab: "film" }] } }), { viewer: "hendra" });
assert.deepEqual([n.action.label, n.action.jump], ["Open the shot list", "cc-before"]);
assert.equal(run(base({ plan: { script: { lines: lines3, sent_at: ago(0.01) } } }), { viewer: "hendra" }).pill, "With Claude");
n = run(base(), { viewer: null });
assert.deepEqual([n.pill, n.action.label], ["With Dylan", "Write my lines"]);
assert.deepEqual([run(base(), { viewer: "hendra" }).line, run(base(), { viewer: "hendra" }).action], ["Dylan has this post.", null]);
assert.notEqual(nowOf({ format_id: "linkedin-text", destinations: [{ platform: "linkedin" }], reference: { structure: STRUCT } }), null);

assert.equal(actionAllowed(base({ plan: { script: { lines: { 0: "a" } } } }), { do: "send" }, NOW), false, "Send needs every line");
assert.equal(actionAllowed(base({ plan: { script: final } }), { do: "send" }, NOW), false, "lines lock once approved");
assert.equal(actionAllowed(base({ plan: { script: final } }), { do: "approve_script" }, NOW), false, "approve once");
assert.equal(actionAllowed(base({ plan: { script: { lines: lines3, sent_at: ago(0.01) } } }), { do: "send" }, NOW), false, "never the same script twice");
assert.equal(actionAllowed(base({ plan: { script: final, shots, build } }), { do: "shot_plan" }, NOW), false, "shots lock once approved to build");
assert.equal(actionAllowed(base(), { do: "something" }, NOW), false);
assert.equal(actionAllowed(base({ plan: { script: { lines: { 0: "a" } } } }), { do: "film" }, NOW), true, "Start filming once one line is written");
assert.equal(actionAllowed(base(), { do: "film" }, NOW), false, "…never with none");
assert.equal(actionAllowed(base(), null, NOW), false);

assert.equal(passTab(base()), "write");
assert.equal(passTab(base({ plan: { script: final } })), "film");
assert.equal(passTab(base({ plan: { script: final }, versions: cut })), "approve");
assert.match(shortWhen("2026-11-21T03:05:00Z"), /^\w{3} \d{1,2}:\d{2} [AP]M$/);

{
  const CREF = [{ url: "https://www.instagram.com/p/abc123/", main: true, creator: "@chiwisfoundersarah", likes: 324, comments: 66 }];
  const car = (x = {}) => base({ format_id: "photo-carousel", destinations: [{ platform: "instagram", collab: true }], reference: { url: CREF[0].url, refs: CREF, structure: STRUCT }, ...x });
  assert.deepEqual(tabsOf(car()), ["reference", "slides", "make", "approve", "post"]);
  assert.deepEqual(tabsOf(base()), ["write", "plan", "film", "approve", "post"], "a reel: Write · Plan the shoot · Film · Approve · Post");
  check("carousel: idea, no yes yet", car({ plan: { approval: null } }), { row: "c1", tab: "reference", action: "Back to Ideas" });
  check("carousel: no main reference", car({ reference: { refs: [{ ...CREF[0], main: false }], structure: STRUCT } }), { row: "c2", tab: "reference", line: /Pick the carousel this one copies/, action: "Pick the main reference" });
  const video = car({ reference: { refs: [{ url: "https://www.tiktok.com/@m/video/9", main: true, views: 815256 }], structure: STRUCT } });
  check("carousel: the main reference is a video", video, { row: "c2", line: "Pick the carousel this one copies. Your main reference is a video." });
  check("…once she writes, the bar moves on to the slides", { ...video, plan: { approval: { state: "yes" }, script: { lines: { 0: "a" } } } }, { row: "c4", tab: "slides", line: "Write 2 more slides.", action: "Write my slides" });
  check("carousel: beats being mapped", car({ reference: { url: CREF[0].url, refs: CREF, structure: [] } }), { row: "c3", who: "claude", tab: "reference" });
  check("carousel: slides to write", car(), { row: "c4", line: "Write your 3 slides.", tab: "slides" });
  let n = check("carousel: all written, not sent", car({ plan: { script: { lines: lines3 } } }), { row: "c5", line: "Your slides are ready for a review.", action: "Send to Claude" });
  allowed(car({ plan: { script: { lines: lines3 } } }), n);
  check("carousel: reviewing", car({ plan: { script: { lines: lines3, sent_at: ago(0.01) } } }), { row: "c6", who: "claude", tab: "slides", line: /reviewing your slides/ });
  check("carousel: slides to rework", car({ plan: { script: { lines: lines3, sent_at: ago(2), review: reviewed({ missing: [{ index: 1, ask: "?" }] }) } } }), { row: "c7", line: "Claude marked 1 slide to rework.", action: "Show me" });
  n = check("carousel: review back", car({ plan: { script: { lines: lines3, sent_at: ago(2), review: reviewed() } } }), { row: "c7b", action: "Approve slides" });
  allowed(car({ plan: { script: { lines: lines3, sent_at: ago(2), review: reviewed() } } }), n);
  const fin = { lines: lines3, final_at: ago(1) };
  check("carousel: slides approved → the photos (never a shot plan)", car({ plan: { script: fin } }), { row: "c8", tab: "make", line: "Add the 2 photos. Then Claude puts your words on them.", action: "Add the next photo" });
  check("carousel: one photo in", car({ plan: { script: { ...fin, photos: { 0: { path: "https://x/1.jpg" } } } } }), { row: "c8", line: "Add 1 more photo. Then Claude puts your words on them.", action: "Add the next photo" });
  check("carousel: every photo in → draw", car({ plan: { script: { ...fin, photos: { 0: { path: "a" }, 1: { path: "b" } } } } }), { row: "c8b", tab: "make", line: "Every photo is in. Draw the slides.", action: "Draw the slides" });
  check("carousel: being built", car({ plan: { script: fin, build: { at: ago(1), takes: [] } } }), { row: "c9", who: "claude", tab: "make", line: "With Claude · putting your words on the photos." });
  const slides = [{ id: "s1", label: "v1 · slide 1" }, { id: "s2", label: "v1 · slide 2" }];
  check("carousel: slides ready", car({ plan: { script: fin }, versions: slides }), { row: "c10", tab: "approve", line: "Your carousel is ready. 2 slides to swipe through.", action: "Swipe through it" });
  check("carousel: changes asked (no edit job, no session link)", car({ plan: { script: fin }, versions: slides, review: { status: "changes", asks: ["a", "b"] } }), { row: "c11", who: "claude", action: null, link: null });
  check("carousel: approved → scheduling", car({ plan: { script: fin }, versions: slides, review: { status: "approved" } }), { row: "c13", tab: "post" });
  check("carousel: scheduled reads like a reel", car({ plan: { script: fin }, versions: slides, review: { status: "approved" }, schedule: { instagram: { status: "scheduled", when: "2026-11-26T09:30", mode: "reminder" } } }), { row: 18, tab: "post" });
  const passed = car({ owner: "hendra", plan: { script: fin, handoffs: [{ from: "dylan", to: "hendra", note: "Take the photos at the warehouse", at: ago(1), tab: "make" }] } });
  check("carousel: passed from Make it, the note is the instruction", passed, { noteIsLine: true, line: "Take the photos at the warehouse", action: "Add the next photo" }, { viewer: "hendra" });
  const ahead = car({ owner: "hendra", plan: { script: { lines: { 0: "a" } }, handoffs: [{ from: "dylan", to: "hendra", note: "Find me the photos", at: ago(1), tab: "make" }] } });
  check("carousel: passed from a tab ahead of the step opens that tab", ahead, { noteIsLine: true, action: "Open the photo list" }, { viewer: "hendra" });
  for (const d of ["film", "shot_plan", "edit"]) assert.equal(actionAllowed(car({ plan: { script: { ...fin, lines: { 0: "a" } }, build: { at: ago(1) } }, versions: slides }), { do: d }, NOW), false, `a carousel never offers ${d}`);
  assert.equal(actionAllowed(car({ plan: { script: { lines: { 0: "a" } } } }), { do: "approve_script" }, NOW), true, "Approve slides is the same write as Approve script");
}

{
  const LREF = { url: "https://www.linkedin.com/posts/anna-dear-diary", creator: "Ana Cole (Okro)", hook: "Dear Diary,", metrics_text: "532 reactions · 209 comments", proven: true };
  const li = (x = {}) => base({ format_id: "linkedin-text", destinations: [{ platform: "linkedin", account: "dylan-tenplus" }], reference: { ...LREF, structure: STRUCT }, ...x });
  const yes = { approval: { state: "yes" } };
  const story = { ...yes, format: { pick: "story", by: "dylan", at: ago(3) } };
  assert.deepEqual(tabsOf(li()), ["idea", "format", "write", "post"]);
  let n = check("li: idea, no yes yet", li({ plan: { approval: null } }), { row: "l1", tab: "idea", line: "This idea is waiting for your yes.", action: "Yes, make it" });
  assert.equal(n.action.do, "idea_yes"); allowed(li({ plan: { approval: null } }), n);
  check("li: said no", li({ plan: { approval: { state: "no", why: "too early" } } }), { row: "l1", line: "You said no to this idea: too early.", action: "Back to Ideas" });
  check("li: parked", li({ plan: { approval: { state: "later" } } }), { row: "l1", line: "You parked this idea under Not now." });
  check("li: yes, no format, Claude hasn't been asked", li({ plan: yes }), { row: "l2", tab: "format", line: "Pick the format for this post.", action: "Pick the format" });
  check("li: Claude is picking", li({ plan: { ...yes, format: { asked_at: ago(0.01) } } }), { row: "l2a", who: "claude", tab: "format", action: null });
  n = check("li: Claude recommends", li({ plan: { ...yes, format: { asked_at: ago(1), review: { at: ago(0.5), recommend: "story", why: "x", refs: LREF.url } } } }),
    { row: "l2", line: "Claude recommends a short story post. Pick one.", action: "Pick the format" });
  assert.equal(n.action.jump, "cc-format");
  check("li: no parts mapped, no main reference", li({ plan: yes, reference: { ...LREF, structure: [] } }), { row: "l2b", tab: "idea", action: "Pick the main reference" });
  n = check("li: format picked, parts to write", li({ plan: story }), { row: "l3", tab: "write", line: "Write your 3 parts.", action: "Write my post" });
  assert.deepEqual([n.action.jump, n.action.beat], ["cc-beats", 0]);
  check("li: a part written skips the format question", li({ plan: { ...yes, script: { lines: { 1: "b" } } } }), { row: "l3", line: "Write 2 more parts." });
  n = check("li: all written, not sent", li({ plan: { ...story, script: { lines: lines3 } } }), { row: "l4", line: "Your post is ready for a review.", action: "Send to Claude" });
  allowed(li({ plan: { ...story, script: { lines: lines3 } } }), n);
  check("li: reviewing", li({ plan: { ...story, script: { lines: lines3, sent_at: ago(0.01) } } }), { row: "l5", who: "claude", line: /reviewing your post/, action: null });
  check("li: parts to rework", li({ plan: { ...story, script: { lines: lines3, sent_at: ago(2), review: reviewed({ missing: [{ index: 2, ask: "?" }] }) } } }), { row: "l6b", line: "Claude marked 1 part to rework.", action: "Show me" });
  const back = li({ plan: { ...story, script: { lines: lines3, sent_at: ago(2), review: reviewed() } } });
  n = check("li: review back", back, { row: "l6", line: "Claude's notes are in. Use what you like, then approve.", action: "Approve post" });
  assert.equal(n.action.do, "approve_post"); allowed(back, n);
  check("li: lines changed since", li({ plan: { ...story, script: { lines: { ...lines3, 0: "new" }, sent_at: ago(2), review: reviewed() } } }), { row: "l4b", action: "Send it again" });
  const fin = { ...story, script: { lines: lines3, final_at: ago(1) } };
  n = check("li: approved, not posted", li({ plan: fin, publish_date: "2026-11-30" }), { row: "l7", tab: "post", line: "Ready. Copy it and post it on LinkedIn.", action: "Copy post" });
  assert.equal(n.action.do, "copy_post"); assert.equal(n.more.jump, "cc-posted"); allowed(li({ plan: fin }), n);
  check("li: its day has come", li({ plan: fin, publish_date: "2026-11-22" }), { row: "l7b", line: "Did you post it on LinkedIn?", action: "I posted it" });
  check("li: posted", li({ plan: fin, schedule: { linkedin: { status: "posted", posted_at: "2026-11-21T17:00:00Z" } } }), { row: "l9", pill: "Posted", tab: "post", line: /^Posted \w{3}, Nov 21\. LinkedIn's numbers aren't pulled into the OS yet\.$/, action: null });
  check("li: cut", li({ archived: true, cut_reason: "No proven reference" }), { row: "l0", pill: "Cut", tab: "idea", action: "Bring it back" });
  const passed = li({ owner: "hendra", plan: { approval: null, handoffs: [{ from: "dylan", to: "hendra", note: "Pick the format with me", at: ago(1), tab: "format" }] } });
  check("li: passed from Format", passed, { noteIsLine: true, line: "Pick the format with me", action: "Open the format" }, { viewer: "hendra" });
  for (const d of ["film", "shot_plan", "edit"]) assert.equal(actionAllowed(li({ plan: { script: { lines: { 0: "a" } } } }), { do: d }, NOW), false, `a LinkedIn post never offers ${d}`);
  assert.equal(actionAllowed(li({ plan: yes }), { do: "idea_yes" }, NOW), false, "yes once");
  assert.equal(actionAllowed(li({ plan: story }), { do: "approve_post" }, NOW), false, "nothing written, nothing to approve");
  assert.equal(actionAllowed(li({ plan: fin }), { do: "approve_post" }, NOW), false, "approve once");
  assert.equal(actionAllowed(base({ plan: { script: { lines: lines3 } } }), { do: "approve_post" }, NOW), false, "a reel has no Approve post");
}
console.log("card now: all ok (23 rows, plus the carousel's, LinkedIn's and the one-liner's)");
