#!/usr/bin/env node
import * as C from "../src/lib/contacts.js";
let fails = 0;
const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fails++; console.log(`${ok ? "✓" : "✗"} ${n}${ok ? "" : `\n   got ${JSON.stringify(g)}\n   want ${JSON.stringify(w)}`}`); };
const NOW = Date.parse("2026-10-14T12:00:00Z"), D = 86400000;

let book = C.remember({}, [{ email: "Sully@quartzcanning.example", name: "Sully" }, { email: "noreply@x.com" }, { email: "not an email" }], NOW);
eq("remember: lower-cased, no no-reply, no junk", Object.keys(book), ["sully@quartzcanning.example"]);
book = C.remember(book, [{ email: "sully@quartzcanning.example" }, { email: "blake@kalani.example", name: "Blake Lee" }], NOW);
eq("remember: counts each time, keeps the name", [book["sully@quartzcanning.example"].n, book["sully@quartzcanning.example"].name], [2, "Sully"]);

const list = C.buildBook({
  book: { ...book, "old@a.com": { name: "Old", n: 1, at: NOW - 300 * D } },
  threads: [{ counterpart_email: "wendyt@northwind.example", counterpart_name: "Wendy Tate", last_message_at: new Date(NOW).toISOString() }, { counterpart_email: "hendra@mytenplus.com" }],
  vendors: [{ email: "custserv@northwind.example", name: "Northwind Naturals (NWN)" }],
  mine: ["Hendra@mytenplus.com"], now: NOW,
});
eq("book: often + lately first, never me", list.map((c) => c.email), ["sully@quartzcanning.example", "blake@kalani.example", "old@a.com", "wendyt@northwind.example", "custserv@northwind.example"]);
eq("suggest: by address start", C.suggest(list, "sul").map((c) => c.email), ["sully@quartzcanning.example"]);
eq("suggest: by any word of the name", C.suggest(list, "tat").map((c) => c.email), ["wendyt@northwind.example"]);
eq("suggest: by domain", C.suggest(list, "northw").map((c) => c.email), ["wendyt@northwind.example", "custserv@northwind.example"]);
eq("suggest: leaves out who's already there", C.suggest(list, "northw", { exclude: ["Wendyt@northwind.example"] }).map((c) => c.email), ["custserv@northwind.example"]);
eq("suggest: nothing typed, nothing shown", C.suggest(list, " ").length, 0);
eq("lastPart: what's being typed now", C.lastPart("dylan@x.com, sco"), "sco");
eq("pick: replaces the half-typed part", C.pick("dylan@x.com, sco", { email: "sully@quartzcanning.example", name: "Sully" }), "dylan@x.com, Sully <sully@quartzcanning.example>, ");
eq("pick: a name with a comma goes in bare", C.pick("sm", { email: "a@b.com", name: "Smith, Dylan" }), "a@b.com, ");
eq("sentSince: never looked → the last 180 days", C.sentSince(null, NOW), Math.floor((NOW - 180 * D) / 1000));
eq("sentSince: looked 3 days ago → not yet", C.sentSince(NOW - 3 * D, NOW), null);
eq("sentSince: looked 9 days ago → since then", C.sentSince(String(NOW - 9 * D), NOW), Math.floor((NOW - 9 * D) / 1000));
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
