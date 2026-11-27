import assert from "node:assert/strict";
import { pipelineJobs, pipelineSummary, JOBS } from "../src/lib/contentPipeline.js";

const now = new Date("2026-11-18T22:00:00Z");
const by = (jobs) => Object.fromEntries(jobs.map((j) => [j.key, j]));

const cards = [
  { id: "a", title: "12 days until our first production run", schedule: { instagram: { status: "posted", posted_at: "2026-11-18T14:50:00-08:00" } }, versions: [] },
  { id: "b", title: "Blake Pitt grilled me", schedule: { tiktok: { status: "posted", posted_at: "2026-11-16T09:00:00-08:00" }, youtube: { status: "none", note: "IG + TikTok only" } }, versions: [] },
  { id: "c", title: "Own boss", schedule: { instagram: { status: "posted", posted_at: "2026-11-08T10:00:00-08:00" }, youtube: { status: "posted", url: "https://youtube.com/shorts/x" } }, versions: [{ gemini: { overall: 8 } }], review: { status: "approved", at: "2026-11-08T17:12:00Z" } },
  { id: "d", title: "Waiting cut", schedule: {}, versions: [{ gemini: null }], review: { status: "review" } },
  { id: "e", title: "Old post", schedule: { instagram: { status: "posted", posted_at: "2026-10-01T10:00:00-07:00" } }, versions: [] },
  { id: "f", title: "Cut card", archived: true, schedule: { instagram: { status: "posted", posted_at: "2026-11-17T10:00:00-08:00" } }, versions: [] },
];
const footage = [{ clip_id: "s1", tags: ["x"], created_at: "2026-11-06T00:56:45Z", detail: {} }];
let j = by(pipelineJobs({ cards, footage, folder: null, resultsAt: "2026-11-11T21:43:36Z", socialDay: null, now }));
assert.deepEqual(Object.keys(j), JOBS.map((x) => x.key).filter((k) => k !== "engine"));
assert.equal(j.broll_in.state, "off");
assert.equal(j.broll_tagged.state, "ok");
assert.equal(j.cuts_on_cards.state, "late");
assert.match(j.cuts_on_cards.detail, /12 days until our first production run · Blake Pitt grilled me/);
assert.equal(j.gemini.state, "late");
assert.match(j.gemini.detail, /Waiting cut/);
assert.equal(j.cross_post.state, "late");
assert.match(j.cross_post.detail, /^No YouTube slot on the card: 12 days/);
assert.doesNotMatch(j.cross_post.detail, /Blake Pitt/);
assert.equal(j.results.state, "ok");
assert.equal(j.social.state, "late");
assert.equal(j.social.detail, "Never pulled");

const later = by(pipelineJobs({ cards: [], folder: { id: "F" }, now, resultsAt: "2026-11-01T00:00:00Z", socialDay: "2026-11-17",
  footage: [{ clip_id: "drive-1", tags: null, detail: { drive: { added: "2026-11-15T10:00:00Z" } } }, { clip_id: "drive-2", tags: ["a"], detail: { drive: { added: "2026-11-18T10:00:00Z" } } }] }));
assert.equal(later.broll_in.state, "ok");
assert.equal(later.broll_in.detail, "A clip came in today");
assert.equal(later.broll_tagged.state, "late");
assert.equal(later.broll_tagged.detail, "1 clip waiting, oldest 3 days");
assert.equal(later.cuts_on_cards.detail, "Nothing posted lately");
assert.equal(later.results.state, "late");
assert.equal(later.social.state, "ok");
const stale = by(pipelineJobs({ folder: { id: "F" }, footage: [{ clip_id: "x", tags: ["a"], detail: { drive: { added: "2026-11-01T00:00:00Z" } } }], now }));
assert.equal(stale.broll_in.state, "late");
assert.equal(stale.broll_in.detail, "Last clip came in 17 days ago");

const jobs = pipelineJobs({ cards, footage, folder: null, resultsAt: "2026-11-11T21:43:36Z", now });
const s1 = pipelineSummary(jobs);
assert.deepEqual(s1.problems.map((p) => p.key), ["broll_in", "cuts_on_cards", "gemini", "cross_post", "social"]);
const gone = { [s1.problems[1].fact]: "2026-11-18" };
assert.deepEqual(pipelineSummary(jobs, gone).problems.map((p) => p.key), ["broll_in", "gemini", "cross_post", "social"]);
const more = pipelineJobs({ cards: [...cards, { id: "g", title: "New one", schedule: { tiktok: { status: "posted", posted_at: "2026-11-18T09:00:00-08:00" }, youtube: { status: "scheduled" } }, versions: [] }], footage, folder: null, resultsAt: "2026-11-11T21:43:36Z", now });
assert.ok(pipelineSummary(more, gone).problems.some((p) => p.key === "cuts_on_cards"), "a new card with no cut brings the row back");
assert.equal(pipelineSummary(jobs).ok, 2);

{
  const q = [{ id: "j1", card_id: "d", kind: "edit", status: "queued", runs: "worker", created_at: "2026-11-18T10:00:00Z" },
    { id: "j2", card_id: "d", kind: "gemini_check", status: "queued", runs: "os", created_at: "2026-11-18T10:00:00Z" }];
  const e = by(pipelineJobs({ cards, engineJobs: q, now })).engine;
  assert.equal(e.state, "late");
  assert.equal(e.detail, "Waiting over 6 h: Edit · Waiting cut");
  assert.equal(by(pipelineJobs({ cards, engineJobs: [{ ...q[0], created_at: "2026-11-18T20:00:00Z" }], now })).engine.detail, "Jobs are moving");
  assert.equal(by(pipelineJobs({ cards, engineJobs: [], now })).engine.state, "ok");
}

console.log("content-pipeline: all good");
