#!/usr/bin/env node
import {
  sanitizeHtml, htmlToText, textToHtml, fillMerge, renderEmail, raiseVars, retailVars, accountShortName,
  assignSubjects, nextSubjectKey, nextSubjectLetter, scheduleSlots, localDay, retailBlock, dedupeByEmail,
  sendOutcome, wilson, leaderboard, groupMatrix, classifyHeuristic, replySnippet, copyChecks, copyScore,
  readingGrade, playbookChecks, tzOfState, batchZone, SEND_RULES, COPY_PLAYBOOK, ANGLES, DEFAULT_RETAIL_FACTS,
  VENDOR_SERIES, vendorVars, vendorEmail, vendorAudience, vendorTypeOf, seriesTemplates, vendorSeriesState, seriesStopper,
  vendorBlock, threadSubject, vendorSendRows, retailSendRows, OUTREACH_MAILBOX, SERIES, seriesSendAt, firstSendAt, nextSendAt,
  retailStartAt, seriesPlan, investorSeriesState, campaignStatus, MAILBOXES, normMailbox, retailZone, sendOrder, RETAIL_TYPE_LABEL, shopDomain, apolloShopSearchBody, apolloPickPerson, retailNeedsLookup,
  hadTemplate, meetsFit, FIT_FLOORS,
  AUDIENCES, MERGE_FIELDS, creatorAudience, creatorVars, creatorEmail, creatorBlock, creatorSendRows, creatorPlatform, creatorHandle, pitchKind, pitchAudienceOf, PITCH_KINDS,
  pressAudience, pressVars, pressPiece, pressEmail, pressBlock, pressPitchState, pressSendRows, pressThreadState, pressTypeOf,
} from "../src/lib/outreach.js";
import { normConfig } from "../src/lib/raise.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

eq("sanitize keeps basic tags, drops script, style and attributes",
  sanitizeHtml('<p class="x" onclick="y">Hi <b>there</b><script>alert(1)</script><img src=x></p><style>p{}</style>'),
  "<p>Hi <b>there</b></p>");
eq("sanitize: links only http(s), mailto, or the deck link",
  sanitizeHtml('<a href="https://tenplus.com">a</a> <a href="javascript:alert(1)">b</a> <a href="{{deck_link}}">deck</a>'),
  '<a href="https://tenplus.com">a</a> b <a href="{{deck_link}}">deck</a>');
eq("sanitize closes what it opened, and divs become paragraphs", sanitizeHtml("<div><b>open"), "<p><b>open</b></p>");
eq("sanitize escapes a stray <", sanitizeHtml("<p>3 < 4</p>"), "<p>3 &lt; 4</p>");
eq("html → text: paragraphs, breaks, lists, links",
  htmlToText('<p>Hi Jeff,</p><p>Line one<br>line two</p><ul><li>A</li><li>B</li></ul><p><a href="{{deck_link}}">our deck</a> &amp; more</p>'),
  "Hi Jeff,\n\nLine one\nline two\n\n- A\n- B\n\nour deck ({{deck_link}}) & more");
eq("text → html", textToHtml("Hi <you>,\n\nLine\nnext"), "<p>Hi &lt;you&gt;,</p><p>Line<br>next</p>");

eq("merge fills, escapes in html, keeps the deck link", fillMerge("Hi {{first_name}} at {{ firm }} {{deck_link}}", { first_name: "A<b>", firm: "X" }, { html: true }).out, "Hi A&lt;b&gt; at X {{deck_link}}");
eq("merge reports what's missing", fillMerge("{{city}} {{bar}}", { bar: "Root" }).missing, ["city"]);
eq("account short name drops the location", accountShortName("Purple Lotus Kava Bar — Delray Beach"), "Purple Lotus Kava Bar");
eq("retail vars: no contact → '<bar> team'", retailVars({ name: "The Muddy Root — Orlando", contact_name: "", city: "Orlando" }), { first_name: "The Muddy Root team", bar: "The Muddy Root", city: "Orlando" });
eq("raise vars", raiseVars({ name: "Jeff Carter", firm: "Lantern Ventures" }), { first_name: "Jeff", firm: "Lantern Ventures" });

const tpl = { audience: "retail", subjects: [{ key: "A", text: "Samples for {{bar}}?" }, { key: "B", text: "{{bar}} + kava" }], body_html: "<p>Hi {{first_name}},</p><p>Could we drop off a few cans?</p>" };
const r = renderEmail(tpl, "B", retailVars({ name: "Kava Culture", contact_name: "Dana Lee" }));
eq("render: subject line B, merge filled", [r.subject_key, r.subject], ["B", "Kava Culture + kava"]);
eq("render: retail footer carries the company, address and opt-out", [r.text.includes("TenPlus"), r.text.includes("100 Main St"), /no thanks/.test(r.text), r.html.includes("Springfield")], [true, true, true, true]);
eq("render: investor email has no footer", renderEmail({ ...tpl, audience: "raise" }, "A", { bar: "x", first_name: "y" }).text.includes("Springfield"), false);

eq("next subject: least-sent first", nextSubjectKey(tpl, { A: 3, B: 1 }), "B");
let seed = 1; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const split = Object.values(assignSubjects(["a", "b", "c", "d", "e"], tpl, { A: 1 }, rand));
eq("assign: balanced after counts (A had 1)", [split.filter((k) => k === "A").length, split.filter((k) => k === "B").length], [2, 3]);
eq("next letter", nextSubjectLetter([{ key: "A" }, { key: "C" }]), "B");

const rules = { ...SEND_RULES, tz: "America/New_York", startHour: 8, endHour: 12, gapMinutes: 5, dailyCap: 3 };
const slots = scheduleSlots(4, { now: new Date("2026-10-09T15:50:00Z"), taken: [], rules });
eq("slots: 5 minutes apart in the morning window, then Monday 8:00", slots, ["2026-10-09T15:50:00.000Z", "2026-10-09T15:55:00.000Z", "2026-10-12T12:00:00.000Z", "2026-10-12T12:05:00.000Z"]);
const slots2 = scheduleSlots(2, { now: new Date("2026-10-12T12:00:00Z"), taken: ["2026-10-12T12:00:00Z", "2026-10-12T12:05:00Z", "2026-10-12T12:10:00Z"], rules });
eq("slots: a full day (cap 3) moves to the next morning", slots2, ["2026-10-13T12:00:00.000Z", "2026-10-13T12:05:00.000Z"]);
const slots3 = scheduleSlots(1, { now: new Date("2026-10-13T08:00:00Z"), taken: [], rules });
eq("slots: before opening waits for 8:00 local", slots3, ["2026-10-13T12:00:00.000Z"]);
eq("local day in a zone", localDay("2026-10-13T02:00:00Z", "America/New_York"), "2026-10-12");
eq("state → zone", [tzOfState("FL"), tzOfState("CA"), tzOfState("CO"), tzOfState("TX"), tzOfState("")], ["America/New_York", "America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York"]);
eq("a batch sends in its most common zone", batchZone([{ state: "CA" }, { state: "CA" }, { state: "FL" }]), "America/Los_Angeles");

const stRules = { NY: { state: "NY", kratom_status: "regulated", kratom_onprem: "caution", kratom_retail: "ok", kratom_d2c: "ok", local_bans: [], kava_note: "Check kava rules.", verified_at: "2026-10-26", next_review: "2099-01-01" }, FL: { state: "FL", kratom_status: "regulated", kratom_onprem: "caution", kratom_retail: "ok", kratom_d2c: "ok", local_bans: [], kava_note: null, verified_at: "2026-10-26", next_review: "2099-01-01" } };
eq("retail: opted out, no email, NY (state rules), ready", [
  retailBlock({ email: "a@b.co", email_opt_out_at: "2026-10-01" })?.code,
  retailBlock({ email: "" })?.code,
  retailBlock({ email: "a@b.co", state: "NY" }, { rules: stRules })?.code,
  retailBlock({ email: "a@b.co", state: "FL" }, { rules: stRules }),
], ["opted_out", "no_email", "kava_check", null]);
eq("retail: already sent this template", retailBlock({ email: "a@b.co" }, { sent: [{ status: "sent", template_id: "t", sent_at: "2026-01-01", outcome: "negative" }], templateId: "t" })?.code, "had_template");
eq("retail: queued already", retailBlock({ email: "a@b.co" }, { sent: [{ status: "queued" }] })?.code, "queued");
const d = dedupeByEmail([{ id: 1, email: "x@y.co" }, { id: 2, email: "X@y.co " }, { id: 3, email: "z@y.co" }]);
eq("one email per inbox", [d.keep.map((a) => a.id), d.dupes.map((a) => [a.id, a.same_as])], [[1, 3], [[2, 1]]]);

const now = new Date("2026-10-20T12:00:00Z");
eq("outcome: confirmed / to label / waiting / no reply / ignored", [
  sendOutcome({ sent_at: "2026-10-01", outcome: "positive" }, now),
  sendOutcome({ sent_at: "2026-10-01", outcome_suggested: "negative" }, now),
  sendOutcome({ sent_at: "2026-10-15" }, now),
  sendOutcome({ sent_at: "2026-10-05" }, now),
  sendOutcome({ sent_at: "2026-10-15", outcome: "ignored", outcome_suggested: "positive" }, now),
], ["positive", "to_label", "waiting", "no_reply", "waiting"]);
const [lo, hi] = wilson(3, 9);
eq("wilson 3 of 9 ≈ 12–65%", [Math.round(lo * 100), Math.round(hi * 100)], [12, 65]);
eq("wilson of nothing", wilson(0, 0), [0, 1]);

const T = [{ id: "t1", status: "active", subjects: [{ key: "A", text: "One" }, { key: "B", text: "Two" }] }, { id: "t2", status: "active", subjects: [{ key: "A", text: "Three" }] }, { id: "t3", status: "retired", subjects: [{ key: "A", text: "Old" }] }];
const rows = [];
const add = (t, k, n, pos, extra = {}) => { for (let i = 0; i < n; i++) rows.push({ template_id: t, subject_key: k, sent_at: "2026-09-01", outcome: i < pos ? "positive" : null, group: i % 2 ? "CPG funds" : "Angels", ...extra }); };
add("t1", "A", 12, 5); add("t1", "B", 12, 1); add("t2", "A", 4, 2); add("t3", "A", 10, 0);
rows.push({ template_id: "t1", subject_key: "A", sent_at: "2026-09-01", outcome: "bounced" });
const lb = leaderboard(rows, T, { now });
const by = Object.fromEntries(lb.map((x) => [x.key, x]));
eq("leaderboard: bounces aren't sent", by["t1|A"].sent, 12);
eq("leaderboard: verdicts", [by["t1|A"].verdict, by["t1|B"].verdict, by["t2|A"].verdict, by["t3|A"].verdict], ["leading", "trailing", "too_few", "retired"]);
eq("leaderboard: subject text and rate", [by["t1|A"].subject, Math.round(by["t1|A"].rate * 100)], ["One", 42]);
eq("leaderboard by template", leaderboard(rows, T, { by: "template", now }).find((x) => x.key === "t1").sent, 24);
eq("leaderboard: a since filter", leaderboard(rows, T, { since: "2026-10-01", now }).length, 0);
const gm = groupMatrix(rows, { now });
eq("group matrix", [gm.groups, gm.cells["t1|Angels"]], [["Angels", "CPG funds"], { sent: 12, positive: 4 }]);

eq("bounce", classifyHeuristic({ headers: { from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)" } })?.label, "bounced");
eq("auto-reply", classifyHeuristic({ headers: { from: "a@b.co", subject: "Out of office" } })?.label, "auto_reply");
eq("opt-out", classifyHeuristic({ headers: { from: "a@b.co", subject: "Re: x" } }, "No thanks, not for us.\n\nOn Mon Hendra wrote: ...")?.label, "negative");
eq("…but not from the quoted email", classifyHeuristic({ headers: { from: "a@b.co", subject: "Re: x" } }, "Sounds great, send some over!\n\nOn Mon Hendra wrote:\n> Not for you? Reply no thanks"), null);
eq("snippet drops the quote", replySnippet("Love it — send samples.\n\nOn Tue, Oct 6, Hendra wrote:\n> Hi"), "Love it — send samples.");

const cfg = normConfig({ approved_facts: ["Run 1 at Quartz Canning on Nov 20, 2026", "Raising $1M on a SAFE"], blocked_terms: [] });
const good = { subjects: [{ key: "A", text: "Kava soda, first run Nov" }], body_html: textToHtml("Hi {{first_name}},\n\nYour bet on functional drinks at {{firm}} is why I'm writing. HYDRATION is a sparkling kava drink in a can, for evenings without alcohol.\n\nOur first run is at Quartz Canning on Nov 20. We're raising $1M on a SAFE to launch it. The deck is here: {{deck_link}}\n\nWorth a look?\n\nHendra, COO") };
const gc = copyChecks("raise", { ...good, cfg });
eq("investor copy that follows the rules: no holds", gc.filter((c) => c.level === "hold").map((c) => c.title), []);
const bad = copyChecks("raise", { subjects: [{ key: "A", text: "AMAZING opportunity to get a 10x return on our game-changing drink!!" }], body_html: "<p>Hope this finds you well. We need investors. We project $5M. Can we book a 30 minute call? Any thoughts? See https://x.co</p>", cfg });
eq("investor copy: holds for need, projection, link, no deck link", ["need", "Held for review", "No {{deck_link}}"].map((w) => bad.some((c) => c.level === "hold" && c.title.includes(w))), [true, true, true]);
eq("playbook warns: long shouty subject, meeting ask, two questions, mass-mail phrase", ["Subject A:", "shouts", "Asks for a meeting", "2 questions", "Reads as mass mail"].map((w) => bad.some((c) => c.title.includes(w))), [true, true, true, true, true]);
const rapportBody = { subjects: [{ key: "A", text: "The third option" }], body_html: textToHtml("Hi {{first_name}},\n\nNobody asks why you're drinking. We made a third option. It's called TenPlus.\n\nHendra") };
eq("rapport series email: no deck-link hold", copyChecks("raise", { ...rapportBody, cfg, series_step: 2 }).some((c) => c.title.includes("deck_link")), false);
eq("…the same copy as a first touch is held for it", copyChecks("raise", { ...rapportBody, cfg }).some((c) => c.level === "hold" && c.title.includes("deck_link")), true);
eq("score: holds cost more than warnings", copyScore(bad) < copyScore(gc), true);
const retail = copyChecks("retail", { subjects: [{ key: "A", text: "Samples for {{bar}}?" }], body_html: "<p>Hi {{first_name}}, our kava helps you relax and sleep. It's $2.99 a can.</p>", facts: DEFAULT_RETAIL_FACTS });
eq("retail: effect words hold; a price not in the facts warns", [retail.some((c) => c.level === "hold" && /relax/.test(c.title)), retail.some((c) => c.level === "warn" && /2\.99/.test(c.title))], [true, true]);
eq("reading grade: plain is low, dense is high", [readingGrade("We make a kava soda. It comes in a can. Want to try a few cans this week?") < 5, readingGrade("Our proprietary emulsification methodology demonstrates unprecedented bioavailability characteristics, establishing differentiated positioning within functional beverage categories.") > 12], [true, true]);
eq("opener about us is flagged", playbookChecks("retail", { subjects: [], text: "Hi team,\n\nWe make HYDRATION. It is kava in a can and we think it is great for bars like yours. Could we drop off a few cans next week for the staff to try out?" }).some((c) => c.title === "Opens on us"), true);
eq("playbook has a structure and angles for both", [COPY_PLAYBOOK.raise.structure.length >= 5, COPY_PLAYBOOK.retail.structure.length >= 5, ANGLES.raise.length >= 5, ANGLES.retail.length >= 5], [true, true, true, true]);

const cards = [
  { id: "nwn", name: "Northwind Naturals (NWN)", type: "ingredient", contact: { name: "Wendy Tate (account from 2026-05-28; was Grace Walker)", email: "Wendyt@northwind.example" } },
  { id: "vd", name: "Victoria Dale", contact: { name: "Irene M. Steg, MBA", email: "isteg@victoriadale.example" } },
  { id: "sun", name: "Sol Nutraceuticals", inactive: true, sourcing: "inactive", contact: { name: "Ken", email: "kent@solnutra.example" } },
  { id: "gilmore", name: "Gilmore", sourcing: "ruled_out", contact: { email: "r@gilmore.example" } },
  { id: "dorfler", name: "Dörfler", type: "ingredient", contact: { name: "Pam O'Leary", email: "Pam.OLeary@dorfler.example", order_email: "offie 1 609 944-3053" } },
  { id: "bulk", name: "BulkNutrients", contact: { name: "", email: "" } },
  { id: "cs", name: "CanSupply", type: "packaging", contact: { name: "Nate Cole", email: "", order_email: "nate.cole@cansupply.example" } },
];
eq("vendor audience: every active card, by name; retired and ruled out are left out", vendorAudience(cards).map((c) => c.id), ["bulk", "cs", "dorfler", "nwn", "vd"]);
eq("vendor first name: the contact's, without notes or titles", [vendorVars(cards[0]), vendorVars(cards[1]).first_name, vendorVars(cards[5]).first_name], [{ first_name: "Wendy", company: "Northwind Naturals" }, "Irene", "there"]);
eq("vendor email: the contact's, else the order email; never a phone number", [vendorEmail(cards[4]), vendorEmail(cards[6]), vendorEmail(cards[5])], ["Pam.OLeary@dorfler.example", "nate.cole@cansupply.example", ""]);
eq("vendor type label", [vendorTypeOf(cards[6]), vendorTypeOf(cards[1])], ["Packaging", "Other vendors"]);
const vt = (n, extra = {}) => ({ id: `v${n}`, audience: "vendor", status: "draft", series_step: n, subjects: [{ key: "A", text: `Subject ${n}` }], body_html: `<p>Hi {{first_name}},</p><p>Email ${n}. Pre-orders are open.</p>`, updated_at: "2026-11-10", ...extra });
const five = [1, 2, 3, 4, 5].map((n) => vt(n));
eq("series templates: one per step, in order", seriesTemplates(five).steps.map((t) => t.id), ["v1", "v2", "v3", "v4", "v5"]);
eq("series templates: a missing or retired step is named", seriesTemplates([...five.slice(0, 3), vt(4, { status: "retired" })]).missing, [4, 5]);
eq("series templates: the newest of two for a step; another audience's never", seriesTemplates([...five, vt(2, { id: "v2b", updated_at: "2026-11-11" }), { ...vt(3), id: "r3", audience: "raise", updated_at: "2027" }]).steps.map((t) => t.id), ["v1", "v2b", "v3", "v4", "v5"]);
const row = (step, status, extra = {}) => ({ vendor_id: "nwn", series_step: step, status, scheduled_at: `2026-11-1${step}T13:00:00Z`, ...extra });
eq("series state: none / running / done", [vendorSeriesState([]).state, vendorSeriesState([row(1, "sent"), row(2, "queued")]).state, vendorSeriesState([1, 2, 3, 4, 5].map((n) => row(n, "sent"))).state], ["none", "running", "done"]);
eq("…running names the next email", vendorSeriesState([row(1, "sent"), row(3, "queued"), row(2, "queued")]).next.series_step, 2);
eq("stopper: a reply, a no thanks, a bounce stop it; an auto-reply or ✕ doesn't", [
  seriesStopper({ reply_at: "x" }), seriesStopper({ outcome_suggested: "positive" }), seriesStopper({ outcome_suggested: "negative" }), seriesStopper({ outcome: "bounced" }),
  seriesStopper({ reply_at: "x", outcome_suggested: "auto_reply" }), seriesStopper({ reply_at: "x", outcome_suggested: "positive", outcome: "ignored" }), seriesStopper({}),
], ["replied", "replied", "no_thanks", "bounced", null, null, null]);
eq("vendor block: retired, no email, in the series, replied, had it", [
  vendorBlock(cards[2])?.code, vendorBlock(cards[5])?.code, vendorBlock(cards[0], { sent: [row(1, "sent"), row(2, "queued")] })?.code,
  vendorBlock(cards[0], { sent: [row(1, "sent", { reply_at: "x", outcome_suggested: "positive" }), row(2, "cancelled")] })?.code,
  vendorBlock(cards[0], { sent: [1, 2, 3, 4, 5].map((n) => row(n, "sent")) })?.code, vendorBlock(cards[0]),
], ["retired", "no_email", "running", "replied", "had_series", null]);
eq("…an auto-reply doesn't block it", vendorBlock(cards[0], { sent: [row(1, "sent", { reply_at: "x", outcome_suggested: "auto_reply" }), row(2, "queued")] })?.code, "running");
const vanHour = (iso) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Vancouver", hour: "numeric", hourCycle: "h23", weekday: "short" }).replace(",", "");
eq("every outreach email goes from Dylan's Gmail", OUTREACH_MAILBOX, "dylan");
eq("series: email 1 the next morning at 6am Vancouver time (a Tuesday afternoon Start → Wednesday 6am)", vanHour(firstSendAt(new Date("2026-11-10T22:00:00Z"))), "Wed 06");
eq("…a Friday Start → Monday 6am, never a weekend", vanHour(firstSendAt(new Date("2026-11-13T20:00:00Z"))), "Mon 06");
eq("…each next email 4 days later at 6am (Wed → Sun → Monday)", vanHour(nextSendAt(firstSendAt(new Date("2026-11-10T22:00:00Z")))), "Mon 06");
const pl = seriesPlan(new Date("2026-11-10T22:00:00Z"));
eq("…the plan: five emails, all weekdays at 6am, each at least 4 days after the last", [pl.length, pl.every((d) => /^(Mon|Tue|Wed|Thu|Fri) 06$/.test(vanHour(d))), pl.slice(1).every((d, i) => Date.parse(d) - Date.parse(pl[i]) >= 4 * 86400000 - 3600000)], [5, true, true]);
eq("…a start just after midnight is still 'the next morning', not the same one", vanHour(firstSendAt(new Date("2026-11-11T08:30:00Z"))), "Thu 06");
eq("retail Send: 2 days later at 6am (Tuesday → Thursday)", vanHour(retailStartAt(new Date("2026-11-10T22:00:00Z"))), "Thu 06");
eq("seriesSendAt: days from the local date", vanHour(seriesSendAt(new Date("2026-11-10T22:00:00Z"), 0)), "Tue 06");
eq("series settings", [SERIES.steps, SERIES.firstDays, SERIES.gapDays, SERIES.hour, SERIES.tz], [5, 1, 4, 6, "America/Vancouver"]);
eq("vendor series state: a series cut short with nothing waiting reads stopped, not done", vendorSeriesState([row(1, "sent"), row(2, "sent")]).state, "stopped");
const it = (status, extra = {}) => ({ prospect_id: "p1", kind: "rapport", status, ...extra });
eq("investor series: none with nothing sent or drafted; running with one waiting; done at 5 sent", [
  investorSeriesState([it("discarded")]).state,
  investorSeriesState([it("sent", { send_at: "2026-11-11T13:00:00Z" }), it("drafted", { send_at: "2026-11-15T13:00:00Z" })]).state,
  investorSeriesState([1, 2, 3, 4, 5].map(() => it("sent", { send_at: "x" }))).state,
], ["none", "running", "done"]);
eq("…a reply stops it; a note says why otherwise", [investorSeriesState([it("sent", { send_at: "x" }), { prospect_id: "p1", kind: "reply_in", status: "received" }]).why, investorSeriesState([it("sent", { send_at: "x", auto_note: "Dylan deleted the draft" })]).why], ["Replied — you have the thread", "Dylan deleted the draft"]);
const camps = campaignStatus({
  vendorSends: [{ ...row(1, "sent"), vendor_id: "a" }, { ...row(2, "queued"), vendor_id: "a", scheduled_at: "2026-11-16T14:00:00Z" }, { ...row(1, "queued"), vendor_id: "b", scheduled_at: "2026-11-16T14:00:00Z" }, { ...row(1, "sent", { reply_at: "x" }), vendor_id: "c" }, { account_id: "r1", status: "sent" }],
  investorTouches: [it("discarded")],
});
eq("dashboard campaigns: vendors running 2, stopped 1 (replied), next send and how many; investors with nothing sent or drafted left out", camps.map((c) => [c.key, c.running, c.stopped, c.sentEmails, c.next, c.nextCount, c.stops]), [["vendor", 2, 1, 2, "2026-11-16T14:00:00Z", 2, { Replied: 1 }]]);
const NOW = new Date("2026-11-12T18:00:00Z");
const hp = (id, rows) => rows.map((r) => ({ prospect_id: id, kind: "rapport", ...r }));
const handTouches = [
  ...hp("a", [{ status: "sent", series_step: 1, sent_at: "2026-11-03T00:42:00Z" }, { status: "drafted", series_step: 2, created_at: "2026-11-07T22:31:00Z" }]),
  ...hp("b", [{ status: "sent", series_step: 1, sent_at: "2026-11-03T00:42:00Z" }, { status: "drafted", series_step: 2, created_at: "2026-11-07T22:31:00Z" }]),
  ...hp("c", [{ status: "sent", series_step: 1, sent_at: "2026-11-03T00:42:00Z" }]),
  ...hp("d", [{ status: "discarded", series_step: 1 }]),
  ...hp("e", [{ status: "sent", series_step: 1, sent_at: "2026-10-01T00:00:00Z" }]),
  ...hp("f", [{ status: "sent", series_step: 1, sent_at: "2026-11-03T00:00:00Z" }]), { prospect_id: "f", kind: "reply_in", status: "received" },
];
eq("hand-sent series: drafted next → running with a hand draft; email 1 only, recent → running; 21 days quiet → stopped; reply → stopped; discarded only → none",
  ["a", "c", "e", "f", "d"].map((id) => { const st = investorSeriesState(handTouches.filter((t) => t.prospect_id === id), NOW); return [st.state, !!st.hand]; }),
  [["running", true], ["running", false], ["stopped", false], ["stopped", false], ["none", false]]);
const hc = campaignStatus({ investorTouches: handTouches, now: NOW });
eq("…the Dashboard counts it: 3 running, 2 stopped, 5 sent, 2 drafts of email 2 waiting to be sent, nothing scheduled",
  hc.map((c) => [c.key, c.running, c.stopped, c.sentEmails, c.handDrafts, c.handSteps, c.next, c.stops]),
  [["raise", 3, 2, 5, 2, [2], null, { "No email in 21 days": 1, "Replied — you have the thread": 1 }]]);
eq("…nothing running → no campaigns", campaignStatus({}), []);
eq("mailbox: Dylan's unless Hendra's is picked", [normMailbox("hendra"), normMailbox("dylan"), normMailbox(undefined), normMailbox("bob"), MAILBOXES.hendra], ["hendra", "dylan", "dylan", "dylan", "Hendra's Gmail"]);
eq("zones: Tampa Bay & Samesota 1, Orlando·Daytona·Melbourne 2, South Florida 3, the rest of Florida 4, then NY, CO, CA, others", [
  ["Tampa", "FL"], ["Samesota", "FL"], ["St. Petersburg", "FL"], ["Orlando", "FL"], ["Daytona Beach", "FL"], ["Melbourne", "FL"], ["Miami", "FL"], ["Fort Lauderdale", "FL"], ["Jacksonville", "FL"], ["Gainesville", "FL"], ["Brooklyn", "NY"], ["Denver", "CO"], ["Los Angeles", "CA"], ["Austin", "TX"],
].map(([city, state]) => retailZone({ city, state }).rank), [1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 6, 7, 9]);
eq("send order: zone first, then name", sendOrder([{ name: "B", city: "Denver", state: "CO" }, { name: "Z", city: "Tampa", state: "FL" }, { name: "A", city: "Tampa", state: "FL" }, { name: "M", city: "Orlando", state: "FL" }]).map((a) => a.name), ["A", "Z", "M", "B"]);
eq("shop types have labels", ["smoke_shop", "vape_shop", "kava_shop", "kratom_shop", "na_bottle_shop"].every((k) => RETAIL_TYPE_LABEL[k]), true);
eq("a [PLACEHOLDER] holds the copy until it's filled", [copyChecks("retail", { subjects: [{ key: "A", text: "Hi" }], body_html: "<p>Join: [NEWSLETTER LINK]</p>" }).some((c) => c.level === "hold" && /NEWSLETTER LINK/.test(c.title)), copyChecks("retail", { subjects: [{ key: "A", text: "Hi" }], body_html: "<p>Join: https://x.co</p>" }).some((c) => /Fill in/.test(c.title))], [true, false]);
eq("shop domain: its own site only — never Instagram, Facebook, a link page or a directory", [
  shopDomain({ website: "https://www.kavabar.example/contact" }), shopDomain({ website: "retailer.example" }), shopDomain({ website: "https://instagram.com/kavaculture" }),
  shopDomain({ website: "https://www.facebook.com/x" }), shopDomain({ website: "linktr.ee/x" }), shopDomain({ website: "https://kavawiki.com/bar" }), shopDomain({ website: "" }),
], ["kavabar.example", "retailer.example", null, null, null, null, null]);
eq("apollo search: by the shop's domain, owners and managers", [apolloShopSearchBody("x.com").q_organization_domains_list, apolloShopSearchBody("x.com").person_seniorities.slice(0, 2)], [["x.com"], ["owner", "founder"]]);
eq("apollo pick: the most senior person it found; none → null", [apolloPickPerson({ people: [{ id: "m", seniority: "manager" }, { id: "o", seniority: "owner", first_name: "Dana" }] }), apolloPickPerson({ people: [] })], [{ id: "o", first_name: "Dana", title: null }, null]);
const site = { website: "https://shop.com", stage: "lead" };
eq("lookup: only a shop with its own site and no email, not opted out or passed, not asked in 30 days", [
  retailNeedsLookup(site), retailNeedsLookup({ ...site, email: "a@shop.com" }), retailNeedsLookup({ ...site, website: "instagram.com/x" }),
  retailNeedsLookup({ ...site, email_opt_out_at: "x" }), retailNeedsLookup({ ...site, stage: "passed" }),
  retailNeedsLookup({ ...site, email_lookup: { at: new Date(Date.now() - 5 * 86400000).toISOString() } }), retailNeedsLookup({ ...site, email_lookup: { at: new Date(Date.now() - 40 * 86400000).toISOString() } }),
], [true, false, false, false, false, false, true]);
eq("thread subject: Re: email 1's, never twice", [threadSubject("The third option"), threadSubject("Re: The third option"), threadSubject("")], ["Re: The third option", "Re: The third option", ""]);
const ve = renderEmail(vt(1), "A", vendorVars(cards[0]), "vendor");
eq("vendor email: merge filled and the company address + opt-out added", [ve.missing, /Hi Wendy/.test(ve.text), /Springfield/.test(ve.text), /no thanks/.test(ve.text)], [[], true, true, true]);
const vc = copyChecks("vendor", { subjects: [{ key: "A", text: "The third option" }], body_html: "<p>Hi {{first_name}},</p><p>It actually gives you a buzz. It helps you relax.</p>", series_step: 1 });
eq("vendor copy: no pre-order invite warns; an effect word warns, never holds", [vc.some((c) => c.level === "warn" && /pre-order/.test(c.title)), vc.some((c) => c.level === "warn" && /relax/.test(c.title)), vc.some((c) => c.level === "hold")], [true, true, false]);
eq("…a health claim holds; the pre-order line passes", [copyChecks("vendor", { subjects: [{ key: "A", text: "x" }], body_html: "<p>Kava treats anxiety. Pre-order now.</p>", series_step: 2 }).some((c) => c.level === "hold"), copyChecks("vendor", { subjects: [{ key: "A", text: "x" }], body_html: "<p>P.S. Pre-orders are open.</p>", series_step: 2 }).some((c) => c.level === "ok" && /pre-order/.test(c.title))], [true, true]);
const vs = [{ id: "s1", vendor_id: "nwn", status: "sent", sent_at: "2026-11-11T13:00:00Z", template_id: "v1", subject_key: "A", group_label: "Ingredients", to_email: "w@x.com" }, { id: "s2", account_id: "a1", status: "sent", sent_at: "2026-11-11T13:00:00Z", template_id: "r1", to_email: "bar@x.com" }];
eq("results: vendor rows and retail rows never mix", [vendorSendRows(vs, cards).map((r) => [r.id, r.recipient, r.group]), retailSendRows(vs, []).map((r) => r.id)], [[["s1", "Northwind Naturals (NWN)", "Ingredients"]], ["s2"]]);

const r1 = { id: "t-r1", series_step: 1 }, r1copy = { id: "t-r1b", series_step: 1 }, cold = { id: "t-cold", series_step: null };
const ht = [
  { prospect_id: "a", template_id: "t-r1", kind: "rapport", series_step: 1, status: "sent" },
  { prospect_id: "b", template_id: "t-r1", kind: "rapport", series_step: 1, status: "drafted" },
  { prospect_id: "c", template_id: "t-r1", kind: "rapport", series_step: 1, status: "discarded" },
  { prospect_id: "d", template_id: "t-r1b", kind: "rapport", series_step: 1, status: "replied" },
  { prospect_id: "e", template_id: "t-r2", kind: "rapport", series_step: 2, status: "sent" },
  { prospect_id: "f", template_id: "t-cold", kind: "first_touch", status: "sent" },
];
eq("had template: sent, replied or waiting in Drafts; a deleted draft doesn't count; a copy of Rapport 1 counts by its step",
  [[...hadTemplate(ht, r1)].sort(), [...hadTemplate(ht, r1copy)].sort(), [...hadTemplate(ht, cold)], [...hadTemplate(ht, null)]],
  [["a", "b", "d"], ["a", "b", "d"], ["f"], []]);
eq("fit floor: Any keeps everyone; a floor drops the unscored and those under it",
  [meetsFit({ fit_score: null }, null), meetsFit({ fit_score: null }, 70), meetsFit({ fit_score: 69 }, 70), meetsFit({ fit_score: 70 }, 70), FIT_FLOORS],
  [true, false, false, true, [null, 60, 70, 80, 90]]);

const prList = [
  { id: 1, contact: "Kirk Mason", outlet: "InsideHook", email: "Kirk@news.example", status: "To pitch", priority: 1, type: "national", notes: "P1 — Seen: Dry January NA spirits guide (2026-01) https://x" },
  { id: 2, contact: "News desk", outlet: "WFTS ABC Action News (newsroom)", email: "tips@tv.example", status: "To pitch", priority: 1, type: "local TV" },
  { id: 3, contact: "Helen Ford", outlet: "Tampa Bay Times", email: "", status: "To pitch", priority: 2, type: "local print" },
  { id: 4, contact: "Pat Gone", outlet: "Old Outlet", email: "pat@x.com", status: "Declined", priority: 1 },
  { id: 5, contact: "Ran It", outlet: "Paper", email: "r@x.com", status: "Coverage ran", priority: 1 },
];
eq("press: an audience, with its merge fields", [AUDIENCES.press.label, MERGE_FIELDS.press.map((f) => f.key)], ["Press", ["first_name", "outlet", "their_piece"]]);
eq("press: the audience leaves out declined and covered, priority first", pressAudience(prList).map((e) => e.id), [1, 2, 3]);
eq("press: vars — first name, outlet, their piece from the notes; a desk is “there”",
  [pressVars(prList[0]), pressVars(prList[1]).first_name, pressPiece({ evidenceTitle: "Best NA drinks" }), pressPiece({})],
  [{ first_name: "Kirk", outlet: "InsideHook", their_piece: "Dry January NA spirits guide" }, "there", "Best NA drinks", "their recent piece"]);
eq("press: email lowercased; none when invalid", [pressEmail(prList[0]), pressEmail(prList[2])], ["kirk@news.example", ""]);
const pp = [{ pr_id: "1", template_id: "T1", status: "sent", drafted_at: "2026-12-01", sent_at: "2026-12-02T10:00:00Z" }];
eq("press: blocks — no email, declined, has this pitch, a draft waiting (soft)", [
  pressBlock(prList[2])?.code, pressBlock(prList[3])?.code, pressBlock(prList[0], { pitches: pp, templateId: "T1" })?.code,
  pressBlock(prList[0], { pitches: pp, templateId: "T2" }), pressBlock(prList[0], { pitches: [{ ...pp[0], status: "drafted", template_id: "T2" }], templateId: "T1" })?.soft,
  pressBlock(prList[0], { pitches: [{ ...pp[0], status: "discarded" }], templateId: "T1" }),
], ["no_email", "done", "had", null, true, null]);
eq("press: a person's state is their newest live pitch", [pressPitchState([]).state, pressPitchState([{ status: "discarded", drafted_at: "2026-12-03" }, ...pp]).state], ["none", "sent"]);
eq("press: Results rows are sent or replied pitches", pressSendRows([...pp, { pr_id: "2", status: "drafted" }], prList).map((r) => [r.table, r.recipient, r.group]), [["press_pitches", "Kirk Mason", "National writers"]]);
eq("press: a thread — still a draft, sent, or gone", [
  pressThreadState([{ labelIds: ["DRAFT"], internalDate: 1 }]).state,
  pressThreadState([{ id: "m1", labelIds: ["SENT"], internalDate: Date.parse("2026-12-02T10:00:00Z") }]),
  pressThreadState([]).state, pressThreadState(null).state,
], ["drafted", { state: "sent", sent_at: "2026-12-02T10:00:00.000Z", message_id: "m1" }, "discarded", "discarded"]);
eq("press: type labels", [pressTypeOf({ type: "local TV" }), pressTypeOf({ type: "podcast" }), pressTypeOf({})], ["Local TV", "Podcasts", "Other press"]);
const pc = (body) => copyChecks("press", { subjects: [{ key: "A", text: "For your list" }], body_html: body });
eq("press: checks — a health claim or “dose” holds, a bracketed line warns, [CAPS] still holds",
  [pc("<p>It reduces anxiety. Can I send cans?</p>").filter((c) => c.level === "hold").length > 0,
   pc("<p>One dose a can. Can I send cans?</p>").some((c) => c.level === "hold" && /dose/.test(c.title)),
   pc("<p>[One line about their piece] Can I send cans?</p>").some((c) => c.level === "warn" && /Rewrite/.test(c.title)),
   pc("<p>[NEWSLETTER LINK] Can I send cans?</p>").some((c) => c.level === "hold")],
  [true, true, true, true]);
eq("press: rendered pitches carry no retail footer (a person sends them)", /no thanks/i.test(renderEmail({ subjects: [{ key: "A", text: "Hi" }], body_html: "<p>Hi {{first_name}}</p>" }, "A", pressVars(prList[0]), "press").text), false);

const roster = [
  { id: 11, name: "Sam Rivera", handle: "samsips", platform: "IG", tier: 2, status: "Active", email: "Sam@Example.com" },
  { id: 12, name: "@kavaqueen", handle: "@kavaqueen", platform: "TikTok", tier: 1, status: "Dormant", email: "" },
  { id: 13, name: "Old Friend", handle: "oldfriend", platform: "IG", tier: 1, status: "Dropped", email: "of@example.com" },
];
eq("creators: an audience, with its merge fields", [AUDIENCES.creator.label, MERGE_FIELDS.creator.map((f) => f.key)], ["Creator", ["first_name", "handle", "platform"]]);
eq("creators: the audience leaves out Dropped, tier first", creatorAudience(roster).map((e) => e.id), [12, 11]);
eq("creators: vars — first name (a handle-only name is “there”), @handle, platform",
  [creatorVars(roster[0]), creatorVars(roster[1]).first_name, creatorHandle({ handle: "@@x" }), creatorPlatform({ platform: "Both" })],
  [{ first_name: "Sam", handle: "@samsips", platform: "Instagram" }, "there", "@x", "Instagram + TikTok"]);
const cp = [{ audience: "creator", pr_id: "11", status: "sent", template_id: "C1", subject_key: "A", sent_at: "2026-12-02T10:00:00Z", drafted_at: "2026-12-01", contact: "Sam Rivera", outlet: "@samsips" }];
eq("creators: blocks — no email, Dropped, has this email, a draft waiting (soft)", [
  creatorBlock(roster[1])?.code, creatorBlock(roster[2])?.code, creatorBlock(roster[0], { pitches: cp, templateId: "C1" })?.code,
  creatorBlock(roster[0], { pitches: cp, templateId: "C2" }), creatorBlock(roster[0], { pitches: [{ ...cp[0], status: "drafted", template_id: "C2" }], templateId: "C1" })?.soft,
], ["no_email", "done", "had", null, true]);
eq("creators: Results rows", creatorSendRows(cp, roster).map((r) => [r.recipient, r.org, r.group]), [["Sam Rivera", "@samsips", "Instagram"]]);
eq("creators: one pitch path — kinds pick the roster list and the right rules", [pitchKind("creator").listKey, pitchKind("press").listKey, pitchKind("nope").listKey, pitchAudienceOf({}), pitchAudienceOf({ audience: "creator" }), Object.keys(PITCH_KINDS)], ["creators", "prLog", "prLog", "press", "creator", ["press", "creator"]]);
eq("creators: email lowercased", creatorEmail(roster[0]), "sam@example.com");
const ccc = (body) => copyChecks("creator", { subjects: [{ key: "A", text: "Cans for you?" }], body_html: body }).map((c) => c.level + ":" + c.title);
eq("creators: checks — an effect word or “dose” holds, a bracketed line warns", [
  ccc("<p>It helps you relax.</p>").some((x) => x.startsWith("hold:Claim to cut")),
  ccc("<p>Two cans per dose.</p>").some((x) => x.startsWith("hold:Claim to cut")),
  ccc("<p>[One line about their content] Hi.</p>").some((x) => x.startsWith("warn:Rewrite [One line")),
], [true, true, true]);
eq("creators: the invite — a post ask warns, a condition warns, just the offer is ok", [
  ccc("<p>If you love it, a post or story would mean a lot (tag it #gifted).</p>").includes("warn:Asks for a post in the first invite"),
  ccc("<p>You must post a reel in exchange for the cans.</p>").includes("warn:Sounds like the cans come with a condition"),
  ccc("<p>I'd love to send you a 4-pack to try, on us.</p>").filter((x) => /post|cans/.test(x)),
], [true, true, ["ok:Just offers the cans — the post ask comes later"]]);
eq("creators: a Shortlist creator Dylan hasn't picked isn't drafted; picked is", [
  creatorBlock({ id: 1, name: "A", email: "a@x.co", status: "Shortlist", stage: "shortlist", picked: false })?.code,
  creatorBlock({ id: 1, name: "A", email: "a@x.co", status: "Shortlist", stage: "shortlist", picked: true }),
], ["not_picked", null]);
const seeded = "<p>Hi {{first_name}},</p><p>[One line about their content]</p><p>I'm Dylan, co-founder of TenPlus. We make a kava social tonic in a can, in two flavours: Pear Green Tea and Lime Hibiscus. The first sip has a little tingle. That's the kava.</p><p>I'd love to send you a few cans. They're on us, and there's nothing you have to do in return.</p><p>Would you like to try it? Reply with where to send them and they'll be on the way.</p><p>Dylan</p>";
eq("creators: the seeded template has no hold (migration 20261118200000)", ccc(seeded).filter((x) => x.startsWith("hold")), []);
const seeded2 = "<p>Hi {{first_name}},</p><p>[One line about their content]</p><p>I'm Dylan, co-founder of TenPlus. We make a kava social tonic in a can, in two flavours: Pear Green Tea and Lime Hibiscus. The first sip has a little tingle. That's the kava.</p><p>I'd love to send you a 4-pack to try, on us. If you love it, a post or story would mean a lot (tag it #gifted), and no pressure if not.</p><p>Would you like to try it? Reply with where to send them and I'll get them on the way.</p><p>Dylan</p>";
eq("creators: the template's post ask is warned (migration 20261126190000 takes it out)", ccc(seeded2).includes("warn:Asks for a post in the first invite"), true);
eq("creators: the invite as it is now (migration 20261126190000) has no hold and no warning on the ask", ccc(seeded2.replace(" If you love it, a post or story would mean a lot (tag it #gifted), and no pressure if not.", "")).filter((x) => x.startsWith("hold") || /post|condition/i.test(x) && x.startsWith("warn")), []);
eq("creators: no retail footer (a person sends them)", /no thanks/i.test(renderEmail({ subjects: [{ key: "A", text: "Hi" }], body_html: seeded }, "A", creatorVars(roster[0]), "creator").text), false);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\noutreach: all passed");
