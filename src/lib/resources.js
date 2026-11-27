
const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export function newToken(len = 24) {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; out.length < len; i++) {
    if (i >= bytes.length) { globalThis.crypto.getRandomValues(bytes); i = 0; }
    if (bytes[i] < 248) out += B62[bytes[i] % 62];
  }
  return out;
}
export const linkUrl = (origin, token) => `${String(origin || "").replace(/\/+$/, "")}/r/${token}`;
export const TOKEN_RE = /^[0-9A-Za-z]{20,64}$/;

export const ACCEPT = ".html,.htm,.md,.markdown,.txt,.docx,.pdf";
export function fileKind(name = "") {
  const ext = String(name).toLowerCase().split(".").pop();
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "md" || ext === "markdown") return "markdown";
  if (ext === "txt") return "text";
  if (ext === "docx") return "docx";
  if (ext === "pdf") return "pdf";
  return null;
}
export function titleFromName(name = "") {
  const base = String(name).replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return base ? base[0].toUpperCase() + base.slice(1) : "Untitled";
}

export const escapeHtml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const decode = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
export const isFullPage = (html) => /<html[\s>]|<!doctype/i.test(String(html || "").slice(0, 2000));
export function titleFrom(html, fallback = "Untitled") {
  const h = String(html || "");
  const t = h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const txt = t ? decode(t[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() : "";
  return txt || fallback;
}
export function summaryFrom(html, max = 160) {
  const body = String(html || "").replace(/<(script|style|head|title|nav)[\s\S]*?<\/\1>/gi, " ").replace(/<div class="brand">[\s\S]*?<\/div>/i, " ").replace(/<h1[\s\S]*?<\/h1>/i, " ").replace(/<time[^>]*>[\s\S]*?<\/time>\s*(·\s*)?/i, " ");
  const txt = decode(body.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  if (txt.length <= max) return txt;
  const cut = txt.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)) + "…";
}

export function cleanDocExport(html) {
  return String(html || "")
    .replace(/\s*·?\s*<span data-atom="mention"[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/<figure data-embed="[^"]*">(?:\s*<figcaption>[\s\S]*?<\/figcaption>)?\s*<\/figure>/g, "");
}

function inline(s) {
  const codes = [];
  let t = String(s).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  t = escapeHtml(t)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a, u) => `<img alt="${a}" src="${safeUrl(u)}">`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, a, u) => `<a href="${safeUrl(u)}">${a}</a>`)
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<strong>${a || b}</strong>`)
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escapeHtml(codes[+i])}</code>`);
}
function safeUrl(u) {
  const s = decode(String(u)).trim();
  return /^(https?:|mailto:|#|\/)/i.test(s) ? escapeHtml(s) : "#";
}

export function markdownToHtml(md) {
  const lines = String(md || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  const isTableSep = (l) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l);
  const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  const listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const fence = l.match(/^\s*(```|~~~)\s*([\w-]*)/);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${escapeHtml(body.join("\n"))}</code></pre>`);
      continue;
    }
    const h = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
    if (l.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (/^\s*>/.test(l)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${markdownToHtml(body.join("\n"))}</blockquote>`);
      continue;
    }
    if (listRe.test(l)) {
      const items = [];
      while (i < lines.length && (listRe.test(lines[i]) || (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length))) {
        const m = lines[i].match(listRe);
        if (m) items.push({ indent: m[1].replace(/\t/g, "    ").length, ordered: /\d/.test(m[2]), text: m[3] });
        else items[items.length - 1].text += " " + lines[i].trim();
        i++;
      }
      out.push(renderList(items));
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*>|\s*(```|~~~))/.test(lines[i]) && !listRe.test(lines[i]) && !(lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1]))) para.push(lines[i++].trim());
    out.push(`<p>${para.map(inline).join("<br>")}</p>`);
  }
  return out.join("\n");
}
function renderList(items) {
  let html = "";
  const stack = [];
  for (const it of items) {
    while (stack.length && it.indent < stack[stack.length - 1].indent) html += `</li></${stack.pop().tag}>`;
    const top = stack[stack.length - 1];
    if (!top || it.indent > top.indent) {
      const tag = it.ordered ? "ol" : "ul";
      stack.push({ indent: it.indent, tag });
      html += `<${tag}>`;
    } else html += "</li>";
    const task = it.text.match(/^\[([ xX])\]\s+(.*)$/);
    html += task ? `<li class="task"><input type="checkbox" disabled${task[1] !== " " ? " checked" : ""}> ${inline(task[2])}` : `<li>${inline(it.text)}`;
  }
  while (stack.length) html += `</li></${stack.pop().tag}>`;
  return html;
}

export function textToHtml(txt) {
  return String(txt || "").replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("\n");
}

async function unzipEntry(buf, wanted) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let p = u8.length - 22; p >= Math.max(0, u8.length - 65557); p--) if (dv.getUint32(p, true) === 0x06054b50) { eocd = p; break; }
  if (eocd < 0) throw new Error("Not a Word file (no zip directory)");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    if (name === wanted) {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + size);
      if (method === 0) return new TextDecoder().decode(data);
      if (method !== 8) throw new Error("Unsupported compression in the Word file");
      const stream = new Blob([data]).stream().pipeThrough(new globalThis.DecompressionStream("deflate-raw"));
      return await new Response(stream).text();
    }
    p += 46 + nameLen + extra + comment;
  }
  return null;
}
export async function docxToHtml(buf) {
  const xml = await unzipEntry(buf, "word/document.xml");
  if (!xml) throw new Error("No document text in this Word file");
  return docxXmlToHtml(xml);
}
export function docxXmlToHtml(xml) {
  const body = (String(xml).match(/<w:body>([\s\S]*)<\/w:body>/) || [, xml])[1];
  const out = [];
  let list = null;
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g;
  for (const m of body.match(re) || []) {
    if (m.startsWith("<w:tbl>")) {
      closeList();
      const rows = (m.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((tr) =>
        (tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((tc) => (tc.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map(runsOf).filter(Boolean).join("<br>")));
      if (!rows.length) continue;
      const [head, ...rest] = rows;
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rest.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    const text = runsOf(m);
    const style = (m.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || "";
    const heading = style === "Title" ? 1 : +((style.match(/^Heading(\d)$/i) || [])[1] || 0);
    const isItem = /<w:numPr>/.test(m) || /^List/i.test(style);
    if (!text) { if (!isItem) closeList(); continue; }
    if (heading) { closeList(); out.push(`<h${heading}>${text}</h${heading}>`); continue; }
    if (isItem) {
      const tag = /Number/i.test(style) ? "ol" : "ul";
      if (list !== tag) { closeList(); out.push(`<${tag}>`); list = tag; }
      out.push(`<li>${text}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${text}</p>`);
  }
  closeList();
  return out.join("\n");
}
function runsOf(p) {
  return (p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || []).map((r) => {
    const props = (r.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/) || [])[1] || "";
    let t = "";
    for (const piece of r.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>|<w:tab\/>|<w:br\/>/g) || []) {
      if (piece === "<w:tab/>") t += " ";
      else if (piece === "<w:br/>") t += "<br>";
      else t += escapeHtml(decode(piece.replace(/<[^>]+>/g, "")));
    }
    if (!t) return "";
    const on = (tag) => new RegExp(`<w:${tag}(?: w:val="(?:true|1|on)")?\\/>`).test(props);
    if (on("b")) t = `<strong>${t}</strong>`;
    if (on("i")) t = `<em>${t}</em>`;
    if (/<w:u w:val="(?!none)/.test(props)) t = `<u>${t}</u>`;
    return t;
  }).join("").trim();
}

export function wrapPage({ title, body }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title || "ACME")}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700&family=Playfair+Display:wght@600;700&display=swap" rel="stylesheet">
<style>
:root{--bg:#F5F0EB;--card:#FFFDFB;--ink:#111118;--ink2:#4A4650;--line:#E2DAD1;--accent:#B8722D;--gold:#C9A96E}
@media (prefers-color-scheme:dark){:root{--bg:#111118;--card:#1A1A22;--ink:#F5F0EB;--ink2:#B9B3AC;--line:#2C2B34;--accent:#C9A96E}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 Manrope,system-ui,sans-serif}
main{max-width:780px;margin:0 auto;padding:48px 20px 80px}
.brand{font:700 13px/1 Manrope,sans-serif;letter-spacing:.18em;color:var(--accent);margin-bottom:28px}
h1,h2,h3,h4{font-family:'Playfair Display',Georgia,serif;line-height:1.2;margin:1.6em 0 .5em}
h1{font-size:clamp(30px,5vw,42px);margin-top:0}h2{font-size:26px}h3{font-size:21px}h4{font-size:18px}
p,ul,ol,blockquote,table,pre{margin:0 0 1em}a{color:var(--accent)}
li{margin:.25em 0}li.task{list-style:none;margin-left:-1.3em}
blockquote{border-left:3px solid var(--gold);padding:.2em 0 .2em 1em;color:var(--ink2)}
code{font:14px/1.5 ui-monospace,Menlo,monospace;background:var(--card);border:1px solid var(--line);border-radius:4px;padding:1px 4px}
pre{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;overflow:auto}pre code{border:0;padding:0;background:none}
table{border-collapse:collapse;width:100%;display:block;overflow-x:auto;font-size:15px}
th,td{border:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}th{background:var(--card)}
img{max-width:100%;height:auto}hr{border:0;border-top:1px solid var(--line);margin:2em 0}
</style></head>
<body><main><div class="brand">ACME</div>
${body}
</main></body></html>`;
}

export async function fileToPage(file) {
  const kind = fileKind(file.name);
  const named = titleFromName(file.name);
  if (kind === "html") {
    const raw = await file.text();
    if (isFullPage(raw)) return { html: raw, title: titleFrom(raw, named) };
    return { html: wrapPage({ title: titleFrom(raw, named), body: raw }), title: titleFrom(raw, named) };
  }
  if (kind === "markdown" || kind === "text") {
    const body = kind === "markdown" ? markdownToHtml(await file.text()) : textToHtml(await file.text());
    const title = titleFrom(body, named);
    return { html: wrapPage({ title, body }), title };
  }
  if (kind === "docx") {
    const body = await docxToHtml(await file.arrayBuffer());
    const title = titleFrom(body, named);
    return { html: wrapPage({ title, body }), title };
  }
  return null;
}

const GDOC = "application/vnd.google-apps.";
export function driveExportPlan(mime = "", name = "") {
  if (mime === GDOC + "document") return { as: "html", exportMime: "text/html" };
  if ([GDOC + "presentation", GDOC + "spreadsheet", GDOC + "drawing"].includes(mime)) return { as: "pdf", exportMime: "application/pdf" };
  if (mime.startsWith(GDOC)) return null;
  const kind = fileKind(name) || (mime === "application/pdf" ? "pdf" : mime === "text/html" ? "html" : mime === "text/markdown" ? "markdown" : mime === "text/plain" ? "text" : null);
  if (!kind) return null;
  return { as: kind === "pdf" ? "pdf" : "file", kind };
}
export function googleDocPage(html, title) {
  let h = String(html || "");
  const head = `<meta name="viewport" content="width=device-width,initial-scale=1">${title && !/<title>/i.test(h) ? `<title>${escapeHtml(title)}</title>` : ""}<style>body{max-width:780px!important;margin:0 auto!important;padding:40px 20px 80px!important;box-sizing:border-box}img{max-width:100%!important;height:auto!important}table{max-width:100%}</style>`;
  if (/<head[^>]*>/i.test(h)) h = h.replace(/<head[^>]*>/i, (m) => m + head);
  else h = `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${h}</body></html>`;
  if (title && /<title>\s*<\/title>/i.test(h)) h = h.replace(/<title>\s*<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  return h;
}
export const titleFromDriveName = (name = "", mime = "") =>
  mime.startsWith(GDOC) ? (String(name).trim() || "Untitled") : titleFromName(name);
export const isFromDrive = (r) => r?.source === "drive" || (r?.source === "upload" && /^https:\/\/(docs|drive)\.google\.com\//.test(r?.source_url || ""));
export function fileFromB64(b64, name, type = "application/octet-stream") {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new File([u8], name, { type });
}

export function recentShares(links = [], viewsByLink = {}, resources = []) {
  const byId = new Map(resources.map((r) => [r.id, r]));
  const by = new Map();
  for (const l of links) {
    const r = byId.get(l.resource_id);
    if (!r) continue;
    const g = by.get(r.id) || { resource: r, last: l.created_at, people: new Map(), views: [] };
    if (l.created_at > g.last) g.last = l.created_at;
    const p = g.people.get(l.recipient_email) || { email: l.recipient_email, name: l.recipient_name, opens: 0 };
    const vs = viewsByLink[l.id] || [];
    p.opens += linkStats(vs).opens;
    g.people.set(l.recipient_email, p);
    g.views.push(...vs);
    by.set(r.id, g);
  }
  return [...by.values()].map((g) => ({
    resource: g.resource, lastShared: g.last,
    people: [...g.people.values()],
    stats: linkStats(g.views), reading: readingNow(g.views),
  })).sort((a, b) => b.lastShared.localeCompare(a.lastShared));
}
export function peopleLine(people = [], max = 2) {
  const names = people.map((p) => firstName(p.name, p.email) || p.email);
  if (names.length <= max + 1) return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] || "";
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

export function trackerScript({ token, viewId }) {
  const cfg = JSON.stringify({ u: `/r/${token}`, v: viewId });
  return `<script>(function(){var c=${cfg.replace(/</g, "\\u003c")},acc=0,last=Date.now(),on=document.visibilityState!=="hidden",sent=false;
function tick(){var n=Date.now();if(on)acc+=n-last;last=n}
function send(){tick();var s=Math.floor(acc/1000);if(sent&&s<1)return;acc-=s*1000;sent=true;var b=JSON.stringify({v:c.v,s:s});
try{if(navigator.sendBeacon&&navigator.sendBeacon(c.u,new Blob([b],{type:"text/plain"})))return}catch(e){}
try{fetch(c.u,{method:"POST",body:b,keepalive:true,mode:"no-cors",headers:{"Content-Type":"text/plain"}})}catch(e){}}
document.addEventListener("visibilitychange",function(){tick();on=document.visibilityState!=="hidden";if(!on)send()});
addEventListener("pagehide",send);
var first=setInterval(function(){tick();if(acc>=2000){clearInterval(first);send();setInterval(function(){if(on)send()},15000)}},500);
})();</script>`;
}
export function injectTracker(html, { token, viewId }) {
  let h = String(html || "");
  const meta = '<meta name="robots" content="noindex,nofollow">';
  h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + meta) : meta + h;
  const script = trackerScript({ token, viewId });
  const at = h.search(/<\/body>(?![\s\S]*<\/body>)/i);
  return at >= 0 ? h.slice(0, at) + script + h.slice(at) : h + script;
}

export function deviceOf(ua = "") {
  const u = String(ua);
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android"
    : /Macintosh|Mac OS X/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : /CrOS/.test(u) ? "Chromebook" : /Linux/.test(u) ? "Linux" : "";
  const br = /Edg\//.test(u) ? "Edge" : /OPR\//.test(u) ? "Opera" : /Firefox\//.test(u) ? "Firefox"
    : /CriOS|Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "";
  return [os, br].filter(Boolean).join(" · ") || "Unknown device";
}
export function placeOf(geoHeader) {
  if (!geoHeader) return null;
  try {
    const raw = typeof atob === "function" ? atob(geoHeader) : globalThis.Buffer.from(geoHeader, "base64").toString("utf8");
    const g = JSON.parse(raw);
    const parts = [g.city, g.subdivision?.code, g.country?.code].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  } catch { return null; }
}

export function linkStats(views = []) {
  const real = views.filter((v) => v.confirmed_at);
  const times = real.map((v) => v.opened_at).sort();
  return {
    opens: real.length,
    seconds: real.reduce((s, v) => s + (v.visible_seconds || 0), 0),
    first: times[0] || null,
    last: times[times.length - 1] || null,
    lastSeen: real.map((v) => v.last_seen_at || v.opened_at).sort().pop() || null,
  };
}
export const readingNow = (views = [], now = Date.now()) =>
  views.some((v) => v.confirmed_at && v.last_seen_at && now - Date.parse(v.last_seen_at) < 45000);

export function fmtDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return r ? `${m}m ${r}s` : `${m}m`;
  const h = Math.floor(m / 60), rm = m % 60;
  return rm ? `${h}h ${rm}m` : `${h}h`;
}
export function fmtAgo(iso, now = Date.now()) {
  if (!iso) return "";
  const d = (now - Date.parse(iso)) / 1000;
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  if (d < 7 * 86400) return `${Math.floor(d / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
export const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);

export function groupShares(links = [], viewsByLink = {}) {
  const by = new Map();
  for (const l of links) {
    const g = by.get(l.batch_id) || { batch_id: l.batch_id, email: l.recipient_email, name: l.recipient_name, created_at: l.created_at, sent_at: l.sent_at, links: [] };
    const views = viewsByLink[l.id] || [];
    g.links.push({ ...l, views, stats: linkStats(views) });
    if (l.created_at < g.created_at) g.created_at = l.created_at;
    g.sent_at = g.sent_at || l.sent_at;
    by.set(l.batch_id, g);
  }
  return [...by.values()].map((g) => {
    const all = g.links.flatMap((l) => l.views);
    return { ...g, stats: linkStats(all), reading: readingNow(all) };
  }).sort((a, b) => (b.stats.lastSeen || b.created_at).localeCompare(a.stats.lastSeen || a.created_at));
}

export function firstName(name, email) {
  const n = String(name || "").trim().split(/\s+/)[0];
  if (n) return n;
  const local = String(email || "").split("@")[0].split(/[._-]/)[0];
  return local && /^[a-z]+$/i.test(local) && local.length > 1 ? local[0].toUpperCase() + local.slice(1).toLowerCase() : "";
}
export const defaultSubject = (titles = []) =>
  titles.length === 1 ? titles[0] : `${titles.length} documents from ACME`;
export const defaultNote = (titles = []) =>
  titles.length === 1 ? "Sharing this with you — the link below opens it in your browser." : "Sharing these with you — each link below opens in your browser.";

export function shareEmail({ name, email, note, items = [], signature = "" }) {
  const hi = firstName(name, email);
  const noteHtml = String(note || "").trim().split(/\n{2,}/).map((p) => `<div>${escapeHtml(p).replace(/\n/g, "<br>")}</div>`).join("<div><br></div>");
  const list = items.map((it) => `<li style="margin:4px 0"><a href="${escapeHtml(it.url)}">${escapeHtml(it.title)}</a></li>`).join("");
  return [
    `<div>${hi ? `Hi ${escapeHtml(hi)},` : "Hi,"}</div><div><br></div>`,
    noteHtml ? `${noteHtml}<div><br></div>` : "",
    `<ul>${list}</ul><div><br></div>`,
    signature ? `<div class="gmail_signature">${signature}</div>` : "",
  ].join("");
}
