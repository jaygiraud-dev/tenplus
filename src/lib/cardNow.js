import { openGaps, gapText } from "./brollGaps.js";
import { stageOf, passedSlots, isTextPost, isCarousel, isOneLiner, oneLinerLocked, oneLinerSound } from "./contentCards.js";
import { readyToDraw } from "./carouselLook.js";
import { scriptBeats, mainRef, scheduleRows, whenLabel, dayLabel, qaOf, briefStep, beforeYouFilm, canFilm, PLATFORM_NAME, refKind, slideSets, isV2, otherLines, pickedSound, soundPicks } from "./contentView.js";
import { reviewState, nextStep, canSend } from "./scriptReview.js";
import { holderOf, handoffsOf, nameOf, TABS, OLD_REEL_TABS, CAROUSEL_TABS, LINKEDIN_TABS, ONE_LINER_TABS } from "./contentHandoff.js";
import { formatOf, formatWords, formatReviewState, fromCarousel } from "./linkedinPost.js";
import { jobsOf, isOpen } from "./contentEngine.js";
import { approvalOf, inTheWorks } from "./contentIdeas.js";

export { TABS, CAROUSEL_TABS, LINKEDIN_TABS, ONE_LINER_TABS };
const olHasCut = (card) => (Array.isArray(card?.versions) && card.versions.length > 0) || !!(card?.plan?.build && card.plan.build.at);
export const tabsOf = (card) => (isTextPost(card) ? LINKEDIN_TABS : isCarousel(card) ? CAROUSEL_TABS
  : isOneLiner(card) ? ONE_LINER_TABS.filter((t) => t !== "approve" || olHasCut(card)) : isV2(card) ? TABS : OLD_REEL_TABS);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v || ""));
const DAY = 86400000;
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const noDot = (t) => str(t).replace(/[.\s]+$/, "");
const clip = (t, n = 160) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);
const firstSentence = (t) => { const s = str(t); const m = s.match(/^.*?[.!?](?=\s|$)/); return m ? m[0] : s; };

export function shortWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
}

export const passTab = (card) => ["write", "film", "approve"][Math.min(Math.max((briefStep(card).n || 1) - 1, 0), 2)];

const isCutaway = (t) => !!str(t) && !/^(none|no b-?roll|-)\b/i.test(str(t));

function verdictLine(v) {
  if (typeof v === "string") return clip(firstSentence(v));
  if (isObj(v)) {
    const t = str(v.text) || str(v.summary) || str(v.label) || str(v.verdict) || str(v.note);
    if (t) return clip(firstSentence(t));
  }
  return "Scored. The numbers are under Result.";
}

function stateOf(c, jobs, t) {
  const S = (row, who, line, tab, extra = {}) => ({ row, who, line, tab, action: null, alt: null, more: null, link: null, ...extra });
  const act = (label, x) => ({ label, kind: "act", ...x });
  const versions = Array.isArray(c.versions) ? c.versions : [];
  const rev = isObj(c.review) ? c.review : {};
  const plan = isObj(c.plan) ? c.plan : {};
  const sc = isObj(plan.script) ? plan.script : {};
  const stage = stageOf(c, versions);
  const mine = jobsOf(c.id, jobs);
  const newest = (kind) => mine.find((j) => j.kind === kind) || null;
  const failed = (j) => j && j.status === "failed";
  const why = (j) => str(j?.note) || "no reason given";

  if (isTextPost(c)) return linkedinState(c, t, S, act);
  if (isOneLiner(c)) return oneLinerState(c, mine, t, S, act);

  if (c.archived) {
    const when = rev.at ? " on " + dayLabel(String(rev.at).slice(0, 10)).replace(/^\w+, /, "") : "";
    const reason = noDot(c.cut_reason) || (str(rev.note) && rev.note !== "Declined." ? noDot(rev.note) : "");
    return S(23, "going", `Cut${when}${reason ? ": " + reason : ""}.`, "approve", { pill: "Cut", action: act("Bring it back", { do: "restore" }) });
  }

  if (stage === "Scored") return S(22, "going", verdictLine(c.verdict), "post", { pill: "Scored" });
  if (stage === "Scheduled" || stage === "Posted") {
    const gone = passedSlots(c, new Date(t));
    if (gone.length) {
      const p = gone[0];
      return S(19, "person", `Did it go out on ${PLATFORM_NAME[p] || p}?`, "post", {
        action: act("Yes, posted", { do: "posted", platform: p }), alt: { label: "No, it didn't", do: "not_posted", platform: p },
      });
    }
    const rows = scheduleRows(c, new Date(t));
    if (stage === "Scheduled") {
      const next = rows.filter((r) => r.state === "scheduled").sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")))[0];
      const where = rows.filter((r) => r.state === "scheduled" && r.at === next?.at).map((r) => r.name).join(" and ");
      const when = next ? whenLabel(next.at) : "";
      const how = next?.mode === "reminder" ? " Your phone will buzz." : next ? " It posts itself." : "";
      return S(18, "going", `Going out${when ? " " + when : ""}${where ? " on " + where : ""}.${how}`, "post", { pill: "Scheduled" });
    }
    const posted = rows.filter((r) => r.state === "posted").map((r) => toMs(r.at)).filter(Number.isFinite);
    const at = posted.length ? Math.min(...posted) : toMs(c.publish_date);
    if (Number.isFinite(at) && t - at >= 7 * DAY) return S(21, "claude", "With Claude · scoring the result.", "post");
    const day = Number.isFinite(at) ? " " + dayLabel(new Date(at).toISOString().slice(0, 10)) : "";
    return S(20, "going", `Posted${day}. Numbers fill in at 24 hours, 72 hours and 7 days.`, "post", { pill: "Posted" });
  }

  if (isCarousel(c)) return carouselState(c, t, S, act);

  const built = isObj(plan.build) && !!plan.build.at;
  const edit = newest("edit");
  const session = (j) => (isObj(j?.result) && str(j.result.session_url)) ? { label: "Watch the session ↗", href: j.result.session_url } : null;
  if (versions.length) {
    if (rev.status === "changes") {
      const n = Array.isArray(rev.asks) && rev.asks.length ? rev.asks.length : 0;
      if (failed(edit)) return S("15b", "person", `The next edit didn't start: ${noDot(why(edit))}.`, "approve", { action: act("Try again", { do: "edit" }) });
      return S(15, "claude", `With Claude · making your ${n ? plural(n, "change") : "changes"}.`, "approve", { link: session(isOpen(edit) ? edit : null) });
    }
    if (rev.status === "declined") return S("15c", "claude", "With Claude · reworking it.", "approve");
    if (rev.status === "approved") {
      const qa = qaOf(c.studio_extra);
      if (qa && qa.you > 0) return S(16, "person", `${qa.pass} of ${qa.n} checks done. ${qa.you} need${qa.you === 1 ? "s" : ""} your call.`, "approve", { action: act("Show me", { jump: "cc-qa" }) });
      return S(17, "claude", "With Claude · scheduling it.", "post");
    }
    const gaps = openGaps(c);
    return S(14, "person", gaps.length === 1 ? `Your cut is ready. ${gapText(gaps[0]).split(" · ")[0]}.` : "Your cut is ready.", "approve", { action: act("Watch the cut", { jump: "cc-review" }) });
  }
  if (built) {
    if (failed(edit)) return S("13b", "person", `The edit didn't start: ${noDot(why(edit))}.`, "film", { action: act("Try again", { do: "edit" }) });
    const waiting = edit && edit.status === "queued" && !session(edit);
    return S(13, "claude", waiting ? "With Claude · your edit is waiting to start." : "With Claude · editing your video.", "film", { link: session(isOpen(edit) ? edit : null) });
  }

  if (!isV2(c)) return S("11o", "person", "Your plan is approved. Film it from the shot plan.", "film", { action: act("Open the shot plan", { jump: "cc-plan" }) });

  const beats = scriptBeats(c);
  const anyLine = beats.some((b) => str(b.mine));
  const appr = approvalOf(c);
  if (!sc.final_at && !anyLine && !inTheWorks(c) && appr?.state !== "yes") {
    const line = appr?.state === "no" ? `You said no to this idea${str(appr.why) ? ": " + noDot(appr.why) : ""}.`
      : appr?.state === "later" ? "You parked this idea under Not now."
      : "This idea is waiting for your yes.";
    return S(1, "person", line, "write", { action: act("Back to Ideas", { do: "ideas" }) });
  }
  if (!beats.length) {
    if (!mainRef(c)) return S(2, "person", "Pick the video this one copies.", "write", { action: act("Pick the main reference", { jump: "cc-refs" }) });
    return S(3, "claude", "With Claude · mapping the beats from your main reference.", "write");
  }
  if (!sc.final_at) {
    const rs = reviewState(c, t);
    if (rs === "reviewing") return S(6, "claude", "With Claude · reviewing your script, about a minute.", "write");
    const left = beats.filter((b) => !str(b.mine));
    if (left.length) {
      const line = left.length === beats.length ? `Write your ${plural(beats.length, "line")}.` : `Write ${left.length} more line${left.length === 1 ? "" : "s"}.`;
      return S(4, "person", line, "write", { action: act("Write my lines", { jump: "cc-beats", beat: left[0].index }) });
    }
    if (rs === "stuck" || rs === "error") {
      const err = rs === "error" && isObj(sc.review_error) ? noDot(sc.review_error.message) : "";
      return S("6b", "person", err ? `The review didn't come back: ${err}.` : nextStep(c, t), "write", { action: act("Send it again", { do: "send" }) });
    }
    if (rs === "none") return S(5, "person", "Your script is ready for a review.", "write", { action: act("Send to Claude", { do: "send" }) });
    if (rs === "stale") return S(9, "person", "You changed lines since the review.", "write", { action: act("Send it again", { do: "send" }) });
    const missing = (Array.isArray(sc.review?.missing) ? sc.review.missing : []).filter(isObj);
    if (missing.length) {
      const first = beats.find((b) => missing.some((m) => m.index === b.index));
      return S(7, "person", `Claude marked ${plural(missing.length, "beat")} to rework.`, "write", { action: act("Show me", { jump: "cc-beats", beat: first ? first.index : undefined }) });
    }
    return S(8, "person", "Claude's notes are in. Use what you like, then approve.", "write", { action: act("Approve script", { do: "approve_script" }) });
  }

  const shots = Array.isArray(plan.shots) && plan.shots.length > 0;
  const planJob = newest("shot_plan");
  if (isOpen(planJob)) return S(shots ? "12b" : 10, "claude", shots ? "With Claude · revising the shot plan." : "With Claude · writing the shot plan.", "plan");
  if (shots && isObj(plan.shot_proposal) && Array.isArray(plan.shot_proposal.shots)) {
    return S(12, "person", "Claude has a new version of the shot plan.", "plan", { action: act("Compare", { jump: "cc-shot-proposal" }) });
  }
  if (!shots) {
    if (failed(planJob)) return S("10b", "person", `The shot plan didn't come back: ${noDot(why(planJob))}.`, "plan", { action: act("Try again", { do: "shot_plan" }) });
    const b = beforeYouFilm(c);
    if (b.shots.length || b.how.length) return S("10c", "person", "Your script is approved. Film it from the shot list.", "film", { action: filmAct(c) });
    return S("10d", "person", "Your script is approved. Claude can write the shot plan now.", "plan", { action: act("Ask Claude for the shot plan", { do: "shot_plan" }) });
  }
  const said = beats.filter((x) => str(x.mine)).length;
  const cuts = beats.filter((x) => isCutaway(x.broll)).length;
  return S(11, "person", `Film it. ${plural(said, "line")}, ${cuts ? plural(cuts, "cutaway") : "no cutaways"}.`, "film", {
    action: filmAct(c), more: { label: "Already filmed? Pick your takes", jump: "cc-done-filming" },
  });
}

function carouselState(c, t, S, act) {
  const versions = Array.isArray(c.versions) ? c.versions : [];
  const rev = isObj(c.review) ? c.review : {};
  const plan = isObj(c.plan) ? c.plan : {};
  const sc = isObj(plan.script) ? plan.script : {};
  if (versions.length) {
    if (rev.status === "changes") {
      const n = Array.isArray(rev.asks) && rev.asks.length ? rev.asks.length : 0;
      return S("c11", "claude", `With Claude · making your ${n ? plural(n, "change") : "changes"} to the slides.`, "approve");
    }
    if (rev.status === "declined") return S("c11b", "claude", "With Claude · reworking it.", "approve");
    if (rev.status === "approved") {
      const qa = qaOf(c.studio_extra);
      if (qa && qa.you > 0) return S("c12", "person", `${qa.pass} of ${qa.n} checks done. ${qa.you} need${qa.you === 1 ? "s" : ""} your call.`, "approve", { action: act("Show me", { jump: "cc-qa" }) });
      return S("c13", "claude", "With Claude · scheduling it.", "post");
    }
    const set = slideSets(c)[0];
    const n = set ? set.slides.length : versions.length;
    return S("c10", "person", `Your carousel is ready. ${plural(n, "slide")} to swipe through.`, "approve", { action: act("Swipe through it", { jump: "cc-review" }) });
  }
  const beats = scriptBeats(c);
  if (sc.final_at) {
    if (isObj(plan.build) && plan.build.at) return S("c9", "claude", "With Claude · putting your words on the photos.", "make");
    const r = readyToDraw(c);
    if (r.ready) return S("c8b", "person", "Every photo is in. Draw the slides.", "make", { action: act("Draw the slides", { jump: "cc-draw" }) });
    if (r.words.length && !r.needed.length) return S("c8", "person", `Slide ${r.words.join(", ")} has no words yet.`, "slides", { action: act("Write my slides", { jump: "cc-beats" }) });
    const left = r.needed.length;
    const anyIn = isObj(sc.photos) && Object.keys(sc.photos).length > 0;
    return S("c8", "person", `Add ${anyIn ? plural(left, "more photo") : "the " + plural(left, "photo")}. Then Claude puts your words on them.`, "make", { action: act("Add the next photo", { jump: "cc-photos" }) });
  }
  const anyLine = beats.some((b) => str(b.mine));
  const appr = approvalOf(c);
  if (!anyLine && !inTheWorks(c) && appr?.state !== "yes") {
    const line = appr?.state === "no" ? `You said no to this idea${str(appr.why) ? ": " + noDot(appr.why) : ""}.`
      : appr?.state === "later" ? "You parked this idea under Not now."
      : "This idea is waiting for your yes.";
    return S("c1", "person", line, "reference", { action: act("Back to Ideas", { do: "ideas" }) });
  }
  const main = mainRef(c);
  if (!anyLine && (!main || refKind(main) === "video")) {
    const line = main ? "Pick the carousel this one copies. Your main reference is a video." : "Pick the carousel this one copies. Each one says why it worked.";
    return S("c2", "person", line, "reference", { action: act("Pick the main reference", { jump: "cc-refs" }) });
  }
  if (!beats.length) return S("c3", "claude", "With Claude · mapping the slides from your main reference.", "reference");
  const rs = reviewState(c, t);
  if (rs === "reviewing") return S("c6", "claude", "With Claude · reviewing your slides, about a minute.", "slides");
  const left = beats.filter((b) => !str(b.mine));
  if (left.length) {
    const line = left.length === beats.length ? `Write your ${plural(beats.length, "slide")}.` : `Write ${left.length} more slide${left.length === 1 ? "" : "s"}.`;
    return S("c4", "person", line, "slides", { action: act("Write my slides", { jump: "cc-beats", beat: left[0].index }) });
  }
  if (rs === "stuck" || rs === "error") {
    const err = rs === "error" && isObj(sc.review_error) ? noDot(sc.review_error.message) : "";
    return S("c6b", "person", err ? `The review didn't come back: ${err}.` : "No notes came back from Claude.", "slides", { action: act("Send it again", { do: "send" }) });
  }
  if (rs === "none") return S("c5", "person", "Your slides are ready for a review.", "slides", { action: act("Send to Claude", { do: "send" }) });
  if (rs === "stale") return S("c5b", "person", "You changed slides since the review.", "slides", { action: act("Send it again", { do: "send" }) });
  const missing = (Array.isArray(sc.review?.missing) ? sc.review.missing : []).filter(isObj);
  if (missing.length) {
    const first = beats.find((b) => missing.some((m) => m.index === b.index));
    return S("c7", "person", `Claude marked ${plural(missing.length, "slide")} to rework.`, "slides", { action: act("Show me", { jump: "cc-beats", beat: first ? first.index : undefined }) });
  }
  return S("c7b", "person", "Claude's notes are in. Use what you like, then approve.", "slides", { action: act("Approve slides", { do: "approve_script" }) });
}

function linkedinState(c, t, S, act) {
  const rev = isObj(c.review) ? c.review : {};
  const plan = isObj(c.plan) ? c.plan : {};
  const sc = isObj(plan.script) ? plan.script : {};
  if (c.archived) {
    const when = rev.at ? " on " + dayLabel(String(rev.at).slice(0, 10)).replace(/^\w+, /, "") : "";
    const reason = noDot(c.cut_reason) || (str(rev.note) && rev.note !== "Declined." ? noDot(rev.note) : "");
    return S("l0", "going", `Cut${when}${reason ? ": " + reason : ""}.`, "idea", { pill: "Cut", action: act("Bring it back", { do: "restore" }) });
  }
  const stage = stageOf(c, []);
  if (stage === "Scored") return S("l10", "going", verdictLine(c.verdict), "post", { pill: "Scored" });
  const rows = scheduleRows(c, new Date(t));
  if (stage === "Posted") {
    const posted = rows.filter((r) => r.state === "posted").map((r) => toMs(r.at)).filter(Number.isFinite);
    const day = posted.length ? " " + dayLabel(new Date(Math.min(...posted)).toISOString().slice(0, 10)) : "";
    return S("l9", "going", `Posted${day}. LinkedIn's numbers aren't pulled into the OS yet.`, "post", { pill: "Posted" });
  }
  if (stage === "Scheduled") {
    if (passedSlots(c, new Date(t)).length) return S("l8b", "person", "Did you post it on LinkedIn?", "post", { action: act("I posted it", { jump: "cc-posted" }) });
    const next = rows.find((r) => r.state === "scheduled");
    return S("l8", "going", `Going out${next?.at ? " " + whenLabel(next.at) : ""} on LinkedIn.`, "post", { pill: "Scheduled" });
  }
  if (sc.final_at) {
    const day = str(c.publish_date).slice(0, 10);
    if (day && day <= new Date(t).toISOString().slice(0, 10)) return S("l7b", "person", "Did you post it on LinkedIn?", "post", { action: act("I posted it", { jump: "cc-posted" }) });
    return S("l7", "person", "Ready. Copy it and post it on LinkedIn.", "post", { action: act("Copy post", { do: "copy_post" }), more: { label: "Posted it already? Say so here", jump: "cc-posted" } });
  }
  const beats = scriptBeats(c);
  const anyLine = beats.some((b) => str(b.mine));
  const appr = approvalOf(c);
  if (!anyLine && !inTheWorks(c) && appr?.state !== "yes") {
    if (appr?.state === "no") return S("l1", "person", `You said no to this idea${str(appr.why) ? ": " + noDot(appr.why) : ""}.`, "idea", { action: act("Back to Ideas", { do: "ideas" }) });
    if (appr?.state === "later") return S("l1", "person", "You parked this idea under Not now.", "idea", { action: act("Back to Ideas", { do: "ideas" }) });
    return S("l1", "person", "This idea is waiting for your yes.", "idea", { action: act("Yes, make it", { do: "idea_yes" }) });
  }
  if (!beats.length) {
    if (!mainRef(c)) return S("l2b", "person", "Pick the post this one copies.", "idea", { action: act("Pick the main reference", { jump: "cc-refs" }) });
    return S("l2c", "claude", "With Claude · mapping the parts from your main reference.", "idea");
  }
  const fmt = formatOf(c);
  if (!anyLine && !fmt.pick) {
    const fs = formatReviewState(c, t);
    if (fs === "asking") return S("l2a", "claude", "With Claude · picking a format for this post.", "format");
    const rec = isObj(fmt.review) && fs !== "error" ? formatWords(fmt.review.recommend) : "";
    return S("l2", "person", rec ? `Claude recommends ${rec}. Pick one.` : "Pick the format for this post.", "format", { action: act("Pick the format", { jump: "cc-format" }) });
  }
  const rs = reviewState(c, t);
  if (rs === "reviewing") return S("l5", "claude", "With Claude · reviewing your post, about a minute.", "write");
  const left = beats.filter((b) => !str(b.mine));
  if (left.length) {
    const carouselReady = !!fromCarousel(c)?.files?.length;
    const line = left.length === beats.length ? (carouselReady ? "Your carousel PDF is ready. Write the post that goes with it." : `Write your ${plural(beats.length, "part")}.`) : `Write ${left.length} more part${left.length === 1 ? "" : "s"}.`;
    return S("l3", "person", line, "write", { action: act("Write my post", { jump: "cc-beats", beat: left[0].index }) });
  }
  if (rs === "stuck" || rs === "error") {
    const err = rs === "error" && isObj(sc.review_error) ? noDot(sc.review_error.message) : "";
    return S("l5b", "person", err ? `The review didn't come back: ${err}.` : "No notes came back from Claude.", "write", { action: act("Send it again", { do: "send" }) });
  }
  if (rs === "none") return S("l4", "person", "Your post is ready for a review.", "write", { action: act("Send to Claude", { do: "send" }) });
  if (rs === "stale") return S("l4b", "person", "You changed parts since the review.", "write", { action: act("Send it again", { do: "send" }) });
  const missing = (Array.isArray(sc.review?.missing) ? sc.review.missing : []).filter(isObj);
  if (missing.length) {
    const first = beats.find((b) => missing.some((m) => m.index === b.index));
    return S("l6b", "person", `Claude marked ${plural(missing.length, "part")} to rework.`, "write", { action: act("Show me", { jump: "cc-beats", beat: first ? first.index : undefined }) });
  }
  return S("l6", "person", "Claude's notes are in. Use what you like, then approve.", "write", { action: act("Approve post", { do: "approve_post" }) });
}

function oneLinerState(c, mine, t, S, act) {
  const versions = Array.isArray(c.versions) ? c.versions : [];
  const rev = isObj(c.review) ? c.review : {};
  const plan = isObj(c.plan) ? c.plan : {};
  const sc = isObj(plan.script) ? plan.script : {};
  const ol = isObj(plan.one_liner) ? plan.one_liner : {};
  const stage = stageOf(c, versions);
  const newest = (kind) => mine.find((j) => j.kind === kind) || null;
  const failed = (j) => j && j.status === "failed";
  const why = (j) => str(j?.note) || "no reason given";
  const session = (j) => (isObj(j?.result) && str(j.result.session_url)) ? { label: "Watch the session ↗", href: j.result.session_url } : null;

  if (c.archived) {
    const when = rev.at ? " on " + dayLabel(String(rev.at).slice(0, 10)).replace(/^\w+, /, "") : "";
    const reason = noDot(c.cut_reason) || (str(rev.note) && rev.note !== "Declined." ? noDot(rev.note) : "");
    return S("o0", "going", `Cut${when}${reason ? ": " + reason : ""}.`, "line", { pill: "Cut", action: act("Bring it back", { do: "restore" }) });
  }
  if (stage === "Scored") return S("o15", "going", verdictLine(c.verdict), "post", { pill: "Scored" });
  if (stage === "Scheduled" || stage === "Posted") {
    const gone = passedSlots(c, new Date(t));
    if (gone.length) {
      const p = gone[0];
      return S("o12", "person", `Did it go out on ${PLATFORM_NAME[p] || p}?`, "post", {
        action: act("Yes, posted", { do: "posted", platform: p }), alt: { label: "No, it didn't", do: "not_posted", platform: p },
      });
    }
    const rows = scheduleRows(c, new Date(t));
    if (stage === "Scheduled") {
      const next = rows.filter((r) => r.state === "scheduled").sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")))[0];
      const where = rows.filter((r) => r.state === "scheduled" && r.at === next?.at).map((r) => r.name).join(" and ");
      const when = next ? whenLabel(next.at) : "";
      const how = next?.mode === "reminder" ? " Your phone will buzz." : next ? " It posts itself." : "";
      return S("o11", "going", `Going out${when ? " " + when : ""}${where ? " on " + where : ""}.${how}`, "post", { pill: "Scheduled" });
    }
    const posted = rows.filter((r) => r.state === "posted").map((r) => toMs(r.at)).filter(Number.isFinite);
    const at = posted.length ? Math.min(...posted) : toMs(c.publish_date);
    if (Number.isFinite(at) && t - at >= 7 * DAY) return S("o14b", "claude", "With Claude · scoring the result.", "post");
    const xp = isObj(ol.crosspost) ? ol.crosspost : {};
    const sent = ["youtube", "facebook"].map((k) => (isObj(xp[k]) ? xp[k] : null));
    if (!sent.every(Boolean)) return S("o13", "claude", "Posted. With Claude · sending it to YouTube and Facebook.", "post");
    const swap = sent.find((x) => x.how === "swapped" && str(x.song));
    if (swap) return S("o13b", "going", `Posted. YouTube and Facebook get ${str(swap.song)} instead.`, "post", { pill: "Posted" });
    const day = Number.isFinite(at) ? " " + dayLabel(new Date(at).toISOString().slice(0, 10)) : "";
    return S("o14", "going", `Posted${day}. Numbers fill in at 24 hours, 72 hours and 7 days.`, "post", { pill: "Posted" });
  }
  const edit = newest("edit");
  if (versions.length) {
    if (rev.status === "changes") {
      const n = Array.isArray(rev.asks) && rev.asks.length ? rev.asks.length : 0;
      if (failed(edit)) return S("o9b", "person", `The next edit didn't start: ${noDot(why(edit))}.`, "approve", { action: act("Try again", { do: "edit" }) });
      return S("o9", "claude", `With Claude · making your ${n ? plural(n, "change") : "changes"}.`, "approve", { link: session(isOpen(edit) ? edit : null) });
    }
    if (rev.status === "declined") return S("o9c", "claude", "With Claude · reworking it.", "approve");
    if (rev.status === "approved") {
      const qa = qaOf(c.studio_extra);
      if (qa && qa.you > 0) return S("o10b", "person", `${qa.pass} of ${qa.n} checks done. ${qa.you} need${qa.you === 1 ? "s" : ""} your call.`, "approve", { action: act("Show me", { jump: "cc-qa" }) });
      return S("o10", "claude", "With Claude · scheduling it.", "post");
    }
    return S("o8", "person", "Your cut is ready.", "approve", { action: act("Watch the cut", { jump: "cc-review" }) });
  }
  if (isObj(plan.build) && plan.build.at) {
    if (failed(edit)) return S("o7b", "person", `The edit didn't start: ${noDot(why(edit))}.`, "film", { action: act("Try again", { do: "edit" }) });
    return S("o7", "claude", "With Claude · lining your clip up to the song.", "film", { link: session(isOpen(edit) ? edit : null) });
  }
  if (ol.filmed_at) return S("o6", "person", "Post it from the app, then say it went out.", "post", { action: act("I posted it", { do: "posted_link" }) });

  const line = str(isObj(sc.lines) ? sc.lines[0] : "");
  const appr = approvalOf(c);
  if (!sc.final_at && !line && !ol.no_line && !inTheWorks(c) && appr?.state !== "yes") {
    const said = appr?.state === "no" ? `You said no to this idea${str(appr.why) ? ": " + noDot(appr.why) : ""}.`
      : appr?.state === "later" ? "You parked this idea under Not now."
      : "This idea is waiting for your yes.";
    return S("o1", "person", said, "line", { action: act("Back to Ideas", { do: "ideas" }) });
  }
  if (!oneLinerLocked(c)) {
    const rs = reviewState(c, t);
    if (rs === "reviewing") return S("o3b", "claude", "With Claude · reading your line.", "line");
    if (!line) {
      const offered = otherLines(c).length;
      if (offered) return S("o2", "person", `Pick your line. Claude has ${offered} to choose from.`, "line", { action: act("Pick my line", { jump: "cc-other-lines" }) });
      return S("o2b", "person", "Write your line.", "line", { action: act("Write my line", { jump: "cc-line" }) });
    }
    if (rs === "stuck" || rs === "error") {
      const err = rs === "error" && isObj(sc.review_error) ? noDot(sc.review_error.message) : "";
      return S("o3d", "person", err ? `Claude's read of your line didn't come back: ${err}.` : "Claude's read of your line didn't come back.", "line", { action: act("Ask again", { do: "send" }) });
    }
    return S("o3", "person", "Your line is in. Lock it when you're happy.", "line", { action: act("That's my line", { do: "lock_line" }) });
  }
  if (!oneLinerSound(c)) return S("o4", "person", "Pick the sound you'll film to.", "line", { action: act("Pick the sound", { jump: "cc-sound" }) });
  const snd = pickedSound(c);
  if (snd && snd.state === "unchecked") {
    return S("o4b", "claude", "With Claude · checking where this sound can be posted.", "line", { more: { label: "You can still film it", jump: "cc-film" } });
  }
  return S("o5", "person", `Film it. One shot, to ${snd ? snd.name : "the sound"}. Then upload the clip.`, "film", { action: act("Open Film", { jump: "cc-film" }) });
}

function filmAct(c) {
  return canFilm(c) ? act("Start filming", { do: "film" }) : act("Open the shot list", { jump: "cc-before" });
}
const OPEN_TAB = {
  line: { label: "Open the line", jump: "cc-line" },
  idea: { label: "Open the idea", jump: "cc-refs" },
  format: { label: "Open the format", jump: "cc-format" },
  write: { label: "Open the post", jump: "cc-beats" },
  plan: { label: "Open the shot plan", jump: "cc-plan" },
  film: { label: "Open the shot list", jump: "cc-before" },
  reference: { label: "Open the references", jump: "cc-refs" },
  slides: { label: "Open the slides", jump: "cc-beats" },
  make: { label: "Open the photo list", jump: "cc-photos" },
  approve: { label: "Open Approve", jump: "cc-approve" },
  post: { label: "Open Post", jump: "cc-post" },
};
const act = (label, x) => ({ label, kind: "act", ...x });

export function nowOf(card, { viewer = null, jobs = [], now = Date.now() } = {}) {
  const c = card || {};
  const t = toMs(now);
  const s = stateOf(c, jobs || [], Number.isFinite(t) ? t : Date.now());
  const holder = holderOf(c);
  const notes = handoffsOf(c);
  const last = notes.length ? notes[notes.length - 1] : null;
  const toHolder = last && last.to === holder ? last : null;
  const earlier = toHolder ? notes.slice(0, -1) : notes;
  const person = s.who === "person";
  const mine = !viewer || viewer === holder;
  const out = { ...s, earlier, note: null, noteIsLine: false, from: null };
  if (toHolder) out.note = { text: toHolder.note, from: toHolder.from, at: toHolder.at, tab: toHolder.tab || null };

  if (s.who === "claude") return { ...out, who: "claude", pill: "With Claude", tone: "violet" };
  if (s.who === "going") return { ...out, pill: s.pill, tone: s.row === 18 || s.row === 20 ? "teal" : null };
  if (person && mine) {
    const res = { ...out, who: holder, pill: viewer ? "With you" : "With " + nameOf(holder), tone: "rose" };
    const tabs = tabsOf(c);
    const at = toHolder ? tabs.indexOf(toHolder.tab) : -1;
    if (toHolder && (!toHolder.tab || at < 0 || tabs.indexOf(s.tab) <= at)) {
      res.noteIsLine = true;
      res.line = toHolder.note;
      res.from = `From ${nameOf(toHolder.from)}${shortWhen(toHolder.at) ? " · " + shortWhen(toHolder.at) : ""}`;
      if (at > tabs.indexOf(s.tab)) {
        res.action = toHolder.tab === "film" ? (isOneLiner(c) ? act("Open Film", { jump: "cc-film" }) : filmAct(c)) : act(OPEN_TAB[toHolder.tab].label, { jump: OPEN_TAB[toHolder.tab].jump });
        res.alt = null; res.more = null;
      }
    }
    return res;
  }
  const since = toHolder ? shortWhen(toHolder.at) : "";
  return {
    ...out, who: holder, pill: "With " + nameOf(holder), tone: null,
    from: since ? "Since " + since : null,
    line: toHolder ? toHolder.note : `${nameOf(holder)} has this post.`,
    noteIsLine: !!toHolder,
    action: null, alt: null, more: null,
  };
}

export function actionAllowed(card, action, now = Date.now()) {
  if (!action) return false;
  const d = action.do;
  if (!d) return !!action.jump;
  const plan = isObj(card?.plan) ? card.plan : {};
  const sc = isObj(plan.script) ? plan.script : {};
  const beats = scriptBeats(card);
  const filled = beats.filter((b) => str(b.mine)).length;
  const built = isObj(plan.build) && !!plan.build.at;
  if (isOneLiner(card)) {
    const ol = isObj(plan.one_liner) ? plan.one_liner : {};
    const line = str(isObj(sc.lines) ? sc.lines[0] : "");
    const hasCut = Array.isArray(card?.versions) && card.versions.length > 0;
    if (d === "film" || d === "shot_plan") return false;
    if (d === "lock_line") return !sc.final_at && !ol.no_line && !!line;
    if (d === "send") return !sc.final_at && !!line && canSend(card, toMs(now));
    if (d === "approve_script") return false;
    if (d === "use_sound") return !built && !hasCut && soundPicks(card).some((p) => p.canUse);
    if (d === "filmed_in_app") return oneLinerLocked(card) && !built && !hasCut && !ol.filmed_at;
    if (d === "posted_link") return !!ol.filmed_at && !["Posted", "Scored"].includes(stageOf(card, card?.versions || []));
  } else if (["lock_line", "use_sound", "filmed_in_app", "posted_link"].includes(d)) return false;
  if ((isCarousel(card) || isTextPost(card)) && (d === "film" || d === "shot_plan" || d === "edit")) return false;
  if (d === "idea_yes") return isTextPost(card) && !card?.archived && approvalOf(card)?.state !== "yes";
  if (d === "approve_post") return isTextPost(card) && !sc.final_at && filled > 0;
  if (d === "copy_post") return isTextPost(card) && filled > 0;
  if (d === "send") return !sc.final_at && beats.length > 0 && filled === beats.length && canSend(card, toMs(now));
  if (d === "approve_script") return !sc.final_at && filled > 0;
  if (d === "shot_plan") return !!sc.final_at && !built;
  if (d === "edit") return built || (Array.isArray(card?.versions) && card.versions.length > 0);
  if (d === "restore") return !!card?.archived;
  if (d === "posted" || d === "not_posted") return !!action.platform && isObj(card?.schedule?.[action.platform]);
  if (d === "ideas") return true;
  if (d === "film") return canFilm(card);
  return false;
}
