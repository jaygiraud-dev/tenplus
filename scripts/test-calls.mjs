#!/usr/bin/env node
import * as C from "../src/lib/calls.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const now = Date.parse("2026-11-03T16:00:00Z");
const iso = (s) => new Date(Date.parse(s)).toISOString();

eq("nothing logged → look back 3 days, skip nothing", C.scanWindow([], now), { since: iso("2026-10-31T16:00:00Z"), skip: [] });
const rows = [
  { meeting_id: "a", meeting_at: "2026-11-02T18:00:00Z" },
  { meeting_id: "b", meeting_at: "2026-11-01T17:00:00Z" },
  { meeting_id: "c", meeting_at: "2026-10-20T17:00:00Z" },
];
eq("logged → from a day before the newest call, skipping the ones logged in that window",
  C.scanWindow(rows, now), { since: iso("2026-11-01T18:00:00Z"), skip: ["a"] });
eq("an old newest call → never further back than 14 days",
  C.scanWindow([{ meeting_id: "x", meeting_at: "2026-09-01T00:00:00Z" }], now), { since: iso("2026-10-20T16:00:00Z"), skip: [] });
eq("a bad date is ignored", C.scanWindow([{ meeting_id: "z", meeting_at: "nope" }], now).since, iso("2026-10-31T16:00:00Z"));

const p = C.toProposals(" Note on Kalani: production COA by Nov 10 |  | Q4 answer: Greenfield pear $3.95/lb, 4 pails ");
eq("pipe list → numbered open proposals, blanks dropped", p, [
  { n: 1, text: "Note on Kalani: production COA by Nov 10", state: "open" },
  { n: 2, text: "Q4 answer: Greenfield pear $3.95/lb, 4 pails", state: "open" },
]);
eq("an array works too", C.toProposals(["a", { text: "b" }]).map((x) => x.text), ["a", "b"]);
eq("pick 'all'", C.pickNumbers("all", p), [1, 2]);
eq("pick '2, 9' → only ones that exist", C.pickNumbers("2, 9", p), [2]);
eq("pick nothing", C.pickNumbers("", p), []);
const marked = C.markProposals(p, [1], "recorded");
eq("mark recorded", marked.map((x) => x.state), ["recorded", "open"]);
eq("the original is untouched", p[0].state, "open");
let threw = false; try { C.markProposals(p, [1], "done"); } catch { threw = true; }
eq("an unknown state throws", threw, true);

const log = [
  { meeting_id: "a", title: "Kalani sync", with_who: "Blake (Kalani)", meeting_at: "2026-11-02T18:00:00Z", proposals: marked },
  { meeting_id: "b", title: "Dentist", meeting_at: "2026-11-02T20:00:00Z", skipped: "personal", proposals: [] },
  { meeting_id: "c", title: "Good Spring", meeting_at: "2026-11-03T15:00:00Z", proposals: [{ n: 1, text: "x", state: "declined" }] },
  { meeting_id: "d", title: "Retail call", meeting_at: "2026-11-01T15:00:00Z", proposals: C.toProposals("y|z") },
];
eq("pending: open proposals only, skipped calls never, newest first", C.pendingCalls(log).map((r) => r.meeting_id), ["a", "d"]);
const lines = C.pendingLines(log);
eq("pending lines: a header and one line per call", lines.length, 3);
eq("…the header counts calls", lines[0].startsWith("CALLS — 2 calls"), true);
eq("…a line names the call and only its open proposals", lines[1], "  - Mon, Nov 2 · Kalani sync · with Blake (Kalani) · 1 to record: 2. Q4 answer: Greenfield pear $3.95/lb, 4 pails");
eq("nothing pending → no lines", C.pendingLines([log[1], log[2]]), []);

import { readFileSync } from "node:fs";
eq("the newest session of a meeting: the project + when it met", C.callId("01A1D636-BCFC-76C2-99EC-D98AB603021C", "2026-11-13T18:44:13.171151Z"), "cm:01a1d636-bcfc-76c2-99ec-d98ab603021c@2026-11-13T18:44:13.171Z");
eq("…a recurring meeting's next session is a new call", C.callId("01a1d636-bcfc-76c2-99ec-d98ab603021c", "2026-11-20T18:44:13Z") !== C.callId("01a1d636-bcfc-76c2-99ec-d98ab603021c", "2026-11-13T18:44:13Z"), true);
eq("an earlier session by its notes document", C.callId("3F2B1C4D-1A2B-4C3D-8E9F-0A1B2C3D4E5F"), "cm:3f2b1c4d-1a2b-4c3d-8e9f-0a1b2c3d4e5f");
eq("…an id already prefixed stays the same", C.callId("cm:3f2b1c4d-1a2b-4c3d-8e9f-0a1b2c3d4e5f"), "cm:3f2b1c4d-1a2b-4c3d-8e9f-0a1b2c3d4e5f");
eq("…anything else is no id", [C.callId(""), C.callId("not_123"), C.callId(null), C.callId("01a1d636-bcfc-76c2-99ec-d98ab603021c", "nope")], [null, null, null, null]);
const scout = readFileSync(new URL("../.claude/agents/meeting-scout.md", import.meta.url), "utf8");
const tools = (scout.match(/^tools:\s*(.+)$/m)?.[1] || "").split(",").map((t) => t.trim());
eq("the scout holds Claude Meetings' read tools and nothing else", tools, C.SCOUT_TOOLS);
const brief = readFileSync(new URL("../.claude/skills/brief/SKILL.md", import.meta.url), "utf8");
eq("/brief and the scout no longer read Granola", [/mcp__Granola|Granola not connected/.test(scout + brief), /Claude Meetings not connected/.test(brief)], [false, true]);

console.log(fails ? `\n${fails} failed` : "\nall ok");
process.exit(fails ? 1 : 0);
