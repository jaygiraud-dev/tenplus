const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
export const COVER_FRAMING = "vertical 9:16, empty space above your head for the title (top third), face in the middle third, eyes open, natural expression";
export const COVER_LIGHT = "warm or neon light, tight crop, no clutter behind you";
export const COVER_SHOT = "you, face to camera, can in hand where it fits";
export const COVER_FIELDS = ["title", "shot", "framing", "light"];
export const COVER_TYPES = [["face", "Face"], ["can", "Can"], ["candid", "Candid"]];
export const COVER_DEFAULTS = {
  face: { shot: COVER_SHOT, framing: COVER_FRAMING, light: COVER_LIGHT },
  can: { shot: "the can on Ink or its flavour colour, no face", framing: "can upright, centred, title space above", light: COVER_LIGHT },
  candid: { shot: "a candid photo of you, first slide", framing: "", light: "" },
};
export const coverTypeOf = (plan) => { const t = isObj(plan) && isObj(plan.cover_shot) ? plan.cover_shot.type : ""; return COVER_DEFAULTS[t] ? t : "face"; };

export function coverShotOf(plan) {
  const c = isObj(plan) && isObj(plan.cover_shot) ? plan.cover_shot : {};
  const type = coverTypeOf(plan), d = COVER_DEFAULTS[type];
  return { type, title: str(c.title), shot: str(c.shot) || d.shot, framing: str(c.framing) || d.framing, light: str(c.light) || d.light, done: c.done === true };
}
export const hasCoverShot = (plan) => { const c = isObj(plan) && isObj(plan.cover_shot) ? plan.cover_shot : {}; return !!(str(c.title) || str(c.shot) || COVER_DEFAULTS[c.type]); };
export const titleWords = (t) => str(t).split(/\s+/).filter(Boolean).length;
export const titleLengthOk = (t) => { const n = titleWords(t); return n >= 4 && n <= 6; };
export const titleAimed = (type) => type !== "candid";

export function coverShotPatch(plan, key, value) {
  const base = isObj(plan) ? plan : {};
  const cur = isObj(base.cover_shot) ? base.cover_shot : {};
  let v;
  if (key === "done") v = value === true;
  else if (key === "type") v = COVER_DEFAULTS[value] && value !== "face" ? value : "";
  else if (COVER_FIELDS.includes(key)) {
    v = str(value);
    const t = key === "type" ? "face" : coverTypeOf(base);
    if (key !== "title" && v === COVER_DEFAULTS[t][key]) v = "";
  } else return base;
  const next = { ...cur, [key]: v };
  if (key !== "done" && v === "") delete next[key];
  if (next.done === false) delete next.done;
  const out = { ...base };
  if (Object.keys(next).length) out.cover_shot = next; else delete out.cover_shot;
  return out;
}

const noBlanks = (t) => (/\[[^\]]*\]/.test(t) ? "" : t);
export function coverTitleFor(card) {
  const raw = isObj(card) && isObj(card.reference) && Array.isArray(card.reference.structure) ? card.reference.structure : [];
  const lines = isObj(card) && isObj(card.plan) && isObj(card.plan.script) && isObj(card.plan.script.lines) ? card.plan.script.lines : {};
  const first = raw.findIndex((b) => isObj(b) && (str(b.beat) || str(b.move)));
  if (first >= 0) {
    const mine = typeof lines[first] === "string" ? str(lines[first]) : "";
    if (mine) return mine;
    const b = raw[first];
    const t = str(b.words) || noBlanks(str(b.move));
    if (t) return t;
  }
  return isObj(card) ? str(card.title) : "";
}
export const CANDID_FALLBACK = { framing: "9:16, a natural, unposed moment; no title needed", light: "whatever light you are really in" };
export function coverDefinition(card) {
  const plan = isObj(card) ? card.plan : null;
  const c = isObj(plan) && isObj(plan.cover_shot) ? plan.cover_shot : {};
  const base = coverShotOf(plan);
  const typed = (k) => !!str(c[k]);
  const out = { type: base.type, done: base.done };
  out.title = str(c.title) || (titleAimed(base.type) ? coverTitleFor(card) : "");
  for (const k of ["shot", "framing", "light"]) out[k] = base[k] || (CANDID_FALLBACK[k] || "");
  out.isDefault = { title: !typed("title"), shot: !typed("shot"), framing: !typed("framing"), light: !typed("light") };
  return out;
}
export const COVER_TAKE_TIP = "Take the cover photo while you're set up: same light, look at the lens, mouth closed, eyes open.";
export const COVER_PREVIEW_CAPTION = "Example: how your cover will look. Take this photo when you film.";
export const FILM_CALLOUTS = [
  "Face the window: soft light on your face, never behind you",
  "Phone at eye level, vertical",
  "Plain, tidy background",
  "Space above your head: the title goes there",
  "Look into the lens",
];
