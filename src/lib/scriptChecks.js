import { EFFECT_WORDS } from "./outreach.js";

const WORDS_PER_SECOND = 2.6;
export const wordsIn = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;
const lower = (t) => String(t || "").toLowerCase();

export function wordRange(rules) {
  for (const r of Array.isArray(rules) ? rules : []) {
    const m = String(r || "").match(/(\d{1,3})\s*(?:[–—-]|to)\s*(\d{1,3})\s+(?:spoken\s+)?words/i);
    if (m) {
      const a = Number(m[1]), b = Number(m[2]);
      if (a > 0 && b >= a) return { min: a, max: b };
    }
  }
  return null;
}

export function lengthCheck(words, range) {
  const n = Math.max(0, Number(words) || 0);
  const seconds = Math.round(n / WORDS_PER_SECOND);
  if (!range) return { state: "none", words: n, seconds, range: null };
  if (n > range.max) return { state: "long", words: n, seconds, range, cut: n - range.max };
  if (n < range.min) return { state: "short", words: n, seconds, range, add: range.min - n };
  return { state: "ok", words: n, seconds, range };
}

const listAfterColon = (rule) => {
  const i = rule.indexOf(":");
  if (i < 0) return [];
  return rule.slice(i + 1).split(/,|\bor\b/).map((w) => w.trim().replace(/[.”"“]+$/g, "").replace(/^[“"]+/, "")).filter((w) => w && w.length < 40);
};
const NUMBER_WORDS = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|hundred|thousand|million)\b/i;
const quote = (s) => "“" + s + "”";

const findIn = (beats, test) => {
  for (const b of beats) { const m = test(b.text); if (m) return { n: b.n, match: m }; }
  return null;
};

export function ruleChecks(rules, beats) {
  const list = (Array.isArray(rules) ? rules : []).map((r) => String(r || "").trim()).filter(Boolean);
  const every = (Array.isArray(beats) ? beats : []).filter(Boolean);
  const lines = every.filter((b) => String(b.text || "").trim());
  const firstBeat = every[0] && String(every[0].text || "").trim() ? every[0] : null;
  const lastBeat = every.length && String(every[every.length - 1].text || "").trim() ? every[every.length - 1] : null;
  const all = lines.map((b) => b.text).join("\n");
  const written = lines.length > 0;
  return list.map((text) => {
    const t = lower(text);
    if (!written) return { text, state: "film" };
    const range = wordRange([text]);
    if (range) {
      const c = lengthCheck(wordsIn(all), range);
      return c.state === "ok" ? { text, state: "ok" }
        : { text, state: "warn", why: c.state === "long" ? `${c.words} words · cut about ${c.cut}` : `${c.words} words · add about ${c.add}` };
    }
    if (/what kava does|alcohol alternative/.test(t)) {
      const alt = /alcohol alternative/.test(t) && findIn(lines, (s) => (/alcohol[- ]alternative/i.exec(s) || [])[0]);
      if (alt) return { text, state: "warn", beat: alt.n, why: `Beat ${alt.n}: ${quote(alt.match)}` };
      const eff = /what kava does/.test(t) && findIn(lines, (s) => (EFFECT_WORDS.exec(s) || [])[0]);
      if (eff) return { text, state: "warn", beat: eff.n, why: `Beat ${eff.n}: ${quote(eff.match)} may say what kava does` };
      return { text, state: "ok" };
    }
    if (/^(no|never|avoid)\b/.test(t) && /jargon|words|say/.test(t.split(":")[0]) && text.includes(":")) {
      const words = listAfterColon(text);
      for (const w of words) {
        const re = new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
        const hit = findIn(lines, (s) => (re.exec(s) || [])[0]);
        if (hit) return { text, state: "warn", beat: hit.n, why: `Beat ${hit.n}: ${quote(hit.match)}` };
      }
      return { text, state: "ok" };
    }
    if (/number/.test(t) && /hook|first line|open/.test(t)) {
      if (!firstBeat) return { text, state: "film" };
      return NUMBER_WORDS.test(firstBeat.text) ? { text, state: "ok" } : { text, state: "warn", beat: firstBeat.n, why: "No number in your first line yet" };
    }
    if (/comment/.test(t) && /end|last|close/.test(t)) {
      if (!lastBeat) return { text, state: "film" };
      return /\?|\bcomment/i.test(lastBeat.text) ? { text, state: "ok" } : { text, state: "warn", beat: lastBeat.n, why: "Your last line doesn't ask anything yet" };
    }
    return { text, state: "film" };
  });
}

export function beatWarnings(marks, n) {
  return (Array.isArray(marks) ? marks : []).filter((m) => m.state === "warn" && m.beat === n && m.why).map((m) => m.why.replace(/^Beat \d+: /, "") + (/^Beat \d+: “/.test(m.why) && !/may say/.test(m.why) ? " · " + m.text : ""));
}
