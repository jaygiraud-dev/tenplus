import assert from "node:assert/strict";
import { wordRange, lengthCheck, ruleChecks, beatWarnings, wordsIn } from "../src/lib/scriptChecks.js";

const RULES = [
  "A real number in the hook",
  "End with one job for the comments. Pinned comment within the hour",
  "Never about what kava does. Never \"alcohol alternative\"",
  "No jargon: co-packer, 3PL, kavalactones, emulsion",
  "No text over your face",
  "TikTok 15–25s, Instagram up to about 30s (about 40–75 spoken words)",
  "Face cover, title in the top band",
];
const LINES = [
  "We're 12 days from our first production run. I'm posting every Monday and Wednesday until our drinks are made in Tampa, Florida.",
  "In case you're new here, my fiancé and I created a non-alc drink brand that gives you a buzz. It's made with kava, a plant from the South Pacific.",
  "We couldn't find anything out there that tasted really good without fake flavours and cheap ingredients. So we made our own, with real fruit and premium ingredients.",
  "It's taken us 2 years to get this right.",
  "Production is November 30th. We're bootstrapped and flying to Florida. It's going to be chaotic, and you're coming with us.",
  "Which would you try first, Pear or Lime? See you Monday with another update.",
].map((text, i) => ({ n: i + 1, text }));

assert.deepEqual(wordRange(RULES), { min: 40, max: 75 });
assert.deepEqual(wordRange(["up to 60 to 90 words"]), { min: 60, max: 90 });
assert.deepEqual(wordRange(["about 40-75 words"]), { min: 40, max: 75 });
assert.equal(wordRange(["TikTok 15–25s"]), null);
assert.equal(wordRange(["75–40 words"]), null);
assert.equal(wordRange(null), null);

assert.equal(wordsIn(LINES.map((b) => b.text).join("\n")), 121);
const long = lengthCheck(121, { min: 40, max: 75 });
assert.equal(long.state, "long"); assert.equal(long.cut, 46); assert.equal(long.seconds, 47);
assert.equal(lengthCheck(50, { min: 40, max: 75 }).state, "ok");
assert.equal(lengthCheck(30, { min: 40, max: 75 }).add, 10);
assert.equal(lengthCheck(30, null).state, "none");
assert.equal(lengthCheck(-3, null).words, 0);

const marks = ruleChecks(RULES, LINES);
const st = Object.fromEntries(marks.map((m) => [m.text.slice(0, 12), m.state]));
assert.equal(marks[0].state, "ok");
assert.equal(marks[1].state, "ok");
assert.equal(marks[2].state, "ok");
const relax = ruleChecks(RULES, [{ n: 1, text: "Day 1" }, { n: 2, text: "It helps you relax. Pear or Lime?" }]);
assert.equal(relax[2].state, "warn"); assert.equal(relax[2].beat, 2); assert.match(relax[2].why, /relax/);
assert.equal(marks[3].state, "ok");
assert.equal(marks[4].state, "film");
assert.equal(marks[5].state, "warn");
assert.match(marks[5].why, /cut about 46/);
assert.equal(marks[6].state, "film");
assert.ok(st);

const bad = ruleChecks(RULES, [{ n: 1, text: "Our co-packer is great" }, { n: 2, text: "An alcohol alternative. See you soon." }]);
assert.equal(bad[0].state, "warn"); assert.equal(bad[0].beat, 1);
assert.equal(bad[1].state, "warn"); assert.equal(bad[1].beat, 2);
assert.equal(bad[2].state, "warn"); assert.match(bad[2].why, /alcohol alternative/i);
assert.equal(bad[3].state, "warn"); assert.match(bad[3].why, /co-packer/);
assert.equal(bad[5].state, "warn"); assert.match(bad[5].why, /add about/);
const mid = ruleChecks(RULES, [{ n: 1, text: "" }, { n: 2, text: "Our co-packer is late" }, { n: 3, text: "" }]);
assert.equal(mid[0].state, "film"); assert.equal(mid[1].state, "film"); assert.equal(mid[3].state, "warn");
const noAsk = ruleChecks(RULES, [{ n: 1, text: "Day 3 of 12" }, { n: 2, text: "See you Monday." }]);
assert.equal(noAsk[0].state, "ok"); assert.equal(noAsk[1].state, "warn"); assert.equal(noAsk[1].beat, 2);
const noNum = ruleChecks(RULES, [{ n: 1, text: "Hello there" }]);
assert.equal(noNum[0].state, "warn"); assert.match(noNum[0].why, /No number/);
assert.ok(ruleChecks(RULES, []).every((m) => m.state === "film"));
assert.ok(ruleChecks(RULES, [{ n: 1, text: "   " }]).every((m) => m.state === "film"));
assert.deepEqual(ruleChecks(null, LINES), []);

assert.deepEqual(beatWarnings(marks, 2), []);
assert.deepEqual(beatWarnings(relax, 2), ["“relax” may say what kava does"]);
assert.deepEqual(beatWarnings(bad, 1), ["No number in your first line yet", "“co-packer” · No jargon: co-packer, 3PL, kavalactones, emulsion"]);
assert.deepEqual(beatWarnings(marks, 1), []);
assert.deepEqual(beatWarnings(null, 1), []);

console.log("script-checks: all good");
