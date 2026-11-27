#!/usr/bin/env node
import { createRequire } from "node:module";
import * as R from "../src/lib/resources.js";

const require = createRequire(import.meta.url);
let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.error("✗ " + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name}\n   got  ${JSON.stringify(a)}\n   want ${JSON.stringify(b)}`);

const t = R.newToken();
ok(R.TOKEN_RE.test(t) && t.length === 24, "token is 24 base62 chars");
ok(new Set(Array.from({ length: 200 }, () => R.newToken())).size === 200, "tokens don't repeat");
eq(R.linkUrl("https://mytenplus.com/", "abc"), "https://mytenplus.com/r/abc", "link url");
ok(!R.TOKEN_RE.test("../etc") && !R.TOKEN_RE.test("short"), "bad tokens rejected");

eq(["a.HTML", "b.md", "c.txt", "d.docx", "e.pdf", "f.pptx"].map(R.fileKind), ["html", "markdown", "text", "docx", "pdf", null], "file kinds");
eq(R.titleFromName("Q4_investor-update v2.md"), "Q4 investor update v2", "title from file name");
eq(R.titleFrom("<html><head><title>The Plan</title></head><body><h1>Other</h1>"), "The Plan", "title from <title>");
eq(R.titleFrom("<h1>Run <b>1</b> &amp; you</h1>"), "Run 1 & you", "title from <h1>");
ok(R.isFullPage("<!doctype html><html>") && !R.isFullPage("<h1>x</h1>"), "full page vs fragment");
ok(R.summaryFrom("<h1>T</h1><p>" + "word ".repeat(80) + "</p>").endsWith("…"), "summary is cut on a word");

eq(R.cleanDocExport('<p><time>2026-10-13</time> · <span data-atom="mention" data-principal="u_1">@u_1</span></p><figure data-embed="node/x"><figcaption>c</figcaption></figure><p>kept</p>'), "<p><time>2026-10-13</time></p><p>kept</p>", "doc export: mentions and empty diagrams out");
eq(R.summaryFrom(R.wrapPage({ title: "T", body: "<h1>T</h1><p><time>2026-10-13</time></p><p>Real text.</p>" })), "Real text.", "summary skips brand, title and date");

const G = "application/vnd.google-apps.";
eq([[G + "document", "Plan"], [G + "presentation", "Deck"], [G + "spreadsheet", "Model"], [G + "folder", "F"], [G + "form", "Q"], ["application/pdf", "a.pdf"], ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "b.docx"], ["text/markdown", "c.md"], ["image/png", "d.png"], ["application/zip", "e.zip"]].map(([m, n]) => R.driveExportPlan(m, n)?.as || null),
  ["html", "pdf", "pdf", null, null, "pdf", "file", "file", null, null], "what each Drive file becomes");
eq(R.driveExportPlan(G + "document").exportMime, "text/html", "a Google Doc exports as HTML");
const gdoc = R.googleDocPage('<html><head><meta content="text/html"><title></title><style>.c1{padding:72pt}</style></head><body class="c1"><p>Hi</p></body></html>', "Q4 <plan>");
ok(gdoc.includes('name="viewport"') && gdoc.includes("max-width:780px") && gdoc.includes("<title>Q4 &lt;plan&gt;</title>") && gdoc.includes(".c1{padding:72pt}"), "Google Doc page reads on a phone, keeps its styles, takes its title");
ok(R.googleDocPage("<p>bare</p>", "T").startsWith("<!doctype html>"), "a bare export is made a page");
eq([R.titleFromDriveName("Board update v2", G + "document"), R.titleFromDriveName("board_update.docx", "x")], ["Board update v2", "Board update"], "Drive titles");
{
  const f = R.fileFromB64(Buffer.from("# Hi\n\ntext").toString("base64"), "n.md", "text/markdown");
  const page = await R.fileToPage(f);
  ok(page.title === "Hi" && page.html.includes("<p>text</p>"), "a Drive file's bytes convert like a computer file");
}

eq([{ source: "drive" }, { source: "upload", source_url: "https://docs.google.com/document/d/x" }, { source: "upload" }, { source: "artifact", source_url: "https://docs.google.com/x" }].map(R.isFromDrive), [true, true, false, false], "From Drive, before and after the migration");

{
  const res = [{ id: "r1", title: "Plan" }, { id: "r2", title: "Deck" }];
  const links = [
    { id: "a", resource_id: "r1", recipient_email: "dana@x.co", recipient_name: "Dana Smith", created_at: "2026-11-01T00:00:00Z" },
    { id: "b", resource_id: "r2", recipient_email: "lee@x.co", created_at: "2026-11-02T00:00:00Z" },
    { id: "c", resource_id: "r1", recipient_email: "sam.k@x.co", created_at: "2026-11-03T00:00:00Z" },
    { id: "d", resource_id: "gone", recipient_email: "z@x.co", created_at: "2026-11-04T00:00:00Z" },
  ];
  const rec = R.recentShares(links, { a: [{ opened_at: "2026-11-02T11:00:00Z", confirmed_at: "x", visible_seconds: 240 }, { opened_at: "2026-11-02T12:00:00Z", confirmed_at: "x", visible_seconds: 30 }] }, res);
  eq(rec.map((x) => [x.resource.id, x.lastShared.slice(0, 10), x.people.length, x.stats.opens]), [["r1", "2026-11-03", 2, 2], ["r2", "2026-11-02", 1, 0]], "Recent: one row per page, newest share first, deleted pages left out");
  eq(R.peopleLine(rec[0].people), "Dana and Sam", "people line, two");
  eq(R.peopleLine([{ email: "a@x.co" }, { name: "Bo" }, { name: "Cy" }, { name: "Di" }]), "a@x.co, Bo and 2 more", "people line, many (a one-letter address stays an address)");
}

const md = R.markdownToHtml([
  "# Title", "", "Some **bold** and *it* and `code <x>` and [a link](https://x.co) [bad](javascript:alert(1)).", "",
  "- one", "- two", "  - nested", "- [x] done", "", "1. first", "2. second", "",
  "| A | B |", "| --- | --- |", "| 1 | 2 |", "", "> quoted", "", "```", "<script>", "```", "", "---",
].join("\n"));
ok(md.includes("<h1>Title</h1>"), "md heading");
ok(md.includes("<strong>bold</strong>") && md.includes("<em>it</em>"), "md bold / italic");
ok(md.includes("<code>code &lt;x&gt;</code>"), "md code escaped");
ok(md.includes('<a href="https://x.co">a link</a>') && md.includes('<a href="#">bad</a>'), "md links, javascript: dropped");
ok(/<ul><li>one<\/li><li>two<ul><li>nested<\/li><\/ul><\/li><li class="task"><input type="checkbox" disabled checked> done<\/li><\/ul>/.test(md), "md nested list + task");
ok(md.includes("<ol><li>first</li><li>second</li></ol>"), "md ordered list");
ok(md.includes("<th>A</th>") && md.includes("<td>2</td>"), "md table");
ok(md.includes("<blockquote><p>quoted</p></blockquote>"), "md quote");
ok(md.includes("<pre><code>&lt;script&gt;</code></pre>") && !md.includes("<script>"), "md fence escaped");
ok(md.includes("<hr>"), "md rule");
eq(R.textToHtml("a\nb\n\n<c>"), "<p>a<br>b</p>\n<p>&lt;c&gt;</p>", "text → paragraphs");

const xml = `<w:document><w:body>
<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Board update</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Cash</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold</w:t></w:r><w:r><w:t xml:space="preserve"> and &lt;plain&gt;</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>item one</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>item two</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>H</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>v</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:body></w:document>`;
const dx = R.docxXmlToHtml(xml);
ok(dx.includes("<h1>Board update</h1>") && dx.includes("<h2>Cash</h2>"), "docx headings");
ok(dx.includes("<p><strong>Bold</strong> and &lt;plain&gt;</p>"), "docx runs, escaped");
ok(dx.includes("<ul>\n<li>item one</li>\n<li>item two</li>\n</ul>"), "docx list");
ok(dx.includes("<th>H</th>") && dx.includes("<td>v</td>"), "docx table");

{
  const zlib = await import("node:zlib");
  const body = Buffer.from(xml);
  const comp = zlib.deflateRawSync(body);
  const name = Buffer.from("word/document.xml");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(body.length, 22); local.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(body.length, 24); cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(0, 42);
  const cdStart = local.length + name.length + comp.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(cen.length + name.length, 12); end.writeUInt32LE(cdStart, 16);
  const zip = Buffer.concat([local, name, comp, cen, name, end]);
  const html = await R.docxToHtml(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length));
  ok(html.includes("<h1>Board update</h1>"), "docx unzipped and converted");
}

const page = R.wrapPage({ title: "A <b>", body: "<p>x</p>" });
ok(page.startsWith("<!doctype html>") && page.includes("<title>A &lt;b&gt;</title>") && page.includes("<p>x</p>"), "wrapPage");
const tracked = R.injectTracker(page, { token: "T".repeat(24), viewId: "11111111-2222-3333-4444-555555555555" });
ok(tracked.includes('<meta name="robots" content="noindex,nofollow">'), "tracker adds noindex");
ok(tracked.indexOf("<script>") < tracked.lastIndexOf("</body>") && tracked.includes(`/r/${"T".repeat(24)}`), "tracker before </body>");
ok(R.injectTracker("<p>no body</p>", { token: "x", viewId: "y" }).endsWith("</script>"), "tracker appended without a body");
ok(!R.trackerScript({ token: "a", viewId: "</script><script>" }).includes("</script><script>\""), "tracker config can't close its script");
{
  const { runInNewContext } = await import("node:vm");
  const sent = [];
  let now = 0;
  const timers = [];
  const ctx = {
    Date: { now: () => now }, JSON, Math, Blob: class { constructor(p) { this.p = p; } },
    navigator: { sendBeacon: (u, b) => { sent.push({ u, s: JSON.parse(b.p[0]).s }); return true; } },
    document: { visibilityState: "visible", addEventListener() {} },
    addEventListener() {}, fetch() {},
    setInterval: (f, ms) => { timers.push({ f, ms, at: ms }); return timers.length; }, clearInterval: (i) => { timers[i - 1].dead = true; },
  };
  runInNewContext(R.trackerScript({ token: "tok", viewId: "v1" }).replace(/^<script>|<\/script>$/g, ""), ctx);
  for (let ms = 500; ms <= 20000; ms += 500) { now = ms; for (const tm of timers) if (!tm.dead && ms >= tm.at) { tm.at += tm.ms; tm.f(); } }
  ok(sent.length >= 2 && sent[0].u === "/r/tok" && sent[0].s === 2, `tracker confirms at 2 s (${JSON.stringify(sent)})`);
  ok(sent.reduce((s, x) => s + x.s, 0) <= 20, "tracker never reports more than the time on screen");
}

eq(R.deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile Safari/604.1"), "iPhone · Safari", "device iPhone");
eq(R.deviceOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit Chrome/130.0 Safari/537.36"), "Mac · Chrome", "device Mac Chrome");
eq(R.placeOf(Buffer.from(JSON.stringify({ city: "Vancouver", country: { code: "CA" }, subdivision: { code: "BC" } })).toString("base64")), "Vancouver, BC, CA", "place from x-nf-geo");
eq(R.placeOf("not base64 json"), null, "bad geo header");

const views = [
  { id: 1, opened_at: "2026-11-03T10:00:00Z", confirmed_at: "2026-11-03T10:00:02Z", last_seen_at: "2026-11-03T10:04:00Z", visible_seconds: 240 },
  { id: 2, opened_at: "2026-11-03T12:00:00Z", confirmed_at: null, visible_seconds: 0 },
  { id: 3, opened_at: "2026-11-03T11:00:00Z", confirmed_at: "2026-11-03T11:00:02Z", last_seen_at: "2026-11-03T11:00:30Z", visible_seconds: 30 },
];
eq(R.linkStats(views), { opens: 2, seconds: 270, first: "2026-11-03T10:00:00Z", last: "2026-11-03T11:00:00Z", lastSeen: "2026-11-03T11:00:30Z" }, "stats count confirmed views only");
ok(R.readingNow(views, Date.parse("2026-11-03T11:00:50Z")) && !R.readingNow(views, Date.parse("2026-11-03T11:02:00Z")), "reading now = a ping in the last 45 s");
eq([5, 60, 252, 3600, 3780].map(R.fmtDuration), ["5s", "1m", "4m 12s", "1h", "1h 3m"], "durations");
const groups = R.groupShares([
  { id: "a", batch_id: "b1", recipient_email: "dana@x.co", recipient_name: "Dana", resource_id: "r1", created_at: "2026-11-01T00:00:00Z" },
  { id: "b", batch_id: "b1", recipient_email: "dana@x.co", recipient_name: "Dana", resource_id: "r2", created_at: "2026-11-01T00:00:00Z", sent_at: "2026-11-01T00:05:00Z" },
  { id: "c", batch_id: "b2", recipient_email: "lee@x.co", resource_id: "r1", created_at: "2026-11-02T00:00:00Z" },
], { b: views });
eq(groups.map((g) => [g.batch_id, g.links.length, g.stats.opens, !!g.sent_at]), [["b1", 2, 2, true], ["b2", 1, 0, false]], "one row per email; opened first by last seen");

eq(R.firstName("", "dana.smith@tenplus.com"), "Dana", "first name from address");
eq(R.firstName("Lee Park", "x@y.z"), "Lee", "first name from name");
eq(R.defaultSubject(["One"]), "One", "subject for one page");
eq(R.defaultSubject(["a", "b"]), "2 documents from TenPlus", "subject for several");
const mail = R.shareEmail({ name: "Dana Smith", email: "d@x.co", note: "Here <it> is.", items: [{ title: "Plan & Q4", url: "https://t/r/abc" }], signature: "<b>Hendra</b>" });
ok(mail.startsWith("<div>Hi Dana,</div>") && mail.includes("Here &lt;it&gt; is.") && mail.includes('<a href="https://t/r/abc">Plan &amp; Q4</a>') && mail.includes('<div class="gmail_signature"><b>Hendra</b></div>'), "share email");
ok(!/\bneed\b/i.test(R.defaultNote(["a"]) + R.defaultNote(["a", "b"])), "default notes never say 'need'");

process.env.SUPABASE_URL = "https://db.example";
process.env.SUPABASE_SERVICE_KEY = "service";
const calls = [];
let answer = null;
globalThis.fetch = async (url, init) => {
  calls.push({ url, body: JSON.parse(init.body) });
  return { ok: true, json: async () => (url.endsWith("resource_ping") ? true : answer) };
};
const { handler } = require("../netlify/functions/resource.js");
const TOK = "A".repeat(24);
answer = { view_id: "11111111-2222-3333-4444-555555555555", title: "P", html: page };
let r = await handler({ httpMethod: "GET", path: `/.netlify/functions/resource/${TOK}`, headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1" } });
ok(r.statusCode === 200 && r.body.includes("sendBeacon") && r.body.includes("<p>x</p>"), "GET serves the page with its tracker");
ok(/^sandbox /.test(r.headers["Content-Security-Policy"]) && !r.headers["Content-Security-Policy"].includes("allow-same-origin"), "page is sandboxed without allow-same-origin");
ok(r.headers["Cache-Control"].includes("no-store") && r.headers["X-Robots-Tag"].includes("noindex"), "never cached or indexed");
eq(calls.pop(), { url: "https://db.example/rest/v1/rpc/resource_open", body: { p_token: TOK, p_device: "iPhone · Safari", p_place: null } }, "GET opens through resource_open");
answer = null;
r = await handler({ httpMethod: "GET", path: `/r/${TOK}`, headers: {} });
ok(r.statusCode === 404 && r.body.includes("expired"), "unknown token → expired");
answer = { revoked: true };
r = await handler({ httpMethod: "GET", path: `/r/${TOK}`, headers: {} });
ok(r.statusCode === 410 && r.body.includes("turned off"), "turned-off link");
calls.length = 0;
r = await handler({ httpMethod: "GET", path: "/r/../../etc", headers: {} });
ok(r.statusCode === 404 && !calls.length, "bad token never reaches the database");
r = await handler({ httpMethod: "HEAD", path: `/r/${TOK}`, headers: {} });
ok(r.statusCode === 200 && !calls.length, "HEAD opens nothing");
r = await handler({ httpMethod: "POST", path: `/r/${TOK}`, body: JSON.stringify({ v: "11111111-2222-3333-4444-555555555555", s: 15 }) });
ok(r.statusCode === 204 && r.headers["Access-Control-Allow-Origin"] === "*", "ping answers 204 to the sandboxed page");
eq(calls.pop(), { url: "https://db.example/rest/v1/rpc/resource_ping", body: { p_token: TOK, p_view: "11111111-2222-3333-4444-555555555555", p_seconds: 15 } }, "ping goes through resource_ping");
r = await handler({ httpMethod: "POST", path: `/r/${TOK}`, body: JSON.stringify({ v: "drop table", s: 9e9 }) });
ok(r.statusCode === 204 && !calls.length, "a malformed ping is ignored");

{
  const bg = require("../netlify/functions/resources-background.js");
  const out = await bg.handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({ id: "11111111-2222-3333-4444-555555555555" }) });
  ok(out.statusCode === 401, "resources-background refuses without a sign-in");
  const svc = await bg.handler({ httpMethod: "POST", headers: { authorization: "Bearer service" }, body: "{}" });
  ok(svc.statusCode === 401, "resources-background refuses the service key");
}

console.log(`${pass}/${pass + fail} resources checks pass`);
process.exit(fail ? 1 : 0);
