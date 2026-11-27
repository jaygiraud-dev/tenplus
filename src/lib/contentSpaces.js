
export const JOE_ACCOUNT = "joegarner";
const bare = (a) => String(a || "").trim().replace(/^@/, "").toLowerCase();

export const isJoeCard = (card) => !!card && Array.isArray(card.accounts) && card.accounts.some((a) => bare(a) === JOE_ACCOUNT);
export const withoutJoe = (cards) => (cards || []).filter((c) => !isJoeCard(c));

export const SPACES = [
  { value: "ann", label: "Ann + ACME" },
  { value: "joe", label: "Joe" },
  { value: "all", label: "All" },
];
const VALID = new Set(SPACES.map((s) => s.value));

export const personOf = (email) => ({ "joe@acme.example": "joe", "ann@acme.example": "ann" })[String(email || "").toLowerCase()] || null;

export const defaultSpace = (person) => (person === "joe" ? "joe" : "ann");
export const spaceKey = (person) => `acme_content_space_${person || "anon"}`;
export function readSpace(store, person) {
  try { const v = store?.getItem(spaceKey(person)); if (VALID.has(v)) return v; } catch {  }
  return defaultSpace(person);
}
export function writeSpace(store, person, space) {
  try { if (VALID.has(space)) store?.setItem(spaceKey(person), space); } catch {  }
}

export function inSpace(card, space) {
  if (space === "all") return true;
  return space === "joe" ? isJoeCard(card) : !isJoeCard(card);
}
export const cardsIn = (cards, space) => (cards || []).filter((c) => inSpace(c, space));

export const ideaIsJoes = (space, person) => space === "joe" || (space === "all" && person === "joe");

export function joeCardFields() {
  return { accounts: [JOE_ACCOUNT], destinations: [{ platform: "instagram", account: JOE_ACCOUNT }], owner: "joe" };
}

export function spacePatch(card, toJoe) {
  const accs = Array.isArray(card?.accounts) ? card.accounts : [];
  const dests = Array.isArray(card?.destinations) ? card.destinations : [];
  const notJoe = (a) => bare(a) !== JOE_ACCOUNT;
  if (toJoe) {
    return {
      accounts: [...accs.filter(notJoe), JOE_ACCOUNT],
      destinations: dests.some((d) => d && d.account === JOE_ACCOUNT) ? dests : [...dests.filter((d) => d && d.platform !== "instagram"), { platform: "instagram", account: JOE_ACCOUNT }],
    };
  }
  return { accounts: accs.filter(notJoe), destinations: dests.filter((d) => d && d.account !== JOE_ACCOUNT) };
}
