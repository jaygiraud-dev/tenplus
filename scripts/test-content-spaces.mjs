import assert from "node:assert/strict";
import { isHendraCard, withoutHendra, inSpace, cardsIn, defaultSpace, readSpace, writeSpace, personOf, ideaIsJoes, hendraCardFields, spacePatch, HENDRA_ACCOUNT } from "../src/lib/contentSpaces.js";
import { bySource, ideaSource } from "../src/lib/contentIdeas.js";
import { destinationsText } from "../src/lib/contentCards.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const dylan = { id: "a", accounts: ["dylan", "wearetenplus"] };
const tenplus = { id: "t", accounts: ["wearetenplus"] };
const blank = { id: "b" };
const hendra = { id: "j", accounts: ["@Hendra"] };

t("a card is Hendra's only when its accounts include @hendra", () => {
  assert.equal(isHendraCard(hendra), true);
  for (const c of [dylan, tenplus, blank, null]) assert.equal(isHendraCard(c), false);
});
t("withoutHendra keeps Dylan + TenPlus and cards with no account", () => {
  assert.deepEqual(withoutHendra([dylan, hendra, tenplus, blank]).map((c) => c.id), ["a", "t", "b"]);
});
t("spaces: dylan, hendra, all", () => {
  const all = [dylan, hendra, tenplus];
  assert.deepEqual(cardsIn(all, "dylan").map((c) => c.id), ["a", "t"]);
  assert.deepEqual(cardsIn(all, "hendra").map((c) => c.id), ["j"]);
  assert.deepEqual(cardsIn(all, "all").map((c) => c.id), ["a", "j", "t"]);
  assert.equal(inSpace(blank, "dylan"), true);
});
t("Hendra opens on his own; Dylan and anyone else on Dylan + TenPlus; a stored pick wins", () => {
  assert.equal(defaultSpace("hendra"), "hendra");
  assert.equal(defaultSpace("dylan"), "dylan");
  assert.equal(defaultSpace(null), "dylan");
  const mem = new Map(); const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(readSpace(store, "hendra"), "hendra");
  writeSpace(store, "hendra", "all");
  assert.equal(readSpace(store, "hendra"), "all");
  assert.equal(readSpace(store, "dylan"), "dylan");
  writeSpace(store, "dylan", "nonsense");
  assert.equal(readSpace(store, "dylan"), "dylan");
  assert.equal(readSpace(null, "hendra"), "hendra");
});
t("sign-in email → person", () => {
  assert.equal(personOf("Hendra@mytenplus.com"), "hendra");
  assert.equal(personOf("dylan@mytenplus.com"), "dylan");
  assert.equal(personOf("x@y.com"), null);
});
t("a new idea is Hendra's in his space, or his own in All", () => {
  assert.equal(ideaIsJoes("hendra", "dylan"), true);
  assert.equal(ideaIsJoes("all", "hendra"), true);
  assert.equal(ideaIsJoes("all", "dylan"), false);
  assert.equal(ideaIsJoes("dylan", "hendra"), false);
  assert.deepEqual(hendraCardFields().accounts, [HENDRA_ACCOUNT]);
});
t("moving a card in and out of Hendra's space", () => {
  const into = spacePatch({ accounts: ["wearetenplus"], destinations: [{ platform: "instagram", account: "wearetenplus" }, { platform: "tiktok", account: "wearetenplus" }] }, true);
  assert.equal(isHendraCard(into), true);
  assert.deepEqual(into.destinations, [{ platform: "tiktok", account: "wearetenplus" }, { platform: "instagram", account: "hendra" }]);
  const back = spacePatch(into, false);
  assert.equal(isHendraCard(back), false);
  assert.deepEqual(back.accounts, ["wearetenplus"]);
  assert.deepEqual(back.destinations, [{ platform: "tiktok", account: "wearetenplus" }]);
  assert.deepEqual(spacePatch({}, false), { accounts: [], destinations: [] });
});
t("Hendra's ideas read From Hendra; From you follows who is looking", () => {
  const j = { id: "j1", plan: { idea_by: "hendra" }, reference: { added_by: "hendra" } };
  const a = { id: "a1", plan: { idea_by: "dylan" } };
  const c = { id: "c1" };
  assert.equal(ideaSource(j), "Hendra");
  assert.equal(ideaSource(a), "you");
  assert.deepEqual(bySource([j, a, c], "you").map((x) => x.id), ["a1"]);
  assert.deepEqual(bySource([j, a, c], "you", "Hendra").map((x) => x.id), ["j1"]);
  assert.deepEqual(bySource([j, a, c], "claude").map((x) => x.id), ["c1"]);
});
t("destinations name @hendra", () => {
  assert.equal(destinationsText({ destinations: [{ platform: "instagram", account: "hendra" }] }), "IG @hendra");
});
console.log(`\n${n} passed`);
