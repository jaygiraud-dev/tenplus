#!/usr/bin/env node
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { vendorAddressBook, vendorQuery, matchSupplier, cleanBody, readPayload } = require("../netlify/functions/_lib/vendor-mail.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const suppliers = [
  { id: "greenfield", name: "Greenfield Associates", contact: { name: "Michael Owens", email: "mowens@greenfieldassociates.example", order_email: "GAISales@greenfieldassociates.example" }, website: "www.greenfieldassociates.example" },
  { id: "northwind_naturals", name: "Northwind Naturals (NWN)", contact: { email: "customer@northwind.example" }, ar_email: "AR@northwind.example" },
  { id: "metro_logistics", name: "Metro Logistics", website: "https://www.5routes.example/contact" },
  { id: "kalani", name: "Kalani", contact: { email: "blake@gmail.com" } },
  { id: "sun_old", name: "Sol Nutraceuticals", inactive: true, contact: { email: "kent@solnutra.example" } },
];
const book = vendorAddressBook(suppliers);
eq("company domains come from contact, order and AR emails and the website", [...book.domains.keys()].sort(), ["5routes.example", "greenfieldassociates.example", "northwind.example"]);
eq("inactive vendors are left out", book.addresses.has("kent@solnutra.example"), false);
eq("a personal-domain vendor is known by its exact address only", [book.addresses.has("blake@gmail.com"), book.domains.has("gmail.com")], [true, false]);

const q = vendorQuery(book, 1790900000.7);
eq("query: every company domain and the personal address, inbound only", q, "from:(greenfieldassociates.example OR northwind.example OR 5routes.example OR blake@gmail.com) after:1790900000 -in:sent -in:chats -in:spam -in:trash");
eq("no vendor addresses → no query", vendorQuery(vendorAddressBook([]), 1), null);

eq("sender matched by exact address", matchSupplier('"Michael Owens" <mowens@greenfieldassociates.example>', book)?.id, "greenfield");
eq("anyone at the company matches by domain", matchSupplier("Grace Walker <grace@northwind.example>", book)?.id, "northwind_naturals");
eq("a subdomain matches its company", matchSupplier("noreply@mail.greenfieldassociates.example", book)?.id, "greenfield");
eq("another gmail user is not Kalani", matchSupplier("someone@gmail.com", book), null);
eq("Kalani's own gmail address is Kalani", matchSupplier("Blake <blake@gmail.com>", book)?.id, "kalani");
eq("a stranger is nobody", matchSupplier("sales@randomcorp.com", book), null);

const reply = "Thanks Hendra, attached is the quote.\nLead time is one week.\n\nMichael\n\nOn Wed, Oct 1, 2026 at 9:14 AM Hendra <hendra@mytenplus.com> wrote:\n> Hi Michael,\n> Could you quote...";
eq("quoted history after 'On … wrote:' is cut", cleanBody(reply), "Thanks Hendra, attached is the quote.\nLead time is one week.\n\nMichael");
eq("Outlook-style history is cut", cleanBody("Confirmed for Nov 13.\n\nFrom: Hendra\nSent: Tuesday, Sept 30\nTo: JT"), "Confirmed for Nov 13.");
eq("long bodies are capped with a marker", cleanBody("x".repeat(50), 20), "x".repeat(20) + " …");

const b64 = (s) => Buffer.from(s).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
const payload = { mimeType: "multipart/mixed", parts: [
  { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64("Plain body") } }, { mimeType: "text/html", body: { data: b64("<p>HTML body</p>") } }] },
  { mimeType: "application/pdf", filename: "Deacomreport-2026-74027-00.pdf", body: { attachmentId: "a1" } },
] };
eq("plain text preferred, attachments listed", readPayload(payload), { text: "Plain body", attachments: ["Deacomreport-2026-74027-00.pdf"] });
eq("HTML-only mail is turned into text", readPayload({ mimeType: "text/html", body: { data: b64("<div>Hi&nbsp;Hendra</div><br>Price is $3.99") } }).text.trim(), "Hi Hendra\n\nPrice is $3.99");

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
