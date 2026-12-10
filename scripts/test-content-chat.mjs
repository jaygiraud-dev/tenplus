import assert from "node:assert/strict";
import { chatContext, chatMessages, normalizeChat, chatState, canUse, CHAT_SYSTEM } from "../src/lib/contentChat.js";

const card = {
  id: "c1", title: "12 days to our first run", workspace: { what: "Countdown", rules: ["about 40–75 spoken words"] },
  reference: { url: "https://www.tiktok.com/@a/video/1", structure: [{ beat: "Hook", move: "a number", words: "10 years" }, { beat: "Ask", move: "a question" }], refs: [{ url: "https://www.tiktok.com/@a/video/1", main: true, notes: "fast cuts" }] },
  plan: { script: { lines: { 0: "12 days.", 1: "Pear or Lime?" }, review: { at: "x", verdict: "Strong hook" } }, shots: [{ clip: "A", text: "Face to camera" }] },
};

const ctx = chatContext(card);
assert.deepEqual(ctx.beats.map((b) => [b.index, b.beat, b.her_line]), [[0, "Hook", "12 days."], [1, "Ask", "Pear or Lime?"]]);
assert.equal(ctx.main_reference.her_notes, "fast cuts");
assert.equal(ctx.last_review.verdict, "Strong hook");
assert.equal(ctx.stage, "writing the script");
assert.deepEqual(ctx.shot_plan, [{ index: 0, clip: "A", text: "Face to camera", audio: null }]);
assert.match(CHAT_SYSTEM, /gives you a buzz" is fine/);

const rows = [
  { role: "user", author: "dylan", text: "Is the hook strong enough?", created_at: "2026-11-19T10:00:00Z" },
  { role: "claude", text: "Yes, the number does the work.", created_at: "2026-11-19T10:00:20Z" },
  { role: "user", author: "dylan", text: "Give me another ending", created_at: "2026-11-19T10:01:00Z" },
];
const m = chatMessages(rows, card);
assert.deepEqual(m.map((x) => x.role), ["user", "assistant", "user"]);
assert.match(m[0].content, /^The card right now:/);
assert.match(m[0].content, /Dylan: Is the hook strong enough\?/);
assert.equal(chatMessages(rows.slice(0, 2), card), null);
assert.equal(chatMessages([{ role: "user", text: "a" }, { role: "user", text: "b" }], card).length, 1);
assert.equal(chatMessages([{ role: "user", text: "x", error: true }], card), null);

const out = normalizeChat({ reply: "Try this.", suggestions: [
  { kind: "line", index: 1, text: "Pear or Lime? Tell me.", why: "a clearer ask" },
  { kind: "line", index: 7, text: "no such beat", why: "" },
  { kind: "shot", index: 0, text: "Closer on the can", why: "" },
  { kind: "shot", index: 3, text: "no such shot", why: "" },
  { kind: "other", index: 0, text: "x", why: "" },
] }, card);
assert.deepEqual(out.suggestions.map((s) => [s.kind, s.index]), [["line", 1], ["shot", 0]]);
assert.equal(normalizeChat({ reply: " ", suggestions: [] }, card), null);

const t0 = Date.parse("2026-11-19T10:01:00Z");
assert.equal(chatState(rows, t0 + 30000), "thinking");
assert.equal(chatState(rows, t0 + 4 * 60000), "stuck");
assert.equal(chatState(rows.slice(0, 2), t0), "idle");
assert.equal(chatState([], t0), "idle");

assert.equal(canUse(card, { kind: "line", index: 0 }), true);
assert.equal(canUse({ ...card, plan: { ...card.plan, script: { final_at: "z" } } }, { kind: "line", index: 0 }), false);
assert.equal(canUse(card, { kind: "shot", index: 0 }), true);
assert.equal(canUse({ ...card, plan: { ...card.plan, build: { at: "z" } } }, { kind: "shot", index: 0 }), false);

{
  const ol = { id: "o", title: "Gym", plan: { card_format: "one_liner", script: { lines: { 0: "Out all night.", 1: "an older line" } } }, reference: { structure: [{ beat: "Hook", move: "x", words: "went out" }, { beat: "Turn", move: "y" }] } };
  const ctx = chatContext(ol);
  assert.match(ctx.format, /^one-liner/);
  assert.deepEqual(ctx.beats.map((b) => [b.index, b.her_line, b.reference_says]), [[0, "Out all night.", "went out"]]);
  assert.equal(chatContext({ ...ol, reference: null }).beats.length, 1, "no beats mapped: still the line");
  const n = normalizeChat({ reply: "Try this.", suggestions: [{ kind: "line", index: 0, text: "Out all night, fine by 9." }, { kind: "line", index: 1, text: "no" }] }, { ...ol, reference: null });
  assert.deepEqual(n.suggestions.map((x) => x.index), [0]);
}
console.log("content-chat: all good");
