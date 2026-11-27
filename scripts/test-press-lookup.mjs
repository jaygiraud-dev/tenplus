import assert from "node:assert/strict";
import { pressName, pressDomain, pressOrg, pressNeedsLookup, pressMatchBody, applyPressLookup, lookupNote, PRESS_LOOKUP_DAYS } from "../src/lib/pressLookup.js";

let n = 0;
const ok = (label, fn) => { fn(); n++; console.log(`ok  ${label}`); };

ok("a person's name off the contact cell", () => {
  assert.equal(pressName("Kirk Mason"), "Kirk Mason");
  assert.equal(pressName("Shoshana Price, RD"), "Shoshana Price");
  assert.equal(pressName("Ray Lane (host)"), "Ray Lane");
  assert.equal(pressName("Kara Gilman (host; Hint founder)"), "Kara Gilman");
  assert.equal(pressName("Jessica Jensen (Editor); Chloe Allen (Associate Editor)"), "Jessica Jensen");
  assert.equal(pressName("Elizabeth Cross (Senior Editor - North America)"), "Elizabeth Cross");
});
ok("a desk, a team or a first name alone is not looked up", () => {
  for (const c of ["Booking desk (sponsor inquiries)", "News desk", "Desk", "NOSH team (excluding Shauna Gray)", "NOSH producers", "Ali (host)", "Deb (Mocktail Mama)", ""]) assert.equal(pressName(c), "", c);
});
ok("the outlet's domain comes from the piece they wrote", () => {
  assert.equal(pressDomain({ evidence: "https://www.news.example/wellness/dry-january-2026" }), "news.example");
  assert.equal(pressDomain({ evidence: "https://podcasts.apple.com/us/podcast/x" }), null);
  assert.equal(pressDomain({ evidence: "https://www.youtube.com/watch?v=1" }), null);
  assert.equal(pressDomain({ evidence: "" }), null);
});
ok("the outlet's company name", () => {
  assert.equal(pressOrg("VinePair / Forbes"), "VinePair");
  assert.equal(pressOrg("WFLA News Channel 8 - Daytime"), "WFLA News Channel 8");
  assert.equal(pressOrg("Sip Radio (BevNET)"), "Sip Radio");
  assert.equal(pressOrg("Tasting Table"), "Tasting Table");
});
const now = new Date("2026-11-18T12:00:00Z");
const kirk = { contact: "Kirk Mason", outlet: "InsideHook", evidence: "https://www.news.example/a", email: "", status: "To pitch" };
ok("who Find email asks for", () => {
  assert.equal(pressNeedsLookup(kirk, now), true);
  assert.equal(pressNeedsLookup({ ...kirk, email: "kirk@news.example" }, now), false, "has an email");
  assert.equal(pressNeedsLookup({ ...kirk, status: "Declined" }, now), false, "declined");
  assert.equal(pressNeedsLookup({ ...kirk, contact: "News desk" }, now), false, "a desk");
  assert.equal(pressNeedsLookup({ ...kirk, emailLookup: { at: "2026-11-01T00:00:00Z" } }, now), false, "asked lately");
  assert.equal(pressNeedsLookup({ ...kirk, emailLookup: { at: "2026-10-01T00:00:00Z" } }, now), true, `asked over ${PRESS_LOOKUP_DAYS} days ago`);
});
ok("Apollo's match body: name, company and domain; never an email", () => {
  const { body } = pressMatchBody(kirk);
  assert.equal(body.first_name, "Kirk");
  assert.equal(body.last_name, "Mason");
  assert.equal(body.organization_name, "InsideHook");
  assert.equal(body.domain, "news.example");
  assert.equal(body.reveal_personal_emails, false);
  assert.ok(!("email" in body));
  assert.ok(pressMatchBody({ ...kirk, contact: "Desk" }).error);
});
ok("only a verified email lands, never over one already there", () => {
  const a = applyPressLookup(kirk, { email: "Kirk@news.example", status: "verified" }, now);
  assert.equal(a.email, "kirk@news.example");
  assert.equal(a.emailLookup.status, "verified");
  const b = applyPressLookup(kirk, { email: null, status: "guessed" }, now);
  assert.equal(b.email, "");
  assert.equal(b.emailLookup.at, now.toISOString());
  assert.equal(lookupNote(b), "Apollo 11/18: only a guess");
  const c = applyPressLookup({ ...kirk, email: "k@x.com" }, { email: "other@x.com", status: "verified" }, now);
  assert.equal(c.email, "k@x.com");
  assert.equal(applyPressLookup(kirk, {}, now).emailLookup.status, "not_found");
});
console.log(`\n${n} ok`);
