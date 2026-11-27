#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";
import { person } from "./person.mjs";
import * as S from "../src/lib/sourcingQuestions.js";
import { loadQuestions, patchQuestion, addQuestion, addAnswer } from "../src/lib/sourcingQuestionsData.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["topic", "event", "sku", "code", "ask", "context", "who", "price", "unit", "moq", "lead", "via"]);
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY missing"); process.exit(1); }
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const me = person().key;

const parseAsk = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean)
  .map((x) => { const m = x.match(/^(.*?)\s*#\s*(\w+)$/); return m ? { name: m[1].trim(), booth: m[2] } : { name: x }; });

const data = await loadQuestions(sb);
const byNum = (n) => data.questions.find((q) => String(q.num) === String(n).replace(/^q/i, ""));
const need = (q, n) => { if (!q) { console.error(`No question Q${n}. Try: list --all`); process.exit(1); } return q; };

if (cmd === "list" || !cmd) {
  const ev = S.currentEvent(data.events, data.questions);
  const qs = flags.all ? data.questions : data.questions.filter((q) => !ev || q.event_id === ev.id);
  if (ev && !flags.all) console.log(`${ev.name} · ${ev.event_date}${ev.end_date ? `–${ev.end_date}` : ""}`);
  for (const q of qs) {
    console.log(`Q${q.num} [${S.STATUS[q.status]?.label}] ${q.question}${S.whomText(q.ask_whom) ? `  — ask ${S.whomText(q.ask_whom)}` : ""}`);
    for (const a of q.answers) {
      const im = S.canImpact(a, q, data.bom, data.prices).filter((x) => x.delta != null).map((x) => `${S.centsText(x.delta)} ${x.sku_name}`).join(", ");
      console.log(`    · ${a.who || "?"}: ${a.said}${S.numbersText(a) ? ` (${S.numbersText(a)})` : ""}${im ? ` → ${im}` : ""}`);
    }
    if (q.decision) console.log(`    ✓ ${q.decision}`);
  }
} else if (cmd === "add") {
  const question = pos.join(" ").trim();
  if (!question) { console.error('add "<question>"'); process.exit(1); }
  const ev = flags["no-event"] ? null : flags.event ? data.events.find((e) => e.name.toLowerCase().includes(String(flags.event).toLowerCase())) : S.currentEvent(data.events, data.questions);
  const row = await addQuestion(sb, { question, topic: flags.topic || null, context: flags.context || null, sku_id: flags.sku || null, cost_code: flags.code || null, ask_whom: parseAsk(flags.ask), event_id: ev?.id || null, created_by: me });
  console.log(`Added Q${row.num}${ev ? ` to ${ev.name}` : ""}: ${question}`);
} else if (cmd === "answer") {
  const q = need(byNum(pos[0]), pos[0]);
  const said = pos.slice(1).join(" ").trim();
  const pick = (q.ask_whom || []).find((w) => flags.who && w.name.toLowerCase().includes(String(flags.who).toLowerCase()));
  const a = await addAnswer(sb, { question_id: q.id, said, who: pick?.name || flags.who || null, vendor_id: pick?.vendor_id || null, price: flags.price ?? null, unit: flags.unit || null, moq: flags.moq || null, lead_days: flags.lead ?? null, via: flags.via || "chat" }, me);
  if (!a) { console.error("An answer needs words."); process.exit(1); }
  const im = S.canImpact(a, q, data.bom, data.prices).filter((x) => x.delta != null).map((x) => `${S.centsText(x.delta)} ${x.sku_name}`).join(", ");
  console.log(`Q${q.num}: recorded ${a.who || "an answer"}${S.numbersText(a) ? ` (${S.numbersText(a)})` : ""}${im ? ` → ${im}` : ""}`);
} else if (cmd === "status") {
  const q = need(byNum(pos[0]), pos[0]);
  if (!S.STATUS[pos[1]]) { console.error(`status is one of ${Object.keys(S.STATUS).join(", ")}`); process.exit(1); }
  await patchQuestion(sb, q.id, { status: pos[1] });
  console.log(`Q${q.num} → ${S.STATUS[pos[1]].label}`);
} else if (cmd === "decide") {
  const q = need(byNum(pos[0]), pos[0]);
  const decision = pos.slice(1).join(" ").trim();
  await patchQuestion(sb, q.id, { decision, status: "decided" });
  console.log(`Q${q.num} decided: ${decision}`);
} else {
  console.error("usage: questions.mjs list | add | answer | status | decide  (see the top of the file)");
  process.exit(1);
}
