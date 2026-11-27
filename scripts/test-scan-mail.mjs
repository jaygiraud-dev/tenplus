#!/usr/bin/env node
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { parseForward, stripForwardPrefix, rankAttachments, looksPaid } = require("../netlify/functions/_lib/scan-mail.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const gmailFwd = "---------- Forwarded message --------- From: Uber Receipts <noreply@uber.com> Date: Tue, Sep 2, 2026 at 8:14 AM Subject: Your Tuesday morning trip with Uber To: Joe Garner <joe.garner.example@gmail.com> Total $23.40 Thanks for riding";
let f = parseForward({ subject: "Fwd: Your Tuesday morning trip with Uber", bodyText: gmailFwd });
eq("Gmail forward: the original sender is read from the body", f.from, "Uber Receipts <noreply@uber.com>");
eq("Gmail forward: original date and subject come with it", [f.date, f.subject], ["Tue, Sep 2, 2026 at 8:14 AM", "Your Tuesday morning trip with Uber"]);

const appleFwd = "Begin forwarded message: From: \"Amazon.com\" <auto-confirm@amazon.com> Subject: Your Amazon.com order #112-3 Date: September 3, 2026 at 9:02:11 AM PDT To: joe.garner.example@gmail.com Order Total: $41.18";
f = parseForward({ subject: "Fwd: Your Amazon.com order #112-3", bodyText: appleFwd });
eq("Apple Mail forward: sender read even with Subject before Date", f.from, "\"Amazon.com\" <auto-confirm@amazon.com>");
eq("Apple Mail forward: the date is read after the subject", f.date, "September 3, 2026 at 9:02:11 AM PDT");

const outlookFwd = "-----Original Message----- From: Shopify <billing@shopify.com> Sent: Monday, September 1, 2026 6:00 AM To: joe@acme.example Subject: Your Shopify bill Amount charged: $39.00";
f = parseForward({ subject: "FW: Your Shopify bill", bodyText: outlookFwd });
eq("Outlook forward: Sent: serves as the date", [f.from, f.date], ["Shopify <billing@shopify.com>", "Monday, September 1, 2026 6:00 AM"]);

const multiline = "---------- Forwarded message ---------\nFrom: Lyft <no-reply@lyftmail.com>\nDate: Wed, Sep 10, 2026 at 6:41 PM\nSubject: Your ride with Marcus\nTo: <joe.garner.example@gmail.com>\n\nRide total $18.92";
f = parseForward({ subject: "Fwd: Your ride with Marcus", bodyText: multiline });
eq("plain-text forward with real newlines reads the same", [f.from, f.subject], ["Lyft <no-reply@lyftmail.com>", "Your ride with Marcus"]);

f = parseForward({ subject: "Fwd: receipt", bodyText: "see attached" });
eq("a Fwd: subject with no header block is still a forward, sender unknown", [f.forwarded, f.from, f.subject], [true, null, "receipt"]);
f = parseForward({ subject: "Your receipt from Canva", bodyText: "Thanks for your payment. Total $12.99" });
eq("a plain vendor email is not a forward", f.forwarded, false);
f = parseForward({ subject: "Re: pricing", bodyText: "Sure. On Mon, Amy wrote: > ---------- Forwarded message --------- From: Someone <a@b.com> Date: x Subject: y To: z" });
eq("a forward quoted deep in a reply thread still yields its sender (marker wins over subject)", f.from, "Someone <a@b.com>");
eq("Fwd: FW: Fwd: prefixes all strip", stripForwardPrefix("Fwd: FW: Fwd: Your receipt"), "Your receipt");

const logo = { attachmentId: "1", filename: "image001.png", mimeType: "image/png", disposition: "inline", contentId: "<logo@x>", size: 4021 };
const photo = { attachmentId: "2", filename: "IMG_4412.jpeg", mimeType: "image/jpeg", disposition: "attachment", contentId: null, size: 1_900_000 };
const pdf = { attachmentId: "3", filename: "Receipt-2026-09.pdf", mimeType: "application/pdf", disposition: "attachment", contentId: null, size: 80_000 };
const bigInline = { attachmentId: "4", filename: "receipt.png", mimeType: "image/png", disposition: "inline", contentId: "<r@x>", size: 640_000 };
eq("a PDF outranks everything", rankAttachments([logo, photo, pdf]).map((a) => a.attachmentId), ["3", "2", "1"]);
eq("an attached photo outranks an inline logo", rankAttachments([logo, photo]).map((a) => a.attachmentId), ["2", "1"]);
eq("a small inline logo is dropped when the email has a body", rankAttachments([logo], { hasBody: true }).length, 0);
eq("… but kept when there is nothing else to read", rankAttachments([logo], { hasBody: false }).map((a) => a.attachmentId), ["1"]);
eq("a large inline image (a receipt pasted into the mail) is kept and flagged inline", rankAttachments([bigInline], { hasBody: true }).map((a) => [a.attachmentId, a.inline]), [["4", true]]);
eq("no disposition header at all reads as a real attachment", rankAttachments([{ attachmentId: "5", mimeType: "image/jpeg", size: 300_000 }]).map((a) => a.inline), [false]);

eq("Canva's 'Your Canva invoice' with 'Charged: CA$291.20' is paid", looksPaid("Your invoice Invoice 04934-49879917 Date of Issue Jul 6, 2026 Charged: CA$291.20", "Fwd: Your Canva invoice"), true);
eq("'Amount paid' is paid", looksPaid("Amount paid $12.99 Thank you"), true);
eq("'Thanks for your purchase' is paid", looksPaid("Thanks for your purchase! Order #1234"), true);
eq("the old auto-charge phrasing still counts", looksPaid("Your card ending 4759 will be automatically charged"), true);
eq("a bill with an amount due and a due date is not paid", looksPaid("Invoice INV-2026-047 Amount due $1,240.00 Due Oct 15, 2026 Please remit to"), false);
eq("the subject alone can carry the signal", looksPaid("", "Receipt for your payment to Netlify"), true);

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
