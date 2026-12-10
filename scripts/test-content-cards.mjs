import { accountsOf, cadenceFor } from "../src/lib/contentCards.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import { btsOf, btsAnswered, btsPatch, BTS_REMINDER } from "../src/lib/btsPhotos.js";
import { beforeYouFilm as btsBefore } from "../src/lib/contentView.js";
import { stageOf, statusOf, STATUS_FOR_STAGE, whoseMove, destinationsFrom, reviewStatus, studioToCard, studioRule, studioFootage, planImport } from "../src/lib/contentCards.js";

import { coverTitleFor, coverDefinition, FILM_CALLOUTS, coverShotOf, coverShotPatch, hasCoverShot, titleLengthOk, titleAimed, COVER_FRAMING, COVER_LIGHT, COVER_SHOT, COVER_DEFAULTS } from "../src/lib/coverShot.js";
import { atSeconds, atLink, shootItem, scriptBeats, scriptText, scriptProgress, blankParts, briefRefs, refsPatch, insertBeat, editBeat, removeBeat, moveBeat, liveRefs, mainRef, refLabel, refFeedback, briefStep, stepChips, isV2, refNumbers, scriptWords, scriptSeconds, FILMING_RULES, PHONE_CHECK, embedUrl, shownDate, shownDateInfo, beatsSource, staleBeatsText, sameRefUrl } from "../src/lib/contentView.js";

const NOW = "2026-11-05T12:00:00Z";
const ago = (d) => new Date(Date.parse(NOW) - d * 86400000).toISOString();
const V = [{ label: "v1" }];

assert.equal(stageOf({}), "Idea");
assert.equal(stageOf({ reference: { url: "https://x" } }), "Scripting");
assert.equal(stageOf({ reference: { creator: "no url" } }), "Idea");
assert.equal(stageOf({ plan: { shots: [] } }), "Idea");
assert.equal(stageOf({ plan: { shots: [{ clip: "a" }] }, reference: { url: "u" } }), "Shot Plan");
assert.equal(stageOf({ plan: { shots: [{}] } }, V), "Build");
assert.equal(stageOf({ schedule: { instagram: { status: "scheduled" } } }, V), "Scheduled");
assert.equal(stageOf({ schedule: { instagram: { status: "scheduled" }, tiktok: { status: "posted" } } }, V), "Posted");
assert.equal(stageOf({ schedule: { tiktok: { url: "https://tt/1" } } }), "Posted");
assert.equal(stageOf({ schedule: { tiktok: { status: "none" } } }), "Idea");
assert.equal(stageOf({ schedule: { tiktok: { url: "u" } }, verdict: { result: {} } }, V), "Scored");
assert.equal(stageOf({ verdict: null }), "Idea");
assert.equal(stageOf({ verdict: "Likely hit", plan: { shots: [{}] } }), "Shot Plan");
assert.equal(stageOf({ verdict: "Likely hit", reference: { url: "u" } }), "Scripting");
assert.equal(stageOf({ verdict: "Worked", schedule: { tiktok: { url: "u" } } }), "Scored");
assert.equal(stageOf({ verdict: { result: { views: 5 } } }), "Scored");

assert.deepEqual(STATUS_FOR_STAGE, { Idea: "not_started", Scripting: "briefed", "Shot Plan": "briefed", Build: "editing", Scheduled: "scheduled", Posted: "published", Scored: "published" });
assert.equal(statusOf({}), "not_started");
assert.equal(statusOf({ reference: { url: "u" } }), "briefed");
assert.equal(statusOf({ plan: { shots: [1] } }), "briefed");
assert.equal(statusOf({ plan: { shots: [1], approved_at: "x" } }), "filming");
assert.equal(statusOf({}, V), "review");
assert.equal(statusOf({ review: { status: "review" } }, V), "review");
assert.equal(statusOf({ review: { status: "approved" } }, V), "editing");
assert.equal(statusOf({ review: { status: "changes" } }, V), "editing");
assert.equal(statusOf({ schedule: { instagram: { status: "scheduled" } } }, V), "scheduled");
assert.equal(statusOf({ schedule: { instagram: { status: "posted" } } }, V), "published");

let m = whoseMove({ plan: { shots: [{}] }, updated_at: ago(0) }, [], NOW);
assert.deepEqual([m.who, m.move, m.stuck], ["you", "Film it, then Approve & build", false]);
m = whoseMove({ plan: { shots: [{}], approved_at: "x" }, review: { status: "review" } }, V, NOW);
assert.deepEqual([m.who, m.move], ["you", "Watch the cut"]);
assert.equal(whoseMove({}, V, NOW).move, "Watch the cut");
m = whoseMove({ plan: { shots: [{}], approved_at: "x", needs_from_dylan: ["voice-over"] }, review: { status: "approved" } }, V, NOW);
assert.deepEqual([m.who, m.move], ["you", "Film this"]);
assert.notEqual(whoseMove({ plan: { shots: [{}], approved_at: "x", needs_from_dylan: ["vo"], needs_done: true } }, [], NOW).move, "Film this");
assert.equal(whoseMove({ plan: { shots: [{}] }, review: { status: "approved" } }, V, NOW).move, "Film it, then Approve & build");

const soon = "2026-11-10", far = "2026-12-20";
assert.equal(whoseMove({ publish_date: soon }, [], NOW).who, "claude");
assert.equal(whoseMove({ publish_date: far }, [], NOW).who, "idea");
assert.equal(whoseMove({}, [], NOW).who, "idea");
assert.equal(whoseMove({ shelf: "timely", window_end: "2026-11-15" }, [], NOW).who, "claude");
assert.equal(whoseMove({ shelf: "timely", window_end: "2026-12-31" }, [], NOW).who, "idea");
m = whoseMove({ shelf: "timely", window_end: "2026-11-02", publish_date: "2026-11-01" }, [], NOW);
assert.deepEqual([m.who, m.reason], ["idea", "window passed"]);
m = whoseMove({ plan: { shots: [{}], approved_at: "x" } }, [], NOW);
assert.deepEqual([m.who, m.move], ["claude", "Build the cut"]);
for (const s of ["changes", "declined"]) assert.equal(whoseMove({ review: { status: s } }, V, NOW).who, "claude");
assert.equal(whoseMove({ review: { status: "declined" }, archived: true }, V, NOW).who, "done");
m = whoseMove({ review: { status: "approved" } }, V, NOW);
assert.deepEqual([m.who, m.move], ["claude", "Schedule it"]);
const posted = (d) => ({ schedule: { instagram: { status: "posted", when: ago(d) } } });
assert.equal(whoseMove(posted(8), V, NOW).who, "claude");
assert.equal(whoseMove(posted(3), V, NOW).who, "going");
assert.equal(whoseMove({ ...posted(8), verdict: { result: { v: 1 } } }, V, NOW).who, "done");
assert.equal(whoseMove({ schedule: { instagram: { status: "scheduled" } }, review: { status: "approved" } }, V, NOW).who, "going");

assert.equal(whoseMove({ publish_date: soon, updated_at: ago(3) }, [], NOW).stuck, true);
assert.equal(whoseMove({ publish_date: soon, updated_at: ago(1) }, [], NOW).stuck, false);
assert.equal(whoseMove({ plan: { shots: [{}] }, updated_at: ago(9) }, [], NOW).stuck, false);

m = whoseMove({ archived: true, publish_date: soon }, [], NOW);
assert.equal(m.who, "done");

const both = ["@dylan", "@wearetenplus"];
assert.deepEqual(destinationsFrom(["Instagram (collab post)"], both), [{ platform: "instagram", account: "dylan", collab: true }]);
assert.deepEqual(destinationsFrom(["Instagram"], both), [{ platform: "instagram", account: "dylan", collab: true }]);
assert.deepEqual(destinationsFrom(["Instagram"], ["@dylan"]), [{ platform: "instagram", account: "dylan", collab: false }]);
assert.deepEqual(destinationsFrom(["Instagram"], ["@wearetenplus"]), [{ platform: "instagram", account: "wearetenplus", collab: false }]);
assert.deepEqual(destinationsFrom(["TikTok", "TikTok (@wearetenplus)"], ["@dylan"]), [{ platform: "tiktok", account: "wearetenplus" }]);
assert.deepEqual(destinationsFrom(["LinkedIn", "YouTube"], []), [{ platform: "linkedin", account: null }, { platform: "youtube", account: "wearetenplus" }]);
assert.deepEqual(destinationsFrom(undefined, undefined), []);

assert.deepEqual(["rejected", "pending", "review", "approved", "changes", "declined", "weird", null].map(reviewStatus),
  ["declined", "review", "review", "approved", "changes", "declined", null, null]);

const post = { id: "x1", title: "T", date: "2026-11-09", stage: "Idea", platforms: ["Instagram (collab post)", "TikTok"], accounts: ["@dylan", "@wearetenplus"], format_id: "dry-comedy", shelf: "timely", window_end: "2026-11-12",
  review: { status: "rejected", at: "z" }, schedule: { ig: { status: "scheduled", when: "w", note: "n", mode: "reminder" }, youtube: { status: "scheduled" } }, versions: [{ label: "v1", url: "/_blob/a", poster: "/_blob/p", built_at: "2026-11-01" }],
  result: null, caption: "c", hashtags: "#h", pinned: "p", archived: false, week: "2026-11-09", brief: { what: "W", how: ["a", "b"], shots: [], focus: [{ lesson: "L2", text: "t" }] }, plan: null, hypothesis: null, reference: null, audio: { ig: [] }, cover: null };
const r = studioToCard(post);
assert.equal(r.card.studio_id, "x1"); assert.equal(r.card.publish_date, "2026-11-09"); assert.deepEqual(r.card.accounts, ["dylan", "wearetenplus"]);
assert.deepEqual(r.card.destinations.map((d) => d.platform), ["instagram", "tiktok", "youtube"]);
assert.equal(r.card.review.status, "declined"); assert.deepEqual(Object.keys(r.card.schedule), ["instagram", "youtube"]);
assert.deepEqual(r.card.schedule.instagram, { status: "scheduled", when: "w", note: "n", mode: "reminder" });
assert.equal(r.card.verdict, null); assert.equal(r.card.plan, null); assert.equal("week" in r.card, false); assert.equal(r.card.owner, "dylan");
assert.equal(r.card.status, "scheduled"); assert.equal(r.versions.length, 1); assert.equal(r.versions[0].url, "/_blob/a");
assert.match(r.card.brief, /\*\*What\*\*\nW/); assert.match(r.card.brief, /- a\n- b/); assert.match(r.card.brief, /L2: t/); assert.doesNotMatch(r.card.brief, /Shots/);
assert.deepEqual(studioToCard({ ...post, result: { views: 5 } }).card.verdict, { result: { views: 5 } });
assert.equal(stageOf(studioToCard({ ...post, result: { views: 5 } }).card, r.versions), "Scored");
assert.equal(studioToCard({ id: "y", title: "bare" }).card.destinations.length, 0);

const rule = studioRule({ rule: "R", kind: "craft", quote: "q", evidence: ["a"], note: "n", from: "", active: true }, "r-1");
assert.deepEqual(rule, { studio_id: "r-1", rule: "R", kind: "craft", quote: "q", evidence: ["a"], note: "n", source: "", active: true });
const clip = studioFootage({ file: "f.MOV", path: "Inbox/f.MOV", shot_day: "2026-10-30", duration_s: 8, orientation: "vertical", tags: ["a"], status: "active", used: [], mood: "calm" }, "img-1");
assert.deepEqual([clip.clip_id, clip.file, clip.usable, clip.used, clip.source, clip.detail.mood, clip.tags], ["img-1", "f.MOV", true, false, "studio", "calm", ["a"]]);
assert.equal("file" in clip.detail, false);
assert.equal(studioFootage({ status: "reject" }, "z").usable, false);
assert.equal(studioFootage({ used: ["post-a"] }, "z").used, true);

const studio = { collections: { posts: { x1: post, x2: { id: "x2", title: "Two", stage: "Built", versions: [] } }, rules: { "r-1": { rule: "R" } }, footage: { c1: { file: "a" }, c2: { file: "b" } } } };
const plan = planImport({ studio, existing: { cards: [{ studio_id: "x1" }], rules: [], footage: [{ clip_id: "c2" }] } });
assert.deepEqual([plan.cards.insert.length, plan.cards.update.length, plan.rules.insert.length, plan.footage.insert.length, plan.footage.update.length], [1, 1, 1, 1, 1]);
assert.deepEqual(plan.cards.update[0].card.studio_id, "x1");
assert.deepEqual(plan.stageDiffs.map((d) => [d.studio_id, d.studio, d.computed]), [["x1", "Idea", "Scheduled"], ["x2", "Built", "Idea"]]);

const BACKUP = "/mnt/user-data/uploads/TenPlus/Content/content-engine/studio-db-backup-2026-11-05.json";
if (fs.existsSync(BACKUP)) {
  const studioReal = JSON.parse(fs.readFileSync(BACKUP, "utf8"));
  const real = planImport({ studio: studioReal, existing: {} });
  const all = real.cards.insert;
  assert.equal(all.length, 51);
  assert.equal(all.filter((x) => x.card.destinations.some((d) => d.platform === "linkedin")).length, 8);
  assert.equal(real.references.insert.length, 2);
  assert.ok(real.references.insert.every((r) => r.url && r.creator && r.why_it_works));
  const ditl = all.find((x) => x.card.studio_id === "ss-ditl-backup");
  assert.ok(ditl && ditl.card.studio_extra && ditl.card.studio_extra.candidates, "ss-ditl-backup keeps its candidates");
  assert.equal(all.filter((x) => x.card.schedule.youtube).length, 5);
  const ok = new Set([undefined, "review", "approved", "changes", "declined"]);
  for (const x of all) assert.ok(ok.has(x.card.review?.status), `${x.card.studio_id}: review status ${x.card.review?.status}`);
  assert.equal(real.footage.insert.length, 123); assert.equal(real.rules.insert.length, 2);
  console.log(`real backup: ${all.length} posts, ${real.rules.insert.length} rules, ${real.footage.insert.length} clips; ${real.stageDiffs.length} stage differences:`);
  for (const d of real.stageDiffs) console.log(`  ${d.studio_id}: Studio "${d.studio}" → computed "${d.computed}"  (${d.title})`);
} else console.log("(Studio backup not found; skipped the real-data checks)");

console.log("content-cards: all ok");

{
  const collab = { destinations: [{ platform: "instagram", account: "dylan", collab: true }, { platform: "tiktok", account: "wearetenplus" }] };
  const tt = { destinations: [{ platform: "tiktok", account: "wearetenplus" }] };
  assert.deepEqual(accountsOf(collab).sort(), ["dylan", "wearetenplus"]);
  const c = cadenceFor([{ card: collab, on: "2026-11-02" }, { card: collab, on: "2026-11-03" }, { card: tt, on: "2026-11-04" }, { card: tt, on: "2026-11-09" }], "2026-11-02", { aim_per_week: 7, min_per_week: 3 });
  assert.deepEqual(c.map((x) => [x.account, x.posted, x.met]), [["dylan", 2, false], ["wearetenplus", 3, true]]);
  console.log("cadence: ok");
}

{
  const { moveOf, contentSummary, weekStartOf, destinationsText, flagsOf, withoutFlag, needsYouText, postsNeedYouTitle, goingOutSoon } = await import("../src/lib/contentCards.js");
  const now = new Date("2026-11-05T18:00:00Z");
  const shots = [{ clip: "a", text: "t" }];
  assert.equal(moveOf({ id: "p", plan: { shots }, updated_at: "2026-11-05T10:00:00Z" }, now).who, "you");
  assert.equal(moveOf({ id: "p", plan: { shots }, review: { status: "changes" }, updated_at: "2026-11-05T10:00:00Z" }, now).who, "claude");
  const cut = { id: "c", versions: [{ label: "v1" }], updated_at: "2026-11-05T10:00:00Z" };
  assert.equal(moveOf(cut, now).move, "Watch the cut");
  assert.equal(moveOf({ ...cut, review: { status: "approved" } }, now).who, "claude");
  const old = { ...cut, id: "o", review: { status: "approved" }, updated_at: "2026-11-01T10:00:00Z" };
  const sched = { id: "s", versions: [{}], destinations: [{ platform: "tiktok", account: "wearetenplus" }], schedule: { tiktok: { status: "scheduled", when: "2026-11-07T01:00:00Z" } } };
  const posted = { id: "d", destinations: [{ platform: "instagram", account: "dylan", collab: true }], schedule: { instagram: { status: "posted", url: "u", posted_at: "2026-11-04T20:00:00Z" } }, publish_date: "2026-11-04" };
  const far = { id: "f", versions: [{}], schedule: { tiktok: { status: "scheduled", when: "2026-12-20" } } };
  const sum = contentSummary([cut, old, sched, posted, far, { id: "x", archived: true, versions: [{}] }], now, { aim_per_week: 7, min_per_week: 3 });
  assert.deepEqual([sum.yours.length, sum.claude.length, sum.stuck.length, sum.going.map((c) => c.id).sort(), sum.nextOut], [1, 1, 1, ["d", "s"], "2026-11-07"]);
  assert.equal(goingOutSoon(far, now), false);
  assert.equal(sum.posted.length, 1);
  assert.deepEqual(sum.cadence.map((a) => [a.account, a.posted, a.canReach]), [["dylan", 1, true], ["wearetenplus", 1, true]]);
  assert.equal(weekStartOf("2026-11-05"), "2026-11-02"); assert.equal(weekStartOf("2026-11-08"), "2026-11-02");
  assert.equal(destinationsText(posted), "IG collab");
  assert.deepEqual(flagsOf({ plan: { flags: ["a", " "] }, review: { flags: ["b"] } }), [{ src: "plan", i: 0, text: "a" }, { src: "review", i: 0, text: "b" }]);
  assert.deepEqual(withoutFlag({ shots: 1, flags: ["a", "b"] }, 0), { shots: 1, flags: ["b"] });
  assert.deepEqual([needsYouText(0), needsYouText(1), needsYouText(2), postsNeedYouTitle(1), postsNeedYouTitle(3)], ["Nothing needs you", "1 needs you", "2 need you", "1 post needs you", "3 posts need you"]);
  const sunday = contentSummary([], new Date("2026-11-08T18:00:00Z"));
  assert.ok(sunday.cadence.every((a) => a.canReach === false));
  console.log("screens: ok");
}

{
  const { card } = studioToCard({ id: "r1", title: "x", platforms: ["Instagram (collab post)"], accounts: ["@dylan", "@wearetenplus"], schedule: { ig: { status: "posted" } }, result: { url: "https://www.instagram.com/reel/ABC/", views: 1 } });
  assert.equal(card.schedule.instagram.url, "https://www.instagram.com/reel/ABC/");
  console.log("live url: ok");
}

{
  const V6 = await import("../src/lib/contentView.js");
  const { planImport: pi } = await import("../src/lib/contentCards.js");
  assert.deepEqual(V6.parseWhen("2026-10-28T08:00"), { day: "2026-10-28", time: "08:00" });
  assert.deepEqual(V6.parseWhen("2026-10-28"), { day: "2026-10-28", time: null });
  assert.equal(V6.whenLabel("2026-10-28T08:00"), "Wed, Oct 28 · 8:00am");
  assert.equal(V6.whenLabel("2026-10-27T15:40"), "Tue, Oct 27 · 3:40pm");
  assert.equal(V6.whenLabel("2026-10-28"), "Wed, Oct 28");
  assert.equal(V6.whenLabel(""), "");
  const card = { destinations: [{ platform: "instagram" }, { platform: "tiktok" }], schedule: { instagram: { status: "posted", posted_at: "2026-10-28", when: "2026-10-30T09:00", url: "https://ig/x" }, tiktok: { status: "posted", when: "2026-10-27T15:40" } } };
  const rows = V6.scheduleRows(card);
  assert.deepEqual(rows.map((r) => [r.platform, r.state, r.at]), [["instagram", "posted", "2026-10-28"], ["tiktok", "posted", "2026-10-27T15:40"]]);
  assert.equal(V6.scheduleRows({ destinations: [{ platform: "tiktok" }], schedule: { tiktok: { status: "none", note: "pulled" } } })[0].state, "none");
  assert.equal(V6.scheduleRows({ schedule: { instagram: { status: "scheduled", when: "2026-11-05T13:00" } } })[0].state, "scheduled");
  const cs = [
    { id: "a", title: "A", ...card, publish_date: "2026-11-20" },
    { id: "b", title: "B", destinations: [{ platform: "instagram" }], schedule: { instagram: { status: "scheduled", when: "2026-11-06T12:00" } }, publish_date: "2026-11-30" },
    { id: "c", title: "C", destinations: [{ platform: "tiktok" }], publish_date: "2026-11-09" },
    { id: "d", title: "D", destinations: [], publish_date: "2026-09-01" },
    { id: "e", title: "E", archived: true, publish_date: "2026-11-07" },
  ];
  const d = V6.scheduleDays(cs, "2026-11-05");
  assert.deepEqual(d.past.map((x) => x.day), ["2026-10-28", "2026-10-27"]);
  assert.deepEqual(d.ahead.map((x) => [x.day, x.items[0].card.id, x.items[0].state]), [["2026-11-06", "b", "queued"], ["2026-11-09", "c", "draft"]]);
  assert.equal(d.past[0].items[0].time, null);
  assert.equal(d.past[1].items[0].time, "15:40");
  const res = V6.resultNumbers({ views: 962, reach: 693, view_rate_3s_pct: 61.8, avg_watch_s: 10.778, saves: 0 });
  assert.deepEqual(res.map((n) => n.value), ["962", "693", null, null, "0", null, "61.8%", "10.8s"]);
  const rr = V6.resultRows([{ id: "a", title: "A", ...card, verdict: { result: { posted: "2026-10-28", url: "https://www.instagram.com/reel/x/", views: 5 } } }, { id: "z", title: "Z" }]);
  assert.equal(rr.length, 1); assert.deepEqual([rr[0].posted, rr[0].scored, rr[0].url], ["2026-10-28", true, "https://www.instagram.com/reel/x/"]);
  assert.deepEqual(V6.cutCards([{ id: 1, archived: true }, { id: 2 }]).map((c) => c.id), [1]);
  const mc = [{ id: "m", cover: { storage_path: "covers/m.jpg" }, versions: [{ url: "/_blob/abc", poster: "/_blob/def" }, { storage_path: "cuts/m1.mp4", poster_path: "cuts/m1.jpg" }, { url: "https://x/y.mp4", poster: "https://x/y.jpg" }] }];
  assert.deepEqual(V6.mediaPaths(mc).sort(), ["covers/m.jpg", "cuts/m1.jpg", "cuts/m1.mp4"]);
  const am = V6.attachMedia(mc, { "covers/m.jpg": "https://pub/covers/m.jpg", "cuts/m1.mp4": "https://pub/cuts/m1.mp4" })[0];
  assert.deepEqual([am.coverSrc, am.versions.map((v) => v.src), am.versions.map((v) => v.posterSrc)], ["https://pub/covers/m.jpg", [null, "https://pub/cuts/m1.mp4", "https://x/y.mp4"], [null, null, "https://x/y.jpg"]]);
  assert.equal(V6.attachMedia(mc, null)[0].coverSrc, null);
  const bc = [{ id: "b1", studio_id: "ep4", title: "Ep 4", studio_extra: { files: { full: "TenPlus folder › Content › edits › tenplus-ep4-v7.mp4 (cover: tenplus-ep4-cover.jpg)" } },
    versions: [{ label: "v7 · 34.6s", url: "/_blob/aaa" }, { label: "v6 (before)", url: "/_blob/bbb" }, { label: "v5", url: "https://proj.supabase.co/storage/v1/object/public/content-media/ep4/tenplus-ep4-v5.mp4" }, { label: "v4", url: "/_blob/ccc", storage_path: "ep4/tenplus-ep4-v4.mp4" }, { label: "v3", url: null }] }];
  const bm = V6.attachMedia(bc, { "ep4/tenplus-ep4-v4.mp4": "https://pub/ep4/tenplus-ep4-v4.mp4" })[0];
  assert.deepEqual(bm.versions.map((v) => [!!v.src, v.needsUpload, v.expects]), [[false, true, "tenplus-ep4-v7.mp4"], [false, true, "tenplus-ep4-v6.mp4"], [true, false, null], [true, false, null], [false, false, null]]);
  assert.deepEqual(V6.needsReupload(bm), [{ label: "v7 · 34.6s", expects: "tenplus-ep4-v7.mp4" }, { label: "v6 (before)", expects: "tenplus-ep4-v6.mp4" }]);
  assert.equal(V6.expectedFile({}, { label: "v1" }, 0), null);
  assert.equal(V6.expectedFile({ studio_extra: { files: { full: "Mac: Content/edits/tenplus-ss-small-talk-v1.mp4 (+ -cover.jpg)" } } }, { label: "v1 · x" }, 0), "tenplus-ss-small-talk-v1.mp4");
  assert.equal(V6.expectedFile({}, { label: "final tenplus-x-v2.mp4" }, 1), "tenplus-x-v2.mp4");
  assert.deepEqual(V6.missingCuts([{ ...bc[0], versions: bc[0].versions }]).map((x) => [x.studio_id, x.label, x.expects]), [["ep4", "v7 · 34.6s", "tenplus-ep4-v7.mp4"], ["ep4", "v6 (before)", "tenplus-ep4-v6.mp4"]]);
  assert.equal(V6.exampleUrl("DUqYC0ZEsZt"), "https://www.instagram.com/reel/DUqYC0ZEsZt/");
  assert.equal(V6.exampleUrl("tt-getsauz-7614607428198723"), "https://www.tiktok.com/@getsauz/video/7614607428198723");
  assert.equal(V6.soundLists({ tiktok: [{ name: "I Run" }], ig: [{ name: "I Run" }] }).instagram.length, 1);
}
console.log("card page (PR 6): ok");
{
  const V = await import("../src/lib/contentView.js");
  assert.equal(V.postKey("https://www.instagram.com/reel/DfCvuhYhJT7/?igsh=x"), V.postKey("https://instagram.com/reel/DfCvuhYhJT7"));
  const card = { schedule: { tiktok: { status: "posted", posted_at: "2026-10-31T09:24:00-07:00", url: "https://www.tiktok.com/@wearetenplus/video/1" }, instagram: { status: "posted", posted_at: "2026-10-28", url: "https://www.instagram.com/reel/A/" } },
    liveResults: [{ platform: "tiktok", views: 396, view_rate_3s: null, posted_on: "2026-10-31", post_url: "https://www.tiktok.com/@wearetenplus/video/1" }, { platform: "instagram", views: 962, view_rate_3s: 61.8, posted_on: "2026-10-28", post_url: "https://www.instagram.com/reel/A/" }] };
  const rs = V.resultsOf(card);
  assert.equal(rs.length, 2);
  assert.equal(rs[0].platform, "instagram");
  assert.equal(V.resultNumbers(rs[0]).find((n) => n.key === "view_rate_3s_pct").value, "61.8%");
  assert.equal(V.resultOf(card).views, 962);
  assert.equal(V.lastPostedDay(card), "2026-10-31");
  assert.deepEqual(V.resultsOf({ verdict: { result: { views: 5 } } }), [{ views: 5 }]);
  assert.equal(V.lastPostedDay({ schedule: {} }), null);
}
console.log("live results: ok");
{
  const V = await import("../src/lib/contentView.js");
  const vo = { id: "v", title: "16 rounds (voice-over)", publish_date: "2026-11-12", versions: [], workspace: { how: ["Record this on your phone in a quiet room.", 'VO: "This was round one." / "June: [what that day was]."', "Fill the [bracket] for me: test run or first real run?", "Claude cuts it to your voice."] } };
  const cam = { id: "c", title: "Two founders", publish_date: "2026-11-09", versions: [], plan: { shot_ticks: { "Hendra to camera, 10 sec": true } }, workspace: { shots: ["Dylan to camera, 10 sec", "Hendra to camera, 10 sec"], how: ["Dylan: ask Hendra for his one thing.", "Hendra: film Dylan first, then swap.", "Claude: writes the edit plan.", "You: approve the edit, add a trending sound."] } };
  const later = { id: "l", title: "Pre-orders ship first", publish_date: "2026-11-10", versions: [], workspace: { how: ["Claude: about 2 weeks ahead, finds posts that worked.", "You: film what the shot list asks for, then approve the edit."] } };
  const far = { ...cam, id: "f", publish_date: "2026-12-20" };
  const cut = { ...cam, id: "x", versions: [{ id: 1 }] };
  const out = { ...cam, id: "o", schedule: { tiktok: { status: "posted", url: "https://www.tiktok.com/@a/video/1" } } };
  const filmed = { ...cam, id: "d", plan: { needs_done: true } };
  const p = V.shootPlan([vo, cam, later, far, cut, out, filmed], "2026-11-06");
  assert.deepEqual(p.voice.map((i) => i.card.id), ["v"]);
  assert.deepEqual(p.camera.map((i) => i.card.id), ["c"]);
  assert.deepEqual(p.later.map((i) => i.card.id), ["l"]);
  assert.deepEqual(p.filmed.map((i) => i.card.id), ["d"]);
  const v = p.voice[0];
  assert.deepEqual(v.script, ["This was round one.", "June: [what that day was]."]);
  assert.equal(v.questions.length, 1, "the brief's own question, not the [blank] again");
  const c = p.camera[0];
  assert.deepEqual(c.yours, ["Ask Hendra for his one thing."]);
  assert.deepEqual(c.hendra, ["Film Dylan first, then swap."]);
  assert.equal(c.needsHendra, true);
  assert.deepEqual(c.shots.map((s) => s.done), [false, true]);
  assert.equal(V.shootPlan([{ ...cam, publish_date: "2026-10-20" }], "2026-11-06").camera.length, 0, "over 10 days late drops off");
  assert.equal(V.shootPlan([{ ...cam, publish_date: "2026-11-01" }], "2026-11-06").camera[0].late, true);
}
{
  const V = await import("../src/lib/contentView.js");
  const reel = (id, day) => ({ id, title: id, publish_date: day, versions: [], workspace: { shots: ["Dylan to camera"] } });
  const car = { id: "car", title: "My week", format_id: "photo-carousel", destinations: [{ platform: "instagram" }], publish_date: "2026-11-28", versions: [],
    reference: { structure: [{ beat: "Cover", move: "who we are" }, { beat: "Win", move: "the milestone" }] },
    plan: { script: { lines: { 0: "hi from us" }, broll: { 0: "Us at the whiteboard, can in hand" } } } };
  const p = V.shootPlan([reel("a", "2026-11-26"), reel("b", "2026-12-02"), reel("c", "2026-12-07"), car], "2026-11-24");
  assert.deepEqual(p.weeks, { this: "2026-11-23", next: "2026-11-30" });
  assert.deepEqual(p.camera.map((i) => [i.card.id, i.week]), [["a", "this"], ["b", "next"]]);
  assert.deepEqual(p.photos.map((i) => i.card.id), ["car"], "a carousel is photos, not on camera");
  assert.equal(p.photos[0].script.length, 0, "slide words are never 'say this'");
  assert.deepEqual(p.photos[0].slides.map((s) => [s.n, s.photo, s.words]), [[1, "Us at the whiteboard, can in hand", "hi from us"], [2, "", ""]]);
  assert.deepEqual([p.thisWeek, p.nextWeek], [2, 1]);
  const li = (id, day, plan = {}) => ({ id, title: id, format_id: "linkedin-text", destinations: [{ platform: "linkedin" }], publish_date: day, versions: [], plan });
  const q = V.shootPlan([li("w1", "2026-11-25"), li("w2", "2026-12-03", { approval: { state: "yes" } }), li("done", "2026-11-26", { script: { final_at: "2026-11-24T10:00:00Z" } })], "2026-11-24");
  assert.deepEqual(q.write.map((i) => [i.card.id, i.week, i.started]), [["w1", "this", false], ["w2", "next", true]]);
  assert.deepEqual([q.thisWeek, q.nextWeek], [1, 1]);
  const car2 = { ...car, id: "car2", plan: { script: { lines: {}, review: { broll: { 0: "PHOTO, COVER: you and Hendra, a sample can in your hand", 1: "PHOTO: the sample cans in your fridge" } } } } };
  const r = V.shootPlan([car2, reel("a", "2026-11-26")], "2026-11-24");
  assert.deepEqual(r.photos[0].slides.map((x) => [x.photo, x.suggested]), [["you and Hendra, a sample can in your hand", true], ["the sample cans in your fridge", true]]);
  const carG = r.collect.find((g) => g.carousel);
  assert.deepEqual(carG.list.map((x) => [x.n, x.text]), [[1, "you and Hendra, a sample can in your hand"], [2, "the sample cans in your fridge"]]);
  assert.ok(carG.list[0].hendra, "a Hendra photo is marked with Hendra");
  assert.equal(r.collect[r.collect.length - 1].carousel, true, "photos come after the shoots");
  assert.deepEqual(V.shootPlan([reel("b", "2026-12-06")], "2026-11-29").camera.map((i) => i.week), ["next"]);
}
{
  const V = await import("../src/lib/contentView.js");
  const gym = { id: "gym", title: "How it feels going out all night (gym one-liner)", publish_date: "2026-12-02", versions: [],
    plan: { cover_shot: { shot: "You in gym gear holding the can" } },
    workspace: { shots: ["On screen (your line, whole clip): How it feels", "one locked shot, phone propped up, gym gear, can in hand", "a smug celebration dance, 3 takes",
      "Cover: you in gym gear holding the can", "Replaced Nov 28: the 'walking into the gym' shot", "Outfits: everyday (Mon), gym gear (Wed)", "MONDAY SHOOT LIST (all week's posts):"] } };
  const out = { id: "out", title: "I wish more people knew", publish_date: "2026-12-03", versions: [], workspace: { shots: ["getting ready to go out, can in hand, 6 to 8 s", "Cover: you with the can, eyes open"] } };
  const desk = { id: "desk", title: "Weekly episode", publish_date: "2026-12-01", versions: [], workspace: { shots: ["you to camera at the desk"] } };
  const car = { id: "car", title: "My week", format_id: "photo-carousel", destinations: [{ platform: "instagram" }], publish_date: "2026-12-05", versions: [],
    reference: { structure: [{ beat: "Cover" }, { beat: "Win" }, { beat: "Life" }] },
    plan: { photo_ticks: { 2: true }, script: { broll: { 0: "you and Hendra with a can", 1: "the whiteboard", 2: "(you may have it) a gym selfie" }, photos: { 2: { path: "x.jpg" } } } } };
  const p = V.shootPlan([gym, out, desk, car], "2026-12-01");
  assert.deepEqual(p.collect.map((g) => [g.label, g.list.map((x) => x.card.id)]), [["Everyday look", ["desk"]], ["Gym gear", ["gym"]], ["Going-out look", ["out"]], ["Photos · My week", ["car"]]]);
  const g = p.collect[1].list[0];
  assert.deepEqual(g.lines, ["one locked shot, phone propped up, gym gear, can in hand", "a smug celebration dance, 3 takes"], "notes, headings and the cover line are never shots");
  assert.equal(g.cover, "You in gym gear holding the can", "the post's own cover shot, once");
  assert.deepEqual(p.collect[3].list.map((x) => x.n), [1], "a ticked slide and a slide with its photo on are in");
  assert.equal(p.collect[2].list[0].cover, "you with the can, eyes open", "a Cover: line is the cover when the post has none");
  const q = V.shootPlan([{ ...gym, versions: [{ id: 1 }] }, { ...out, plan: { build: { at: "2026-12-01T10:00:00Z" } } },
    { ...desk, plan: { needs_done: true } }, { ...car, versions: [{ id: 2 }] },
    { ...desk, id: "clipped" }], "2026-12-01", null, 10, { clips: { clipped: 3 } });
  assert.equal(q.collect.length, 0, "nothing left to capture");
  assert.deepEqual(q.already.map((a) => [a.card.id, a.why]).sort(), [["car", "slides made"], ["clipped", "3 clips uploaded"], ["desk", "filmed"], ["gym", "cut made"], ["out", "sent to Claude"]].sort());
  assert.equal(V.capturedWhy(car, 5), null, "clips on a carousel are only some of its photos");
  assert.equal(q.thisWeek, 0, "the To do tile counts what's left");
}
console.log("shoot view: ok");
{
  const V = await import("../src/lib/contentView.js");
  const mk = (id, day, views) => ({ id, title: id, schedule: { instagram: { status: "posted", posted_at: day, url: `https://www.instagram.com/reel/${id}/` }, tiktok: { status: "posted", posted_at: day + "T10:00:00-08:00", url: `https://www.tiktok.com/@a/video/${id}` } },
    liveResults: views == null ? [] : [{ platform: "instagram", views, post_url: `https://www.instagram.com/reel/${id}/` }] });
  const { rows, usual } = V.postedRows([mk("a", "2026-10-28", 900), mk("b", "2026-10-30", 400), mk("c", "2026-11-02", 500), mk("d", "2026-11-05", null), { id: "s", schedule: { tiktok: { status: "scheduled", when: "2026-11-09T10:00" } } }], "2026-11-06T16:00:00Z");
  assert.equal(rows.length, 8, "one row per posted account, nothing for a scheduled one");
  assert.equal(usual.instagram, 500);
  assert.equal(rows.find((r) => r.card.id === "a" && r.platform === "instagram").vsUsual, 1.8);
  assert.equal(rows.find((r) => r.card.id === "d" && r.platform === "tiktok").status, "early", "22 h old");
  assert.equal(rows.find((r) => r.card.id === "d" && r.platform === "instagram").status, "pending", "a day-only post counts from noon UTC: 28 h");
  assert.equal(rows.find((r) => r.card.id === "a" && r.platform === "tiktok").status, "pending");
  const early = { id: "f", schedule: { tiktok: { status: "posted", posted_at: "2026-11-06T06:00:00-08:00" } } };
  assert.equal(V.postedRows([early], "2026-11-06T16:00:00Z").rows[0].status, "early");
  assert.equal(rows[0].card.id, "d", "newest first");
}
console.log("posted view: ok");
{
  const V = await import("../src/lib/contentView.js");
  const card = { id: "z", schedule: { instagram: { status: "posted", posted_at: "2026-11-02", url: "https://www.instagram.com/reel/Z/" }, tiktok: { status: "posted", posted_at: "2026-10-29T18:04:00-07:00", url: "https://www.tiktok.com/@a/video/9" } }, verdict: { result: { views: 435, url: "https://www.instagram.com/reel/Z/" } } };
  const { rows } = V.postedRows([card], "2026-11-06T16:00:00Z");
  assert.deepEqual(rows.map((r) => [r.platform, r.views]).sort(), [["instagram", 435], ["tiktok", null]]);
}
console.log("posted view, one result per post: ok");
{
  const V = await import("../src/lib/contentView.js");
  const mk = (id, day, ig, tt) => ({ id, title: id, schedule: { instagram: { status: "posted", posted_at: day, url: `https://www.instagram.com/reel/${id}/` }, tiktok: { status: "posted", posted_at: day, url: `https://www.tiktok.com/@a/video/${id}` } },
    liveResults: [ig != null && { platform: "instagram", views: ig, post_url: `https://www.instagram.com/reel/${id}/` }, tt != null && { platform: "tiktok", views: tt, post_url: `https://www.tiktok.com/@a/video/${id}` }].filter(Boolean) });
  const { rows } = V.postedRows([mk("a", "2026-10-20", 900, 200), mk("b", "2026-10-22", 400, 400), mk("c", "2026-10-24", 500, 300), mk("d", "2026-10-26", null, 250)], "2026-11-06T16:00:00Z");
  const g = V.postedByPost(rows);
  assert.equal(g.length, 4);
  assert.deepEqual(Object.keys(g.find((x) => x.card.id === "b").cells).sort(), ["instagram", "tiktok"]);
  assert.equal(g.find((x) => x.card.id === "a").total, 1100);
  assert.equal(g.find((x) => x.card.id === "b").best.platform, "tiktok", "400 is 1.5× TikTok's usual 275, 0.9× Instagram's 500");
  assert.equal(g.find((x) => x.card.id === "d").cells.instagram.status, "pending");
  assert.equal(g[0].card.id, "d");
}
console.log("posted by post: ok");
{
  const { referencePatch, saveReference } = await import("../src/lib/contentData.js");
  assert.deepEqual(referencePatch(null, "url", " https://www.tiktok.com/@a/video/1 "), { url: "https://www.tiktok.com/@a/video/1" });
  assert.deepEqual(referencePatch({ creator: "@a", url: "u" }, "views", "60,400"), { creator: "@a", url: "u", views: 60400 });
  assert.deepEqual(referencePatch({ url: "u" }, "multiple", "3.5x"), { url: "u", multiple: 3.5 });
  assert.deepEqual(referencePatch({ url: "u", views: 5 }, "views", ""), { url: "u", views: null });
  assert.deepEqual(referencePatch({ url: "u", why: "old" }, "why_it_works", "new"), { url: "u", why_it_works: "new" });
  assert.equal(referencePatch({ url: "u" }, "url", ""), null, "nothing left → no reference");
  const calls = [];
  const sb = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { reference: { creator: "@a" } } }) }) }),
    update: (p) => ({ eq: async () => { calls.push(p); return { error: null }; } }),
  }) };
  const r = await saveReference(sb, "c1", "url", "https://x/1", {});
  assert.deepEqual(r.patch, { reference: { creator: "@a", url: "https://x/1" } });
  assert.deepEqual(r.prev, { reference: { creator: "@a" } });
  assert.equal((await saveReference(sb, "c1", "title", "x", {})).error.message, "Not a reference field");
}
console.log("reference edited on the card: ok");

{
  assert.deepEqual(coverShotOf(null), { type: "face", title: "", shot: COVER_SHOT, framing: COVER_FRAMING, light: COVER_LIGHT, done: false });
  assert.equal(hasCoverShot({ shots: [] }), false);
  let plan = coverShotPatch({ shots: [{ clip: "a" }], approved_at: "x" }, "title", "  What kava actually tastes like ");
  assert.equal(plan.approved_at, "x"); assert.equal(plan.shots.length, 1);
  assert.equal(coverShotOf(plan).title, "What kava actually tastes like");
  assert.equal(hasCoverShot(plan), true);
  plan = coverShotPatch(plan, "framing", COVER_FRAMING);
  assert.equal("framing" in plan.cover_shot, false);
  plan = coverShotPatch(plan, "light", "window light, no neon");
  assert.equal(coverShotOf(plan).light, "window light, no neon");
  plan = coverShotPatch(plan, "light", "");
  assert.equal(coverShotOf(plan).light, COVER_LIGHT);
  plan = coverShotPatch(plan, "done", true);
  assert.equal(coverShotOf(plan).done, true);
  plan = coverShotPatch(plan, "done", false);
  assert.equal("done" in plan.cover_shot, false);
  assert.equal(coverShotPatch({ a: 1 }, "bogus", "x").a, 1);
  let tp = coverShotPatch({}, "type", "can");
  assert.equal(tp.cover_shot.type, "can");
  assert.deepEqual([coverShotOf(tp).shot, coverShotOf(tp).framing], [COVER_DEFAULTS.can.shot, "can upright, centred, title space above"]);
  assert.equal(hasCoverShot(tp), true);
  assert.equal(hasCoverShot(null), false);
  tp = coverShotPatch(tp, "framing", "can upright, centred, title space above");
  assert.equal("framing" in tp.cover_shot, false);
  tp = coverShotPatch(tp, "type", "face");
  assert.equal("cover_shot" in tp, false);
  assert.equal(coverShotOf(tp).shot, COVER_SHOT);
  const cd = coverShotPatch({}, "type", "candid");
  assert.equal(coverShotOf(cd).shot, "a candid photo of you, first slide");
  assert.equal(titleAimed("candid"), false);
  assert.equal(titleAimed("face"), true);
  assert.equal(coverShotOf({ cover_shot: { type: "bogus" } }).type, "face");
  assert.equal("cover_shot" in coverShotPatch(coverShotPatch({}, "shot", "x"), "shot", ""), false);
  assert.equal(titleLengthOk("one two three"), false);
  assert.equal(titleLengthOk("one two three four"), true);
  assert.equal(titleLengthOk("1 2 3 4 5 6 7"), false);
  const cdCard = { title: "Card title here", reference: { structure: [{ beat: "Hook", move: "Hook about [topic]", words: "Okay so" }] } };
  assert.equal(coverTitleFor(cdCard), "Okay so");
  assert.equal(coverTitleFor({ ...cdCard, plan: { script: { lines: { 0: "My own hook line" } } } }), "My own hook line");
  assert.equal(coverTitleFor({ title: "Card title here", reference: { structure: [{ beat: "Hook", move: "Hook about [topic]" }] } }), "Card title here");
  assert.equal(coverTitleFor({ title: "T" }), "T");
  assert.equal(coverTitleFor(null), "");
  const dd = coverDefinition(cdCard);
  assert.deepEqual([dd.type, dd.title, dd.shot, dd.framing, dd.light], ["face", "Okay so", COVER_SHOT, COVER_FRAMING, COVER_LIGHT]);
  assert.deepEqual(dd.isDefault, { title: true, shot: true, framing: true, light: true });
  const dm = coverDefinition({ ...cdCard, plan: coverShotPatch({}, "title", "Mine") });
  assert.deepEqual([dm.title, dm.isDefault.title, dm.isDefault.shot], ["Mine", false, true]);
  const dc = coverDefinition({ title: "T", plan: coverShotPatch({}, "type", "candid") });
  assert.deepEqual([dc.title, !!dc.framing, !!dc.light], ["", true, true]);
  assert.equal(coverDefinition(null).shot, COVER_SHOT);
  assert.equal(FILM_CALLOUTS.length, 5);
  assert.equal("cover_shot" in (coverDefinition(cdCard) && cdCard.plan || {}), false);
  assert.equal(shootItem({ plan: { shots: ["a"] } }).cover, null);
  assert.equal(shootItem({ plan: { cover_shot: { shot: "at the counter" } } }).cover.shot, "at the counter");
}

{
  const structure = [
    { beat: " Hook ", move: "Hook about [topic]", words: "Okay so", question: "What would stop you?" },
    "junk", { beat: "", move: "" }, null,
    { beat: "Turn", move: "A sentence about how you [did it]", words: "", question: "" },
  ];
  assert.deepEqual(scriptBeats({}), []);
  assert.deepEqual(scriptBeats({ reference: { structure: "nope" } }), []);
  const none = { reference: { structure } };
  const b0 = scriptBeats(none);
  assert.deepEqual(b0.map((b) => [b.index, b.n, b.beat, b.mine]), [[0, 1, "Hook", ""], [4, 2, "Turn", ""]]);
  assert.equal(b0[0].words, "Okay so");
  assert.deepEqual(scriptProgress(none), { filled: 0, total: 2 });
  assert.equal(scriptText(none), "");
  const withLines = { reference: { structure }, plan: { script: { lines: { 0: "Nobody tells you about kava.", 4: "   ", 9: "orphan" } } } };
  assert.equal(scriptBeats(withLines)[0].mine, "Nobody tells you about kava.");
  assert.deepEqual(scriptProgress(withLines), { filled: 1, total: 2 });
  assert.equal(scriptText(withLines), "Nobody tells you about kava.");
  const both = { reference: { structure }, plan: { script: { lines: { 0: "A", 4: "B" } } } };
  assert.equal(scriptText(both), "A\n\nB");
  assert.deepEqual(blankParts("Hook about [topic] and [x]").map((p) => [p.t, p.blank]), [["Hook about ", false], ["[topic]", true], [" and ", false], ["[x]", true]]);
  assert.deepEqual(blankParts("no blanks").map((p) => p.blank), [false]);
  assert.equal(scriptBeats({ reference: { structure: [{ beat: "H", move: "m", at: " 0:04–0:09 " }] } })[0].at, "0:04–0:09");
  assert.equal(atSeconds("0:04–0:09"), 4);
  assert.equal(atSeconds("1:02:03"), 3723);
  assert.equal(atSeconds("line 3"), null);
  assert.deepEqual(atLink({ url: "https://www.youtube.com/watch?v=abc" }, "1:05–1:10"), { label: "1:05–1:10", href: "https://www.youtube.com/watch?v=abc&t=65" });
  assert.deepEqual(atLink({ url: "https://youtu.be/abc" }, "0:04–0:09").href, "https://youtu.be/abc?t=4");
  assert.deepEqual(atLink({ url: "https://www.tiktok.com/@a/video/1" }, "0:04–0:09").href, "https://www.tiktok.com/@a/video/1");
  assert.deepEqual(atLink({ url: "https://x.com/a/status/1" }, "line 3").href, "https://x.com/a/status/1");
  assert.deepEqual(atLink({}, "0:04"), { label: "0:04", href: null });
  assert.equal(atLink({ url: "https://x" }, ""), null);
  const { saveScriptLine } = await import("../src/lib/contentData.js");
  let row = { plan: { shots: ["a"], script: { lines: { 0: "keep" } } } }, last = null;
  const sb = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }),
    update: (patch) => { last = patch; return { eq: async () => ({ error: null }) }; },
  }) };
  let r = await saveScriptLine(sb, "c1", 4, "  new line ", {});
  assert.deepEqual(last.plan.script.lines, { 0: "keep", 4: "new line" });
  assert.deepEqual(last.plan.shots, ["a"]);
  assert.ok(last.plan.script.updated_at);
  assert.deepEqual(r.prev, { plan: row.plan });
  await saveScriptLine(sb, "c1", 0, "  ", {});
  assert.deepEqual(last.plan.script.lines, {});
}

{
  const { slotPassed, passedSlots, vancouverWall } = await import("../src/lib/contentCards.js");
  const { scheduleRows } = await import("../src/lib/contentView.js");
  const { wentOutPatch } = await import("../src/lib/contentData.js");
  const at = new Date("2026-11-10T22:34:00Z");
  assert.equal(vancouverWall(at), "2026-11-10T15:34");
  assert.equal(slotPassed("2026-11-10T14:00", at), true);
  assert.equal(slotPassed("2026-11-10T15:00", at), false);
  assert.equal(slotPassed("2026-11-11T08:00", at), false);
  assert.equal(slotPassed("2026-11-10", at), false);
  assert.equal(slotPassed("2026-11-09", at), true);
  assert.equal(slotPassed("2026-11-10T20:00:00Z", at), true);
  assert.equal(slotPassed("2026-11-10T22:00:00Z", at), false);
  assert.equal(slotPassed(null, at), false);
  assert.equal(slotPassed("w", at), false);
  const stale = { schedule: { instagram: { status: "scheduled", when: "2026-11-09T12:00" }, tiktok: { status: "scheduled", when: "2026-11-12T12:00" } }, review: { status: "approved" } };
  assert.deepEqual(passedSlots(stale, at), ["instagram"]);
  let mv = whoseMove(stale, V, at);
  assert.deepEqual([mv.who, mv.move], ["you", "Did it go out?"]);
  assert.equal(whoseMove({ schedule: { tiktok: { status: "scheduled", when: "2026-11-12T12:00" } } }, V, at).who, "going");
  mv = whoseMove({ schedule: { instagram: { status: "posted", when: "2026-11-09T12:00" }, tiktok: { status: "scheduled", when: "2026-11-09T12:00" } } }, V, at);
  assert.equal(mv.move, "Did it go out?");
  assert.deepEqual(passedSlots({ schedule: { tiktok: { status: "scheduled", when: "2026-11-01", url: "https://tiktok.com/x" } } }, at), []);
  const rows = scheduleRows(stale, at);
  assert.deepEqual(rows.map((r) => [r.platform, r.state, r.passed]), [["instagram", "scheduled", true], ["tiktok", "scheduled", false]]);
  const yes = wentOutPatch(stale.schedule, "instagram", true);
  assert.deepEqual(yes.instagram, { status: "posted", when: "2026-11-09T12:00", posted_at: "2026-11-09T12:00" });
  assert.deepEqual(yes.tiktok, stale.schedule.tiktok);
  assert.equal(stageOf({ schedule: yes }, V), "Posted");
  const no = wentOutPatch(stale.schedule, "instagram", false);
  assert.equal(no.instagram.status, "none");
  assert.equal(no.instagram.missed, "2026-11-09T12:00");
  assert.match(no.instagram.note, /Didn't go out 2026-11-09/);
  mv = whoseMove({ schedule: wentOutPatch({ instagram: stale.schedule.instagram }, "instagram", false), review: { status: "approved" } }, V, at);
  assert.deepEqual([mv.who, mv.move], ["claude", "Schedule it"]);
}
console.log("ok: did it go out");

{
  const { markAllWentOut } = await import("../src/lib/contentData.js");
  const at = new Date("2026-11-10T22:34:00Z");
  const stored = { instagram: { status: "scheduled", when: "2026-11-09T12:00" }, tiktok: { status: "scheduled", when: "2026-11-09T12:00" }, youtube: { status: "scheduled", when: "2026-11-12T12:00" } };
  let wrote = null;
  const sb = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { schedule: stored } }) }) }),
    update: (patch) => { wrote = patch; return { eq: async () => ({ error: null }) }; },
  }) };
  const r = await markAllWentOut(sb, "c1", {}, at);
  assert.equal(wrote.schedule.instagram.status, "posted");
  assert.equal(wrote.schedule.tiktok.status, "posted");
  assert.equal(wrote.schedule.youtube.status, "scheduled");
  assert.deepEqual(r.prev, { schedule: stored });
  assert.equal(whoseMove({ schedule: wrote.schedule }, V, at).who, "going");
}
console.log("ok: one click went out");

{
  const structure = [{ beat: "Hook", move: "Say [the surprise]", words: "I quit", also: [{ creator: "@b", words: "Stop" }] }, { beat: "Close", move: "Ask", words: "Follow" }];
  const base = { reference: { url: "https://www.tiktok.com/@a/video/1", creator: "@a", views: 1000, multiple: 3, why_it_works: "Fast. Clear.", structure }, plan: {} };
  const withScript = (script, extra = {}) => ({ ...base, plan: { ...extra, script } });
  const lines = { 0: "one two three", 1: "four five" };
  const MV = (c, vs = []) => { const r = whoseMove(c, vs, NOW); return [r.who, r.move]; };
  assert.equal(isV2(base), true);
  assert.equal(isV2({ reference: { url: "u" } }), true);
  assert.equal(isV2({ reference: { url: "u" }, versions: [{ label: "v1" }] }), false);
  assert.equal(isV2({ reference: { url: "u" }, plan: { approved_at: "x" } }), false);
  assert.equal(isV2({ reference: { url: "u" }, schedule: { tiktok: { status: "posted", when: "2026-11-01" } } }), false);
  assert.deepEqual(MV(base), ["you", "Write your lines"]);
  assert.deepEqual(MV(withScript({ lines, sent_at: "2026-11-10T10:00:00Z" })), ["claude", "Review the script"]);
  const reviewed = { lines, sent_at: "x", review: { at: "y" } };
  assert.deepEqual(MV(withScript(reviewed)), ["you", "Approve the script"]);
  assert.deepEqual(MV(withScript({ ...reviewed, final_at: "z" })), ["claude", "Write the shot plan"]);
  assert.deepEqual(MV(withScript({ ...reviewed, final_at: "z" }, { shots: [{ clip: "a" }] })), ["you", "Film it, then Approve & build"]);
  assert.deepEqual(MV({ ...base, plan: { shots: [{}], approved_at: "x" } }, V), ["you", "Watch the cut"]);
  assert.deepEqual(MV({ reference: { url: "u" }, plan: { shots: [{}] } }), ["you", "Film it, then Approve & build"]);
  assert.equal(whoseMove({ reference: { structure: [] }, publish_date: soon }, [], NOW).who, "claude");
  assert.deepEqual(briefStep(base), { n: 1, waiting: false });
  assert.deepEqual(briefStep(withScript({ sent_at: "x" })), { n: 1, waiting: true });
  assert.deepEqual(briefStep(withScript({ sent_at: "x", review: { at: "y" } })), { n: 1, waiting: false });
  assert.deepEqual(briefStep(withScript({ sent_at: "x", review: { at: "y" }, final_at: "z" })), { n: 2, waiting: false });
  assert.deepEqual(briefStep({ ...withScript({ final_at: "z" }), versions: [{ label: "v1" }] }), { n: 3, waiting: false });
  const st = (c) => stepChips(c).map((x) => x.state);
  assert.deepEqual(stepChips(base).map((x) => x.label), ["Write", "Film", "Approve"]);
  assert.deepEqual(st(base), ["current", "later", "later"]);
  assert.deepEqual(st(withScript({ sent_at: "x" })), ["claude", "later", "later"]);
  assert.deepEqual(st(withScript(reviewed)), ["current", "later", "later"]);
  assert.deepEqual(st(withScript({ ...reviewed, final_at: "z" })), ["done", "current", "later"]);
  assert.deepEqual(st({ ...withScript({ ...reviewed, final_at: "z" }), versions: [{}] }), ["done", "done", "current"]);
  assert.deepEqual(st({ ...withScript({ ...reviewed, final_at: "z" }), versions: [{}], review: { status: "approved" } }), ["done", "done", "done"]);
  const one = briefRefs(base);
  assert.equal(one.length, 1);
  assert.deepEqual([one[0].creator, one[0].platform, one[0].views, one[0].multiple], ["@a", "TikTok", 1000, 3]);
  assert.deepEqual(one[0].beats.map((b) => b.job), ["Hook", "Close"]);
  assert.deepEqual(briefRefs({ ...base, reference: { ...base.reference, refs: [{ creator: "@x" }, { creator: "@y" }] } }).map((r) => r.creator), ["@x", "@y"]);
  assert.deepEqual(briefRefs({}), []);
  assert.deepEqual(refNumbers({ views: 1200, multiple: 4, median: 300, length_s: 20, cuts_per_10s: 5 }), [["Views", "1,200"], ["Against its median", "4x (300)"], ["Length", "20s"], ["Cuts per 10s", "5"]]);
  assert.deepEqual(refNumbers({ views: 5, saves: 2, shares: 1 }).map((x) => x[0]), ["Views", "Saves", "Shares"]);
  const sc = withScript({ lines });
  assert.equal(scriptWords(sc), 5);
  assert.equal(scriptSeconds(sc), 2);
  assert.equal(scriptSeconds(base), 0);
  assert.ok(FILMING_RULES.length === 3 && PHONE_CHECK.length === 4);
}
assert.equal(embedUrl("https://www.tiktok.com/@dylan/video/7301234567890123456?is_from_webapp=1"), "https://www.tiktok.com/embed/v2/7301234567890123456");
assert.equal(embedUrl("https://www.instagram.com/reel/C-abc_123/"), "https://www.instagram.com/reel/C-abc_123/embed");
assert.equal(embedUrl("https://www.instagram.com/reel/C-abc_123/?igsh=xyz"), "https://www.instagram.com/reel/C-abc_123/embed");
assert.equal(embedUrl("https://www.instagram.com/p/Cxyz789/"), "https://www.instagram.com/reel/Cxyz789/embed");
assert.equal(embedUrl("https://www.instagram.com/someone/reel/Cxyz789/"), "https://www.instagram.com/reel/Cxyz789/embed");
for (const bad of ["https://www.youtube.com/watch?v=1", "https://vm.tiktok.com/abc/", "https://www.tiktok.com/@a", "not a url", "", null, undefined, "javascript:alert(1)"]) assert.equal(embedUrl(bad), null, String(bad));
assert.equal(shownDate({ publish_date: "2026-11-20" }), "2026-11-20");
assert.deepEqual(shownDateInfo({ publish_date: "2026-11-20" }), { day: "2026-11-20", kind: "target" });
assert.equal(shownDate({}), null);
assert.deepEqual(shownDateInfo({ publish_date: "2026-11-20", schedule: { tiktok: { status: "scheduled", when: "2026-11-14T09:00" }, instagram: { status: "scheduled", when: "2026-11-13T09:00" } } }), { day: "2026-11-13", kind: "scheduled" });
assert.deepEqual(shownDateInfo({ publish_date: "2026-11-20", schedule: { tiktok: { status: "posted", posted_at: "2026-11-12T08:00", url: "https://x" } } }), { day: "2026-11-12", kind: "posted" });
assert.equal(shownDateInfo({ publish_date: "2026-11-20", schedule: { tiktok: { status: "posted", posted_at: "2026-11-12T08:00" }, instagram: { status: "scheduled", when: "2026-11-15T08:00" } } }).kind, "scheduled", "one still to go reads Going out");
assert.equal(shownDate({ publish_date: "2026-11-20", schedule: { tiktok: { status: "none" } } }), "2026-11-20", "an unscheduled account does not move the date");
{
  const V = await import("../src/lib/contentView.js");
  const v2card = { id: "b", title: "Trade show", publish_date: "2026-11-12", versions: [],
    reference: { structure: [{ beat: "Hook", move: "Ask" }, { beat: "Middle", move: "Tell" }, { beat: "Close", move: "Ask" }] },
    plan: { script: { lines: { 2: "Follow for more.", 0: "Who else hates trade shows?" } }, cover_shot: { type: "face", title: "Trade show truth", shot: "You, can in hand" } } };
  const old = { id: "o", title: "Old", publish_date: "2026-11-12", versions: [], workspace: { shots: ["Dylan to camera"] } };
  const p = V.shootPlan([v2card, old], "2026-11-09");
  assert.deepEqual(p.camera.map((i) => i.card.id).sort(), ["b", "o"]);
  const it = p.camera.find((i) => i.card.id === "b");
  assert.deepEqual(it.script, ["Who else hates trade shows?", "Follow for more."]);
  assert.deepEqual(it.sayBeats.map((b) => [b.n, b.beat]), [[1, "Hook"], [3, "Close"]]);
  assert.ok(it.cover && it.cover.title === "Trade show truth");
  assert.equal(p.camera.find((i) => i.card.id === "o").sayBeats, undefined, "old cards unchanged");
  assert.equal(p.later.length, 0);
  const moved = V.shootPlan([{ ...v2card, schedule: { tiktok: { status: "scheduled", when: "2026-11-10T09:00" } } }], "2026-11-09");
  assert.equal(moved.camera[0].day, "2026-11-10");
}
console.log("ok: brief v2 rules");

{
  const { sendScript, takeReviewLine, finaliseScript, pickEditStyle } = await import("../src/lib/contentData.js");
  const stored = { script: { lines: { 0: "mine" }, review: { at: "r", lines: { 0: "theirs", 1: "  second " } } }, footage: { at: "f", style: "A" }, shots: [1] };
  let wrote = null;
  const sb = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { plan: stored } }) }) }),
    update: (patch) => { wrote = patch; return { eq: async () => ({ error: null }) }; },
  }) };
  let r = await sendScript(sb, "c1", {});
  assert.ok(wrote.plan.script.sent_at && wrote.plan.script.lines[0] === "mine" && wrote.plan.shots.length === 1);
  assert.deepEqual(r.prev, { plan: stored });
  await takeReviewLine(sb, "c1", 1, {});
  assert.equal(wrote.plan.script.lines[1], "second");
  assert.equal(wrote.plan.script.lines[0], "mine");
  assert.equal(wrote.plan.script.accepted[1], true);
  assert.ok(wrote.plan.script.review.at);
  r = await takeReviewLine(sb, "c1", 5, {});
  assert.ok(r.error);
  await finaliseScript(sb, "c1", {});
  assert.ok(wrote.plan.script.final_at && wrote.plan.script.review.at);
  await pickEditStyle(sb, "c1", "B", {});
  assert.deepEqual([wrote.plan.footage.style, wrote.plan.footage.at], ["B", "f"]);
}
console.log("ok: brief v2 writers");

{
  const { startValue, saveLabel, readDraft, writeDraft, clearDraft } = await import("../src/lib/liveSave.js");
  const { queueFor, saveScriptLine } = await import("../src/lib/contentData.js");
  assert.deepEqual(startValue("old", { v: "typed on the bus" }), { value: "typed on the bus", restored: true });
  assert.equal(startValue("same", { v: "same " }).stale, true);
  assert.deepEqual(startValue("x", null), { value: "x", restored: false });
  const mem = new Map(); const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  writeDraft(store, "c1", "2", "my line");
  assert.equal(readDraft(store, "c1", "2").v, "my line");
  clearDraft(store, "c1", "2");
  assert.equal(readDraft(store, "c1", "2"), null);
  assert.equal(saveLabel({ pending: 1, error: false, savedAt: 0 }), "Saving…");
  assert.equal(saveLabel({ pending: 0, error: true, savedAt: 0 }), "Not saved");
  assert.equal(saveLabel({ pending: 0, error: false, savedAt: 1000 }, 2000), "✓ Saved");
  assert.equal(saveLabel({ pending: 0, error: false, savedAt: 1000 }, 9000), "");
  const order = [];
  await Promise.all([
    queueFor("q", async () => { await new Promise((r) => setTimeout(r, 20)); order.push(1); }),
    queueFor("q", async () => { order.push(2); }),
  ]);
  assert.deepEqual(order, [1, 2]);
  let plan = { script: { lines: {} } };
  const sb = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => { await new Promise((r) => setTimeout(r, 5)); return { data: { plan } }; } }) }),
    update: (patch) => ({ eq: async () => { plan = patch.plan; return { error: null }; } }),
  }) };
  await Promise.all([saveScriptLine(sb, "c9", 0, "first", {}), saveScriptLine(sb, "c9", 1, "second", {})]);
  assert.deepEqual(plan.script.lines, { 0: "first", 1: "second" });
}
console.log("ok: live saving");

{
  const now = new Date("2026-11-14T17:00:00Z");
  const card = { reference: { refs: [{ url: "https://www.tiktok.com/@a/video/1", creator: "@a" }, { url: "https://www.tiktok.com/@b/video/2", creator: "@b" }] } };
  let ref = refsPatch(card, { add: { url: " https://www.tiktok.com/@cool/video/9 ", notes: "copy the cuts", main: true } }, now);
  assert.equal(ref.refs.length, 3);
  assert.deepEqual([ref.refs[2].creator, ref.refs[2].platform, ref.refs[2].notes, ref.refs[2].added_by, ref.refs[2].main], ["@cool", "TikTok", "copy the cuts", "dylan", true]);
  assert.equal(refsPatch({ reference: ref }, { add: { url: "https://www.tiktok.com/@cool/video/9" } }, now), null, "same link twice");
  assert.equal(refsPatch(card, { add: { url: "not a link" } }, now), null);
  let c2 = { reference: ref };
  assert.equal(mainRef(c2).creator, "@cool");
  assert.ok(refLabel(mainRef(c2), 2).startsWith("Main reference"));
  c2 = { reference: refsPatch(c2, { main: 0 }, now) };
  assert.equal(mainRef(c2).creator, "@a", "one main at a time");
  c2 = { reference: refsPatch(c2, { main: 0 }, now) };
  assert.equal(mainRef(c2), null, "again = off");
  c2 = { reference: refsPatch(c2, { notes: [1, "  the pace  "] }, now) };
  assert.equal(c2.reference.refs[1].notes, "the pace");
  c2 = { reference: refsPatch(c2, { drop: [0, "not about the carousel", true] }, now) };
  assert.deepEqual(liveRefs(c2).map((r) => r.creator), ["@b", "@cool"]);
  assert.deepEqual([c2.reference.refs[0].dropped_why, c2.reference.refs[0].replace], ["not about the carousel", true]);
  c2 = { reference: refsPatch(c2, { drop: [0] }, now) };
  assert.equal(liveRefs(c2).length, 3, "brought back");
  assert.equal(c2.reference.refs[0].dropped, undefined);
  assert.equal(refsPatch(c2, { remove: 0 }, now), null, "Claude's refs are set aside, not removed");
  assert.equal(refsPatch(c2, { remove: 2 }, now).refs.length, 2);
  const old = { reference: { url: "https://www.instagram.com/reel/x", creator: "@z", structure: [{ beat: "Hook", words: "hi" }] } };
  assert.deepEqual(refsPatch(old, { add: { url: "https://www.tiktok.com/@n/video/3" } }, now).refs.map((r) => r.creator), ["@z", "@n"]);
}
console.log("ok: her references");

{
  const cards = [{ id: "c1", title: "8 photos", reference: { refs: [
    { creator: "@pix", platform: "TikTok", style: "A seamless panorama carousel", dropped: "2026-11-14T10:00:00Z", dropped_why: "nothing to do with the content", replace: true },
    { creator: "@me", main: true, notes: "this pace", added_by: "dylan", added_at: "2026-11-14T11:00:00Z" },
    { creator: "@plain" },
  ] } }];
  const t = refFeedback(cards);
  assert.ok(t.includes("Set aside as not relevant") && t.includes("@pix · TikTok (A seamless panorama carousel) — nothing to do with the content"));
  assert.ok(t.includes("[main, copy its edit style; she added it] — this pace"));
  assert.ok(t.includes("“8 photos” (c1): replace @pix · TikTok"));
  assert.ok(!t.includes("@plain"));
  assert.equal(refFeedback([]), "");
}
console.log("ok: reference feedback");

{
  const card = { reference: { structure: [{ beat: "Who" }, { beat: "What" }, { beat: "Nephew" }] },
    plan: { pillar: "x", script: { lines: { 0: "I'm Dylan", 1: "drinks", 2: "a niece" }, accepted: { 2: true }, review: { at: "t", lines: { 1: "r1", 2: "r2" } } } } };
  const n = insertBeat(card, 1, { beat: " So what do you do? ", words: "\"So what do you do?\"" });
  assert.deepEqual(n.reference.structure.map((b) => b.beat), ["Who", "What", "So what do you do?", "Nephew"]);
  assert.equal(n.reference.structure[2].added_by, "dylan");
  assert.deepEqual(n.plan.script.lines, { 0: "I'm Dylan", 1: "drinks", 3: "a niece" });
  assert.deepEqual(n.plan.script.accepted, { 3: true });
  assert.deepEqual(n.plan.script.review.lines, { 1: "r1", 3: "r2" });
  assert.equal(n.plan.pillar, "x");
  const first = insertBeat(card, -1, { beat: "Cold open" });
  assert.equal(first.reference.structure[0].beat, "Cold open");
  assert.deepEqual(first.plan.script.lines, { 1: "I'm Dylan", 2: "drinks", 3: "a niece" });
  assert.equal(insertBeat(card, 0, { beat: "  " }), null);
  const bare = insertBeat({ reference: { structure: [{ beat: "A" }] } }, 0, { beat: "B" });
  assert.deepEqual(bare.plan, {});
  assert.deepEqual(scriptBeats({ ...card, ...n }).map((b) => b.mine), ["I'm Dylan", "drinks", "", "a niece"]);
}
console.log("ok: add a beat");

{
  const card = { reference: { structure: [{ beat: "A", move: "a" }, { beat: "B", words: "b" }, { beat: "C" }] },
    plan: { script: { lines: { 0: "l0", 1: "l1", 2: "l2" }, review: { lines: { 2: "r2" } } } } };
  const e = editBeat(card, 1, { beat: " B2 ", move: "job", words: "" });
  assert.deepEqual(e.reference.structure[1], { beat: "B2", move: "job" });
  const w = editBeat({ reference: { structure: [{ beat: "A", words: "old", also: [{ creator: "@x", words: "x" }] }] } }, 0, { words: "new" });
  assert.deepEqual(w.reference.structure[0], { beat: "A", words: "new", from_main: true });
  assert.equal(editBeat(card, 1, { beat: "", move: "" }), null);
  assert.equal(editBeat(card, 9, { beat: "x" }), null);
  const r = removeBeat(card, 1);
  assert.deepEqual(r.reference.structure.map((b) => b.beat), ["A", "C"]);
  assert.deepEqual(r.plan.script.lines, { 0: "l0", 1: "l2" });
  assert.deepEqual(r.plan.script.review.lines, { 1: "r2" });
  assert.equal(removeBeat(card, 5), null);
}
console.log("ok: change or remove a beat");

{
  const card = { reference: { structure: [{ beat: "S1" }, { beat: "S2" }, { beat: "S3" }, { beat: "S4" }] },
    plan: { pillar: "x", script: { lines: { 0: "a", 1: "b", 3: "d" }, photos: { 1: { path: "p1" } }, camera: { 2: "cam" },
      review: { broll: { 1: "idea b" }, at: "t" }, suggested: { by: "claude", lines: { 0: "sa", 1: "sb", 2: "sc", 3: "sd" } }, sent_at: "z" } } };
  const m = moveBeat(card, 1, 3);
  assert.deepEqual(m.reference.structure.map((b) => b.beat), ["S1", "S3", "S4", "S2"]);
  assert.deepEqual(m.plan.script.lines, { 0: "a", 2: "d", 3: "b" });
  assert.deepEqual(m.plan.script.photos, { 3: { path: "p1" } });
  assert.deepEqual(m.plan.script.camera, { 1: "cam" });
  assert.deepEqual(m.plan.script.review, { broll: { 3: "idea b" }, at: "t" });
  assert.deepEqual(m.plan.script.suggested, { by: "claude", lines: { 0: "sa", 1: "sc", 2: "sd", 3: "sb" } });
  assert.equal(m.plan.script.sent_at, "z");
  assert.equal(m.plan.pillar, "x");
  const up = moveBeat(card, 2, 0);
  assert.deepEqual(up.reference.structure.map((b) => b.beat), ["S3", "S1", "S2", "S4"]);
  assert.deepEqual(up.plan.script.lines, { 1: "a", 2: "b", 3: "d" });
  assert.equal(moveBeat(card, 1, 1), null);
  assert.equal(moveBeat(card, 0, 4), null);
  assert.equal(moveBeat(card, -1, 0), null);
  const back = moveBeat(m, 3, 1);
  assert.deepEqual(back.plan.script, card.plan.script);
  const r = removeBeat(card, 1);
  assert.deepEqual(r.plan.script.photos, {});
  assert.deepEqual(r.plan.script.camera, { 1: "cam" });
  assert.deepEqual(r.plan.script.suggested.lines, { 0: "sa", 1: "sc", 2: "sd" });
}
console.log("ok: move a slide");

{
  const { deleteCard, restoreDeleted } = await import("../src/lib/contentData.js");
  const db = {
    content_cards: [{ id: "c1", title: "T" }], content_versions: [{ id: "v1", card_id: "c1" }],
    card_attachments: [{ id: "a1", card_id: "c1" }], content_references: [{ id: "r1", card_id: "c1" }, { id: "r2", card_id: "x" }],
  };
  const failRead = new Set();
  const sb = { from: (t) => {
    let key = null, val = null, upd = null, del = false;
    const q = {
      select: () => q, eq: (k, v) => { key = k; val = v; return run(); }, in: (k, v) => { key = k; val = v; return run(); },
      maybeSingle: () => Promise.resolve({ data: db[t].find((r) => r[key] === val) || null, error: null }),
      delete: () => { del = true; return q; },
      update: (p) => { upd = p; return q; },
      insert: (rows) => { db[t].push(...[].concat(rows)); return Promise.resolve({ error: null }); },
    };
    function run() {
      const match = (r) => (Array.isArray(val) ? val.includes(r[key]) : r[key] === val);
      if (del) { db[t] = db[t].filter((r) => !match(r)); if (t === "content_cards") { db.content_versions = db.content_versions.filter((r) => r.card_id !== val); db.card_attachments = db.card_attachments.filter((r) => r.card_id !== val); db.content_references.forEach((r) => { if (r.card_id === val) r.card_id = null; }); } return Promise.resolve({ error: null }); }
      if (upd) { db[t].forEach((r) => { if (match(r)) Object.assign(r, upd); }); return Promise.resolve({ error: null }); }
      const p = Promise.resolve(failRead.has(t) ? { data: null, error: new Error("no read") } : { data: db[t].filter(match), error: null });
      p.maybeSingle = q.maybeSingle; return Object.assign(p, { maybeSingle: q.maybeSingle });
    }
    return q;
  } };
  failRead.add("card_attachments");
  assert.ok((await deleteCard(sb, "c1")).error);
  assert.equal(db.content_cards.length, 1);
  failRead.clear();
  const res = await deleteCard(sb, "c1");
  assert.ok(res.snapshot);
  assert.equal(db.content_cards.length, 0);
  assert.equal(db.content_versions.length, 0);
  assert.equal(db.content_references[0].card_id, null);
  assert.ok((await restoreDeleted(sb, res.snapshot)).ok);
  assert.deepEqual(db.content_cards.map((c) => c.id), ["c1"]);
  assert.deepEqual(db.content_versions.map((v) => v.id), ["v1"]);
  assert.deepEqual(db.card_attachments.map((a) => a.id), ["a1"]);
  assert.equal(db.content_references[0].card_id, "c1");
  assert.equal(db.content_references[1].card_id, "x");
}
console.log("ok: delete a card, and Undo");

{
  const { dropAction, stageOf } = await import("../src/lib/contentCards.js");
  const idea = { title: "A" };
  assert.equal(stageOf(idea), "Idea");
  assert.deepEqual(dropAction(idea, [], "Idea"), { kind: "none" });
  assert.equal(dropAction(idea, [], "Nowhere").kind, "none");
  const toRef = dropAction(idea, [], "Scripting");
  assert.equal(toRef.kind, "open"); assert.deepEqual(toRef.jump, ["cc-refs", "cc-reference"]); assert.match(toRef.msg, /reference link/);
  assert.deepEqual(dropAction(idea, [], "Build").jump, ["cc-review"]);
  assert.deepEqual(dropAction(idea, [], "Scheduled").jump, ["cc-schedule"]);
  const noSlot = dropAction(idea, [], "Posted");
  assert.equal(noSlot.kind, "open"); assert.deepEqual(noSlot.jump, ["cc-schedule"]);
  const sched = { title: "S", schedule: { instagram: { status: "scheduled", when: "2026-11-20T09:00" }, tiktok: { status: "none" }, youtube: { status: "scheduled" } } };
  assert.equal(stageOf(sched), "Scheduled");
  assert.deepEqual(dropAction(sched, [], "Posted"), { kind: "posted", platforms: ["instagram", "youtube"] });
  const back = dropAction(sched, [], "Idea");
  assert.equal(back.kind, "open"); assert.deepEqual(back.jump, ["cc-schedule"]); assert.match(back.msg, /in Scheduled because a slot is scheduled/);
  assert.match(dropAction(idea, [], "Scored").msg, /results/);
}
console.log("ok: drag on the Board");

{
  const { isTextPost, textProgress, accountsOf: accOf, cadenceFor: cadFor } = await import("../src/lib/contentCards.js");
  const { LINKEDIN_TEMPLATES, templateReference, templateCardRow, templateById } = await import("../src/lib/linkedinTemplates.js");
  const { shootPlan } = await import("../src/lib/contentView.js");
  const li = [{ platform: "linkedin", account: "dylan-tenplus" }];
  assert.equal(isTextPost({ destinations: li }), true);
  assert.equal(isTextPost({ destinations: [...li, { platform: "instagram", account: "wearetenplus" }] }), false);
  assert.equal(isTextPost({ destinations: [{ platform: "tiktok" }] }), false);
  assert.equal(isTextPost({ destinations: [], format_id: "linkedin-text" }), true);
  assert.equal(isTextPost({ format_id: "linkedin-text" }), true);
  assert.equal(isTextPost({}), false);
  assert.equal(isTextPost({ destinations: [], format_id: "reel" }), false);

  assert.equal(LINKEDIN_TEMPLATES.length, 6);
  assert.deepEqual(LINKEDIN_TEMPLATES.map((t) => t.structure.length), [8, 6, 7, 6, 7, 7]);
  assert.deepEqual(LINKEDIN_TEMPLATES.map((t) => t.publish_date), ["2026-11-24", null, "2026-12-01", "2026-11-26", null, null]);
  const t0 = templateById("tasting-round");
  const row = templateCardRow(t0);
  assert.deepEqual([row.title, row.status, row.owner, row.destinations, row.accounts, row.format_id, row.publish_date], ["The tasting round (LinkedIn)", "not_started", "dylan", li, ["dylan-tenplus"], "linkedin-text", null]);
  assert.equal(isTextPost(row), true);
  assert.equal(row.reference.structure.length, 8);
  assert.equal(scriptBeats(row).length, 8);
  assert.equal(scriptBeats(row)[0].words, "", "the Nov 20 hook isn't quoted under the new creator");
  assert.equal(templateReference(t0).structure[1].words, "");

  const blank = { ...row, id: "a", updated_at: ago(1) };
  assert.equal(stageOf(blank), "Idea");
  assert.deepEqual([whoseMove(blank, [], NOW).who, whoseMove(blank, [], NOW).move], ["idea", "Idea"]);
  const dated = { ...blank, publish_date: "2026-11-24" };
  assert.equal(stageOf(dated), "Idea", "a proposed date alone doesn't start it (PR 10: her yes does)");
  assert.deepEqual([whoseMove(dated, [], NOW).who, whoseMove(dated, [], NOW).move], ["idea", "Idea"]);
  assert.equal(stageOf({ ...blank, plan: { approval: { state: "yes" } } }), "Scripting", "her yes");
  assert.equal(stageOf({ ...blank, plan: { format: { pick: "story" } } }), "Scripting", "a format picked");
  assert.equal(stageOf({ ...blank, plan: { approval: { state: "no" } } }), "Idea", "a no stays an idea");
  const started = { ...blank, plan: { script: { lines: { 0: "A line" } } } };
  assert.equal(stageOf(started), "Scripting");
  assert.equal(whoseMove(started, [], NOW).move, "Write it");
  assert.deepEqual(textProgress(started), { filled: 1, total: 8, done: false });
  const lines = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, "line " + i]));
  const written = { ...blank, plan: { script: { lines } } };
  assert.equal(stageOf(written), "Scripting", "every part written is still Writing until it's approved");
  assert.deepEqual([whoseMove(written, [], NOW).who, whoseMove(written, [], NOW).move], ["you", "Approve the post"]);
  const sent = { ...blank, plan: { script: { lines, sent_at: ago(0.1) } } };
  assert.deepEqual([whoseMove(sent, [], NOW).who, whoseMove(sent, [], NOW).move], ["claude", "Review the post"]);
  assert.equal(whoseMove({ ...blank, plan: { script: { lines, sent_at: ago(0.1), review_error: { at: ago(0.05), message: "x" } } } }, [], NOW).who, "you", "an error is hers again");
  const ready = { ...blank, plan: { script: { lines, final_at: ago(0.5) } } };
  assert.equal(stageOf(ready), "Build");
  assert.deepEqual([whoseMove(ready, [], NOW).who, whoseMove(ready, [], NOW).move], ["you", "Ready to post"]);
  assert.equal(statusOf(ready), "editing");
  const sched = { ...ready, schedule: { linkedin: { status: "scheduled", when: "2026-11-30T09:00" } } };
  assert.equal(stageOf(sched), "Scheduled");
  assert.equal(whoseMove(sched, [], NOW).who, "going");
  const out = { ...ready, schedule: { linkedin: { status: "posted", posted_at: "2026-11-04T17:00:00Z" } } };
  assert.equal(stageOf(out), "Posted");
  assert.deepEqual([whoseMove(out, [], NOW).who, whoseMove(out, [], NOW).move], ["going", "Posted"]);
  assert.equal(whoseMove({ ...out, archived: true }, [], NOW).who, "done");
  assert.equal(textProgress({ ...blank, plan: { script: { lines: { 0: "   " } } } }).filled, 0);

  const today = "2026-11-24";
  const video = { id: "v", title: "Reel", destinations: [{ platform: "instagram", account: "wearetenplus" }], publish_date: "2026-11-25", workspace: { how: ["Dylan: say the hook to camera"] } };
  const sp = shootPlan([{ ...ready, publish_date: "2026-11-25" }, { ...dated, id: "d" }, video], today);
  const listed = [...sp.voice, ...sp.camera, ...sp.later, ...sp.filmed].map((x) => x.card.id);
  assert.deepEqual(listed, ["v"]);

  assert.deepEqual(accOf(out), ["dylan-tenplus"]);
  const wk = cadFor([{ card: out, on: "2026-11-03" }], "2026-11-02", { aim_per_week: 7, min_per_week: 3 });
  assert.deepEqual(wk.map((a) => [a.account, a.posted]), [["dylan", 0], ["wearetenplus", 0]]);
}
console.log("ok: LinkedIn text posts");

{
  const now = new Date("2026-11-21T12:00:00Z");
  const beats = [{ beat: "Hook", move: "x", words: "festival boxes" }];
  const plurah = "https://www.tiktok.com/@plurahlabs/video/7637332854426537230";
  const mondays = "https://www.instagram.com/p/DdSCe-5vpbf/";
  assert.ok(sameRefUrl(mondays, "https://instagram.com/reel/DdSCe-5vpbf/?igsh=abc"), "same reel, /p/ vs /reel/ and a query");
  assert.ok(!sameRefUrl(mondays, plurah));
  let card = { id: "c1", title: "7 days", reference: { structure: beats, structure_from: plurah, refs: [{ url: plurah }, { url: mondays }] } };
  card = { ...card, reference: refsPatch(card, { main: 1 }, now) };
  assert.equal(beatsSource(card).stale, true, "beats from another video than the main one");
  assert.ok(card.reference.structure_stale, "refsPatch marks them");
  assert.match(staleBeatsText([card]), /7 days/);
  const fixed = { ...card, reference: { ...card.reference, structure_from: mondays } };
  assert.equal(beatsSource(fixed).stale, false);
  assert.equal(staleBeatsText([fixed]), "");
  let old = { reference: { structure: beats, refs: [{ url: plurah }, { url: mondays }] } };
  assert.equal(beatsSource({ reference: { ...old.reference, refs: [{ url: plurah, main: true }] } }).stale, false, "unknown source, main never changed");
  old = { reference: refsPatch(old, { main: 1 }, now) };
  assert.equal(beatsSource(old).stale, true, "main picked after the beats were mapped");
  assert.equal(beatsSource({ reference: { structure: beats, structure_from: plurah, refs: [{ url: mondays }] } }).stale, false);
  assert.equal(beatsSource({ reference: { refs: [{ url: mondays, main: true }] } }).stale, false);
  let back = { reference: { structure: beats, structure_from: plurah, structure_stale: "x", refs: [{ url: plurah }, { url: mondays, main: true }] } };
  back = { reference: refsPatch(back, { main: 0 }, now) };
  assert.equal(back.reference.structure_stale, undefined);
  assert.equal(beatsSource(back).stale, false);
  console.log("ok   whose beats: stale when the main reference isn't the beats' video");
}

{
  const card = { reference: { structure: [{ beat: "A", move: "a" }, { beat: "B", move: "b" }] },
    plan: { script: { lines: { 0: "line a", 1: "line b" }, broll: { 0: "kitchen", 1: "whiteboard" }, review: { lines: {}, broll: { 1: "close on the board" } } } } };
  assert.equal(scriptBeats(card)[1].broll, "whiteboard");
  const ins = insertBeat(card, -1, { beat: "New" });
  assert.deepEqual(ins.plan.script.broll, { 1: "kitchen", 2: "whiteboard" }, "B-roll moves with its beat");
  assert.deepEqual(ins.plan.script.review.broll, { 2: "close on the board" });
  const rm = removeBeat(card, 0);
  assert.deepEqual(rm.plan.script.broll, { 0: "whiteboard" });
  assert.deepEqual(rm.plan.script.review.broll, { 0: "close on the board" });
  const it = shootItem({ ...card, title: "x" });
  assert.equal(it.sayBeats[0].broll, "kitchen", "Shoot shows the B-roll beside the line");
  console.log("ok   B-roll per beat");
}

{
  const card = { reference: { structure: [{ beat: "A", move: "a" }, { beat: "B", move: "b" }] },
    plan: { script: { lines: {}, broll: { 1: "board" }, broll_meta: { 1: { by: "hendra", at: "x" } }, broll_history: { 1: [{ text: "old", by: "dylan", at: "y" }] } } } };
  const ins = insertBeat(card, -1, { beat: "New" });
  assert.deepEqual(Object.keys(ins.plan.script.broll_meta), ["2"]);
  assert.deepEqual(Object.keys(ins.plan.script.broll_history), ["2"]);
  const rm = removeBeat(card, 0);
  assert.equal(rm.plan.script.broll_meta[0].by, "hendra");
  assert.equal(rm.plan.script.broll_history[0][0].text, "old");
  console.log("ok   B-roll history moves with its beat");
}



{
  const { isCarousel, stageOf: st, whoseMove: wm, dropAction: drop } = await import("../src/lib/contentCards.js");
  const { refNumbers: nums, refKind, slideSets, photoList, briefRefs: refsOf } = await import("../src/lib/contentView.js");
  const struct = [{ beat: "The big number", move: "One real number" }, { beat: "The ask", move: "One question" }];
  const car = (x = {}) => ({ id: "k", format_id: "photo-carousel", destinations: [{ platform: "instagram" }], reference: { url: "https://www.instagram.com/p/abc/", structure: struct }, ...x });
  assert.equal(isCarousel(car()), true);
  assert.equal(isCarousel({ ...car(), destinations: [{ platform: "linkedin" }] }), false, "LinkedIn wins");
  assert.equal(isCarousel({ format_id: "reels-talking" }), false);
  assert.equal(st(car()), "Scripting");
  assert.equal(st(car({ plan: { shots: [{ text: "x" }] } })), "Scripting", "a shot list doesn't move a carousel");
  assert.equal(st(car({ plan: { script: { final_at: "2026-11-20" } } })), "Shot Plan");
  assert.equal(st(car({ plan: { script: { final_at: "2026-11-20" }, build: { at: "2026-11-20" } } })), "Shot Plan", "no build step without slides");
  assert.equal(st(car(), [{ label: "v1 · slide 1" }]), "Build");
  assert.equal(wm(car({ plan: {} })).move, "Write your slides");
  assert.equal(wm(car({ plan: { script: { sent_at: "2026-11-20" } } })).move, "Review the slides");
  assert.equal(wm(car({ plan: { script: { sent_at: "2026-11-20", review: { at: "2026-11-20" } } } })).move, "Approve the slides");
  assert.deepEqual([wm(car({ plan: { script: { final_at: "2026-11-20" } } })).who, wm(car({ plan: { script: { final_at: "2026-11-20" } } })).move], ["you", "Add the photos"]);
  assert.equal(wm(car({ plan: { script: { final_at: "2026-11-20" }, build: { at: "2026-11-21" } } })).move, "Build the slides");
  const v = [{ label: "v1 · slide 1" }];
  assert.deepEqual([wm(car({ plan: { script: { final_at: "x" } } }), v).who, wm(car({ plan: { script: { final_at: "x" } } }), v).move], ["you", "Check the slides"]);
  assert.equal(wm(car({ review: { status: "changes" }, plan: { script: { final_at: "x" } } }), v).move, "Make Dylan's changes");
  assert.deepEqual(drop(car(), [], "Shot Plan").jump, ["cc-photos", "cc-beats"]);
  assert.match(drop(car(), [], "Shot Plan").msg, /Approve slides/);
  assert.match(drop(car({ plan: { script: { final_at: "x" } } }), [], "Build").msg, /Claude uploads the finished slides/);
  assert.equal(drop({ reference: { url: "https://x.com/" } }, [], "Shot Plan").msg, "Press Approve script beside Send to Claude and it moves to Shot Plan.", "a reel's message is unchanged");
  assert.deepEqual(nums({ likes: 324, comments: 66, multiple: 5 }), [["Likes", "324"], ["Comments", "66"], ["Against its median", "5x"]]);
  assert.deepEqual(nums({ comments: 51, median_comments: 24, multiple: 2 }), [["Comments", "51"], ["Against its median", "2x"], ["Usual comments", "24"]]);
  assert.deepEqual(nums({ views: 1000, multiple: 3 }), [["Views", "1,000"], ["Against its median", "3x"]], "a video's numbers are unchanged");
  assert.deepEqual(refsOf({ reference: { url: "https://www.instagram.com/p/x/", comments: 51, median_comments: 24, multiple: 2, why_it_works: "a milestone" } }).map((r) => [r.comments, r.median_comments]), [[51, 24]], "the single top-level reference keeps its comments");
  assert.equal(refKind({ url: "https://www.instagram.com/p/abc/" }), "carousel");
  assert.equal(refKind({ url: "https://www.instagram.com/goodgirlsnacks/p/abc/" }), "carousel");
  assert.equal(refKind({ url: "https://www.tiktok.com/@x/photo/123" }), "carousel");
  assert.equal(refKind({ url: "https://www.tiktok.com/@x/video/123" }), "video");
  assert.equal(refKind({ url: "https://www.instagram.com/reel/abc/" }), "video");
  assert.equal(refKind({ url: "https://example.com/", views: 10 }), "video");
  assert.equal(refKind({ url: "https://example.com/", comments: 10 }), "carousel");
  assert.equal(refKind({ url: "https://www.instagram.com/reel/abc/", format: "carousel" }), "carousel", "what it says it is wins");
  assert.equal(refKind({ url: "https://example.com/" }), null);
  const sets = slideSets({ versions: [
    { id: "a", label: "v2 · slide 2", src: "https://m/2b.jpg", built_at: "2026-11-21T10:00:00Z" },
    { id: "b", label: "v2 · slide 1", src: "https://m/1b.jpg", built_at: "2026-11-21T10:00:00Z" },
    { id: "c", label: "v1 · slide 1", url: "https://m/1.jpg", built_at: "2026-11-20T10:00:00Z" },
  ] });
  assert.deepEqual(sets.map((x) => [x.round, x.slides.map((s) => s.n)]), [["v2", [1, 2]], ["v1", [1]]]);
  assert.equal(sets[1].slides[0].src, "https://m/1.jpg", "a slide stored by url plays from it");
  assert.deepEqual(slideSets({ versions: [] }), []);
  const pl = photoList({ reference: { structure: struct }, plan: { script: { lines: { 0: "$100,000" }, broll: { 1: "Us at the warehouse" } } } });
  assert.deepEqual(pl.map((p) => [p.n, p.slide, p.words, p.photo]), [[1, "The big number", "$100,000", ""], [2, "The ask", "", "Us at the warehouse"]]);
  console.log("ok   a photo carousel: stage, whose move, the Board's drop, reference numbers, slides and photos");
}

{
  const { postRules, isHouseRule, HOUSE_RULES } = await import("../src/lib/houseRules.js");
  assert.equal(isHouseRule("No text over your face"), true);
  assert.equal(isHouseRule("  no TEXT over your   face "), true);
  assert.equal(isHouseRule('Saying what kava does is fine. No health claims. Never “alcohol alternative”'), true);
  assert.deepEqual(postRules([...HOUSE_RULES, "Under 15 seconds", "", null]), ["Under 15 seconds"]);
  assert.deepEqual(postRules(undefined), []);
  console.log("ok   house rules: hidden from the card's rules box, post-only rules kept");
}

{
  const { normGaps, gapsPatch, dismissGapPatch, openGaps, gapText, gapKey } = await import("../src/lib/brollGaps.js");
  const brief = { gaps: [{ n: 5, line: "barcode line", wanted: "A barcode label next to a can.", from: "claude" }, { n: 4, line: "board line", wanted: "hand writing on a whiteboard", from: "dylan" }, { n: 4, line: "dup" }, { n: 0 }, "x"] };
  assert.deepEqual(normGaps(brief).map((g) => [g.n, g.from]), [[4, "dylan"], [5, "claude"]], "by line, each once, bad rows out");
  assert.equal(normGaps([{ n: 2, from: "who" }])[0].from, "line");
  const plan = { script: { lines: { 0: "hers" }, broll: { 0: "NONE" } }, build: { at: "x", takes: [{ clip_id: "a" }] } };
  const p1 = gapsPatch(plan, brief, "2026-11-24T10:00:00Z");
  assert.deepEqual(p1.script, plan.script, "her script fields are never touched");
  assert.deepEqual(p1.build.takes, plan.build.takes);
  assert.equal(p1.build.broll_gaps.length, 2);
  const card = { plan: p1 };
  assert.deepEqual(openGaps(card).map(gapText), ["No clip for line 4 · wanted: hand writing on a whiteboard", "No clip for line 5 · wanted: A barcode label next to a can"]);
  const p2 = dismissGapPatch(p1, openGaps(card)[0]);
  assert.deepEqual(p2.build.broll_gaps_dismissed, ["4|hand writing on a whiteboard"]);
  assert.equal(dismissGapPatch(p2, openGaps(card)[0]), null, "a ✕ twice changes nothing");
  assert.deepEqual(openGaps({ plan: p2 }).map((g) => g.n), [5]);
  const p3 = gapsPatch(p2, [{ n: 4, line: "board line", wanted: "hand writing on a whiteboard" }, { n: 4, line: "x", wanted: "other" }]);
  assert.deepEqual(openGaps({ plan: p3 }), []);
  assert.deepEqual(openGaps({ plan: gapsPatch(p2, [{ n: 4, wanted: "a different shot" }]) }).map(gapKey), ["4|a different shot"]);
  assert.deepEqual(openGaps({ plan: {} }), []);
}

{
  const { downloadHref, cutFileName } = await import("../src/lib/contentView.js");
  const pub = "https://x.supabase.co/storage/v1/object/public/content-media/cards/a/v3.mp4";
  assert.equal(downloadHref(pub, "seven-days-v3.mp4"), pub + "?download=seven-days-v3.mp4");
  assert.equal(downloadHref("https://cdn.example.com/a.mp4", "x.mp4"), "https://cdn.example.com/a.mp4");
  assert.equal(downloadHref("cards/a/v3.mp4", "x"), null);
  assert.equal(cutFileName({ title: "7 days until production!" }, { label: "v3 · final", src: pub }), "7-days-until-production-v3-final.mp4");
  assert.equal(cutFileName({ id: "abc" }, { src: "https://x/y.MOV?t=1" }), "abc.mov");
  console.log("ok   Download video: Supabase links download under the post's name");
}

{
  const { weekStatus } = await import("../src/lib/contentView.js");
  const T = "2026-11-25";
  const li = { publish_date: "2026-11-25", destinations: [{ platform: "linkedin" }], schedule: { linkedin: { status: "posted", url: "https://lnkd.in/x" } } };
  assert.equal(weekStatus(li, T).state, "posted");
  const reel = { publish_date: "2026-11-25", destinations: [{ platform: "instagram" }, { platform: "tiktok" }], schedule: { instagram: { status: "posted", posted_at: "2026-11-25T10:00" } } };
  const p = weekStatus(reel, T);
  assert.deepEqual([p.state, p.label, p.left], ["part", "Posted on Instagram", ["TikTok"]]);
  assert.equal(weekStatus({ ...reel, schedule: { tiktok: { status: "scheduled", when: "2026-11-26T09:00" } } }, T).state, "scheduled");
  assert.equal(weekStatus({ ...reel, schedule: {} }, T).state, "todo");
  assert.equal(weekStatus({ ...reel, publish_date: "2026-11-23", schedule: {} }, T).state, "late");
  console.log("ok: week strip status");
}





{
  assert.equal(btsOf({ plan: {} }), null);
  assert.equal(btsAnswered({ plan: { bts: { state: "maybe" } } }), false, "an unknown state isn't an answer");
  const done = btsPatch({ pillar: "building" }, "done", "dylan", "2026-11-30T20:00:00Z");
  assert.deepEqual(done, { pillar: "building", bts: { state: "done", by: "dylan", at: "2026-11-30T20:00:00Z" } });
  assert.equal(btsAnswered({ plan: btsPatch({}, "skip", "hendra") }), true, "Skip this time counts as an answer");
  assert.deepEqual(btsPatch(done, "", "dylan"), { pillar: "building" }, "Change takes it off and keeps the rest");
  assert.equal(btsBefore({ plan: {} }).bts, BTS_REMINDER, "Before you film reminds whoever isn't on camera");
  console.log("ok: BTS photos: done or skip, Change clears it, Before you film carries the reminder");
}
