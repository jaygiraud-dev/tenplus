import { scriptBeats, mainRef, FILMING_RULES } from "./contentView.js";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");

export const SHOT_SYSTEM = `You write the shot plan for one short vertical video (9:16) for TenPlus, a kava-based non-alc sparkling drink. Dylan, the co-founder, is the subject; she films on her phone, mostly alone.

You get her FINAL script — one line per beat, in order — the main reference video she is copying (its link, her notes on it and what it does in each beat) and the card's rules.

Write the shots she films, in order:
- clip: a short name ("A-roll · face to camera", "B-roll · pouring the can", "Cover").
- text: what to film, in one plain sentence she can follow on her phone. For a spoken beat, say where she is, the framing and that she says her line.
- audio: her exact line for that beat when she speaks it; "no audio" for silent B-roll.
Where she wrote B-roll for a beat (her_broll), that is the B-roll for that beat: plan it as she wrote it. Follow the main reference's pacing and edit style. Keep to her words — never rewrite her lines, never invent facts. B-roll: people preferred; a thing the line names (a can, a barcode, a whiteboard) is fine without a person. Leave room above her head for text.

Then:
- summary: one sentence on the look (where, light, wardrobe, energy).
- needs_from_dylan: things she has to get or set up before filming (a prop, a place, a person), each a short line. Empty if none.

No health or effect claims about kava ("gives you a buzz" is fine). Be brief: she reads it on her phone.`;

export const SHOT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "shots", "needs_from_dylan"],
  properties: {
    summary: { type: "string" },
    shots: { type: "array", items: { type: "object", additionalProperties: false, required: ["clip", "text", "audio"], properties: { clip: { type: "string" }, text: { type: "string" }, audio: { type: "string" } } } },
    needs_from_dylan: { type: "array", items: { type: "string" } },
  },
};

export function shotPlanHold(card) {
  const plan = isObj(card?.plan) ? card.plan : {};
  if (Array.isArray(plan.shots) && plan.shots.length) return "It already has a shot plan";
  if (!plan.script?.final_at) return "The script isn't Final yet";
  if (!scriptBeats(card).some((b) => b.mine.trim())) return "No lines written yet";
  return null;
}

export function shotInput(card) {
  const ref = mainRef(card);
  const ws = isObj(card?.workspace) ? card.workspace : {};
  return {
    title: str(card?.title),
    what: str(ws.what),
    beats: scriptBeats(card).map((b) => ({ n: b.n, beat: b.beat, job: b.move || null, her_line: b.mine.trim() || null, her_broll: b.broll.trim() || null, reference_says: b.words || null })),
    main_reference: ref ? { url: ref.url, creator: ref.creator || null, her_notes: ref.notes || null } : null,
    cover: str(card?.plan?.cover_shot?.type) || "face",
    rules: [...(Array.isArray(ws.rules) ? ws.rules.map(String) : typeof ws.rules === "string" ? ws.rules.split(/\n+/) : []), ...FILMING_RULES].map(str).filter(Boolean),
  };
}

export function normalizeShots(raw) {
  if (!isObj(raw) || !Array.isArray(raw.shots)) return null;
  const shots = raw.shots.filter(isObj).map((s) => ({ clip: str(s.clip), text: str(s.text), audio: str(s.audio) })).filter((s) => s.text).slice(0, 30);
  if (!shots.length) return null;
  return {
    shots,
    summary: str(raw.summary) || null,
    needs_from_dylan: (Array.isArray(raw.needs_from_dylan) ? raw.needs_from_dylan : []).map(str).filter(Boolean).slice(0, 8),
  };
}

export function shotPlanPatch(card, out, now = new Date()) {
  const plan = isObj(card?.plan) ? card.plan : {};
  if (!out || (Array.isArray(plan.shots) && plan.shots.length)) return null;
  return {
    ...plan,
    shots: out.shots,
    ...(plan.summary ? {} : { summary: out.summary }),
    ...(plan.needs_from_dylan || !out.needs_from_dylan.length ? {} : { needs_from_dylan: out.needs_from_dylan }),
    shot_plan_by: "claude",
    shot_plan_at: new Date(now).toISOString(),
  };
}

export const REVISE_SYSTEM = `${SHOT_SYSTEM}

This time you REVISE an existing shot plan. You get the plan as it stands now (she may have edited it herself) and what she wants changed. Keep every shot she didn't ask about as it is, word for word. Change only what her note asks for, then add:
- note: one plain sentence saying what you changed.`;

export const REVISE_SCHEMA = { ...SHOT_SCHEMA, required: [...SHOT_SCHEMA.required, "note"], properties: { ...SHOT_SCHEMA.properties, note: { type: "string" } } };

export function reviseHold(card) {
  const plan = isObj(card?.plan) ? card.plan : {};
  if (!(Array.isArray(plan.shots) && plan.shots.length)) return "There's no shot plan to revise yet";
  if (isObj(plan.build) && plan.build.at) return "It's already approved to build";
  return null;
}

export function reviseInput(card, ask) {
  const plan = isObj(card?.plan) ? card.plan : {};
  return { ...shotInput(card), shot_plan_now: { summary: plan.summary || null, shots: (plan.shots || []).filter(isObj).map((s, i) => ({ n: i + 1, clip: str(s.clip), text: str(s.text), audio: str(s.audio) })) }, what_she_wants_changed: str(ask) || "Make it better; say what you changed." };
}

export function proposalPatch(card, out, { ask = "", note = "" } = {}, now = new Date()) {
  const plan = isObj(card?.plan) ? card.plan : {};
  if (!out) return null;
  return { ...plan, shot_proposal: { shots: out.shots, summary: out.summary, needs_from_dylan: out.needs_from_dylan, note: str(note) || null, ask: str(ask) || null, at: new Date(now).toISOString() } };
}

export function takeProposalPatch(card) {
  const plan = isObj(card?.plan) ? card.plan : {};
  const p = isObj(plan.shot_proposal) ? plan.shot_proposal : null;
  if (!p || !Array.isArray(p.shots) || !p.shots.length) return null;
  const { shot_proposal: _drop, ...rest } = plan;
  return { ...rest, shots: p.shots, summary: p.summary || plan.summary || null, ...(p.needs_from_dylan?.length ? { needs_from_dylan: p.needs_from_dylan } : {}), shots_prev: plan.shots || [], shots_updated_at: new Date().toISOString() };
}

export function shotsPatch(card, shots) {
  const plan = isObj(card?.plan) ? card.plan : {};
  const clean = (Array.isArray(shots) ? shots : []).filter(isObj).map((s) => ({ ...s, clip: str(s.clip), text: str(s.text), audio: str(s.audio) })).filter((s) => s.text || s.clip);
  return { ...plan, shots: clean, shots_updated_at: new Date().toISOString() };
}

export function buildPatch(card, { takes = [], note = "", by = null } = {}, now = new Date()) {
  const plan = isObj(card?.plan) ? card.plan : {};
  const list = (Array.isArray(takes) ? takes : []).filter(isObj).map((t) => ({ clip_id: str(t.clip_id), file: str(t.file) || null, drive_id: str(t.drive_id) || null })).filter((t) => t.clip_id);
  if (!list.length) return null;
  const at = new Date(now).toISOString();
  return { ...plan, build: { at, by, takes: list, note: str(note) || null }, approved_at: plan.approved_at || at, needs_done: true };
}
