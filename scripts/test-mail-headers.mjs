#!/usr/bin/env node

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { encodeHeader } = require("../netlify/functions/_lib/gmail-mime.js");

function decodeHeader(h) {
  const unfolded = h.replace(/\r\n[ \t]+/g, " ");
  return unfolded
    .replace(/(=\?UTF-8\?B\?[^?]*\?=)\s+(?==\?UTF-8\?B\?)/gi, "$1")
    .replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, b64) => Buffer.from(b64, "base64").toString("utf8"));
}

const CASES = [
  "TenPlus credit application",
  "TenPlus — credit application",
  "TenPlus — credit application + green tea extract order",
  "TenPlus — new customer set-up form + Hibiscus PE 60 quote",
  "Dörfler — Hibiscus PE 60 (2.95414): quote, CoA and a part-MOQ first release for the September run",
  "—".repeat(40),
  "café" + "x".repeat(60) + "—",
  "Ünïcödé ✓ 🍑 emoji survive the split too, even past the chunk boundary",
];

let failed = 0;
for (const subject of CASES) {
  const encoded = encodeHeader(subject);
  const label = subject.length > 46 ? subject.slice(0, 43) + "…" : subject;

  const roundTrip = decodeHeader(encoded);
  const words = encoded.match(/=\?UTF-8\?B\?[^?]*\?=/gi) || [];
  const tooLong = words.filter(w => w.length > 75);
  const ascii = /^[\x20-\x7E]*$/.test(subject);

  const problems = [];
  if (roundTrip !== subject) problems.push(`round-trip differs: ${JSON.stringify(roundTrip)}`);
  if (tooLong.length) problems.push(`${tooLong.length} encoded-word(s) over 75 chars (longest ${Math.max(...tooLong.map(w => w.length))})`);
  if (ascii && encoded !== subject) problems.push("plain ASCII should pass through untouched");
  if (!ascii && !words.length) problems.push("non-ASCII subject was not encoded at all");
  if (encoded.includes("\r\n") && /\r\n(?![ \t])/.test(encoded)) problems.push("fold without leading whitespace");

  if (problems.length) { failed++; console.log(`FAIL  ${label}`); problems.forEach(p => console.log("        " + p)); }
  else console.log(`ok    ${label}  (${words.length || "—"} word${words.length === 1 ? "" : "s"}, longest ${words.length ? Math.max(...words.map(w => w.length)) : 0})`);
}

const broken = s => "=?UTF-8?B?" + Buffer.from(s, "utf8").toString("base64") + "?=";
const canarySubject = CASES[3];
if (broken(canarySubject).length <= 75) { console.log("FAIL  canary: the old one-word encoder no longer exceeds 75 chars — this test proves nothing"); failed++; }
else console.log(`ok    canary: the old encoder produces ${broken(canarySubject).length} chars, so the length check is live`);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
