import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COLUMNS, columnOf, nextJob, buildTag, jobRow, jobPill, openJob, stuckJobs, OS_KINDS, WORKER_KINDS } from "../lib/stages.js";
import { bookingsFor, networksFor, connectorInstructions, bookedSlot } from "../lib/metricool.js";
import { beatLines, brollFor, briefFor, wantedFor, minFit, oneClipPerVideo, cutCheck, timelineWords, planPrompt } from "../lib/editBrief.js";
import { assFile, ffmpegArgs, clampY } from "../lib/render.js";
import { reviewPrompt } from "../lib/gemini.js";
import { lookPrompt, lookContent, normalizeLook, applyLook, lookCandidates, lookBrief, pickBroll, brollReport, brollTable, anthropicAsk, LOOK_SCHEMA, LOOK_SYSTEM, LOOK_MODEL } from "../lib/brollLook.js";
import { uploadFromUrl, ask as askGemini, geminiKey } from "../../src/lib/geminiApi.js";
import { shotPlanHold, shotInput, normalizeShots, shotPlanPatch, reviseHold, reviseInput, proposalPatch, takeProposalPatch, shotsPatch, buildPatch } from "../../src/lib/shotPlan.js";

const now = new Date("2026-11-19T18:00:00Z");
assert.deepEqual(COLUMNS, ["Idea", "Scripting", "Shot Plan", "Build", "Scheduled", "Posted", "Scored"]);
const base = { id: "c1", title: "12 days", plan: { approval: { state: "yes" } } };
assert.equal(nextJob({ id: "x", plan: {} }, now).why, "waiting for her Yes on Ideas");
assert.equal(nextJob(base, now).job, "find_refs");
assert.match(nextJob(base, now).where, /Apify.*\+ Ref/);
const withRef = { ...base, reference: { url: "https://www.tiktok.com/@a/video/1" } };
assert.equal(columnOf(withRef), "Scripting");
assert.equal(nextJob(withRef, now).job, "write");
const written = { ...withRef, plan: { ...withRef.plan, script: { lines: { 0: "We're 12 days out" } } } };
assert.equal(nextJob(written, now).job, "review_script");
assert.equal(nextJob(written, now).ready, false);
const final = { ...written, plan: { ...written.plan, script: { ...written.plan.script, sent_at: "x", review: { at: "y" }, final_at: "z" } } };
assert.equal(columnOf(final), "Shot Plan");
assert.equal(nextJob(final, now).job, "shot_plan");
const approvedEarly = { ...written, plan: { ...written.plan, script: { ...written.plan.script, final_at: "z" } } };
assert.equal(nextJob(approvedEarly, now).job, "shot_plan");
const planned = { ...final, plan: { ...final.plan, shots: [{ n: 1 }] } };
assert.equal(columnOf(planned), "Shot Plan");
assert.equal(nextJob(planned, now).job, "film");
assert.equal(nextJob({ ...planned, plan: { ...planned.plan, needs_done: true } }, now).job, "film");
const filmed = { ...planned, plan: { ...planned.plan, build: { at: "2026-11-19T17:00:00Z", takes: [{ clip_id: "drive-1" }] } } };
assert.equal(columnOf(filmed), "Build");
assert.equal(nextJob(filmed, now).job, "edit");
const built = { ...filmed, versions: [{ label: "v1", gemini: { overall: 8 } }], review: { status: "review" } };
assert.equal(columnOf(built), "Build");
assert.equal(nextJob(built, now).job, "watch");
assert.deepEqual(buildTag(built), { text: "Built ✓", tone: "teal", loud: true });
assert.equal(buildTag({ ...built, versions: [{ label: "v1" }] }).text, "Built · Gemini not run");
assert.equal(nextJob({ ...built, versions: [{ label: "v1" }] }, now).job, "gemini_check");
const changes = { ...built, review: { status: "changes", asks: ["fix the cover"], rounds: [{ status: "changes" }] } };
assert.equal(nextJob(changes, now).job, "edit");
assert.equal(buildTag(changes).text, "Editing · round 2");
const approved = { ...built, review: { status: "approved" } };
assert.equal(nextJob(approved, now).job, "schedule");
assert.match(nextJob(approved, now).where, /Metricool connector/);
assert.equal(nextJob({ ...approved, schedule: { tiktok: { status: "scheduled" } } }, now).job, "post_check");
assert.equal(nextJob({ ...approved, schedule: { tiktok: { status: "posted", posted_at: "2026-11-10T10:00:00-08:00" } } }, now).ready, true);

{
  const f = { ...filmed, id: "c1" };
  const row = jobRow(f, "edit", { by: "dylan" });
  assert.deepEqual(row, { card_id: "c1", kind: "edit", status: "queued", runs: "worker", version_id: null, requested_by: "dylan", note: null });
  assert.equal(jobRow(f, "watch"), null);
  const unchecked = { ...built, id: "c2", versions: [{ id: "v9", label: "v1" }] };
  assert.equal(jobRow(unchecked, "gemini_check").version_id, "v9");
  const q = [{ id: "j1", card_id: "c1", kind: "edit", status: "queued", runs: "worker", created_at: "2026-11-19T10:00:00Z" }];
  assert.equal(openJob("c1", "edit", q).id, "j1");
  assert.deepEqual(jobPill("c1", q, now), { job: q[0], tone: "amber", text: "Edit waiting for the worker" });
  assert.equal(jobPill("c1", [{ ...q[0], result: { session_url: "https://claude.ai/code/session_1" } }], now).text, "Edit starting…");
  assert.equal(jobPill("c1", [{ ...q[0], status: "done" }], now), null);
  assert.equal(jobPill("c1", [{ ...q[0], status: "failed", note: "no takes", finished_at: "2026-11-19T11:00:00Z" }], now).detail, "no takes");
  assert.equal(jobPill("c1", [{ ...q[0], status: "failed", finished_at: "2026-11-10T11:00:00Z" }], now), null);
  assert.deepEqual(stuckJobs(q, now).map((j) => j.id), ["j1"]);
  assert.deepEqual(stuckJobs(q, new Date("2026-11-19T12:00:00Z")), []);
  assert.deepEqual(OS_KINDS, ["shot_plan", "gemini_check"]);
  assert.deepEqual(WORKER_KINDS, ["edit", "schedule", "post_check", "score"]);
}

{
  const card = { id: "s", title: "Twelve days", reference: { structure: [{ beat: "Hook", move: "a number", words: "10 years" }, { beat: "Ask" }], refs: [{ url: "https://www.tiktok.com/@a/video/1", main: true, notes: "fast cuts" }] },
    plan: { script: { lines: { 0: "12 days to our first run.", 1: "Pear or Lime?" }, final_at: "2026-11-19" } } };
  assert.equal(shotPlanHold(card), null);
  assert.equal(shotPlanHold({ ...card, plan: { ...card.plan, script: { lines: card.plan.script.lines } } }), "The script isn't Final yet");
  assert.equal(shotPlanHold({ ...card, plan: { ...card.plan, shots: [{ text: "x" }] } }), "It already has a shot plan");
  const inp = shotInput(card);
  assert.deepEqual(inp.beats.map((b) => b.her_line), ["12 days to our first run.", "Pear or Lime?"]);
  assert.equal(inp.main_reference.her_notes, "fast cuts");
  assert.ok(inp.rules.some((r) => /vertical/.test(r)));
  assert.equal(normalizeShots({ shots: [{ clip: "A", text: "" }] }), null);
  const out = normalizeShots({ summary: "Kitchen, morning light", shots: [{ clip: "A-roll", text: "Face to camera", audio: "12 days…" }], needs_from_dylan: ["a can"] });
  const p = shotPlanPatch(card, out, now);
  assert.equal(p.shots.length, 1);
  assert.equal(p.script.final_at, "2026-11-19");
  assert.deepEqual([p.summary, p.needs_from_dylan, p.shot_plan_by], ["Kitchen, morning light", ["a can"], "claude"]);
  assert.equal(shotPlanPatch({ ...card, plan: { ...card.plan, shots: [{ text: "hers" }] } }, out), null);
  assert.equal(shotPlanPatch({ ...card, plan: { ...card.plan, summary: "Mine" } }, out).summary, "Mine");
}

{
  const card = { id: "s", plan: { script: { final_at: "z" }, shots: [{ clip: "A", text: "Face to camera", audio: "12 days" }, { clip: "B", text: "Pour the can", audio: "" }] } };
  assert.equal(reviseHold(card), null);
  assert.equal(reviseHold({ plan: {} }), "There's no shot plan to revise yet");
  assert.match(reviseHold({ plan: { ...card.plan, build: { at: "x" } } }), /approved to build/);
  assert.deepEqual(reviseInput(card, "shorter").shot_plan_now.shots.map((x) => x.n), [1, 2]);
  assert.equal(reviseInput(card, "").what_she_wants_changed, "Make it better; say what you changed.");
  const out = normalizeShots({ summary: "Kitchen", shots: [{ clip: "A", text: "Face to camera, closer" }], needs_from_dylan: [] });
  const p = proposalPatch(card, out, { ask: "tighter", note: "Cut shot 2" }, now);
  assert.equal(p.shots.length, 2);
  assert.deepEqual([p.shot_proposal.shots.length, p.shot_proposal.ask, p.shot_proposal.note], [1, "tighter", "Cut shot 2"]);
  const taken = takeProposalPatch({ plan: p });
  assert.deepEqual([taken.shots.length, taken.shots_prev.length, "shot_proposal" in taken], [1, 2, false]);
  assert.equal(takeProposalPatch(card), null);
  assert.deepEqual(shotsPatch(card, [{ clip: "", text: "" }, { clip: "C", text: " New " }]).shots, [{ clip: "C", text: "New", audio: "" }]);
  assert.equal(buildPatch(card, { takes: [] }), null);
  const b = buildPatch(card, { takes: [{ clip_id: "drive-1", file: "IMG_1.MOV" }, { file: "x" }], note: " louder ", by: "dylan" }, now);
  assert.deepEqual([b.build.takes, b.build.note, b.build.by, b.needs_done, !!b.approved_at], [[{ clip_id: "drive-1", file: "IMG_1.MOV", drive_id: null }], "louder", "dylan", true, true]);
}

{
  assert.equal(geminiKey({ GOOGLE_API_KEY: "g" }), "g");
  assert.equal(geminiKey({ GEMINI_API_KEY: "a", GOOGLE_API_KEY: "g" }), "a");
  const calls = [];
  const fake = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const H = (h) => ({ get: (k) => h[k.toLowerCase()] ?? null });
    if (String(url).startsWith("https://store/")) return { ok: true, status: 200, body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2, 3])); c.close(); } }), headers: H({ "content-length": "3", "content-type": "video/mp4" }) };
    if (/upload\/v1beta\/files$/.test(url)) return { ok: true, status: 200, headers: H({ "x-goog-upload-url": "https://up/1" }) };
    if (url === "https://up/1") return { ok: true, status: 200, json: async () => ({ file: { name: "files/1", uri: "gs://1", state: "ACTIVE", mimeType: "video/mp4" } }) };
    if (/generateContent/.test(url)) return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "1) none\n2) overall 8/10\n3) ready to post: yes" }] } }] }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const f = await uploadFromUrl("https://store/content-media/cuts/v1.mp4", { key: "k", fetchImpl: fake, waitMs: 0 });
  assert.deepEqual(f, { name: "files/1", uri: "gs://1", mimeType: "video/mp4" });
  const up = calls.find((c) => c.url === "https://up/1");
  assert.equal(up.init.duplex, "half");
  assert.equal(up.init.headers["Content-Length"], "3");
  assert.equal(calls[1].init.headers["X-Goog-Upload-Header-Content-Length"], "3");
  const r = await askGemini([f], "check", { key: "k", model: "m", fetchImpl: fake });
  assert.match(r.text, /ready to post: yes/);
  await assert.rejects(uploadFromUrl("https://nope/x.mp4", { key: "k", fetchImpl: fake }), /Couldn't read the cut/);
}

const card = { ...approved, caption: "12 days to go.", hashtags: "#kava", pinned: "Pear or Lime?", publish_date: "2026-11-20",
  schedule: { youtube: { status: "none", note: "not posting here" }, tiktok: { when: "2026-11-20T08:00" } }, destinations: [{ platform: "instagram" }, { platform: "tiktok" }, { platform: "youtube" }] };
assert.deepEqual(networksFor(card), ["instagram", "tiktok"]);
const r = bookingsFor(card, { label: "v3" }, { publicUrl: "https://x.supabase.co/storage/v1/object/public/content-media/12/v3.mp4" });
assert.equal(r.ok, true);
assert.deepEqual(r.bookings.map((b) => [b.network, b.brandId, b.autoPublish, b.publicationDate.dateTime]), [["instagram", 6462128, false, "2026-11-20T13:00:00"], ["tiktok", 6462234, false, "2026-11-20T08:00:00"]]);
assert.equal(r.bookings[0].instagramData.collaborators[0].username, "wearetenplus");
assert.equal(r.bookings[0].text, "12 days to go.\n\n#kava");
assert.match(connectorInstructions(card, r), /createScheduledPost/);
const held = bookingsFor({ ...card, review: { status: "review" } }, null, {});
assert.equal(held.ok, false);
assert.deepEqual(held.bookings, []);
assert.match(held.holds.join(" "), /hasn't approved/);
assert.match(connectorInstructions(card, held), /^Don't book/);
assert.equal(bookedSlot({ note: "x" }, { when: "2026-11-20T08:00", metricoolId: "9", autoPublish: false }).mode, "reminder");

const footage = [
  { clip_id: "a", tags: ["kitchen", "pear", "can"], usable: true, detail: { description: "Hands open a Pear can in the kitchen", title: "pear can" } },
  { clip_id: "b", tags: ["trade show", "booth"], usable: true, detail: { description: "Crowd at the booth" } },
  { clip_id: "c", tags: ["pear"], usable: false, detail: {} },
  { clip_id: "d", tags: ["pear"], detail: { is_self: true } },
];
const bcard = { ...filmed, reference: { structure: [{ beat: "Hook" }, { beat: "Product" }], refs: [{ url: "https://r/1", main: true, notes: "fast cuts" }] },
  plan: { ...filmed.plan, script: { ...filmed.plan.script, lines: { 1: "Real pear in every can", 0: "We're 12 days out" } } } };
assert.deepEqual(beatLines(bcard).map((b) => [b.n, b.beat]), [[1, "Hook"], [2, "Product"]]);
assert.deepEqual(brollFor({ beat: "Product", line: "Pear cans in the kitchen" }, footage).candidates.map((x) => x.clip_id), ["a"]);
assert.deepEqual(brollFor({ beat: "Product", line: "Real pear in every can" }, footage).candidates, []);
assert.equal(brollFor({ line: "Real pear in every can" }, footage).from, "line");
const brief = briefFor(bcard, { footage, rules: "RULES" });
assert.deepEqual(brief.holds, []);
assert.equal(brief.mainRef.notes, "fast cuts");
assert.match(planPrompt(brief, ["take1.mov"]), /Never cut a word short/);
assert.match(planPrompt(brief, ["take1.mov"]), /no candidate clips gets NO cutaway/);
assert.doesNotMatch(planPrompt(brief, ["take1.mov"]), /always has people/);

{
  const lib = [
    { clip_id: "wb", tags: ["whiteboard", "marker"], usable: true, detail: { description: "A hand writing on a whiteboard with a marker" } },
    { clip_id: "cans", tags: ["pear", "can", "kitchen"], usable: true, detail: { description: "Pear cans on the kitchen counter" } },
    { clip_id: "boxes", tags: ["boxes", "tape"], usable: true, detail: { description: "Taping boxes in the garage, two people packing" } },
    { clip_id: "me", tags: ["whiteboard", "marker", "talking"], usable: true, detail: { description: "Dylan at the whiteboard talking to camera", is_self: true } },
    { clip_id: "raw", tags: [], detail: { description: "whiteboard marker" } },
  ];
  const card = { id: "k", plan: { script: { final_at: "x", lines: { 0: "We planned the whole launch on a whiteboard.", 1: "Then we packed every box by hand.", 2: "Pear is the favourite." },
    broll: { 0: "B-roll (1s): hand writing on a whiteboard", 2: "NONE" }, review: { broll: { 1: "Taping boxes shut, close on the tape", 2: "pear can on the counter" } } } } };
  assert.deepEqual(wantedFor(card, 0, "We planned the whole launch on a whiteboard."), { wanted: "Hand writing on a whiteboard", from: "dylan", none: false });
  assert.equal(wantedFor(card, 1, "x").from, "claude");
  assert.deepEqual(wantedFor({ plan: { script: {} } }, 0, "Pear is the favourite"), { wanted: "Pear is the favourite", from: "line", none: false });
  for (const t of ["NONE", "  none ", "No b-roll", "no broll"]) assert.equal(wantedFor({ plan: { script: { broll: { 0: t } } } }, 0, "pear can").none, true, t);
  const b = briefFor(card, { footage: lib });
  assert.deepEqual(b.beats.map((x) => [x.n, x.from, x.none, x.broll.map((c) => c.clip_id)]), [[1, "dylan", false, ["wb"]], [2, "claude", false, ["boxes"]], [3, "dylan", true, []]]);
  assert.deepEqual(b.gaps, []);
  assert.match(planPrompt(b, ["t.mov"]), /"n":3,"none":true/);
  assert.ok(!b.beats.flatMap((x) => x.broll).some((c) => c.clip_id === "me" || c.clip_id === "raw"));
  assert.equal(minFit(["whiteboard"]), 1); assert.equal(minFit(["pear", "cans"]), 1); assert.equal(minFit(["hand", "writing", "whiteboard"]), 2);
  const weak = { id: "w", plan: { script: { final_at: "x", lines: { 0: "Our first kitchen test went badly wrong" } } } };
  assert.deepEqual(brollFor({ line: "Our first kitchen test went badly wrong" }, lib).candidates, []);
  const wb = briefFor(weak, { footage: lib });
  assert.deepEqual(wb.gaps, [{ n: 1, line: "Our first kitchen test went badly wrong", wanted: "Our first kitchen test went badly wrong", from: "line" }]);
  assert.deepEqual(brollFor({ from: "dylan", wanted: "whiteboard", none: false }, lib).candidates.map((c) => c.clip_id), ["wb"]);
  const air = [{ clip_id: "plane", tags: ["airplane", "boarding"], usable: true, detail: { description: "Boarding airplane, slow pull back, close on the ramp" } }];
  assert.deepEqual(brollFor({ from: "claude", wanted: "Slow pull back on the crammed whiteboard, close on the GTIN note", none: false }, air).candidates, []);
  const usedLib = [
    { clip_id: "usedBest", tags: ["whiteboard", "marker", "hand"], usable: true, detail: { description: "hand writing on whiteboard", used: [{ card: "other", at: "2026-11-20T10:00:00Z", label: "v1" }] } },
    { clip_id: "fresh", tags: ["whiteboard", "hand"], usable: true, detail: { description: "a whiteboard", used: [] } },
  ];
  const ordered = brollFor({ from: "dylan", wanted: "hand writing on a whiteboard with a marker", none: false }, usedLib).candidates;
  assert.deepEqual(ordered.map((c) => [c.clip_id, c.uses]), [["fresh", 0], ["usedBest", 1]]);
  {
    const cid = "11111111-2222-3333-4444-555555555555";
    const lib3 = [
      { clip_id: "libBest", tags: ["whiteboard", "marker", "hand", "writing"], usable: true, detail: { description: "hand writing on a whiteboard with a marker" } },
      { clip_id: "take1", tags: ["whiteboard"], usable: true, detail: { description: "the board" } },
      { clip_id: "take2", tags: ["kitchen", "talking"], usable: true, detail: { description: "Dylan talking to camera", is_self: true } },
      { clip_id: "upl", tags: null, detail: { for_card: cid } },
      { clip_id: "other", tags: null, detail: { for_card: "99999999-2222-3333-4444-555555555555" } },
    ];
    const c3 = { id: cid, plan: { build: { takes: [{ clip_id: "take1" }, { clip_id: "take2" }] }, script: { final_at: "x", lines: { 0: "Every task went on the board." }, broll: { 0: "hand writing on the whiteboard with a marker" } } } };
    const b3 = briefFor(c3, { footage: lib3 });
    assert.deepEqual(b3.beats[0].broll.map((c) => [c.clip_id, !!c.own, !!c.untagged]), [["take1", true, false], ["upl", true, true], ["libBest", false, false]]);
    assert.ok(!b3.beats[0].broll.some((c) => c.clip_id === "take2" || c.clip_id === "other"));
    assert.deepEqual(b3.gaps, []);
    const c4 = { ...c3, plan: { ...c3.plan, script: { ...c3.plan.script, broll: { 0: "none" } } } };
    assert.deepEqual(briefFor(c4, { footage: lib3 }).beats[0].broll, []);
  }
  assert.deepEqual(brollFor({ from: "dylan", wanted: "whiteboard", none: false }, [{ clip_id: "ph", tags: ["whiteboard"], usable: true, detail: { kind: "photo", description: "whiteboard" } }]).candidates, []);
  assert.deepEqual(brollFor({ from: "dylan", wanted: "sunset over the ocean waves", none: false }, lib).candidates, []);
}
assert.deepEqual(briefFor({ id: "z" }).holds, ["the script isn't Final", "no lines written"]);

{
  const c = (id, sheet = true, extra = {}) => ({ clip_id: id, title: id + " title", sheet: sheet ? `footage-sheets/${id}.jpg` : null, ...extra });
  const beat = { n: 4, line: "Tick every box on this board.", wanted: "Your hand uncapping the marker", from: "claude", broll: [c("a"), c("b", false), c("c"), c("d"), c("e"), c("f"), c("g")] };
  const { look, noSheet } = lookCandidates(beat);
  assert.deepEqual(look.map((x) => x.clip_id), ["a", "c", "d", "e", "f"]);
  assert.deepEqual(noSheet.map((x) => x.clip_id), ["b"]);
  const p = lookPrompt(beat, look);
  assert.match(p, /Line 4, said by Dylan: "Tick every box on this board\."/);
  assert.match(p, /Shot wanted over it \(Claude's idea\): Your hand uncapping the marker/);
  assert.match(p, /a, c, d, e, f$/);
  assert.match(lookPrompt({ ...beat, from: "line" }, look), /no shot written/);
  const content = lookContent(beat, look, (path) => "https://x.supabase.co/storage/v1/object/public/content-assets/" + path);
  assert.equal(content.filter((x) => x.type === "image").length, 5);
  assert.equal(content[2].source.url, "https://x.supabase.co/storage/v1/object/public/content-assets/footage-sheets/a.jpg");
  assert.match(LOOK_SYSTEM, /Dylan talking to camera/);
  assert.equal(LOOK_MODEL, "claude-haiku-5-5");
  assert.deepEqual(LOOK_SCHEMA.properties.clips.items.required, ["clip_id", "fits", "reason"]);
  const v = normalizeLook({ clips: [{ clip_id: "a", fits: true, reason: "hand uncaps a black marker at whiteboard today ok" }, { clip_id: "zzz", fits: true, reason: "invented" }, { clip_id: "c", fits: false, reason: "empty kitchen counter" }, { clip_id: "a", fits: false }] }, ["a", "c", "d"]);
  assert.deepEqual(Object.keys(v), ["a", "c"]);
  assert.equal(v.a.reason.split(" ").length <= 8, true);
  assert.equal(v.a.fits, true);
  const after = applyLook({ ...beat, broll: look }, v);
  assert.deepEqual(after.broll.map((x) => [x.clip_id, !!x.look]), [["a", true]]);
  assert.deepEqual(after.rejected, [{ clip_id: "c", reason: "empty kitchen counter" }]);
  const brief = { beats: [beat, { n: 1, line: "intro", none: true, broll: [] }, { n: 2, line: "x", wanted: "x", from: "line", broll: [c("h")] }, { n: 3, line: "y", wanted: "y", from: "dylan", broll: [] }, { n: 5, line: "z", wanted: "z", from: "dylan", broll: [c("i", false)] }], gaps: [] };
  const calls = [];
  const ask = async ({ content, schema }) => { calls.push(content.filter((x) => x.type === "image").length); assert.equal(schema, LOOK_SCHEMA); return { clips: content.filter((x) => x.type === "text" && /^Clip /.test(x.text)).map((x) => ({ clip_id: x.text.split(" ")[1], fits: x.text.includes("Clip a"), reason: "r" })) }; };
  const out = await lookBrief(brief, { ask, urlOf: (x) => x });
  assert.deepEqual(calls, [5, 1]);
  assert.deepEqual(out.beats.map((x) => [x.n, x.broll.map((y) => y.clip_id)]), [[4, ["a"]], [1, []], [2, []], [3, []], [5, []]]);
  assert.deepEqual(out.gaps.map((g) => g.n), [2, 3, 5]);
  assert.deepEqual(out.look, { looked: 6, calls: 2, skipped_no_sheet: 2 });
  assert.deepEqual(out.beats[4].no_sheet, ["i"]);
  console.log("ok   the look: top 5 sheets, only given ids, no sheet = not offered, nothing fits = a gap");
}

{
  const { readFileSync } = await import("node:fs");
  const { default: FakeAnthropic } = await import("./stubs/anthropic.mjs");
  const db = JSON.parse(readFileSync(new URL("./stubs/db.json", import.meta.url), "utf8"));
  const card = db.content_cards[0];
  const urlOf = (p) => `https://db.test/content-assets/${p}`;
  const worker = await pickBroll(card, { footage: db.content_footage, rules: "", briefFor, ask: anthropicAsk(new FakeAnthropic()), urlOf });
  assert.deepEqual(worker.beats.map((x) => [x.n, x.none, x.broll.map((c) => c.clip_id)]), [[1, true, []], [2, false, ["take-fit", "wb-fit"]], [3, false, []]]);
  assert.deepEqual(worker.gaps.map((g) => g.n), [3]);
  assert.equal(worker.look.skipped_no_sheet, 1);
  const out = execFileSync(process.execPath, ["--no-warnings", "--import", new URL("./stubs/hook.mjs", import.meta.url).pathname, new URL("../run.mjs", import.meta.url).pathname, "broll", "--card", card.id],
    { env: { ...process.env, SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_KEY: "test", ANTHROPIC_API_KEY: "test" }, encoding: "utf8" });
  const printed = JSON.parse(out.trim().split("\n").pop());
  assert.deepEqual(printed, JSON.parse(JSON.stringify(brollReport(worker))), "run.mjs broll prints exactly the worker's picks and gaps");
  assert.deepEqual(printed.lines[1].picks[1], { clip_id: "wb-fit", title: "IMG_2", link: "https://drive.google.com/file/d/2/view", best_start: 1.5, why: "shows the wanted shot" });
  assert.match(out, /1\. NONE · no cutaway \(Dylan\)/);
  assert.match(out, /★ take-fit/);
  assert.match(out, /Gaps: No clip for line 3/);
  assert.match(out, /1 clip skipped: no contact sheet/);
  assert.match(brollTable(brollReport(worker)), /wanted \(claude\): a barcode label held next to a can/i);
  console.log("ok   run.mjs broll = the cloud edit's brief, line for line");
}

{
  const lib = [
    { clip_id: "board1", tags: ["whiteboard", "marker", "hand"], usable: true, detail: { description: "hand writing on a whiteboard" } },
    { clip_id: "board2", tags: ["whiteboard", "list"], usable: true, detail: { description: "a whiteboard list" } },
    { clip_id: "can1", tags: ["pear", "can", "whiteboard"], usable: true, detail: { description: "a pear can by the whiteboard" } },
  ];
  const card = { plan: { script: { final_at: "x", lines: { 0: "a", 1: "b", 2: "c" }, broll: { 0: "hand writing on the whiteboard", 1: "the whiteboard list", 2: "whiteboard" } } } };
  const b = briefFor(card, { footage: lib });
  const ids = b.beats.flatMap((x) => x.broll.map((c) => c.clip_id));
  assert.equal(new Set(ids).size, ids.length, "no clip is offered on two lines");
  assert.deepEqual(b.beats.map((x) => x.broll.map((c) => c.clip_id)), [["board1"], ["board2"], ["can1"]]);
  const c = (id, score, own) => ({ clip_id: id, score, ...(own ? { own: true } : {}) });
  assert.deepEqual(oneClipPerVideo([{ broll: [c("x", 2)] }, { broll: [c("x", 3)] }]).map((x) => x.broll.map((y) => y.clip_id)), [[], ["x"]]);
  assert.deepEqual(oneClipPerVideo([{ broll: [c("x", 3)] }, { broll: [c("x", 1, true)] }]).map((x) => x.broll.length), [0, 1]);
  assert.deepEqual(oneClipPerVideo([{ broll: [c("x", 2), c("y", 2)] }, { broll: [c("x", 2)] }]).map((x) => x.broll.map((y) => y.clip_id)), [["y"], ["x"]]);
  assert.deepEqual(oneClipPerVideo([{ broll: [c("x", 2)] }, { broll: [c("x", 2)] }]).map((x) => x.broll.length), [1, 0]);
  assert.deepEqual(oneClipPerVideo([{ broll: [c("x", 3), c("y", 1)] }, { broll: [c("y", 1)] }]).map((x) => x.broll.map((y) => y.clip_id)), [["x"], ["y"]]);
  assert.deepEqual(oneClipPerVideo([{ none: true, broll: [] }]), [{ none: true, broll: [] }]);
  const twice = cutCheck({ segments: [{ clip: "t.mov", start: 0, end: 10 }], words: [], broll: [{ clip: "board1", start: 0, end: 1, at: 1 }, { clip: "board1", start: 2, end: 3, at: 5 }] });
  assert.deepEqual(twice.map((i) => i.kind), ["broll_repeat"]);
  assert.match(planPrompt(b, ["t.mov"]), /Never use the same B-roll clip twice/);
  console.log("ok   one clip, one place in the video");
}

const plan = {
  segments: [{ clip: "t1", start: 0.2, end: 2.0 }, { clip: "t2", start: 1.0, end: 3.1 }],
  words: [{ clip: "t1", word: "We're", start: 0.25, end: 0.6 }, { clip: "t1", word: "out", start: 1.5, end: 1.9 },
          { clip: "t2", word: "Real", start: 1.05, end: 1.4 }, { clip: "t2", word: "can", start: 2.9, end: 3.3 }],
  broll: [{ clip: "a", start: 0, end: 1, at: 2.2 }],
};
const issues = cutCheck(plan);
assert.deepEqual(issues.map((x) => x.kind), ["cut_mid_word"]);
assert.match(issues[0].detail, /"can"/);
assert.deepEqual(cutCheck({ ...plan, segments: [plan.segments[0], { clip: "t2", start: 1.0, end: 3.4 }] }).map((x) => x.kind), []);
assert.deepEqual(cutCheck({ segments: [{ clip: "t1", start: 0, end: 2 }], words: [{ clip: "t1", word: "hi", start: 1, end: 1.2 }] }).map((x) => x.kind), ["dead_air", "dead_air"]);
const tw = timelineWords({ ...plan, segments: [plan.segments[0], { clip: "t2", start: 1.0, end: 3.4 }] });
assert.equal(tw.duration, 4.2);
assert.deepEqual(tw.words.map((w) => w.word), ["We're", "out", "Real", "can"]);
assert.equal(tw.words[2].start, 1.85);

assert.equal(clampY(50), 300);
assert.equal(clampY(5000), 1420);
const ass = assFile({ words: tw.words, hook: { text: "12 days out", until: 1 }, y: 600 });
assert.match(ass, /Style: Word,Inter,84,&H00EBF0F5/);
assert.match(ass, /Dialogue: 1,0:00:00.00,0:00:01.00,Hook,,0,0,0,,12 days out/);
assert.ok(!/,We're$/m.test(ass), "a word under the hook isn't captioned twice");
assert.throws(() => ffmpegArgs(plan, { t1: "a.mp4" }, "o.mp4"), /No file for t2, a/);
assert.ok(reviewPrompt({ rules: "R" }).includes("\"Kava gives you a buzz\" is ALLOWED"));

let ffmpeg = true;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { ffmpeg = false; }
if (ffmpeg) {
  const dir = mkdtempSync(join(tmpdir(), "engine-"));
  const mk = (name, hue) => { const p = join(dir, name); execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=s=720x1280:d=4:r=30,hue=h=${hue}`, "-f", "lavfi", "-i", "sine=f=440:d=4", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", p]); return p; };
  const files = { t1: mk("t1.mp4", 0), t2: mk("t2.mp4", 120), a: mk("a.mp4", 240) };
  const assPath = join(dir, "c.ass");
  writeFileSync(assPath, ass);
  const out = join(dir, "out.mp4");
  const p2 = { ...plan, segments: [plan.segments[0], { clip: "t2", start: 1.0, end: 3.4 }] };
  execFileSync("ffmpeg", ffmpegArgs(p2, files, out, { assPath, hookUntil: 1, captionY: 600 }));
  assert.ok(existsSync(out));
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", out]).toString());
  const v = probe.streams.find((s) => s.codec_type === "video");
  assert.deepEqual([v.width, v.height], [1080, 1920]);
  assert.ok(probe.streams.some((s) => s.codec_type === "audio"));
  assert.ok(Math.abs(Number(probe.format.duration) - 4.2) < 0.2, `duration ${probe.format.duration}`);
  console.log("render: 1080x1920, 4.2 s, captions + hook + B-roll cutaway");
} else console.log("render: skipped (no ffmpeg here)");

{
  const car = { id: "k", format_id: "photo-carousel", destinations: [{ platform: "instagram" }], plan: { approval: { state: "yes" }, script: { lines: { 0: "a" }, final_at: "2026-11-20" } }, reference: { url: "https://www.instagram.com/p/x/", structure: [{ beat: "Hook", move: "x" }] }, versions: [] };
  assert.deepEqual([nextJob(car).label, nextJob(car).job], ["Add the photos", "film"]);
  const built = { ...car, versions: [{ label: "v1 · slide 1", gemini: null }] };
  assert.equal(nextJob(built).label, "Check the slides", "no Gemini check on slides");
  assert.deepEqual(buildTag(built), { text: "Slides in ✓", tone: "teal", loud: true });
  assert.deepEqual([nextJob({ ...built, review: { status: "changes", asks: ["x"] } }).label, nextJob({ ...built, review: { status: "changes", asks: ["x"] } }).runs], ["Rebuild the slides", "person"], "never the video editor");
  assert.equal(nextJob({ ...built, review: { status: "approved" } }).job, "schedule");
  console.log("ok   a carousel's jobs");
}
console.log("content-engine: all good");
