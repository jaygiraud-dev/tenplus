#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as F from "../src/lib/mailFiles.js";
import * as P from "../src/lib/filePreview.js";
import { deflateRawSync } from "node:zlib";
import { folderQuery, PRIMARY_Q, FOLDERS, SORTS, sortRows, listSource } from "../src/lib/mailbox.js";

const require = createRequire(import.meta.url);
let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};
const b64 = (s) => Buffer.from(s).toString("base64");
const MBy = 1024 * 1024;

eq("No Unread folder on the rail", FOLDERS.map((f) => f.id), ["INBOX", "STARRED", "SENT", "DRAFT", "TRASH"]);
eq("Inbox · Unread only asks Gmail for the Inbox's unread; other folders keep their own", [listSource("INBOX", "unread_only"), listSource("INBOX", "newest"), listSource("STARRED", "unread_only")], ["UNREAD", "INBOX", "STARRED"]);
{
  const rows = [
    { id: "a", date: 3, unread: false, starred: false, people: ["Blake Lee"] },
    { id: "b", date: 1, unread: true, starred: true, people: ["Dana"] },
    { id: "c", date: 2, unread: true, starred: false, from: "Amy <amy@x.com>" },
    { id: "d", date: 4, unread: false, starred: true, people: ["blake lee"] },
  ];
  const ids = (sort) => sortRows(rows, sort).map((r) => r.id).join("");
  eq("sorts: newest, oldest, unread first, unread only, starred first, sender", SORTS.map((o) => ids(o.id)), ["dacb", "bcad", "cbda", "cb", "dbac", "cdab"]);
  eq("a sort never changes the rows it was handed", [rows.map((r) => r.id).join(""), sortRows(null, "oldest")], ["abcd", []]);
}
eq("Unread = the Inbox's unread, Primary tab only", folderQuery("UNREAD"), { labelIds: ["INBOX", "UNREAD"], q: PRIMARY_Q });
eq("Inbox: Primary", folderQuery("INBOX"), { labelIds: ["INBOX"], q: PRIMARY_Q });
const everywhere = { labelIds: undefined, q: "coa -in:spam", anywhere: true };
eq("a search ignores the folder it was typed in", ["INBOX", "UNREAD", "SENT", "TRASH", "DRAFT", "ALL", "Label_7"].map((f) => folderQuery(f, " coa ")), Array(7).fill(everywhere));
eq("All mail has no label", folderQuery("ALL").labelIds, undefined);

const up = F.fileRef({ filename: "quote.pdf", mime: "application/pdf", size: 3, content_base64: b64("pdf") });
const gm = F.fileRef({ messageId: "m1", partId: "2", attachmentId: "A1", filename: "COA.pdf", mimeType: "application/pdf", size: 900 });
const dr = F.fileRef({ fileId: "d1", name: "Spec sheet", mimeType: "application/vnd.google-apps.document" });
eq("kinds are told apart", [up.kind, gm.kind, dr.kind], ["upload", "gmail", "drive"]);
eq("a Google Doc goes as PDF", [dr.exportAs, F.exportName("Spec sheet", "application/vnd.google-apps.document"), F.exportName("Plan", "application/vnd.google-apps.spreadsheet")], ["application/pdf", "Spec sheet.pdf", "Plan.xlsx"]);
eq("a Google Form can't be attached; a PDF can", [F.attachable("application/vnd.google-apps.form"), F.attachable("application/pdf")], [false, true]);
eq("nothing to point at → no ref", [F.fileRef(null), F.fileRef({ filename: "x" }), F.fileRef({ kind: "upload", filename: "x" })], [null, null, null]);
eq("the same file twice is one", F.addRefs([gm], [F.fileRef({ messageId: "m1", partId: "2", filename: "COA.pdf" }), dr]).map((r) => r.kind), ["gmail", "drive"]);
eq("Gmail's 25 MB is the cap", /25\.0 MB/.test(F.attachProblem([F.fileRef({ fileId: "big", size: 20 * MBy })], [F.fileRef({ fileId: "big2", size: 6 * MBy })]) || ""), true);
eq("Drive and email files don't count against an upload", F.attachProblem([F.fileRef({ fileId: "big", size: 20 * MBy })], [up]), null);
eq("uploads go 4 MB at a time", /at a time/.test(F.attachProblem([], [F.fileRef({ kind: "upload", filename: "a", size: 5 * MBy, content_base64: "x" })]) || ""), true);
eq("Drive search escapes quotes", F.driveQuery("Dörfler's spec"), "trashed=false and mimeType != 'application/vnd.google-apps.folder' and (name contains 'Dörfler\\'s spec' or fullText contains 'Dörfler\\'s spec')");
eq("email search: typed words, else these people's files", [F.emailFilesQuery("coa"), F.emailFilesQuery("", ["Blake@kalani.example"]), F.emailFilesQuery("")], ["has:attachment coa", "has:attachment {from:blake@kalani.example to:blake@kalani.example}", "has:attachment"]);
eq("signature logos aren't offered; a real image is", [F.isJunkFile({ filename: "image001.png", mimeType: "image/png", size: 4000 }), F.isJunkFile({ filename: "label-proof.png", mimeType: "image/png", size: 4000 }), F.isJunkFile({ filename: "image001.png", mimeType: "image/png", size: 400000 })], [true, false, false]);
const msgWithLogo = { id: "m9", attachments: [{ filename: "image001.png", mimeType: "image/png", size: 3000, attachmentId: "L", partId: "3" }, { filename: "inv.pdf", mimeType: "application/pdf", size: 10, attachmentId: "I", partId: "2" }] };
eq("picker skips the logo; a draft keeps every file it has", [F.messageFiles(msgWithLogo).map((r) => r.filename), F.messageFiles(msgWithLogo, { all: true }).length], [["inv.pdf"], 2]);
const later = F.fileRef({ fileId: "d2", name: "late.pdf", mimeType: "application/pdf", size: 5 });
const swapped = F.afterSave([up, later], [{ key: up.key, kind: "gmail", messageId: "draftMsg", partId: "1", attachmentId: "Z", filename: "quote.pdf", mime: "application/pdf", size: 3 }]);
eq("after a save: upload → the draft's copy (same key, no bytes), the late one untouched", [swapped[0].kind, swapped[0].key === up.key, "content_base64" in swapped[0], swapped[1] === later], ["gmail", true, false, true]);
eq("…and it still says where it came from", [swapped[0].origin, F.afterSave([dr], [{ key: dr.key, kind: "gmail", messageId: "dm", partId: "1", filename: "Spec sheet.pdf" }])[0].origin], ["upload", "drive"]);

const MF = require("../netlify/functions/_lib/mail-files.js");
const calls = [];
let draftSeq = 0;
const stored = new Map();
const part = (partId, filename, mimeType, attachmentId, size) => ({ partId, filename, mimeType, headers: [{ name: "Content-Disposition", value: "attachment" }], body: { attachmentId, size } });
stored.set("m1", { payload: { headers: [{ name: "From", value: "Blake <blake@kalani.example>" }], parts: [{ partId: "0", mimeType: "text/plain", filename: "", body: { size: 2 } }, part("2", "COA.pdf", "application/pdf", "A1-fresh", 3)] } });
const gmail = { users: {
  messages: {
    get: async ({ id }) => { calls.push(`messages.get ${id}`); if (!stored.has(id)) throw new Error("not found"); return { data: { id, threadId: "t1", labelIds: [], ...stored.get(id) } }; },
    attachments: { get: async ({ messageId, id }) => { calls.push(`attachments.get ${messageId} ${id}`); return { data: { data: Buffer.from(`bytes:${id}`).toString("base64url") } }; } },
  },
  drafts: {
    create: async (args) => draftWrite("create", args),
    update: async (args) => draftWrite("update", args),
    get: async ({ id }) => { calls.push(`drafts.get ${id}`); return { data: { id, message: { id: lastMsg, threadId: "t1", labelIds: ["DRAFT"], payload: { headers: [{ name: "To", value: "blake@kalani.example" }, { name: "Subject", value: "PO" }, { name: "From", value: "hendra@mytenplus.com" }], parts: stored.get(lastMsg).payload.parts } } } }; },
  },
} };
let lastMsg = null, lastWrite = null;
function draftWrite(how, args) {
  calls.push(`drafts.${how}${args.media ? " (upload)" : ""}`);
  lastWrite = args;
  const mime = args.media ? "(stream)" : Buffer.from(args.requestBody.message.raw, "base64url").toString("utf8");
  const names = [...mime.matchAll(/filename="([^"]+)"/g)].map((m) => m[1]);
  lastMsg = `dm${++draftSeq}`;
  stored.set(lastMsg, { payload: { headers: [], parts: [{ partId: "0", mimeType: "multipart/alternative", filename: "", body: {} }, ...names.map((n, i) => part(String(i + 1), n, "application/pdf", `D${draftSeq}-${i}`, 3))] } });
  return { data: { id: args.id || "draft1", message: { id: lastMsg, threadId: "t1" } } };
}
const drive = { files: {
  get: async ({ fileId, alt }) => { calls.push(`drive.get ${fileId}${alt ? " media" : ""}`); return alt ? { data: new TextEncoder().encode("pdfbytes").buffer } : { data: { id: fileId, name: fileId === "d1" ? "Spec sheet" : "Price list.pdf", mimeType: fileId === "d1" ? "application/vnd.google-apps.document" : "application/pdf", size: fileId === "d1" ? undefined : "8" } }; },
  export: async ({ fileId, mimeType }) => { calls.push(`drive.export ${fileId} ${mimeType}`); return { data: new TextEncoder().encode("exported").buffer }; },
} };

calls.length = 0;
const out = await MF.writeDraft({ gmail, drive, from: "Hendra <hendra@mytenplus.com>", msg: { to: "blake@kalani.example", subject: "PO", text: "hi", html: "<p>hi</p>", threadId: "t1" },
  refs: [up, { ...gm, attachmentId: "A1-stale" }, dr, F.fileRef({ fileId: "d3", name: "Price list.pdf", mimeType: "application/pdf", size: 8 })], draftId: null });
const raw = Buffer.from(lastWrite.requestBody.message.raw, "base64url").toString("utf8");
eq("draft written with all four files (upload, email, exported Doc, Drive PDF)", [...raw.matchAll(/filename="([^"]+)"/g)].map((m) => m[1]), ["quote.pdf", "COA.pdf", "Spec sheet.pdf", "Price list.pdf"]);
eq("an email file is found by its part, though Gmail changed its attachment id", calls.includes("attachments.get m1 A1-fresh"), true);
eq("a Google Doc is exported as PDF", calls.includes("drive.export d1 application/pdf"), true);
eq("small drafts go as raw JSON, in the thread", [calls.includes("drafts.create"), lastWrite.requestBody.message.threadId], [true, "t1"]);
eq("the answer hands back the draft's own copies, keyed to what was sent", out.attachments.map((a) => [a.key, a.messageId, a.filename]), [[up.key, "dm1", "quote.pdf"], [gm.key, "dm1", "COA.pdf"], [dr.key, "dm1", "Spec sheet.pdf"], [out.attachments[3].key, "dm1", "Price list.pdf"]]);
eq("nothing was sent", calls.filter((c) => /send/.test(c)), []);

calls.length = 0;
await MF.writeDraft({ gmail, drive, from: "Hendra", msg: { to: "blake@kalani.example", subject: "PO", text: "hi again" }, refs: out.attachments, draftId: "draft1" });
eq("an autosave re-reads the draft's copies, then updates it", [calls.indexOf("messages.get dm1") >= 0, calls.indexOf("drafts.update") > calls.indexOf("messages.get dm1"), calls.some((c) => /drive\./.test(c))], [true, true, false]);

calls.length = 0;
const appended = await MF.appendToDraft({ gmail, drive, draftId: "draft1", refs: [{ kind: "drive", fileId: "d4", filename: "x.pdf" }] });
eq("attach to a draft: its files kept, the new one added", appended.attachments.map((a) => a.filename), ["quote.pdf", "COA.pdf", "Spec sheet.pdf", "Price list.pdf", "Price list.pdf"].slice(0, 5));

const { messageArgs, RAW_JSON_MAX } = require("../netlify/functions/_lib/gmail-mime.js");
eq("past a few MB a draft goes to Gmail as an upload (message/rfc822)", [messageArgs("x".repeat(RAW_JSON_MAX + 10), "t1").media?.mimeType, messageArgs("small", "t1").message.raw ? "raw" : null], ["message/rfc822", "raw"]);
eq("server and browser agree on the switch-over size", RAW_JSON_MAX, F.RAW_JSON_MAX);

let err = null;
try { await MF.resolveFiles({ gmail, drive }, [{ kind: "gmail", messageId: "gone", partId: "1", filename: "old.pdf" }]); } catch (e) { err = e; }
eq("a file no longer in Gmail → 404 with its name", [err instanceof MF.FileError, err?.status, /old\.pdf/.test(err?.message)], [true, 404, true]);
err = null;
try { await MF.resolveFiles({ gmail, drive }, [{ kind: "upload", filename: "huge.bin", content_base64: "A".repeat(Math.ceil(26 * MBy / 3) * 4) }]); } catch (e) { err = e; }
eq("past Gmail's 25 MB → 413", err?.status, 413);

const fn = readFileSync("netlify/functions/mail-files.js", "utf8");
const lib = readFileSync("netlify/functions/_lib/mail-files.js", "utf8");
const SEND = /\b(messages|drafts)\s*\.\s*send\s*\(|\/send\b|sendMail/;
const SENDERS = new RegExp(`require\\([^)]*(mailbox-send|outreach-${"deliver"})`);
eq("mail-files never sends (no send call, no sender)", [SEND.test(fn), SEND.test(lib), SENDERS.test(fn + lib)], [false, false, false]);
eq("mail-files admits a signed-in person only (no service, agent or raise key, no tick)", [/requireAuth\(event\)\s*;/.test(fn), /allowServiceKey|allowRaiseKey|isScheduledTick/.test(fn)], [true, false]);
eq("…in their own mailbox", /accountFor\(sb, user\)/.test(fn), true);
const compose = readFileSync("src/components/mail/MailCompose.jsx", "utf8");
eq("compose attaches from computer, Drive and email", ["From computer", "From Drive", "From email"].every((t) => compose.includes(t)), true);

eq("preview: pdf, images, text, csv, xlsx; Word only downloads",
  ["INV.pdf", "logo.PNG", "notes.txt", "list.csv", "SKU Upload Template.xlsx", "Contract.docx", "scan"].map((n, i) => P.previewKind(n, i === 6 ? "image/jpeg" : "")),
  ["pdf", "image", "text", "csv", "sheet", null, "image"]);
eq("preview: an SVG is served as an image, never a page; text as plain text", [P.previewMime("image", "", "a.svg"), P.previewMime("text", "text/html", "a.html")], ["image/svg+xml", "text/plain"]);
eq("preview: CSV and TSV become rows", [P.parseCsv('SKU,Desc\nA1,"Can, printed"\n'), P.parseCsv("a\tb\n1\t2", "x.tsv")], [[["SKU", "Desc"], ["A1", "Can, printed"]], [["a", "b"], ["1", "2"]]]);
eq("preview: column letters", ["A1", "K7", "Z3", "AA10", "AB2"].map(P.colIndex), [0, 10, 25, 26, 27]);
eq("preview: the size limit is shared with the server", P.PREVIEW_MAX_BYTES, F.PREVIEW_MAX_BYTES);

function zip(files) {
  const locals = [], central = [];
  let off = 0;
  for (const [name, text, store] of files) {
    const raw = Buffer.from(text), data = store ? raw : deflateRawSync(raw), nm = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(store ? 0 : 8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(store ? 0 : 8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    locals.push(h, nm, data); central.push(c, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, e]));
}
const book = zip([
  ["xl/workbook.xml", '<workbook><sheets><sheet name="Upload" sheetId="1" r:id="rId1"/><sheet name="More &amp; Info" sheetId="2" r:id="rId2"/></sheets></workbook>'],
  ["xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="/xl/worksheets/sheet2.xml"/></Relationships>', true],
  ["xl/sharedStrings.xml", '<sst><si><t>SKU</t></si><si><r><t>Raw </t></r><r><t xml:space="preserve">can &lt;PGT&gt;</t></r></si></sst>'],
  ["xl/worksheets/sheet1.xml", '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Cost</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="2"/><c r="C3"><v>0.328</v></c><c r="D3" t="b"><v>1</v></c></row></sheetData></worksheet>'],
  ["xl/worksheets/sheet2.xml", '<worksheet><sheetData/></worksheet>'],
]);
const sheets = await P.readXlsx(book);
eq("preview: an .xlsx reads every sheet in order, shared + inline strings, gaps kept", sheets,
  [{ name: "Upload", rows: [["SKU", "", "Cost"], [], ["Raw can <PGT>", "", "0.328", "TRUE"]] }, { name: "More & Info", rows: [] }]);
eq("preview: a file that isn't a zip says so", await P.readXlsx(new Uint8Array([1, 2, 3])).then(() => "read", (e) => e.message), "Not a zip file");
{
  const FOLDER = "application/vnd.google-apps.folder";
  const nodes = {
    root: { id: "root", name: "My Drive", mimeType: FOLDER, parents: [] },
    sup: { id: "sup", name: "SUPPLIERS", mimeType: FOLDER, parents: ["root"] },
    kav: { id: "kav", name: "Kalani", mimeType: FOLDER, parents: ["sup"] },
    tma: { id: "tma", name: "TenPlus Mail attachments", mimeType: FOLDER, parents: ["root"] },
    sd: { id: "sd", name: "Drive", mimeType: FOLDER, parents: [], driveId: "sd" },
    sdf: { id: "sdf", name: "Ops", mimeType: FOLDER, parents: ["sd"], driveId: "sd" },
    f1: { id: "f1", name: "INV-0042.pdf", mimeType: "application/pdf", parents: ["tma"] },
    f2: { id: "f2", name: "COA.pdf", mimeType: "application/pdf", parents: ["kav"] },
  };
  const did = [];
  const fake = {
    drives: { list: async () => ({ data: { drives: [{ id: "sd", name: "TenPlus Shared" }] } }), get: async ({ driveId }) => ({ data: { name: driveId === "sd" ? "TenPlus Shared" : "?" } }) },
    files: {
      get: async ({ fileId }) => { if (!nodes[fileId]) throw new Error("not found"); return { data: { ...nodes[fileId], webViewLink: `https://d/${fileId}` } }; },
      list: async ({ q }) => {
        const inP = /'([^']+)' in parents/.exec(q)?.[1], name = /name contains '([^']+)'/.exec(q)?.[1];
        return { data: { files: Object.values(nodes).filter((n) => n.mimeType === FOLDER && n.id !== "root" && n.id !== "sd" && (inP ? n.parents.includes(inP) : true) && (name ? n.name.toLowerCase().includes(name.toLowerCase()) : true)) } };
      },
      update: async ({ fileId, addParents, removeParents }) => { did.push(["update", fileId, addParents, removeParents]); nodes[fileId].parents = [addParents]; return { data: { id: fileId, name: nodes[fileId].name, webViewLink: `https://d/${fileId}` } }; },
      create: async () => { did.push(["create"]); throw new Error("never"); },
      copy: async ({ fileId, requestBody }) => { did.push(["copy", fileId, requestBody.parents[0], requestBody.name]); return { data: { id: fileId + "-copy", name: requestBody.name, webViewLink: `https://d/${fileId}-copy` } }; },
    },
  };
  const top = await MF.driveFolders(fake, {});
  eq("Move: the top is My Drive and the shared drives", top.folders.map((f) => f.name), ["My Drive", "TenPlus Shared"]);
  const at = await MF.driveFolders(fake, { parent: "kav" });
  eq("Move: a folder with the path above it and its folders", [at.here.name, at.chain.map((c) => c.name), at.folders.map((f) => f.name), at.here.link], ["Kalani", ["My Drive", "SUPPLIERS"], [], "https://drive.google.com/drive/folders/kav"]);
  eq("Move: a shared drive's top is called by the drive's name", (await MF.driveFolders(fake, { parent: "sdf" })).chain.map((c) => c.name), ["TenPlus Shared"]);
  const found = await MF.driveFolders(fake, { q: "kal" });
  eq("Move: folders by name, each with the folder it sits in", found.folders.map((f) => [f.name, f.in]), [["Kalani", "SUPPLIERS"]]);
  eq("Move: a file isn't a folder to open", await MF.driveFolders(fake, { parent: "f1" }).then(() => "opened", (e) => e.status), 404);
  const out = await MF.moveFiles(fake, { fileIds: ["f1", "f2", "f1"], folderId: "kav" });
  eq("Move: out of where it was and into the folder picked; one already there stays", [did, out.moved.map((m) => [m.id, !!m.already]), out.folder, out.folder_id], [[["update", "f1", "kav", "tma"]], [["f1", false], ["f2", true]], "Kalani", "kav"]);
  eq("Move: only into a folder, and never makes one", [await MF.moveFiles(fake, { fileIds: ["f2"], folderId: "f1" }).then(() => "moved", (e) => e.message), await MF.moveFiles(fake, { fileIds: [], folderId: "kav" }).then(() => "moved", (e) => e.message), did.some((d) => d[0] === "create")], ["That isn't a Drive folder.", "No files to move.", false]);
  did.length = 0;
  const cp = await MF.copyFiles(fake, { fileIds: ["f2"], folderId: "kav" });
  eq("Copy: a copy with the same name lands in the folder picked; the original stays", [did, cp.copied.map((c) => c.id), cp.folder, nodes.f2.parents], [[["copy", "f2", "kav", nodes.f2.name]], ["f2-copy"], "Kalani", ["kav"]]);
  eq("Copy: a folder is never copied, nothing but a folder is a target", [await MF.copyFiles(fake, { fileIds: ["kav"], folderId: "sdf" }).then(() => "copied", (e) => /folders can be moved, not copied/.test(e.message)), await MF.copyFiles(fake, { fileIds: ["f2"], folderId: "f1" }).then(() => "copied", (e) => e.message)], [true, "That isn't a Drive folder."]);
  const lib = readFileSync("netlify/functions/_lib/mail-files.js", "utf8");
  const moveCode = lib.slice(lib.indexOf("async function driveFolders"), lib.indexOf("module.exports"));
  eq("Move: browse + move code never creates anything in Drive", /files\.create|mkdir/.test(moveCode), false);
  eq("Save to Drive answers with the folder's id (the Move window opens on it)", /folder_id: folder\.id/.test(lib), true);
}

const mf = readFileSync("netlify/functions/mail-files.js", "utf8");
eq("preview: mail-files reads one Gmail / Drive file, under the limit, and writes nothing",
  [/case "preview":[\s\S]*?resolveFiles[\s\S]*?PREVIEW_MAX_BYTES/.test(mf), /case "preview":[\s\S]*?case "attach"/.test(mf) && !/case "preview":[^]*?(appendToDraft|writeDraft|saveUpload|saveMessageFiles)[^]*?case "attach"/.test(mf)], [true, true]);
const reader = readFileSync("src/components/mail/MailReader.jsx", "utf8");
eq("preview: a click on a file opens it (reader and compose chips)", [/onClick=\{\(\) => setPreview\(a\)\}/.test(reader), /onOpen=\{\(\) => setPreview\(a\)\}/.test(compose)], [true, true]);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
