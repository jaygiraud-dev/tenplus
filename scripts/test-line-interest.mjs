import assert from "node:assert/strict";
import { interestRow, isEmptyRow, normLine, normLevel, stateFlag, rollup, isSecondDrink, lineText, splitText, typeLabel, CASE_CANS } from "../src/lib/lineInterest.js";
import { saveInterest } from "../src/lib/lineInterestData.js";

const row = (state, o) => ({ state, kratom_age_min: 21, kratom_onprem: "caution", kratom_retail: "ok", kratom_d2c: "ok", local_bans: [], watch: null, kava_note: null, verified_at: "2026-10-26", next_review: "2027-06-01", ...o });
const FL = row("FL", { kratom_status: "regulated", kratom_onprem: "ok" });
const TN = row("TN", { kratom_status: "banned", kratom_onprem: "blocked", kratom_retail: "blocked", kratom_d2c: "blocked" });
const NM = row("NM", { kratom_status: "closed", kratom_onprem: "blocked", kratom_retail: "ok" });
const NY = row("NY", { kratom_status: "regulated", kratom_onprem: "ok", kava_note: "NY bars food establishments from selling kava drinks." });
const RULES = [FL, TN, NM, NY];
const T = new Date("2026-11-25T12:00:00Z");

assert.deepEqual(["kratom", "INSPIRE", "kanna", "Blue lotus", "blue_lotus", "kava", "x"].map(normLine), ["inspire", "inspire", "upbeat", "blue_lotus", "blue_lotus", "hydration", null]);
assert.deepEqual(["would pre-order", "preorder", "would_preorder", "interested", "no", "clear", "huh"].map(normLevel), ["would_preorder", "would_preorder", "would_preorder", "interested", "not_interested", null, undefined]);

assert.deepEqual(interestRow({ account_id: "a1", line: "kratom", level: "preorder", cases: "2", note: "  wants 4-packs ", via: "Mitch Sullivan, samples" }, "hendra"),
  { account_id: "a1", line: "inspire", level: "would_preorder", cases: 2, note: "wants 4-packs", via: "Mitch Sullivan, samples", created_by: "hendra" });
assert.equal(interestRow({ account_id: "a1", line: "upbeat", level: null }).level, null, "a cleared chip");
assert.throws(() => interestRow({ account_id: "a1", line: "hops", level: "interested" }), /Unknown line/);
assert.throws(() => interestRow({ account_id: "a1", line: "upbeat", level: "keen" }), /Unknown level/);
assert.throws(() => interestRow({ account_id: "a1", line: "upbeat", level: "interested", cases: -1 }), /negative/);
assert.throws(() => interestRow({ line: "upbeat", level: "interested" }), /No account/);
assert.equal(isEmptyRow({ level: null, cases: null, note: " " }), true);
assert.equal(isEmptyRow({ level: null, cases: 0, note: null }), false, "zero cases is a fact");

assert.deepEqual(stateFlag("inspire", { state: "FL", account_type: "kava_bar" }, RULES, T), { flag: null, label: null });
assert.equal(stateFlag("inspire", { state: "TN", account_type: "kava_bar" }, RULES, T).flag, "blocked");
assert.equal(stateFlag("inspire", { state: "NM", account_type: "bar" }, RULES, T).flag, "blocked", "a bar only pours on-premise");
assert.deepEqual(stateFlag("inspire", { state: "NM", account_type: "kava_bar" }, RULES, T), { flag: "check", label: "INSPIRE not on-premise in NM" }, "a kava bar can still sell cans on its shelf");
assert.deepEqual(stateFlag("inspire", { state: "FL", city: "Samesota", account_type: "kava_bar" }, [{ ...FL, local_bans: ["Samesota County"] }], T), { flag: "blocked", label: "INSPIRE is banned in Samesota County, FL" }, "a local ban");
assert.equal(stateFlag("inspire", { state: "FL", city: "Tampa", account_type: "kava_bar" }, [{ ...FL, local_bans: ["Samesota County"] }], T).flag, "check", "elsewhere in a state with a local ban");
assert.equal(stateFlag("inspire", { state: "WY" }, RULES, T).flag, "check", "no rules on file");
assert.equal(stateFlag("inspire", {}, RULES, T).label, "No state on the account");
assert.equal(stateFlag("inspire", { state: "FL", account_type: "kava_bar" }, [{ ...FL, next_review: "2026-11-01" }], T).label, "FL rules due for re-verifying");
assert.deepEqual(stateFlag("upbeat", { state: "TN" }, RULES, T), { flag: null, label: null }, "no kanna rules on file");
assert.equal(stateFlag("hydration", { state: "NY" }, RULES, T).flag, "check");

const ACCTS = [
  { id: "a1", name: "Kava Kraft", account_type: "kava_bar", state: "FL" },
  { id: "a2", name: "Bula Bay", account_type: "kava_bar", state: "FL" },
  { id: "a3", name: "Sober Shelf", account_type: "na_bottle_shop", state: "FL" },
  { id: "a4", name: "Music City Nectar", account_type: "kava_bar", state: "TN" },
  { id: "a5", name: "Santa Fe Kava", account_type: "kava_bar", state: "NM" },
];
const ROWS = [
  { account_id: "a1", line: "inspire", level: "would_preorder", cases: 3 },
  { account_id: "a1", line: "upbeat", level: "interested", cases: null },
  { account_id: "a2", line: "inspire", level: "interested", cases: 1.5 },
  { account_id: "a2", line: "upbeat", level: "would_preorder", cases: 2 },
  { account_id: "a3", line: "inspire", level: "not_interested" },
  { account_id: "a3", line: "upbeat", level: "would_preorder", cases: 1 },
  { account_id: "a4", line: "inspire", level: "would_preorder", cases: 10 },
  { account_id: "a5", line: "inspire", level: "interested", cases: 1 },
  { account_id: "a5", line: "upbeat", level: null, cases: null, note: "ask again" },
  { account_id: "zz", line: "blue_lotus", level: "interested" },
];
const R = rollup(ROWS, ACCTS, { rules: RULES, today: T });
const I = R.inspire, U = R.upbeat;
assert.deepEqual([I.accounts, I.interested, I.wouldPreorder, I.notInterested, I.cases, I.cans], [3, 2, 1, 1, 5.5, 5.5 * CASE_CANS]);
assert.deepEqual(I.blocked.map((b) => [b.name, b.label]), [["Music City Nectar", "INSPIRE can't be sold in TN"]]);
assert.deepEqual(I.check.map((b) => b.name), ["Santa Fe Kava"]);
assert.deepEqual(I.byState, { FL: { accounts: 2, wouldPreorder: 1, cases: 4.5 }, NM: { accounts: 1, wouldPreorder: 0, cases: 1 } }, "TN never appears");
assert.deepEqual(I.byType, { kava_bar: { accounts: 3, wouldPreorder: 1, cases: 5.5 } });
assert.deepEqual([U.accounts, U.wouldPreorder, U.cases, U.blocked.length], [3, 2, 3, 0]);
assert.deepEqual(U.byType, { kava_bar: { accounts: 2, wouldPreorder: 1, cases: 2 }, na_bottle_shop: { accounts: 1, wouldPreorder: 1, cases: 1 } });
assert.equal(R.blue_lotus.accounts, 1);
assert.equal(R.blue_lotus.check.length, 0);
assert.equal(R.hydration.accounts, 0);
assert.deepEqual(Object.keys(rollup([], [], { lines: ["inspire", "upbeat"] })), ["inspire", "upbeat"]);
assert.equal(lineText(I), "INSPIRE: 3 accounts interested · 1 would pre-order · 5.5 cases (132 cans) · 1 not interested · 1 in a state where it can't be sold (not counted)");
assert.equal(lineText(rollup([], [], {}).upbeat), "UPBEAT: 0 accounts interested · 0 would pre-order · 0 cases");

assert.deepEqual(splitText(I.byState), ["FL 2 (1 would pre-order, 4.5 cases)", "NM 1 (1 case)"]);
assert.deepEqual(splitText(U.byType, typeLabel), ["Kava bar 2 (1 would pre-order, 2 cases)", "NA bottle shop 1 (1 would pre-order, 1 case)"]);
assert.equal(typeLabel("new_kind"), "new kind");

assert.equal(isSecondDrink({ num: 5, topic: "Second drink", question: "Which active is the second drink: kratom, kanna, blue lotus or hops?" }), true);
assert.equal(isSecondDrink({ topic: "Pear concentrate", question: "Greenfield?" }), false);

function stub() {
  const db = [];
  const from = () => {
    let op = "select", payload = null; const f = [];
    const b = {
      select: () => b, single: () => b,
      eq: (k, v) => { f.push([k, v]); return b; },
      insert: (p) => { op = "insert"; payload = p; return b; },
      update: (p) => { op = "update"; payload = p; return b; },
      delete: () => { op = "delete"; return b; },
      then: (res, rej) => {
        const m = (r) => f.every(([k, v]) => r[k] === v);
        let out = { data: null, error: null };
        if (op === "insert") { const r = { id: "r" + (db.length + 1), ...payload }; db.push(r); out.data = r; }
        else if (op === "update") db.filter(m).forEach((r) => Object.assign(r, payload));
        else if (op === "delete") { for (let i = db.length - 1; i >= 0; i--) if (m(db[i])) db.splice(i, 1); }
        else out.data = db.filter(m);
        return Promise.resolve(out).then(res, rej);
      },
    };
    return b;
  };
  return { db, from };
}
const sb = stub();
const a = await saveInterest(sb, { account_id: "a1", line: "inspire", level: "interested" }, { by: "hendra" });
assert.equal(a.created_by, "hendra");
await saveInterest(sb, { account_id: "a1", line: "inspire", level: "would_preorder", cases: 2, via: "Mitch Sullivan, samples" });
assert.deepEqual(sb.db.map((r) => [r.line, r.level, r.cases, r.via, r.created_by]), [["inspire", "would_preorder", 2, "Mitch Sullivan, samples", "hendra"]], "one row per account per line; who made it stays");
await saveInterest(sb, { account_id: "a1", line: "inspire", level: null });
assert.equal(sb.db.length, 0, "cleared and empty → gone");

console.log("test:line-interest ok");
