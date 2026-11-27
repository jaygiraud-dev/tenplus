const norm = (t) => String(t || "").toLowerCase().replace(/[“”"']/g, "").replace(/\s+/g, " ").trim();

export const HOUSE_RULES = [
  "No text over your face",
  "Open on you and a feeling the viewer shares; the business moment comes second",
  "No jargon (co-packer, 3PL, kavalactones, emulsion)",
  "Three boxes before it posts: the TenPlus can in the first second · \"a non-alc drink with a buzz\" said or shown in the first 5 seconds · collab invite sent to the other account",
  "Saying what kava does is fine. No health claims. Never \"alcohol alternative\"",
  "No #sobercurious, #soberish or #alcoholalternative",
  "Never about what kava does. Never \"alcohol alternative\"",
  "One job for the comments at the end; pinned comment within the hour",
];
const HOUSE = new Set(HOUSE_RULES.map(norm));

export const isHouseRule = (t) => HOUSE.has(norm(t));
export const postRules = (rules) => (Array.isArray(rules) ? rules : []).filter((r) => r && !isHouseRule(r));
