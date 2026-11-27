import assert from "node:assert/strict";
import { isJoeCard, withoutJoe, inSpace, cardsIn, defaultSpace, readSpace, writeSpace, personOf, ideaIsJoes, joeCardFields, spacePatch, JOE_ACCOUNT } from "../src/lib/contentSpaces.js";
import { bySource, ideaSource } from "../src/lib/contentIdeas.js";
import { destinationsText } from "../src/lib/contentCards.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const ann = { id: "a", accounts: ["itsannsworld_", "houseofacme"] };
const acme = { id: "t", accounts: ["houseofacme"] };
const blank = { id: "b" };
const joe = { id: "j", accounts: ["@JoeGarner"] };

t("a card is Joe's only when its accounts include @joegarner", () => {
  assert.equal(isJoeCard(joe), true);
  for (const c of [ann, acme, blank, null]) assert.equal(isJoeCard(c), false);
});
t("withoutJoe keeps Ann + ACME and cards with no account", () => {
  assert.deepEqual(withoutJoe([ann, joe, acme, blank]).map((c) => c.id), ["a", "t", "b"]);
});
t("spaces: ann, joe, all", () => {
  const all = [ann, joe, acme];
  assert.deepEqual(cardsIn(all, "ann").map((c) => c.id), ["a", "t"]);
  assert.deepEqual(cardsIn(all, "joe").map((c) => c.id), ["j"]);
  assert.deepEqual(cardsIn(all, "all").map((c) => c.id), ["a", "j", "t"]);
  assert.equal(inSpace(blank, "ann"), true);
});
t("Joe opens on his own; Ann and anyone else on Ann + ACME; a stored pick wins", () => {
  assert.equal(defaultSpace("joe"), "joe");
  assert.equal(defaultSpace("ann"), "ann");
  assert.equal(defaultSpace(null), "ann");
  const mem = new Map(); const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(readSpace(store, "joe"), "joe");
  writeSpace(store, "joe", "all");
  assert.equal(readSpace(store, "joe"), "all");
  assert.equal(readSpace(store, "ann"), "ann");
  writeSpace(store, "ann", "nonsense");
  assert.equal(readSpace(store, "ann"), "ann");
  assert.equal(readSpace(null, "joe"), "joe");
});
t("sign-in email → person", () => {
  assert.equal(personOf("Joe@acme.example"), "joe");
  assert.equal(personOf("ann@acme.example"), "ann");
  assert.equal(personOf("x@y.com"), null);
});
t("a new idea is Joe's in his space, or his own in All", () => {
  assert.equal(ideaIsJoes("joe", "ann"), true);
  assert.equal(ideaIsJoes("all", "joe"), true);
  assert.equal(ideaIsJoes("all", "ann"), false);
  assert.equal(ideaIsJoes("ann", "joe"), false);
  assert.deepEqual(joeCardFields().accounts, [JOE_ACCOUNT]);
});
t("moving a card in and out of Joe's space", () => {
  const into = spacePatch({ accounts: ["houseofacme"], destinations: [{ platform: "instagram", account: "houseofacme" }, { platform: "tiktok", account: "houseofacme" }] }, true);
  assert.equal(isJoeCard(into), true);
  assert.deepEqual(into.destinations, [{ platform: "tiktok", account: "houseofacme" }, { platform: "instagram", account: "joegarner" }]);
  const back = spacePatch(into, false);
  assert.equal(isJoeCard(back), false);
  assert.deepEqual(back.accounts, ["houseofacme"]);
  assert.deepEqual(back.destinations, [{ platform: "tiktok", account: "houseofacme" }]);
  assert.deepEqual(spacePatch({}, false), { accounts: [], destinations: [] });
});
t("Joe's ideas read From Joe; From you follows who is looking", () => {
  const j = { id: "j1", plan: { idea_by: "joe" }, reference: { added_by: "joe" } };
  const a = { id: "a1", plan: { idea_by: "ann" } };
  const c = { id: "c1" };
  assert.equal(ideaSource(j), "Joe");
  assert.equal(ideaSource(a), "you");
  assert.deepEqual(bySource([j, a, c], "you").map((x) => x.id), ["a1"]);
  assert.deepEqual(bySource([j, a, c], "you", "Joe").map((x) => x.id), ["j1"]);
  assert.deepEqual(bySource([j, a, c], "claude").map((x) => x.id), ["c1"]);
});
t("destinations name @joegarner", () => {
  assert.equal(destinationsText({ destinations: [{ platform: "instagram", account: "joegarner" }] }), "IG @joegarner");
});
console.log(`\n${n} passed`);
