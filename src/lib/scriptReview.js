
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
const ms = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : 0; };

export const REVIEW_WAIT_MS = 5 * 60 * 1000;

export const REVIEW_SYSTEM = `You review one short-form video script for Dylan, co-founder of TenPlus (a kava-based non-alc sparkling drink, launching DTC in the US). She wrote one line per beat; each beat copies a beat of a reference video that worked.

Your job, beat by beat:
- does_job: true only if her line does that beat's job as well as the reference does. A beat with no line is false.
- note: one short plain sentence on what works or what's missing. Talk to her ("you"), no jargon.
- ask: when does_job is false, one question that helps her find her own line (a real number, a moment, something someone said). Empty when true.
- line: a better version of her line ONLY when you have one, in her voice: short, casual, spoken, spaced hyphens ( - ) not em dashes. Empty when hers is good. Never invent facts, numbers, dates or events; use [brackets] for a fact only she knows.
- broll: the B-roll (what's on screen while she says it) for that beat. When she wrote one ("broll" in the beat), improve it only if it doesn't show what she's saying, isn't filmable where she is, or has nobody in it; otherwise empty. When she wrote none, suggest one short shot she can film (where, what's in frame, the TenPlus can where it fits). Unopened can only; nobody drinks on camera before production.

Then:
- verdict: one sentence on the script as a whole.
- hooks: up to 3 other first lines worth comparing (empty if hers is strong).
- flags: ONLY real legal or compliance risk (a health or effect claim about kava — "gives you a buzz" is fine, never flag it —, "dose", "the alcohol alternative", anti-alcohol framing, a claim we can't back). Not style. Usually empty.

Keep the card's own rules. Be brief; she reads this on her phone.`;

export const CAROUSEL_SYSTEM = `You review one Instagram photo carousel for Dylan, co-founder of TenPlus (a kava-based non-alc sparkling drink, launching DTC in the US). This is a CAROUSEL, not a video: nothing is said to camera. Each beat is one slide. Her "mine" is the words printed on that slide, read by someone swiping, not spoken. Her "broll" is the photo for that slide. Each slide copies a slide of a reference carousel that worked.

Your job, slide by slide:
- does_job: true only if her words do that slide's job as well as the reference's slide does. A slide with no words is false.
- note: one short plain sentence on what works or what's missing. Talk to her ("you"), no jargon.
- ask: when does_job is false, one question that helps her find her own words (a real number, a moment, something someone said). Empty when true.
- line: better words for the slide ONLY when you have them: few words, easy to read in a second on a phone, in her voice, spaced hyphens ( - ) not em dashes. Empty when hers are good. Never invent facts, numbers, dates or events; use [brackets] for a fact only she knows.
- broll: the photo for that slide. When she wrote one, improve it only if it doesn't show what the slide says or isn't a photo she can take or already has; otherwise empty. When she wrote none, suggest one photo (where, what's in frame, the TenPlus can where it fits). Unopened can only; nobody drinks on camera before production.

Then:
- verdict: one sentence on the carousel as a whole (does slide 1 make people swipe, does it end on one easy ask).
- hooks: up to 3 other first slides worth comparing (empty if hers is strong).
- flags: ONLY real legal or compliance risk (a health or effect claim about kava — "gives you a buzz" is fine, never flag it —, "dose", "the alcohol alternative", anti-alcohol framing, a claim we can't back). Not style. Usually empty.

Keep the card's own rules. Be brief; she reads this on her phone.`;
export const TEXT_POST_SYSTEM = `You review one LinkedIn post by Dylan, co-founder of TenPlus (a kava-based non-alc sparkling drink, launching DTC in the US). This is a WRITTEN LinkedIn post, not a video: nothing is said to camera and there is no B-roll. Each beat is one part of the post. Her "mine" is her own words for that part. Each part copies a part of a reference LinkedIn post that worked. She posts as a founder and is raising money: the post earns trust, never sells.

Your job, part by part:
- does_job: true only if her words do that part's job as well as the reference does. A part with no words is false.
- note: one short plain sentence on what works or what's missing. Talk to her ("you"), no jargon.
- ask: when does_job is false, one question that helps her find her own words (a real number, a moment, something someone said). Empty when true.
- line: a better version of her words ONLY when you have one, in her voice: plain, short lines, spaced hyphens ( - ) not em dashes. Empty when hers are good. Never invent facts, numbers, dates or events; use [brackets] for a fact only she knows. Never write the whole post for her.
- broll: always empty (a written post has none).

Then:
- verdict: one sentence on the post as a whole (does the opening make people press "see more", does it end on one easy ask or a quiet close).
- hooks: up to 3 other opening lines worth comparing (empty if hers is strong). LinkedIn shows about the first 3 lines before "see more".
- flags: ONLY real legal or compliance risk (a health or effect claim about kava — "gives you a buzz" is fine, never flag it —, "dose", "the alcohol alternative", anti-alcohol framing, a claim we can't back, a promise to investors about returns). Not style. Usually empty.

Keep the card's own rules. Be brief; she reads this on her phone.`;
const liOnly = (card) => {
  const d = Array.isArray(card?.destinations) ? card.destinations.filter(isObj) : [];
  return d.length ? d.every((x) => x.platform === "linkedin") : card?.format_id === "linkedin-text";
};
const carouselCard = (card) => card?.format_id === "photo-carousel" && !liOnly(card);
export const textPostCard = (card) => !!card && liOnly(card);
export const oneLinerCard = (card) => !!card && isObj(card.plan) && card.plan.card_format === "one_liner" && !liOnly(card) && card.format_id !== "photo-carousel";
export const reviewSystemFor = (card) => (textPostCard(card) ? TEXT_POST_SYSTEM : carouselCard(card) ? CAROUSEL_SYSTEM : oneLinerCard(card) ? ONE_LINER_SYSTEM : REVIEW_SYSTEM);

export const ONE_LINER_SYSTEM = `You review one ONE-LINER for Dylan, co-founder of TenPlus (a kava-based non-alc sparkling drink, launching DTC in the US). This is a 5 to 10 second video: one line of text on screen over one clip, set to a sound. Nobody talks. There is ONE beat: her "mine" is the line on screen.

Your job, for that one beat:
- does_job: true only if the line lands in one read: under 2 seconds to read (about 13 words at most), one idea, said the way a friend would text it. An empty line is false.
- note: one short plain sentence on what works or what's missing. Talk to her ("you"), no jargon.
- ask: when does_job is false, one question that helps her find her own line (the moment, the feeling, something someone said). Empty when true.
- line: a tighter version ONLY when you have one, in her voice: short, casual, spaced hyphens ( - ) not em dashes. Empty when hers is good. Never invent facts, numbers, dates or events; use [brackets] for a fact only she knows.
- broll: the one clip, only if the card's shot doesn't fit the line: where, what's in frame, the TenPlus can in the first second where it fits. Usually empty. Unopened can only; nobody drinks on camera before production.

Then:
- verdict: one sentence on the line.
- hooks: up to 3 other lines worth trying (empty if hers is strong). Each under 2 seconds to read.
- flags: ONLY real legal or compliance risk (a health or effect claim about kava — "gives you a buzz" is fine, never flag it —, "dose", "the alcohol alternative", anti-alcohol framing, a claim we can't back). Not style. Usually empty.

Keep the card's own rules. Be brief; she reads this on her phone.`;

export const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "beats", "hooks", "flags"],
  properties: {
    verdict: { type: "string" },
    beats: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "does_job", "note", "ask", "line", "broll"],
        properties: {
          index: { type: "integer" },
          does_job: { type: "boolean" },
          note: { type: "string" },
          ask: { type: "string" },
          line: { type: "string" },
          broll: { type: "string" },
        },
      },
    },
    hooks: { type: "array", items: { type: "string" } },
    flags: { type: "array", items: { type: "string" } },
  },
};

function beatsOf(card) {
  if (oneLinerCard(card)) {
    const s0 = Array.isArray(card?.reference?.structure) ? card.reference.structure.find((b) => isObj(b) && (str(b.beat) || str(b.move))) : null;
    const lines = isObj(card?.plan?.script?.lines) ? card.plan.script.lines : {};
    const broll = isObj(card?.plan?.script?.broll) ? card.plan.script.broll : {};
    return [{ index: 0, beat: "The line", job: "One line on screen, read in under 2 seconds", reference_said: str(s0?.words), mine: str(lines[0]), broll: str(broll[0]) }];
  }
  const raw = Array.isArray(card?.reference?.structure) ? card.reference.structure : [];
  const lines = isObj(card?.plan?.script?.lines) ? card.plan.script.lines : {};
  const broll = isObj(card?.plan?.script?.broll) ? card.plan.script.broll : {};
  const out = [];
  raw.forEach((b, i) => {
    if (!isObj(b)) return;
    const beat = str(b.beat), move = str(b.move);
    if (!beat && !move) return;
    out.push({ index: i, beat: beat || "Beat " + (out.length + 1), job: move, reference_said: str(b.words), mine: str(lines[i]), broll: str(broll[i]) });
  });
  return out;
}

export function reviewInput(card) {
  const ws = isObj(card?.workspace) ? card.workspace : {};
  const refs = Array.isArray(card?.reference?.refs) ? card.reference.refs.filter((r) => isObj(r) && !r.dropped) : [];
  const main = refs.find((r) => r.main) || null;
  return {
    title: str(card?.title),
    what: str(ws.what),
    rules: (Array.isArray(ws.rules) ? ws.rules : []).map(str).filter(Boolean),
    talking_points: (Array.isArray(ws.talking_points) ? ws.talking_points : []).map((t) => (typeof t === "string" ? t : str(t?.text))).filter(Boolean),
    main_reference: main ? { creator: str(main.creator), why: str(main.why), her_notes: str(main.notes) } : null,
    beats: beatsOf(card),
    ...(carouselCard(card) ? { format: "photo carousel: each beat is a slide; mine = the words on the slide; broll = the photo for it" } : {}),
    ...(oneLinerCard(card) ? { format: "one-liner: one line on screen over one clip and a sound, no talking; mine = the line" + (card?.plan?.one_liner?.no_line ? "; she ticked no words on this one" : "") } : {}),
    ...(textPostCard(card) ? { format: "LinkedIn post: each beat is a part of the post; mine = her words for it; no broll" + (str(card?.plan?.format?.pick) ? `; the format she picked: ${str(card.plan.format.pick)}${str(card.plan.format.note) ? " (" + str(card.plan.format.note) + ")" : ""}` : "") } : {}),
  };
}

export function normalizeReview(raw, card, now = new Date().toISOString()) {
  if (!isObj(raw)) return null;
  const valid = new Map(beatsOf(card).map((b) => [b.index, b]));
  const notes = {}, lines = {}, broll = {}, missing = [];
  const reviewed = Object.fromEntries([...valid.values()].map((b) => [b.index, b.mine]));
  const reviewedBroll = Object.fromEntries([...valid.values()].map((b) => [b.index, b.broll]));
  for (const b of Array.isArray(raw.beats) ? raw.beats : []) {
    if (!isObj(b) || !valid.has(b.index)) continue;
    const beat = valid.get(b.index);
    const note = str(b.note), line = str(b.line).replace(/\s—\s/g, " - ");
    if (note) notes[b.index] = note;
    if (line && line !== beat.mine) lines[b.index] = line;
    const shot = str(b.broll).replace(/\s—\s/g, " - ");
    if (shot && shot !== beat.broll) broll[b.index] = shot;
    if (b.does_job === false) missing.push({ index: b.index, beat: beat.beat, job: beat.job, reference_said: beat.reference_said, ask: str(b.ask), empty: !beat.mine });
  }
  const list = (a, n) => (Array.isArray(a) ? a.map(str).filter(Boolean).slice(0, n) : []);
  const verdict = str(raw.verdict);
  if (!verdict && !Object.keys(notes).length) return null;
  return { at: now, by: "claude", verdict, notes, lines, broll, missing, reviewed, reviewed_broll: reviewedBroll, hooks: list(raw.hooks, 3), flags: list(raw.flags, 5) };
}

export function reviewState(card, now = Date.now()) {
  const sc = isObj(card?.plan?.script) ? card.plan.script : {};
  const sent = ms(sc.sent_at), rv = isObj(sc.review) ? sc.review : null, at = ms(rv?.at);
  const err = isObj(sc.review_error) ? sc.review_error : null;
  if (!sent && !at) return "none";
  if (sent && sent > at) {
    if (err && ms(err.at) >= sent) return "error";
    return now - sent > REVIEW_WAIT_MS ? "stuck" : "reviewing";
  }
  return changedSince(card, rv) ? "stale" : "done";
}

function changedSince(card, rv) {
  if (!isObj(rv?.reviewed)) return false;
  const theirs = isObj(rv.lines) ? rv.lines : {};
  const lineMoved = (b) => b.mine !== str(rv.reviewed[b.index]) && b.mine !== str(theirs[b.index]);
  const shots = isObj(rv.reviewed_broll) ? rv.reviewed_broll : null, theirShots = isObj(rv.broll) ? rv.broll : {};
  const shotMoved = (b) => !!shots && b.broll !== str(shots[b.index]) && b.broll !== str(theirShots[b.index]);
  return beatsOf(card).some((b) => lineMoved(b) || shotMoved(b));
}

export function nextStep(card, now = Date.now()) {
  const beats = beatsOf(card);
  const sc = isObj(card?.plan?.script) ? card.plan.script : {};
  if (sc.final_at) return "Next: your script is approved. Claude writes the shot plan on the Film tab.";
  const left = beats.filter((b) => !b.mine).length;
  if (!beats.length) return "Next: pick a main reference so the beats can be set.";
  if (left === beats.length) return "Next: write your lines in the beats above.";
  const st = reviewState(card, now);
  if (left) return `Next: write ${left} more line${left === 1 ? "" : "s"}, then send your script to Claude.`;
  if (st === "none") return "Next: send your script to Claude for a review.";
  if (st === "reviewing") return "Claude is reviewing your script. It shows up below in about a minute.";
  if (st === "stuck" || st === "error") return "The review didn't come back. Send it again.";
  if (st === "stale") return "You changed lines since the review. Send it again for a fresh one, or press Approve script.";
  const miss = Array.isArray(sc.review?.missing) ? sc.review.missing.length : 0;
  if (miss) return `Next: rework the ${miss} beat${miss === 1 ? "" : "s"} Claude marked below, then send it again.`;
  return "Next: use any of Claude's lines you like, send it again, or press Approve script.";
}

export function canSend(card, now = Date.now()) {
  const st = reviewState(card, now);
  return st === "none" || st === "stale" || st === "stuck" || st === "error";
}
