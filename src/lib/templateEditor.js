import { sanitizeHtml, escapeHtml, htmlToText, MERGE_FIELDS, COPY_PLAYBOOK } from "./outreach.js";
import { DECK_LINK } from "./raise.js";

export function chipLabel(field) {
  return String(field?.label || field?.key || "").replace(/\s*\(.*\)\s*$/, "").trim() || String(field?.key || "");
}

export function fieldsFor(audience) {
  return MERGE_FIELDS[audience] || [];
}

const TOKEN = /\{\{\s*([a-z_]+)\s*\}\}/gi;

export function chipHtml(key, audience) {
  const k = String(key).toLowerCase();
  const f = fieldsFor(audience).find((x) => x.key === k);
  const label = f ? chipLabel(f) : k;
  return `<span data-mf="${escapeHtml(k)}" contenteditable="false" class="tv-mf${f ? "" : " tv-mf-unknown"}">${escapeHtml(label)}</span>`;
}

export function toEditorHtml(bodyHtml, audience) {
  let s = sanitizeHtml(bodyHtml || "");
  if (!s.trim()) return "<p><br></p>";
  s = s.replace(/(<[^>]*>)|([^<]+)/g, (m, tag, text) => (tag ? tag : text.replace(TOKEN, (_, k) => chipHtml(k, audience))));
  return s;
}

export function fromEditorHtml(html) {
  let s = String(html || "")
    .replace(/<span\b[^>]*\bdata-mf\s*=\s*"([a-z_]+)"[^>]*>[\s\S]*?<\/span>/gi, (_, k) => `{{${k.toLowerCase()}}}`)
    .replace(/href\s*=\s*"(?:%7B%7B|\{\{)\s*deck_link\s*(?:%7D%7D|\}\})"/gi, `href="${DECK_LINK}"`)
    .replace(/&nbsp;/g, " ");
  s = sanitizeHtml(s);
  s = s.replace(/<p>(\s|<br>)*<\/p>/g, "").trim();
  return s;
}

export function pasteHtml(text) {
  const t = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!t) return "";
  const pames = t.split(/\n\s*\n/).filter(Boolean);
  if (pames.length === 1 && !t.includes("\n")) return escapeHtml(t);
  return pames.map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
}

export function lengthMeter(bodyHtml, audience) {
  const text = htmlToText(sanitizeHtml(bodyHtml || "")).replace(TOKEN, "x");
  const words = (text.match(/[A-Za-z0-9’'$%.,-]+/g) || []).filter((w) => /[A-Za-z0-9]/.test(w)).length;
  const range = COPY_PLAYBOOK[audience]?.body || { minWords: 50, idealMax: 110, maxWords: 125 };
  const tone = !words ? "grey" : words < range.minWords ? "amber" : words > range.maxWords ? "amber" : words > range.idealMax ? "amber" : "teal";
  const note = !words ? "Empty"
    : words < range.minWords ? `${range.minWords - words} short of ${range.minWords}`
    : words > range.maxWords ? `cut about ${words - range.idealMax}`
    : words > range.idealMax ? `a little long · best under ${range.idealMax}`
    : "a good length";
  return { words, range, tone, note };
}

export function normLink(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^(https?:\/\/|mailto:)/i.test(s)) return s;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return `mailto:${s}`;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s)) return `https://${s}`;
  return null;
}
