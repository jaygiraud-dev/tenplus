import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { voiceContext, normalizeIntent, resolveRecipient, spokenWaiting, spokenAgenda, needWord, INTENT_SCHEMA, ACTIONS } from "../src/lib/voice.js";

const now = new Date(2026, 9, 14, 8, 0).getTime();
const board = [
  { thread_id: "t1", counterpart_name: "Blake Lee", counterpart_email: "blake@kalani.example", vendor_name: "Kalani", subject: "Invoice", whose_turn: "us", status: "open", last_said: "Blake: invoice due" },
  { thread_id: "t2", counterpart_name: "Sully Ray", counterpart_email: "sully@quartzcanning.example", vendor_name: "Quartz", subject: "Pallets", whose_turn: "them", status: "open" },
  { thread_id: "t3", counterpart_name: "News", counterpart_email: "n@x.com", whose_turn: "us", status: "noise" },
  { thread_id: "t4", counterpart_name: "Tulsi", counterpart_email: "tulsi@nvnutra.example", whose_turn: "us", status: "open" },
];
const gantt = [{ id: "g1", name: "Wire Kalani INV-0061", o: "hendra", s: "todo" }, { id: "g2", name: "Done", s: "done" }];
const ctx = voiceContext({ board, gantt, now });

assert.equal(ctx.today, "2026-10-14 (Wednesday)");
assert.deepEqual(ctx.conversations.map((c) => [c.id, c.waiting_on]), [["t1", "hendra"], ["t2", "them"], ["t4", "hendra"]]);
assert.deepEqual(ctx.tasks.map((t) => t.id), ["g1"]);

assert.deepEqual(INTENT_SCHEMA.properties.action.enum, ACTIONS);
assert.deepEqual([...INTENT_SCHEMA.required].sort(), Object.keys(INTENT_SCHEMA.properties).sort());

const blank = { thread_id: "", task_id: "", to: "", subject: "", body: "", task_name: "", due: "", owner: "", subtasks: [], say: "" };
const reply = normalizeIntent({ ...blank, action: "reply", thread_id: "t1", body: "Hi Blake, the wire goes out Friday.", say: "Drafting a reply to Blake." }, ctx);
assert.deepEqual([reply.action, reply.thread_id, reply.warnings], ["reply", "t1", []]);
assert.equal(normalizeIntent({ ...blank, action: "reply", thread_id: "t99", body: "x" }, ctx).action, "unknown", "an invented thread id is refused");
assert.equal(normalizeIntent({ ...blank, action: "reply", thread_id: "t1" }, ctx).action, "unknown", "a reply with nothing to say");
assert.equal(normalizeIntent({ ...blank, action: "done", task_id: "g2" }, ctx).action, "unknown", "a done task isn't on the list");
const task = normalizeIntent({ ...blank, action: "task", task_name: "Call Sully", due: "2026-10-15", owner: "dylan", subtasks: ["pallets", " "] }, ctx);
assert.deepEqual([task.action, task.due, task.owner, task.subtasks], ["task", "2026-10-15", "dylan", ["pallets"]]);
assert.equal(normalizeIntent({ ...blank, action: "task", task_name: "x", due: "Thursday" }, ctx).due, "", "only a real date");
assert.equal(normalizeIntent({ action: "launch missiles" }, ctx).action, "unknown");
assert.equal(normalizeIntent(null, ctx).say, "Sorry, I didn't get that.");
assert.deepEqual(normalizeIntent({ ...blank, action: "email", to: "Sully", body: "We need pallets." }, ctx).warnings, ["It says “need” — reword it before you send."]);
assert.equal(needWord("we'd like"), false);
assert.equal(needWord("Needs a PO"), true);

assert.equal(resolveRecipient("ops@kalani.example", ctx.conversations), "ops@kalani.example");
assert.equal(resolveRecipient("Sully", ctx.conversations), "Sully Ray <sully@quartzcanning.example>");
assert.equal(resolveRecipient("Blake at Kalani".replace(" at", ""), ctx.conversations), "Blake Lee <blake@kalani.example>");
assert.equal(resolveRecipient("Somebody New", ctx.conversations), "");

assert.equal(spokenWaiting(board), "2 people are waiting on you: Blake at Kalani and Tulsi.");
assert.equal(spokenWaiting([]), "Nobody is waiting on you.");
assert.equal(spokenAgenda([{ group: "overdue", title: "Wire Kalani" }, { group: "today", title: "CanSupply PO" }, { group: "later", title: "x" }]), "1 overdue: Wire Kalani. 1 due today: CanSupply PO.");
assert.equal(spokenAgenda([]), "Nothing is overdue or due today.");

const require = createRequire(import.meta.url);
const { handler } = require("../netlify/functions/voice.js");
assert.equal((await handler({ httpMethod: "GET", headers: {} })).statusCode, 405);
assert.equal((await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({ transcript: "hi" }) })).statusCode, 401);
const src = readFileSync(new URL("../netlify/functions/voice.js", import.meta.url), "utf8");
assert.equal(/requireAuth\(event\)/.test(src), true, "signed-in user only");
assert.equal(/allowServiceKey|allowRaiseKey/.test(src), false, "no service, agent or raise key");
assert.deepEqual([...src.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]),
  ["@anthropic-ai/sdk", "./_lib/requireAuth", "./_lib/cors", "../../src/lib/voice.js"], "Claude and the rules only — no Gmail, no sender");

console.log("voice: all passed");
