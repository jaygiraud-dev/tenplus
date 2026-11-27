
export const HENDRA_ACCOUNT = "hendra";
const bare = (a) => String(a || "").trim().replace(/^@/, "").toLowerCase();

export const isHendraCard = (card) => !!card && Array.isArray(card.accounts) && card.accounts.some((a) => bare(a) === HENDRA_ACCOUNT);
export const withoutHendra = (cards) => (cards || []).filter((c) => !isHendraCard(c));

export const SPACES = [
  { value: "dylan", label: "Dylan + TenPlus" },
  { value: "hendra", label: "Hendra" },
  { value: "all", label: "All" },
];
const VALID = new Set(SPACES.map((s) => s.value));

export const personOf = (email) => ({ "hendra@mytenplus.com": "hendra", "dylan@mytenplus.com": "dylan" })[String(email || "").toLowerCase()] || null;

export const defaultSpace = (person) => (person === "hendra" ? "hendra" : "dylan");
export const spaceKey = (person) => `tenplus_content_space_${person || "anon"}`;
export function readSpace(store, person) {
  try { const v = store?.getItem(spaceKey(person)); if (VALID.has(v)) return v; } catch {  }
  return defaultSpace(person);
}
export function writeSpace(store, person, space) {
  try { if (VALID.has(space)) store?.setItem(spaceKey(person), space); } catch {  }
}

export function inSpace(card, space) {
  if (space === "all") return true;
  return space === "hendra" ? isHendraCard(card) : !isHendraCard(card);
}
export const cardsIn = (cards, space) => (cards || []).filter((c) => inSpace(c, space));

export const ideaIsJoes = (space, person) => space === "hendra" || (space === "all" && person === "hendra");

export function hendraCardFields() {
  return { accounts: [HENDRA_ACCOUNT], destinations: [{ platform: "instagram", account: HENDRA_ACCOUNT }], owner: "hendra" };
}

export function spacePatch(card, toHendra) {
  const accs = Array.isArray(card?.accounts) ? card.accounts : [];
  const dests = Array.isArray(card?.destinations) ? card.destinations : [];
  const notHendra = (a) => bare(a) !== HENDRA_ACCOUNT;
  if (toHendra) {
    return {
      accounts: [...accs.filter(notHendra), HENDRA_ACCOUNT],
      destinations: dests.some((d) => d && d.account === HENDRA_ACCOUNT) ? dests : [...dests.filter((d) => d && d.platform !== "instagram"), { platform: "instagram", account: HENDRA_ACCOUNT }],
    };
  }
  return { accounts: accs.filter(notHendra), destinations: dests.filter((d) => d && d.account !== HENDRA_ACCOUNT) };
}
