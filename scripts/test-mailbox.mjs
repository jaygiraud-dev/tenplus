#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as M from "../src/lib/mailbox.js";

const require = createRequire(import.meta.url);
let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

eq("parse: names, quotes, bare", M.parseAddresses('Blake Smith <Blake@kalani.example>, "Lee, Dylan" <dylan@y.com>; z@z.com'),
  [{ name: "Blake Smith", email: "blake@kalani.example" }, { name: "Lee, Dylan", email: "dylan@y.com" }, { name: "", email: "z@z.com" }]);
eq("format round-trips a comma name", M.formatAddresses(M.parseAddresses('"Lee, Dylan" <dylan@y.com>')), '"Lee, Dylan" <dylan@y.com>');
eq("Send check: a quoted \"Last, First\" name is one address, not two", M.badAddresses(`"Selby, Matt" <matt.selby@usbank.com>`, "", ""), []);
eq("Send check: every part without an address is named", M.badAddresses(`"Selby, Matt" <matt.selby@usbank.com>, matt`, "blake@x.com; nobody", ""), ["matt", "nobody"]);

const msg = { from: "Blake <blake@kalani.example>", to: "hendra@gherbal.com, Sully <sully@quartzcanning.example>", cc: "dylan@gherbal.com, Hendra <hendra@gherbal.com>", subject: "COA" };
eq("reply → the sender only", M.replyRecipients(msg, "hendra@gherbal.com", "reply").to.map((a) => a.email), ["blake@kalani.example"]);
const all = M.replyRecipients(msg, "hendra@gherbal.com", "replyAll");
eq("reply all → sender + other To, never me", all.to.map((a) => a.email), ["blake@kalani.example", "sully@quartzcanning.example"]);
eq("reply all → Cc kept, me dropped", all.cc.map((a) => a.email), ["dylan@gherbal.com"]);
eq("reply-to header wins over From", M.replyRecipients({ ...msg, replyTo: "orders@kalani.example" }, "hendra@gherbal.com").to.map((a) => a.email), ["orders@kalani.example"]);
eq("replying to my own sent mail goes to its recipients", M.replyRecipients({ from: "Hendra <hendra@gherbal.com>", to: "blake@kalani.example" }, ["hendra@gherbal.com"]).to.map((a) => a.email), ["blake@kalani.example"]);
eq("forward starts empty", M.replyRecipients(msg, "hendra@gherbal.com", "forward"), { to: [], cc: [] });
eq("subjects", [M.replySubject("COA"), M.replySubject("RE: COA"), M.replySubject("COA", "forward"), M.replySubject("Fwd: COA", "forward")], ["Re: COA", "RE: COA", "Fwd: COA", "Fwd: COA"]);
eq("quote escapes plain text", M.quoteHtml({ from: "a@b.c", text: "<x> & y", date: 0 }).includes("&lt;x&gt; &amp; y"), true);

eq("snippet: entities decoded", M.snippetText("Hi Dina, We&#39;ll be free &amp; &quot;ready&quot; &lt;1pm&gt; &#x2014; ok"), 'Hi Dina, We\'ll be free & "ready" <1pm> \u2014 ok');
eq("snippet: unknown entity and empty left alone", [M.snippetText("a &bogus; b"), M.snippetText(undefined)], ["a &bogus; b", ""]);

eq("strip: Gmail 'On … wrote:'", M.stripQuoted("Sounds good, PO attached.\n\nOn Mon, Oct 12, 2026 at 3:14 PM Hendra <hendra@gherbal.com> wrote:\n> old stuff"), "Sounds good, PO attached.");
eq("strip: wrapped 'wrote:' line", M.stripQuoted("Yes.\nOn Mon, Oct 12, 2026 at 3:14 PM Hendra\n<hendra@gherbal.com> wrote:\nold"), "Yes.");
eq("strip: Outlook header block", M.stripQuoted("Confirmed for Nov 20.\n\nFrom: Hendra <hendra@x.com>\nSent: Monday\nold"), "Confirmed for Nov 20.");
eq("strip: > lines dropped", M.stripQuoted("New line\n> quoted\nAnother"), "New line\nAnother");

const ics = "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:abc123@google.com\r\nSUMMARY:Run 1 kickoff\\, Quartz\r\nDTSTART:20261020T170000Z\r\nDTEND:20261020T173000Z\r\nORGANIZER;CN=Sully:mailto:sully@quartzcanning.example\r\nLOCATION:Zoom\r\n link\r\nEND:VEVENT\r\nEND:VCALENDAR";
eq("ics parsed", M.parseIcs(ics), { method: "REQUEST", uid: "abc123@google.com", summary: "Run 1 kickoff, Quartz", location: "Zoomlink", start: { iso: "2026-10-20T17:00:00Z" }, end: { iso: "2026-10-20T17:30:00Z" }, organizer: "sully@quartzcanning.example" });
eq("ics local time keeps its zone", M.parseIcs("BEGIN:VEVENT\nUID:x\nDTSTART;TZID=America/Denver:20261020T110000\nEND:VEVENT").start, { local: "2026-10-20T11:00", tz: "America/Denver" });
eq("not an invite", M.parseIcs("hello"), null);

eq("noise: promotions", M.isNoise({ labelIds: ["INBOX", "CATEGORY_PROMOTIONS"], from: "deals@shop.com" }), true);
eq("noise: no-reply sender", M.isNoise({ labelIds: ["INBOX"], from: "FedEx <TrackingUpdates-noreply@fedex.com>" }), true);
eq("noise: auto-reply", M.isNoise({ from: "blake@kalani.example", autoSubmitted: "auto-replied" }), true);
eq("not noise: a vendor in Updates without a list header", M.isNoise({ labelIds: ["INBOX", "CATEGORY_UPDATES"], from: "ar@victoriadale.example", known: true }), false);
eq("noise: Updates from no vendor we know (UPS, a store order, a code) — Gmail's Primary leaves it out", M.isNoise({ labelIds: ["INBOX", "CATEGORY_UPDATES"], from: "UPS <pkginfo@ups.com>" }), true);
eq("noise: a vendor's newsletter in Updates", M.isNoise({ labelIds: ["INBOX", "CATEGORY_UPDATES"], from: "news@victoriadale.example", listUnsubscribe: "<mailto:x>", known: true }), true);
eq("inbox = Gmail's Primary: no promotions, social, updates or forums", ["promotions", "social", "updates", "forums"].every((c) => M.PRIMARY_Q.includes(`-category:${c}`)), true);
eq("not noise: a person", M.isNoise({ labelIds: ["INBOX"], from: "Blake <blake@kalani.example>" }), false);
const NS = { labelIds: ["INBOX", "CATEGORY_UPDATES"], from: '"Jade Shaw (jade.shaw@cansupply.example)" <system@sent-via.netsuite.com>', listUnsubscribe: "<mailto:x>", subject: "CanSupply, LLC: Sales Order #SO52830", attachments: [{ filename: "Sales Order_SO52830.pdf", mimeType: "application/pdf" }] };
eq("a NetSuite sender is read as the vendor's own address", M.parseAddresses(NS.from)[0].email, "jade.shaw@cansupply.example");
eq("vendor document: a card vendor's sales order with a PDF", M.vendorDocument(NS, { id: "cansupply" }), true);
eq("…not without a vendor match", M.vendorDocument(NS, null), false);
eq("…not a vendor's newsletter (no document words)", M.vendorDocument({ ...NS, subject: "Our fall can colours are here" }, { id: "cansupply" }), false);
eq("…not document words without the PDF", M.vendorDocument({ ...NS, attachments: [] }, { id: "cansupply" }), false);
eq("not noise: a vendor's document, list headers and all", M.isNoise({ ...NS, known: true, document: true }), false);
eq("…the same email without the document flag was noise", M.isNoise({ ...NS, known: true }), true);
eq("tabs on unless the setting says off", [M.tabsOn(null), M.tabsOn("on"), M.tabsOn("off"), M.tabsOn(" OFF ")], [true, true, false, false]);
eq("tabs off: the Inbox is the whole inbox", M.folderQuery("INBOX", "", { tabs: false }), { labelIds: ["INBOX"], q: undefined });
eq("tabs off: Unread is every unread inbox email", M.folderQuery("UNREAD", "", { tabs: false }), { labelIds: ["INBOX", "UNREAD"], q: "" });
eq("tabs on or off, a search looks everywhere but Spam", [M.folderQuery("UNREAD", "cansupply", { tabs: false }), M.folderQuery("INBOX", "cansupply")], Array(2).fill({ labelIds: undefined, q: "cansupply -in:spam", anywhere: true }));

eq("summary parsed and clipped", M.parseSummary('Here: {"whose_turn":"us","last_said":"Blake: invoice USD 7,800 due before production","open_asks":[{"by":"them","what":"PO addressee"},{"by":"x","what":"bad"}],"promised":[{"who":"Blake","what":"production COA","by_date":"2026-10-16"}]}'),
  { whose_turn: "us", last_said: "Blake: invoice USD 7,800 due before production", open_asks: [{ by: "them", what: "PO addressee" }], promised: [{ who: "Blake", what: "production COA", by_date: "2026-10-16" }], tasks: [] });
eq("summary carries its tasks, without the bank numbers found in the email", M.parseSummary(JSON.stringify({ whose_turn: "us", last_said: "Melissa: please wire to acct 4402 1188 7731", open_asks: [], promised: [],
  tasks: [{ kind: "pay", what: "Pay proforma 840328 before shipping", due: "", amount: 7800, currency: "usd", ref: "840328", wire_in_email: true }, { kind: "launch", what: "x" }] }), ["440211887731"]),
  { whose_turn: "us", last_said: "Melissa: please wire to acct •••", open_asks: [], promised: [], tasks: [{ kind: "pay", what: "Pay proforma 840328 before shipping", due: null, amount: 7800, currency: "USD", ref: "840328", wire: true }] });
eq("shipping: a ship date and ETA come through", M.parseSummary(JSON.stringify({ whose_turn: "none", last_said: "x", open_asks: [], promised: [], tasks: [], shipping: { status: "scheduled", ship_date: "2026-10-23", eta: "2026-10-27", carrier: "LTL", tracking_number: "", po_ref: "PO-2026-1028" } })).shipping,
  { status: "scheduled", ship_date: "2026-10-23", eta: "2026-10-27", carrier: "LTL", tracking_number: "", po_ref: "PO-2026-1028" });
eq("shipping: nothing said → no key", "shipping" in M.parseSummary(JSON.stringify({ whose_turn: "none", last_said: "x", open_asks: [], promised: [], tasks: [], shipping: { status: "none", ship_date: "", eta: "", carrier: "", tracking_number: "", po_ref: "" } })), false);
eq("shipping: a bank number is never a tracking number", M.parseShipping({ status: "shipped", tracking_number: "4402 1188 7731" }, ["4402 1188 7731"]).tracking_number, "");
eq("shipping: a date that isn't a day is dropped", M.parseShipping({ status: "scheduled", eta: "next week", ship_date: "2026-10-23" }).eta, "");
eq("a sign-off closes the loop", ["Wonderful! Have a great weekend.", "Amazing, thanks again!", "Sounds good, will do. Thanks again!", "Understood."].map((t) => M.isCloser(t)), [true, true, true, true]);
eq("a signature doesn't count against a sign-off", M.isCloser("Wonderful! Have a great weekend.\n\nHendra\nCo-founder, COO | TenPlus\nTenPlus\n100 Main St Ste 101, Springfield, WA 98000\nwearetenplus.com | +1 360 555 0100 | hendra@gherbal.com"), true);
eq("a question, a long note or an attachment is not a sign-off", [M.isCloser("Thanks! Could you confirm the ship date?"), M.isCloser("Thanks. " + "x".repeat(200)), M.isCloser("Thanks, PO attached.", { attachments: 1 }), M.isCloser("Wonderful, thank you! Standing by for pricing..."), M.isCloser("Before you process PO-2026-1033, we'd like to look at one change.")], [false, false, false, false, false]);
eq("summary with an unknown turn is refused", M.parseSummary('{"whose_turn":"maybe"}'), null);
eq("summary that isn't JSON is refused", M.parseSummary("sorry"), null);
eq("last word decides without a summary", [M.turnFromLastWord(true), M.turnFromLastWord(false)], ["them", "us"]);
const now = Date.parse("2026-10-13T20:00:00Z");
const board = M.sortBoard([
  { id: "a", whose_turn: "them", last_message_at: "2026-10-10T00:00:00Z" },
  { id: "b", whose_turn: "us", last_message_at: "2026-10-12T00:00:00Z" },
  { id: "c", whose_turn: "none", last_message_at: "2026-10-01T00:00:00Z" },
  { id: "d", whose_turn: "us", last_message_at: "2026-10-08T00:00:00Z" },
  { id: "e", whose_turn: "none", last_message_at: "2026-10-11T00:00:00Z" },
]);
eq("board: yours oldest first, then theirs, then the rest newest first", board.map((r) => r.id), ["d", "b", "a", "e", "c"]);
eq("ages", [M.ageText("2026-10-13T19:30:00Z", now), M.ageText("2026-10-13T10:00:00Z", now), M.ageText("2026-10-08T20:00:00Z", now)], ["30 min", "10 h", "5 d"]);
eq("age tones", [M.ageTone("2026-10-13T10:00:00Z", now), M.ageTone("2026-10-12T00:00:00Z", now), M.ageTone("2026-10-08T00:00:00Z", now)], [null, "amber", "rose"]);

const { toMime } = require("../netlify/functions/_lib/gmail-mime.js");
const mime = toMime({ to: "a@b.com", subject: "Hi", body: "plain", html: "<p>rich</p>", attachments: [{ filename: "po.pdf", mime: "application/pdf", content_base64: Buffer.from("pdf").toString("base64") }] });
eq("html + attachment → mixed wrapping an alternative", [/multipart\/mixed/.test(mime), /multipart\/alternative/.test(mime), /text\/html/.test(mime), /filename="po.pdf"/.test(mime)], [true, true, true, true]);
const plainOnly = toMime({ to: "a@b.com", subject: "Hi", body: "plain" });
eq("plain mail unchanged (single text part)", /multipart/.test(plainOnly), false);

const icsB64 = Buffer.from("BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:x@google.com\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n").toString("base64");
const withInvite = toMime({ to: "a@b.com", subject: "Re: Hi", body: "plain", html: "<p>rich</p>", attachments: [{ filename: "invite.ics", mime: "application/ics", content_base64: icsB64 }] });
const altPart = withInvite.slice(withInvite.indexOf("multipart/alternative"), withInvite.indexOf("--tenplus_alt_", withInvite.lastIndexOf("text/calendar")) + 1);
eq("invite → text, HTML and text/calendar REQUEST in the alternative, and still an invite.ics file",
  [/text\/plain[\s\S]*text\/html[\s\S]*text\/calendar; charset="UTF-8"; method=REQUEST/.test(altPart), /Content-Type: application\/ics; name="invite.ics"\r\nContent-Disposition: attachment; filename="invite.ics"/.test(withInvite)],
  [true, true]);
const reopened = toMime({ to: "a@b.com", subject: "Hi", body: "plain", attachments: [{ filename: "invite.ics", mime: "text/calendar", content_base64: icsB64 }] });
eq("a reopened draft's invite (no HTML) still gets the calendar part, filed as application/ics so the reader lists it",
  [/method=REQUEST/.test(reopened), /Content-Type: application\/ics; name="invite.ics"/.test(reopened), /Content-Type: text\/calendar\r\nContent-Disposition/.test(reopened)], [true, true, false]);
const notInvite = toMime({ to: "a@b.com", subject: "Hi", body: "plain", attachments: [{ filename: "holidays.ics", mime: "text/calendar", content_base64: Buffer.from("BEGIN:VCALENDAR\r\nMETHOD:PUBLISH\r\nEND:VCALENDAR\r\n").toString("base64") }] });
eq("a calendar file that isn't a REQUEST stays a plain file", [/method=REQUEST/.test(notInvite), /multipart\/alternative/.test(notInvite)], [false, false]);

const sender = readFileSync("netlify/functions/_lib/mailbox-send.js", "utf8");
const fn = readFileSync("netlify/functions/mail.js", "utf8");
eq("mail.js admits a signed-in user only (no service, agent or raise key)", [/requireAuth\(event\)\s*;/.test(fn), /allowServiceKey|allowRaiseKey/.test(fn)], [true, false]);
eq("…and opens only the signed-in person's own mailbox", /accountFor\(sb, user\)/.test(fn), true);
eq("…the schedule tick never sends", /if \(tick\)[\s\S]{0,400}sendMail/.test(fn), false);

eq("unread in the Inbox: an Inbox email that is unread, not a draft",
  [M.unreadInInbox([{ labelIds: ["INBOX", "UNREAD"] }]), M.unreadInInbox([{ labelIds: ["SENT"] }]), M.unreadInInbox([{ labelIds: ["INBOX"] }, { labelIds: ["SENT"] }]), M.unreadInInbox([{ labelIds: ["DRAFT", "UNREAD", "INBOX"] }]), M.unreadInInbox([{ labelIds: ["UNREAD", "CATEGORY_PERSONAL"] }])],
  [true, false, false, false, false]);
{
  const THREADS = {
    real: [{ id: "r1", labelIds: ["INBOX"] }, { id: "r2", labelIds: ["UNREAD", "INBOX", "CATEGORY_PERSONAL"] }],
    po: [{ id: "p1", labelIds: ["SENT"] }, { id: "p2", labelIds: ["INBOX", "IMPORTANT"] }, { id: "p3", labelIds: ["SENT"] }],
    sentOnly: [{ id: "s1", labelIds: ["SENT"] }],
  };
  const asked = [];
  let gets = 0;
  const gmail = { users: {
    threads: {
      list: async (p) => { asked.push(p); return { data: { threads: Object.keys(THREADS).map((id) => ({ id })), nextPageToken: null } }; },
      get: async ({ id }) => { gets++; return { data: { id, messages: THREADS[id].map((m, i) => ({ ...m, internalDate: String(1000 + i), payload: { headers: [{ name: "Subject", value: id }] } })) } }; },
    },
    messages: { list: async (p) => { asked.push(p); return { data: { messages: Object.entries(THREADS).flatMap(([threadId, ms]) => ms.filter((m) => p.labelIds.every((l) => m.labelIds.includes(l))).map(() => ({ threadId }))) } }; } },
    labels: { get: async () => ({ data: { messagesTotal: 3 } }) },
  } };
  const MBX = require("../netlify/functions/_lib/mailbox.js");
  const out = await MBX.listThreads(gmail, { folder: "UNREAD" });
  eq("Unread lists only the conversations really unread", out.rows.map((r) => r.id), ["real"]);
  eq("…asking Gmail for the Primary tab's unread", [asked[0].labelIds, asked[0].q], [["INBOX", "UNREAD"], M.PRIMARY_Q]);
  gets = 0;
  eq("…and the count is the same set", (await MBX.counts(gmail)).inboxUnread, 1);
  eq("…counted in one Gmail call, never by opening each conversation (Gmail's per-minute quota)", gets, 0);
  asked.length = 0;
  await MBX.counts(gmail, { tabs: false });
  eq("tabs off: the count asks Gmail for every unread inbox email, no category filter", [asked[0].labelIds, asked[0].q], [["INBOX", "UNREAD"], undefined]);
  eq("Inbox still lists every conversation, read ones too", (await MBX.listThreads(gmail, { folder: "INBOX" })).rows.map((r) => r.id), ["real", "po", "sentOnly"]);
}

{
  const hist = { a: "10", b: "20" };
  let gets = 0;
  const gmail = { users: { threads: {
    list: async () => ({ data: { threads: Object.keys(hist).map((id) => ({ id, historyId: hist[id] })), nextPageToken: null } }),
    get: async ({ id }) => { gets++; return { data: { id, historyId: hist[id], messages: [{ id: id + "1", labelIds: ["INBOX"], internalDate: "1", payload: { headers: [{ name: "Subject", value: id + hist[id] }] } }] } }; },
  } } };
  const MBX = require("../netlify/functions/_lib/mailbox.js");
  await MBX.listThreads(gmail, { folder: "INBOX", account: "hendra" });
  eq("First list reads each conversation", gets, 2);
  gets = 0;
  const again = await MBX.listThreads(gmail, { folder: "INBOX", account: "hendra" });
  eq("Listing it again reads none of them (one Gmail call, not 26)", [gets, again.rows.map((r) => r.subject)], [0, ["a10", "b20"]]);
  hist.b = "21"; gets = 0;
  const moved = await MBX.listThreads(gmail, { folder: "INBOX", account: "hendra" });
  eq("A conversation that changed (new email, read, star, tag) is read again — only it", [gets, moved.rows.map((r) => r.subject)], [1, ["a10", "b21"]]);
  gets = 0;
  await MBX.listThreads(gmail, { folder: "INBOX", account: "dylan" });
  eq("Another mailbox never gets Hendra's cached rows", gets, 2);
}
{
  const asked = [];
  const gmail = { users: {
    threads: {
      list: async (p) => { asked.push(p); return { data: { threads: [{ id: "old" }] } }; },
      get: async ({ id }) => ({ data: { id, messages: [{ id: "m", labelIds: ["TRASH"], internalDate: "1", payload: { headers: [{ name: "Subject", value: id }] } }] } }),
    },
    drafts: { list: async () => { throw new Error("a search never stays in Drafts"); } },
    messages: { list: async () => { throw new Error("a search never stays in Unread"); } },
  } };
  const MBX = require("../netlify/functions/_lib/mailbox.js");
  const rows = [];
  for (const folder of ["INBOX", "DRAFT", "UNREAD", "SENT"]) rows.push(...(await MBX.listThreads(gmail, { folder, q: "GS-1042" })).rows);
  eq("from any folder: no folder label, Trash included, Spam left out", asked.map((p) => [p.labelIds, p.includeSpamTrash, p.q]), Array(4).fill([undefined, true, "GS-1042 -in:spam"]));
  eq("…and a conversation in Trash comes back with its TRASH label", rows.map((r) => r.labelIds.includes("TRASH")), [true, true, true, true]);
}
{
  const ct = (v) => ({ payload: { headers: [{ name: "Content-Type", value: v }] } });
  eq("a paperclip: files (multipart/mixed) or a bare file; not a plain or HTML body, not signature logos",
    [M.hasAttachment([ct("multipart/mixed; boundary=x")]), M.hasAttachment([ct("application/pdf")]), M.hasAttachment([ct("text/plain")]),
     M.hasAttachment([ct("multipart/alternative; boundary=y")]), M.hasAttachment([ct("multipart/related")]), M.hasAttachment([{ payload: { mimeType: "multipart/mixed" } }]), M.hasAttachment([])],
    [true, true, false, false, false, true, false]);
  eq("…any email in the conversation counts", M.hasAttachment([ct("text/html"), ct("multipart/mixed")]), true);
  const gmail = { users: { threads: {
    list: async () => ({ data: { threads: [{ id: "f" }, { id: "n" }] } }),
    get: async ({ id, metadataHeaders }) => ({ data: { id, messages: [{ id: id + "1", labelIds: ["INBOX"], internalDate: "1", payload: { headers: [{ name: "Subject", value: id },
      ...(metadataHeaders.includes("Content-Type") ? [{ name: "Content-Type", value: id === "f" ? "multipart/mixed" : "multipart/alternative" }] : [])] } }] } }),
  } } };
  const MBX = require("../netlify/functions/_lib/mailbox.js");
  eq("the list asks for Content-Type and marks the row", (await MBX.listThreads(gmail, { folder: "INBOX" })).rows.map((r) => [r.id, r.attachment]), [["f", true], ["n", false]]);
  const part = (cid, size) => ({ partId: cid, mimeType: "image/jpeg", filename: cid + ".jpg", headers: [{ name: "Content-ID", value: `<${cid}>` }, { name: "Content-Disposition", value: "inline" }], body: { attachmentId: "a-" + cid, size } });
  const html = { mimeType: "text/html", body: { data: Buffer.from('<img src="cid:logo"><img src="cid:big">').toString("base64url") } };
  const g2 = { users: {
    threads: { get: async () => ({ data: { id: "t", messages: [{ id: "m", labelIds: ["INBOX"], payload: { mimeType: "multipart/related", parts: [html, part("logo", 900), part("photo", 1e6), part("big", 400000)] } }] } }) },
    messages: { attachments: { get: async () => ({ data: { data: "AAAA" } }) } },
  } };
  const t = await MBX.getThread(g2, "t");
  eq("inline images: the shown logo is embedded; an unshown photo and a too-big image are files", [t.messages[0].attachments.map((a) => a.filename), t.messages[0].html.includes("data:image/jpeg")], [["photo.jpg", "big.jpg"], true]);
}
{
  const src = readFileSync("src/components/mail/Mail.jsx", "utf8");
  eq("Mail re-lists on the mailbox, folder or search — not on every boot reload", [/\[boot\?\.me\?\.email, src, q\]/.test(src), /\[boot, (folder|src), q\]/.test(src)], [true, false]);
  eq("…and the Unread count only replaces boot when it changed", /counts\.inboxUnread !== d\.rows\.length/.test(src), true);
}

{
  const P = await import("../src/lib/paneSize.js");
  eq("the list grows until the email would be under 360 px", [P.listMax(1264), P.listMax(900), P.listMax(500)], [682, 318, 260]);
  eq("compose: default 680 wide, 78% tall up to 760, 96 px in from the right", P.composeBox(null, 1440, 1000), { w: 680, h: 760, right: 96 });
  eq("compose: never wider than the window less 16 px each side, right edge moves in to fit", P.composeBox({ w: 2000, h: 300 }, 1200, 800), { w: 1168, h: 360, right: 16 });
  eq("compose: a dragged height is kept within the window", P.composeBox({ w: 500, h: 900 }, 1440, 800).h, 776);
}

{
  const rows = [
    { id: "doerfler", date: 1222, unread: false },
    { id: "gillian", date: 1220, unread: false },
    { id: "uline", date: 1135, unread: true },
    { id: "kusuma", date: 900, unread: true },
    { id: "chelsea", date: 1119, unread: false },
  ];
  eq("sort: Newest puts the unread on top (newest first), then the read (newest first)", M.sortRows(rows, "newest").map((r) => r.id), ["uline", "kusuma", "doerfler", "gillian", "chelsea"]);
  eq("sort: Newest is the default", M.sortRows(rows).map((r) => r.id), ["uline", "kusuma", "doerfler", "gillian", "chelsea"]);
  eq("sort: Oldest stays plain date order", M.sortRows(rows, "oldest").map((r) => r.id), ["kusuma", "chelsea", "uline", "gillian", "doerfler"]);
  eq("sort: Unread first is gone (folded into Newest)", M.SORTS.map((x) => x.id), ["newest", "oldest", "unread_only", "starred", "sender"]);
  eq("sort: a saved Unread first isn't a sort any more, so the screen opens on Newest", M.SORT_IDS.has("unread"), false);
}

{
  const now = Date.parse("2026-12-07T12:00:00Z");
  const d = (n) => new Date(now - n * 86400000).toISOString();
  const rows = [
    { thread_id: "fin", vendor_id: "fintons", vendor_name: "Fintons", status: "open", whose_turn: "us", last_message_at: d(62) },
    { thread_id: "nwn1", vendor_id: "nwn", vendor_name: "NWN", status: "open", whose_turn: "us", last_message_at: d(10) },
    { thread_id: "nwn2", vendor_id: "nwn", vendor_name: "NWN", status: "open", whose_turn: "us", last_message_at: d(5) },
    { thread_id: "vd", vendor_id: "vd", vendor_name: "VD", status: "open", whose_turn: "us", last_message_at: d(13) },
    { thread_id: "wait", status: "open", whose_turn: "them", last_message_at: d(40) },
    { thread_id: "quiet", status: "open", whose_turn: "none", last_message_at: d(20) },
    { thread_id: "shut", status: "done", whose_turn: "us", last_message_at: d(90) },
  ];
  const newest = M.newestByVendor([...rows, { thread_id: "nwn3", vendor_id: "nwn", status: "done", last_message_at: d(1) }, { thread_id: "x", vendor_id: "vd", status: "noise", last_message_at: d(0) }]);
  eq("board: newest by vendor counts done ones, never noise", [newest.nwn.thread_id, newest.vd.thread_id], ["nwn3", "vd"]);
  const closes = M.boardCloses(rows, { now, newestByVendor: newest });
  eq("board: quiet 14+ days and not their turn closes; an older vendor conversation closes; their turn stays", closes.map((c) => c.thread_id), ["fin", "nwn1", "nwn2", "quiet"]);
  eq("board: the reason says which", closes.find((c) => c.thread_id === "nwn1").reason, "NWN has a newer conversation");
  eq("board: nothing closes inside 14 days with no newer conversation", M.boardCloses([rows[3]], { now }).length, 0);
}

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
