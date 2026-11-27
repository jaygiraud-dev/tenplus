
const Anthropic = require("@anthropic-ai/sdk");
const O = require("../../../src/lib/outreach.js");

const MODEL = "claude-opus-5-5";
const FALLBACK = { headers: { "anthropic-beta": "server-side-fallback-2026-07-01" } };

const configured = () => !!process.env.ANTHROPIC_API_KEY;
const client = () => new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

function jsonFrom(resp) {
  if (resp?.stop_reason === "refusal") throw new Error("Claude declined to write this");
  const text = (resp?.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  try { return JSON.parse(text); } catch {  }
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Claude's answer wasn't JSON");
  return JSON.parse(m[0]);
}

const VARIANTS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["variants"],
  properties: {
    variants: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "angle", "subjects", "body_html"],
        properties: {
          name: { type: "string" },
          angle: { type: "string" },
          subjects: { type: "array", items: { type: "string" } },
          body_html: { type: "string" },
        },
      },
    },
  },
};

function variantsPrompt({ audience, base, angles, group, count, facts, style }) {
  const pb = O.COPY_PLAYBOOK[audience];
  const A = O.AUDIENCES[audience];
  const merge = O.MERGE_FIELDS[audience].map((f) => `{{${f.key}}}`).join(", ");
  const angleLines = (angles.length ? angles : O.ANGLES[audience].slice(0, count)).map((a) => {
    const def = O.ANGLES[audience].find((x) => x.key === a || x.label === a);
    return `- ${def ? `${def.label}: ${def.hint}` : a}`;
  });
  const reader = audience === "raise"
    ? "a seed-stage investor (angel, operator angel, CPG or beverage fund, strategic, family office) who gets dozens of cold emails a day"
    : "the owner or buyer of an independent kava bar, premium lifestyle club or specialty store";
  return {
    system: [
      `You write first-touch cold emails for ACME, a canned sparkling kava drink, from Joe Garner (COO). The reader is ${reader}.`,
      `The sender company is ${A.company}. Never call it "ACME Beverage Co."`,
      "",
      "Structure, in this order:",
      ...pb.structure.map((s, i) => `${i + 1}. ${s}`),
      "",
      "Rules:",
      `- Body ${pb.body.minWords}–${pb.body.idealMax} words, never over ${pb.body.maxWords}. Short sentences, plain words: grade 5 reading level.`,
      `- Each subject line 2–${pb.subject.idealMax} words, under 30 characters, no exclamation marks, no capitals for emphasis. Write 2 subject lines per variant that test different hooks.`,
      "- Exactly one question in the body, and it is the ask — about interest, not a meeting.",
      "- Never write the word \"need\" (or needs, needed): use \"we're looking for\", \"we'd like\" or \"could you\".",
      "- No stock openers (\"hope this finds you well\", \"my name is\", \"I wanted to reach out\"), no hype adjectives, no urgency, no exclamation marks.",
      "- State ONLY the facts listed under FACTS. Every number in the email must appear in one of them. Do not invent traction, prices, margins, customers, dates or people.",
      "- Taste, format and occasion only: never what kava does to the body or mind (no relax, calm, stress, sleep, anxiety, mood, safe, health or medical words). \"Gives you a buzz\" is allowed.",
      audience === "raise"
        ? "- Never state a valuation, cap, discount, projection, forecast or return. Put the literal token {{deck_link}} where the deck link goes, as <a href=\"{{deck_link}}\">the deck</a>. No other links."
        : "- No links. Do not write a footer, address or unsubscribe line — one is added automatically.",
      `- Personalise with these merge fields only: ${merge}. Greet with "Hi {{first_name}},".`,
      "- Sign off as Joe (Joe Garner, COO" + (audience === "raise" ? ", Evergreen Elixirs Inc" : "") + ").",
      "- body_html is basic HTML: <p>, <br>, <b>, <i>, <ul>/<li>" + (audience === "raise" ? ", <a>" : "") + " only. No styles, images or tables.",
      "",
      "Each variant must take a clearly different angle so the test teaches something.",
      ...(pb.notes || []).map((n) => `Note: ${n}`),
    ].join("\n"),
    user: [
      `Write ${count} variant${count > 1 ? "s" : ""}.`,
      group ? `They go to: ${group}.` : "",
      "Angles, one per variant:",
      ...angleLines,
      "",
      "FACTS (the only facts you may state):",
      ...(facts.length ? facts.map((f) => `- ${f}`) : ["- (none set — write without numbers)"]),
      base ? `\nThe current best performer, to beat (keep what works, change the angle):\nSubjects: ${(base.subjects || []).map((s) => s.text).join(" | ")}\nBody:\n${O.htmlToText(O.sanitizeHtml(base.body_html))}` : "",
      style?.length ? `\nJoe's own voice, from his sent mail (voice only, never facts):\n${style.map((x) => `---\n${x}`).join("\n")}` : "",
      "",
      "Return JSON: {\"variants\": [{\"name\": short name, \"angle\": the angle, \"subjects\": [2 subject lines], \"body_html\": the body}]}.",
    ].filter(Boolean).join("\n"),
  };
}

async function writeVariants(opts) {
  if (!configured()) throw new Error("ANTHROPIC_API_KEY isn't set in Netlify");
  const count = Math.min(4, Math.max(1, Number(opts.count) || 3));
  const p = variantsPrompt({ ...opts, count, angles: opts.angles || [], facts: opts.facts || [] });
  const resp = await client().messages.create({
    model: MODEL, max_tokens: 8000,
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: VARIANTS_SCHEMA } },
    system: p.system,
    messages: [{ role: "user", content: p.user }],
  }, FALLBACK);
  const out = jsonFrom(resp);
  return (out.variants || []).slice(0, count).map((v) => ({
    name: String(v.name || "").slice(0, 80),
    angle: String(v.angle || "").slice(0, 80),
    subjects: (v.subjects || []).map((t) => String(t).trim()).filter(Boolean).slice(0, 4).map((text, i) => ({ key: String.fromCharCode(65 + i), text: text.slice(0, 150) })),
    body_html: O.sanitizeHtml(v.body_html),
  })).filter((v) => v.body_html && v.subjects.length);
}

const LABEL_SCHEMA = {
  type: "object", additionalProperties: false, required: ["label", "opt_out"],
  properties: { label: { type: "string", enum: O.OUTCOME_KEYS }, opt_out: { type: "boolean" } },
};

async function classifyReply({ audience, sentSubject, sentText, replyText, message }) {
  const quick = O.classifyHeuristic(message, replyText);
  if (quick) return { ...quick, by: "rule" };
  if (!configured()) return { label: null, optOut: false, by: "none" };
  const who = audience === "raise" ? "a seed investor" : audience === "press" ? "a journalist or TV producer" : audience === "creator" ? "a social media creator we offered free cans" : "a bar or store owner";
  const resp = await client().messages.create({
    model: MODEL, max_tokens: 2000,
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: LABEL_SCHEMA } },
    system: [
      `Label ${who}'s reply to a cold email from a drinks brand.`,
      "positive — wants more: asks for a call, the deck, samples, prices, terms, or says yes.",
      "not_now — interested but later (\"too early for us\", \"circle back after launch\", \"check in next quarter\").",
      "negative — no, not a fit, or asks not to be contacted (opt_out true when they ask not to be emailed again).",
      "auto_reply — an automatic message (out of office, ticket received, changed jobs).",
      "bounced — a delivery failure.",
      "Judge only the reply's own words, not the quoted email below them.",
    ].join("\n"),
    messages: [{ role: "user", content: `Our email — subject: ${sentSubject || ""}\n${String(sentText || "").slice(0, 2000)}\n\nTheir reply:\n${String(replyText || "").slice(0, 4000)}` }],
  }, FALLBACK);
  const out = jsonFrom(resp);
  return { label: O.OUTCOME_KEYS.includes(out.label) ? out.label : null, optOut: !!out.opt_out, by: "claude" };
}

module.exports = { MODEL, configured, writeVariants, classifyReply, variantsPrompt };
