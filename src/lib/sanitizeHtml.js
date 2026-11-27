
const ALLOWED = new Set(["p", "br", "div", "span", "b", "strong", "i", "em", "u",
  "ul", "ol", "li", "blockquote", "code", "h3", "h4", "a"]);

const DROP_WHOLE = new Set(["script", "style", "iframe", "object", "embed",
  "noscript", "template", "svg", "math", "link", "meta", "head", "title"]);

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const ESCAPE = /&(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#[xX][0-9a-fA-F]{1,6});|[&<>"]/g;
const escapeText = (s) => s.replace(ESCAPE, (m) => (m.length > 1 ? m : ESC[m]));

const SAFE_HREF = /^(https?:\/\/|mailto:|\/|#)/i;

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!\w[^>]*>|<\/?[a-zA-Z][^>]*>/g;

export function sanitizeHtml(input) {
  const src = typeof input === "string" ? input : "";
  if (!src) return "";

  let out = "";
  let last = 0;
  let skipDepth = 0;
  let skipTag = null;
  const open = [];

  const emitText = (t) => { if (t && !skipDepth) out += escapeText(t); };

  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(src)) !== null) {
    emitText(src.slice(last, m.index));
    last = TOKEN.lastIndex;

    const raw = m[0];
    if (raw.startsWith("<!")) continue;

    const closing = raw[1] === "/";
    const name = (closing ? raw.slice(2) : raw.slice(1)).match(/^[a-zA-Z][a-zA-Z0-9]*/);
    if (!name) continue;
    const tag = name[0].toLowerCase();

    if (skipDepth) {
      if (tag === skipTag) skipDepth += closing ? -1 : 1;
      if (skipDepth === 0) skipTag = null;
      continue;
    }
    if (DROP_WHOLE.has(tag)) {
      if (!closing && !/\/>$/.test(raw)) { skipDepth = 1; skipTag = tag; }
      continue;
    }
    if (!ALLOWED.has(tag)) continue;

    if (closing) {
      const at = open.lastIndexOf(tag);
      if (at === -1) continue;
      while (open.length > at) out += "</" + open.pop() + ">";
      continue;
    }

    if (tag === "br") { out += "<br>"; continue; }

    if (tag === "a") {
      const href = /href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(raw);
      const url = (href?.[2] ?? href?.[3] ?? href?.[4] ?? "").trim();
      if (SAFE_HREF.test(url)) {
        out += '<a href="' + escapeText(url) + '" target="_blank" rel="noopener noreferrer">';
        open.push("a");
      }
      continue;
    }

    out += "<" + tag + ">";
    if (!/\/>$/.test(raw)) open.push(tag);
  }
  emitText(src.slice(last));
  while (open.length) out += "</" + open.pop() + ">";
  return out;
}

export const isHtmlEmpty = (html) =>
  !sanitizeHtml(html)
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/\s/g, "");

export const htmlToText = (html) =>
  sanitizeHtml(html)
    .replace(/<\/(p|div|li|h3|h4|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li>/gi, "• ")
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export const textToHtml = (text) =>
  (text || "").split(/\r?\n/).map((l) => "<p>" + (escapeText(l) || "<br>") + "</p>").join("");
