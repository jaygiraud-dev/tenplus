
export const ACTIONS = ["reply", "email", "task", "done", "waiting", "agenda", "open", "unknown"];

export const INTENT_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["action", "thread_id", "task_id", "to", "subject", "body", "task_name", "due", "owner", "subtasks", "say"],
  properties: {
    action: { type: "string", enum: ACTIONS },
    thread_id: { type: "string", description: "reply / open: the id of the conversation from the list, else empty" },
    task_id: { type: "string", description: "done / open: the id of the task from the list, else empty" },
    to: { type: "string", description: "email: the recipient's email address from the list if known, else the name as said, else empty" },
    subject: { type: "string", description: "email: a 2–6 word subject, else empty" },
    body: { type: "string", description: "reply / email: the email text Joe dictated, cleaned up, in his voice, no sign-off, else empty" },
    task_name: { type: "string", description: "task: a short imperative name, else empty" },
    due: { type: "string", description: "task: YYYY-MM-DD when a day was said, else empty" },
    owner: { type: "string", enum: ["joe", "ann", "both", ""] },
    subtasks: { type: "array", items: { type: "string" } },
    say: { type: "string", description: "One short sentence to read back to Joe, spoken style, no markdown" },
  },
};

export const SYSTEM = `You turn what Joe Garner (COO of ACME, a kava drink company — legal name Evergreen Elixirs US Ltd.) said into his phone while driving into ONE action. He is speaking, so expect filler words, run-ons and speech-to-text mistakes; work out what he means.

Actions:
- reply: he wants to answer someone. Pick the conversation from "conversations" whose person, company or subject matches; put its id in thread_id. body = the email he dictated, tidied into short plain sentences in his voice — keep every fact, number and date exactly as said, add none. Start with "Hi <first name>," when you know it.
- email: a new email to someone (no matching conversation, or he says "new email"). to = their address from the conversations if you can match the person, else the name he said. subject: 2–6 words. body as for reply.
- task: capture something to do. task_name: short and imperative ("Call Sully about pallet count"). due: YYYY-MM-DD only if he named a day (resolve "Thursday", "tomorrow", "end of week" from today's date). subtasks: separate steps he listed, else []. owner: "ann" if it's for Ann, "both" if for both, else "joe".
- done: he finished something on the task list — task_id from "tasks".
- waiting: he asks who or what is waiting on him, or what came in.
- agenda: he asks what's on his plate, due today, overdue, what to do next.
- open: he wants to see a conversation (thread_id) or a task (task_id).
- unknown: anything else, or you can't tell which conversation/task he means — say so in "say" and ask him to try again naming the person.

Email rules (reply and email): never write the word "need" — use "we're looking for", "we'd like", "could you". The company in an email is Evergreen Elixirs US Ltd., never "ACME Beverage Co.". Never write a bank account, routing or card number. No sign-off or signature — his signature is added.

say: one short spoken sentence confirming what you'll do ("Drafting a reply to Blake saying the wire goes out Friday."), or the question back. No markdown, no lists.
Leave every field that doesn't apply empty ("" or []).`;

const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + "T12:00:00").getTime());
export const needWord = (s) => /\bneed(s|ed|ing)?\b/i.test(String(s || ""));

export function voiceContext({ board = [], gantt = [], me = "joe", now = Date.now() } = {}) {
  const d = new Date(now);
  return {
    today: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} (${d.toLocaleDateString("en-US", { weekday: "long" })})`,
    me,
    conversations: (board || []).filter((r) => r && r.thread_id && r.status !== "noise").slice(0, 60).map((r) => ({
      id: r.thread_id, person: clip(r.counterpart_name, 60), email: clip(r.counterpart_email, 80), company: clip(r.vendor_name, 60),
      subject: clip(r.subject, 90), waiting_on: r.whose_turn === "us" ? "joe" : r.whose_turn === "them" ? "them" : "nobody", last_said: clip(r.last_said, 160),
    })),
    tasks: (gantt || []).filter((t) => t && t.id && (t.s || "todo") !== "done").slice(0, 200).map((t) => ({ id: t.id, name: clip(t.name, 110), owner: t.o || "" })),
  };
}

export function normalizeIntent(raw, ctx = {}) {
  const r = raw && typeof raw === "object" ? raw : {};
  const threads = new Map((ctx.conversations || []).map((c) => [c.id, c]));
  const tasks = new Map((ctx.tasks || []).map((t) => [t.id, t]));
  let action = ACTIONS.includes(r.action) ? r.action : "unknown";
  const out = {
    action,
    thread_id: threads.has(r.thread_id) ? r.thread_id : "",
    task_id: tasks.has(r.task_id) ? r.task_id : "",
    to: clip(r.to, 200), subject: clip(r.subject, 120),
    body: String(r.body || "").trim().slice(0, 4000),
    task_name: clip(r.task_name, 140), due: isDay(r.due) ? r.due : "",
    owner: ["joe", "ann", "both"].includes(r.owner) ? r.owner : "",
    subtasks: (Array.isArray(r.subtasks) ? r.subtasks : []).map((s) => clip(s, 140)).filter(Boolean).slice(0, 12),
    say: clip(r.say, 300),
    warnings: [],
  };
  const fail = (say) => { out.action = "unknown"; out.say = say; return out; };
  if (action === "reply" && !out.thread_id) return fail("I couldn't tell which conversation to reply to. Try again with their name.");
  if ((action === "reply" || action === "email") && !out.body) return fail("I didn't catch what to say. Try again.");
  if (action === "task" && !out.task_name) return fail("I didn't catch the task. Try again.");
  if (action === "done" && !out.task_id) return fail("I couldn't find that task on your list.");
  if (action === "open" && !out.thread_id && !out.task_id) return fail("I couldn't tell what to open.");
  if ((action === "reply" || action === "email") && needWord(out.body)) out.warnings.push("It says “need” — reword it before you send.");
  if (!out.say) out.say = action === "unknown" ? "Sorry, I didn't get that." : "";
  return out;
}

export function resolveRecipient(to, conversations = []) {
  const t = String(to || "").trim();
  if (!t) return "";
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(t)) return t;
  const words = t.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const hits = new Map();
  for (const c of conversations) {
    const hay = `${c.person || c.counterpart_name || ""} ${c.company || c.vendor_name || ""}`.toLowerCase();
    const email = c.email || c.counterpart_email;
    if (email && words.length && words.every((w) => hay.includes(w))) hits.set(email.toLowerCase(), c.person || c.counterpart_name ? `${c.person || c.counterpart_name} <${email}>` : email);
  }
  return hits.size === 1 ? [...hits.values()][0] : "";
}

const names = (list, max = 3) => {
  if (list.length <= max) return list.length < 2 ? (list[0] || "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  return `${list.slice(0, max).join(", ")} and ${list.length - max} more`;
};

export function spokenWaiting(board = []) {
  const rows = (board || []).filter((r) => r && r.whose_turn === "us" && r.status !== "noise");
  if (!rows.length) return "Nobody is waiting on you.";
  const who = rows.map((r) => {
    const p = String(r.counterpart_name || r.counterpart_email || "someone").split(/\s+/)[0];
    return r.vendor_name ? `${p} at ${r.vendor_name}` : p;
  });
  return `${rows.length === 1 ? "One person is" : `${rows.length} people are`} waiting on you: ${names(who)}.`;
}

export function spokenAgenda(items = []) {
  const over = items.filter((i) => i.group === "overdue"), today = items.filter((i) => i.group === "today");
  if (!over.length && !today.length) return "Nothing is overdue or due today.";
  const part = (list, label) => (list.length ? `${list.length} ${label}: ${names(list.map((i) => i.title), 2)}` : "");
  return `${[part(over, "overdue"), part(today, "due today")].filter(Boolean).join(". ")}.`;
}
