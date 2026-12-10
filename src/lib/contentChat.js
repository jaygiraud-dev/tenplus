import { scriptBeats, mainRef, liveRefs } from "./contentView.js";
import { isOneLiner } from "./contentCards.js";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v, n = 4000) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export const CHAT_MODEL = "claude-sonnet-5-5";
export const HISTORY = 30;

const chatBeats = (card) => {
  if (!isOneLiner(card)) return scriptBeats(card);
  const l = card?.plan?.script?.lines;
  const mine = isObj(l) && typeof l[0] === "string" ? l[0] : "";
  const first = scriptBeats(card)[0];
  return [{ index: 0, beat: "The line", move: "One line on screen, read in under 2 seconds", words: first?.words || "", mine }];
};

export const CHAT_SYSTEM = `You are Claude, working with Dylan (co-founder of TenPlus, a kava-based non-alc sparkling drink) and Hendra on ONE short-form video. You're inside the video's card in the TenPlus OS: you see the card as it is right now — her script line by line (beats), the references, Claude's last review, the shot plan and any edit notes — and the conversation so far.

Talk like a sharp creative partner: short, plain, warm, no jargon. Answer what she asked. Explain your reasoning when she asks why. Push back when something won't work, and say what would.

When a concrete rewrite helps, offer it as a suggestion, not just in prose:
- kind "line": a new version of her line for one beat (index = the beat's index from the card). In her voice: short, casual, spoken, spaced hyphens ( - ) not em dashes.
- kind "shot": a new version of one shot's "what to film" (index = the shot's 0-based position).
Only suggest what she'd want to use; often none. Never invent facts, numbers, dates or events — use [brackets] for something only she knows.

House rules: never say what kava does to you (relaxes, calms, helps sleep, eases anxiety) — "kava gives you a buzz" is fine; never "dose"; never "the alcohol alternative" or anti-alcohol framing. Rival brand names never go in what customers see.

You can't change the card yourself; she uses your suggestions with Use this, and moves the card on with Approve script / Approve & build.`;

export const CHAT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "suggestions"],
  properties: {
    reply: { type: "string" },
    suggestions: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["kind", "index", "text", "why"], properties: { kind: { type: "string", enum: ["line", "shot"] }, index: { type: "integer" }, text: { type: "string" }, why: { type: "string" } } },
    },
  },
};

export function chatContext(card) {
  const plan = isObj(card?.plan) ? card.plan : {};
  const sc = isObj(plan.script) ? plan.script : {};
  const rv = isObj(sc.review) ? sc.review : null;
  const main = mainRef(card);
  return {
    title: str(card?.title, 200),
    what: str(card?.workspace?.what, 500),
    ...(isOneLiner(card) ? { format: "one-liner: one line on screen over one clip and a sound, nobody talks; the line is beat 0", stage: sc.final_at || plan.one_liner?.no_line ? (plan.build?.at ? "clip sent, Claude is making the cut" : "line locked, picking the sound and filming") : "writing the line" }
      : { stage: sc.final_at ? (plan.build?.at ? "approved to build" : "script approved, working on the shot plan") : "writing the script" }),
    beats: chatBeats(card).map((b) => ({ index: b.index, beat: b.beat, job: b.move || null, her_line: b.mine.trim() || null, reference_says: b.words || null })),
    rules: Array.isArray(card?.workspace?.rules) ? card.workspace.rules.map(String).slice(0, 20) : str(card?.workspace?.rules, 2000) || null,
    main_reference: main ? { url: main.url, creator: main.creator || null, her_notes: main.notes || null } : null,
    other_references: liveRefs(card).filter((r) => !r.main).slice(0, 4).map((r) => ({ url: r.url, her_notes: r.notes || null })),
    last_review: rv ? { verdict: rv.verdict || null, notes: rv.notes || null, missing: rv.missing || null } : null,
    shot_plan: Array.isArray(plan.shots) ? plan.shots.filter(isObj).map((s, i) => ({ index: i, clip: s.clip || null, text: s.text || null, audio: s.audio || null })) : [],
    edit_notes: isObj(card?.review) && Array.isArray(card.review.asks) ? card.review.asks : [],
  };
}

export function chatMessages(rows, card) {
  const list = (rows || []).filter((r) => r && !r.error && str(r.text)).slice(-HISTORY);
  const msgs = [];
  for (const r of list) {
    const role = r.role === "claude" ? "assistant" : "user";
    const text = role === "user" ? `${r.author ? r.author[0].toUpperCase() + r.author.slice(1) : "She"}: ${str(r.text)}` : str(r.text);
    if (msgs.length && msgs[msgs.length - 1].role === role) msgs[msgs.length - 1].content += "\n\n" + text;
    else msgs.push({ role, content: text });
  }
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return null;
  msgs[0].content = `The card right now:\n${JSON.stringify(chatContext(card))}\n\n${msgs[0].content}`;
  return msgs;
}

export function normalizeChat(raw, card) {
  if (!isObj(raw) || !str(raw.reply)) return null;
  const beats = new Set(chatBeats(card).map((b) => b.index));
  const shots = Array.isArray(card?.plan?.shots) ? card.plan.shots.length : 0;
  const suggestions = (Array.isArray(raw.suggestions) ? raw.suggestions : []).filter(isObj)
    .map((s) => ({ kind: s.kind, index: Number(s.index), text: str(s.text, 600), why: str(s.why, 300) }))
    .filter((s) => s.text && Number.isInteger(s.index) && ((s.kind === "line" && beats.has(s.index)) || (s.kind === "shot" && s.index >= 0 && s.index < shots)))
    .slice(0, 6);
  return { text: str(raw.reply, 6000), suggestions };
}

export const WAIT_MS = 3 * 60 * 1000;
export function chatState(rows, now = Date.now()) {
  const last = (rows || [])[rows.length - 1];
  if (!last || last.role !== "user") return "idle";
  return now - (Date.parse(last.created_at || "") || 0) < WAIT_MS ? "thinking" : "stuck";
}

export function canUse(card, s) {
  const plan = isObj(card?.plan) ? card.plan : {};
  if (s.kind === "line") return !plan.script?.final_at;
  if (s.kind === "shot") return !(isObj(plan.build) && plan.build.at) && Array.isArray(plan.shots) && s.index < plan.shots.length;
  return false;
}
