
const DAY = 86400000;
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const has = (v) => (Array.isArray(v) ? v.length > 0 : isObj(v) ? Object.keys(v).length > 0 : v != null && v !== "" && v !== false);
const toMs = (v) => {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  if (typeof v !== "string" || !v.trim()) return NaN;
  const s = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : v;
  const t = Date.parse(s);
  return Number.isNaN(t) ? NaN : t;
};
const dests = (card) => (isObj(card?.schedule) ? Object.values(card.schedule).filter(isObj) : []);

const hasBeats = (card) => Array.isArray(card?.reference?.structure) && card.reference.structure.some((b) => isObj(b) && (b.beat || b.move));

export const isTextPost = (card) => {
  const d = Array.isArray(card?.destinations) ? card.destinations.filter(isObj) : [];
  return d.length ? d.every((x) => x.platform === "linkedin") : card?.format_id === "linkedin-text";
};
export const isCarousel = (card) => !!card && !isTextPost(card) && card.format_id === "photo-carousel";
export const isOneLiner = (card) => !!card && isObj(card.plan) && card.plan.card_format === "one_liner" && !isTextPost(card) && card.format_id !== "photo-carousel";
const olOf = (card) => (isObj(card?.plan?.one_liner) ? card.plan.one_liner : {});
const olLine = (card) => { const l = card?.plan?.script?.lines; return isObj(l) && typeof l[0] === "string" ? l[0].trim() : ""; };
export const oneLinerLocked = (card) => !!(isObj(card?.plan?.script) && card.plan.script.final_at) || olOf(card).no_line === true;
export const oneLinerSound = (card) => (isObj(card?.plan?.sound) && isObj(card.plan.sound.pick) && String(card.plan.sound.pick.name || "").trim() ? card.plan.sound.pick : null);
export function textProgress(card) {
  const raw = Array.isArray(card?.reference?.structure) ? card.reference.structure : [];
  const lines = isObj(card?.plan?.script?.lines) ? card.plan.script.lines : {};
  let total = 0, filled = 0;
  raw.forEach((b, i) => {
    if (!isObj(b) || !(String(b.beat || "").trim() || String(b.move || "").trim())) return;
    total += 1;
    if (typeof lines[i] === "string" && lines[i].trim()) filled += 1;
  });
  return { filled, total, done: total > 0 && filled === total };
}

export const STAGES = ["Idea", "Scripting", "Shot Plan", "Build", "Scheduled", "Posted", "Scored"];
export const OLD_STAGE = { Reference: "Scripting", Plan: "Shot Plan", Built: "Build" };

const VAN = "America/Vancouver";
export const PASSED_GRACE_MIN = 60;
export function vancouverWall(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: VAN, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
const wallOf = (when) => {
  if (typeof when === "string" && /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(when.trim())) {
    const t = Date.parse(when);
    return Number.isNaN(t) ? null : vancouverWall(new Date(t));
  }
  const m =typeof when === "string" && when.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  return m ? `${m[1]}T${m[2] != null ? `${m[2]}:${m[3]}` : "23:59"}` : null;
};
export function slotPassed(when, now = new Date()) {
  const w = wallOf(when);
  if (!w) return false;
  const cut = vancouverWall(new Date((now instanceof Date ? now : new Date(now)).getTime() - PASSED_GRACE_MIN * 60000));
  return w < cut;
}
export function passedSlots(card, now = new Date()) {
  const sch = isObj(card?.schedule) ? card.schedule : {};
  return Object.entries(sch).filter(([, d]) => isObj(d) && d.status === "scheduled" && !(typeof d.url === "string" && d.url.trim()) && slotPassed(d.when, now)).map(([p]) => p);
}

export function stageOf(card, versions = []) {
  const c = card || {};
  const d = dests(c);
  const posted = d.some((x) => (typeof x.url === "string" && x.url.trim()) || x.status === "posted");
  if (has(c.verdict) && (posted || (isObj(c.verdict) && has(c.verdict.result)))) return "Scored";
  if (posted) return "Posted";
  if (d.some((x) => x.status === "scheduled")) return "Scheduled";
  if (isTextPost(c)) {
    const p = isObj(c.plan) ? c.plan : {};
    if (isObj(p.script) && p.script.final_at) return "Build";
    const t = textProgress(c);
    const yes = isObj(p.approval) && p.approval.state === "yes";
    const picked = isObj(p.format) && !!p.format.pick;
    return t.filled || yes || picked ? "Scripting" : "Idea";
  }
  if (isCarousel(c)) {
    if (Array.isArray(versions) && versions.length) return "Build";
    if (isObj(c.plan) && isObj(c.plan.script) && c.plan.script.final_at) return "Shot Plan";
    if (hasRefLink(c) || saidYes(c)) return "Scripting";
    return "Idea";
  }
  if (isOneLiner(c)) {
    const p = isObj(c.plan) ? c.plan : {};
    if ((Array.isArray(versions) && versions.length) || (isObj(p.build) && p.build.at)) return "Build";
    if (oneLinerLocked(c) && oneLinerSound(c)) return "Shot Plan";
    const yes = isObj(p.approval) && p.approval.state === "yes";
    return yes || olLine(c) || oneLinerLocked(c) ? "Scripting" : "Idea";
  }
  if ((Array.isArray(versions) && versions.length) || (isObj(c.plan) && isObj(c.plan.build) && c.plan.build.at)) return "Build";
  if (isObj(c.plan) && ((Array.isArray(c.plan.shots) && c.plan.shots.length) || (isObj(c.plan.script) && c.plan.script.final_at))) return "Shot Plan";
  if (hasRefLink(c) || saidYes(c)) return "Scripting";
  return "Idea";
}
function hasRefLink(c) { return isObj(c.reference) && typeof c.reference.url === "string" && !!c.reference.url.trim(); }
function saidYes(c) { return isObj(c.plan) && isObj(c.plan.approval) && c.plan.approval.state === "yes"; }

const STAGE_HOME = {
  Idea: ["cc-refs", "cc-reference"], Scripting: ["cc-refs", "cc-reference"], "Shot Plan": ["cc-plan", "cc-beats"],
  Build: ["cc-review"], Scheduled: ["cc-schedule"], Posted: ["cc-schedule"], Scored: ["cc-result"],
};
const NEEDS = {
  Scripting: "Say Yes to it on Ideas (or add a reference link) and it moves to Scripting.",
  "Shot Plan": "Press Approve script beside Send to Claude and it moves to Shot Plan.",
  Build: "Film it, upload the takes, then press Approve & build and it moves to Build.",
  Scheduled: "Pick a day and time here and it moves to Scheduled.",
  Posted: "Say where it went out here and it moves to Posted.",
  Scored: "It moves to Scored when its results are in.",
};
const HOLDS = {
  Scripting: "you said Yes to it or it has a reference link", "Shot Plan": "its script is approved", Build: "it was approved to build",
  Scheduled: "a slot is scheduled", Posted: "it's marked posted", Scored: "it has results",
};
const CAROUSEL_HOME = { "Shot Plan": ["cc-photos", "cc-beats"], Build: ["cc-review", "cc-photos"] };
const CAROUSEL_NEEDS = {
  "Shot Plan": "Press Approve slides under your slides and it moves to Shot Plan (Make it).",
  Build: "It moves to Build when Claude uploads the finished slides.",
};
const CAROUSEL_HOLDS = { "Shot Plan": "its slides are approved", Build: "its finished slides are uploaded" };
const ONE_LINER_HOME = { Idea: ["cc-line"], Scripting: ["cc-line"], "Shot Plan": ["cc-film", "cc-sound"], Build: ["cc-review", "cc-film"] };
const ONE_LINER_NEEDS = {
  Scripting: "Write your line here and it moves to Scripting.",
  "Shot Plan": "Lock your line and pick the sound here and it moves to Shot Plan (ready to film).",
  Build: "Upload the clip on Film and it moves to Build.",
};
const ONE_LINER_HOLDS = { Scripting: "it has your yes or a line", "Shot Plan": "its line is locked and its sound picked", Build: "its clip went to Claude" };
export function dropAction(card, versions, to) {
  const from = stageOf(card, versions);
  if (!STAGES.includes(to) || to === from) return { kind: "none" };
  const car = isCarousel(card), ol = isOneLiner(card);
  const home = (st) => (car && CAROUSEL_HOME[st]) || (ol && ONE_LINER_HOME[st]) || STAGE_HOME[st];
  const holds = (st) => (car && CAROUSEL_HOLDS[st]) || (ol && ONE_LINER_HOLDS[st]) || HOLDS[st];
  if (STAGES.indexOf(to) < STAGES.indexOf(from)) {
    return { kind: "open", jump: home(from), msg: `It's in ${from} because ${holds(from)}. Change that here to move it back.` };
  }
  if (to === "Posted") {
    const sch = isObj(card?.schedule) ? card.schedule : {};
    const platforms = Object.keys(sch).filter((p) => isObj(sch[p]) && sch[p].status === "scheduled");
    if (platforms.length) return { kind: "posted", platforms };
  }
  return { kind: "open", jump: home(to), msg: (car && CAROUSEL_NEEDS[to]) || (ol && ONE_LINER_NEEDS[to]) || NEEDS[to] };
}

export const ONE_LINER_STAGES = ["Idea", "Line and sound", "Ready to film", "Posted", "Scored"];
const OL_COL = { Idea: "Idea", Scripting: "Line and sound", "Shot Plan": "Ready to film", Build: "Ready to film", Scheduled: "Ready to film", Posted: "Posted", Scored: "Scored" };
export const oneLinerColumn = (card) => OL_COL[stageOf(card, card?.versions || [])] || "Idea";
const OL_COL_HOME = { Idea: ["cc-answer", "cc-line"], "Line and sound": ["cc-line"], "Ready to film": ["cc-film"], Posted: ["cc-posted"], Scored: ["cc-result"] };
const OL_COL_NEEDS = {
  "Line and sound": "Say yes or write your line here and it moves to Line and sound.",
  "Ready to film": "Lock your line and pick the sound here and it moves to Ready to film.",
  Posted: "Press ✓ I posted it on Post (or Did it go out? Yes) and it moves to Posted.",
  Scored: "It moves to Scored when its results are in.",
};
const OL_COL_HOLDS = { "Line and sound": "it has your yes or a line", "Ready to film": "its line is locked and its sound picked", Posted: "it's marked posted", Scored: "it has results" };
export function oneLinerDropAction(card, to) {
  const from = oneLinerColumn(card);
  if (!ONE_LINER_STAGES.includes(to) || to === from) return { kind: "none" };
  if (ONE_LINER_STAGES.indexOf(to) < ONE_LINER_STAGES.indexOf(from)) {
    return { kind: "open", jump: OL_COL_HOME[from], msg: `It's in ${from} because ${OL_COL_HOLDS[from]}. Change that here to move it back.` };
  }
  if (to === "Posted") {
    const sch = isObj(card?.schedule) ? card.schedule : {};
    const platforms = Object.keys(sch).filter((p) => isObj(sch[p]) && sch[p].status === "scheduled");
    if (platforms.length) return { kind: "posted", platforms };
  }
  return { kind: "open", jump: OL_COL_HOME[to], msg: OL_COL_NEEDS[to] };
}

export const STATUS_FOR_STAGE = {
  Idea: "not_started", Scripting: "briefed", "Shot Plan": "briefed", Build: "editing",
  Scheduled: "scheduled", Posted: "published", Scored: "published",
};
export function statusOf(card, versions = []) {
  const stage = stageOf(card, versions);
  if (stage === "Shot Plan" && card?.plan?.approved_at) return "filming";
  if (stage === "Shot Plan" && isOneLiner(card)) return "filming";
  if (stage === "Build") {
    if (isTextPost(card)) return "editing";
    const s = card?.review?.status;
    return !s || s === "review" ? "review" : "editing";
  }
  return STATUS_FOR_STAGE[stage];
}

export function whoseMove(card, versions = [], now = new Date(), cadence = null) {
  const c = card || {};
  const nowMs = toMs(now);
  const stage = stageOf(c, versions);
  const out = (who, move, reason = "") => ({
    who, move, reason,
    stuck: who === "claude" && Number.isFinite(toMs(c.updated_at)) && nowMs - toMs(c.updated_at) > 2 * DAY,
  });
  if (c.archived) return out("done", "Cut", "archived");
  if (stage === "Scored") return out("done", "Scored", "has a verdict");

  const rev = c.review?.status || null;
  const plan = isObj(c.plan) ? c.plan : null;
  const hasShots = !!(plan && Array.isArray(plan.shots) && plan.shots.length);
  const early = stage !== "Scheduled" && stage !== "Posted";

  if (early && isTextPost(c)) {
    const sc = isObj(plan?.script) ? plan.script : {};
    if (sc.final_at) return out("you", "Ready to post", "approved, not posted");
    const t = textProgress(c);
    if (t.done) {
      const back = (isObj(sc.review) && String(sc.review.at || "") >= String(sc.sent_at)) || (isObj(sc.review_error) && String(sc.review_error.at || "") >= String(sc.sent_at));
      if (sc.sent_at && !back) return out("claude", "Review the post", "post sent, no review yet");
      return out("you", "Approve the post", "every part written, not approved");
    }
    const yes = isObj(plan?.approval) && plan.approval.state === "yes";
    if (t.filled || yes || (isObj(plan?.format) && plan.format.pick)) return out("you", "Write it", `${t.filled} of ${t.total} parts written`);
    return out("idea", "Idea", "");
  }

  if (early && isOneLiner(c) && !versions.length) {
    const ol = olOf(c);
    if (plan?.build?.at) return out("claude", "Build the cut", "clip sent, no cut yet");
    if (ol.filmed_at) return out("you", "Post it from the app", "filmed in the app, not posted");
    if (!oneLinerLocked(c)) {
      if (olLine(c)) return out("you", "Lock your line", "line written, not locked");
      const yes = isObj(plan?.approval) && plan.approval.state === "yes";
      return yes ? out("you", "Write your line", "one-liner: no line yet") : out("idea", "Idea", "");
    }
    if (!oneLinerSound(c)) return out("you", "Pick the sound", "line locked, no sound");
    return out("you", "Film it", "line and sound settled");
  }

  if (early && isCarousel(c) && rev !== "changes" && rev !== "declined") {
    const sc = isObj(plan?.script) ? plan.script : {};
    if (versions.length) { if (!rev || rev === "review") return out("you", "Check the slides", "finished slides waiting for review"); }
    else if (sc.final_at) {
      return plan?.build?.at ? out("claude", "Build the slides", "photos in, slides not uploaded yet") : out("you", "Add the photos", "slides approved, photos to add");
    } else if (hasBeats(c)) {
      if (!sc.sent_at) return out("you", "Write your slides", "slides not sent");
      if (!isObj(sc.review) || !sc.review.at) return out("claude", "Review the slides", "slides sent, no review yet");
      return out("you", "Approve the slides", "reviewed, not approved");
    }
  }

  if (early && hasBeats(c) && !versions.length && !plan?.approved_at && rev !== "changes" && rev !== "declined") {
    const sc = isObj(plan?.script) ? plan.script : {};
    if (!sc.final_at) {
      if (!sc.sent_at) return out("you", "Write your lines", "brief: lines not sent");
      if (!isObj(sc.review) || !sc.review.at) return out("claude", "Review the script", "script sent, no review yet");
      return out("you", "Approve the script", "reviewed, not approved");
    }
    if (!hasShots) return out("claude", "Write the shot plan", "script approved, no shot plan yet");
  }

  if (early) {
    const sentBack = rev === "changes" || rev === "declined";
    if (hasShots && !plan.approved_at && !plan.build?.at && !sentBack) return out("you", "Film it, then Approve & build", "shot plan ready, not approved to build");
    if (versions.length && (!rev || rev === "review")) return out("you", "Watch the cut", "a cut is waiting for review");
    const need = plan?.needs_from_dylan;
    const needDone = plan?.needs_done === true || (isObj(need) && need.done === true);
    if (need && has(need) && !needDone) return out("you", "Film this", "needs a shot or voice-over from Dylan");
  }

  if ((stage === "Scheduled" || stage === "Posted") && passedSlots(c, now).length) return out("you", "Did it go out?", "scheduled time passed");

  if (stage === "Scheduled") return out("going", "Scheduled", "waiting on the date");
  if (stage === "Posted") {
    const posted = dests(c).filter((x) => x.status === "posted" || x.url).map((x) => toMs(x.posted_at || x.when)).filter(Number.isFinite);
    const at = posted.length ? Math.max(...posted) : toMs(c.publish_date);
    if (!Number.isFinite(at) || nowMs - at < 7 * DAY) return out("going", "Posted", "under 7 days old");
    return out("claude", "Match and score the result", "posted 7+ days ago, no verdict");
  }

  if (rev === "changes" || rev === "declined") return out("claude", rev === "changes" ? "Make Dylan's changes" : "Rework or cut", `review: ${rev}`);
  if (stage === "Build" && rev === "approved") return out("claude", "Schedule it", "approved cut, nothing scheduled");
  if ((stage === "Build" || stage === "Shot Plan") && (plan?.build?.at || plan?.approved_at) && !versions.length) return out("claude", "Build the cut", "approved to build, no cut yet");
  if (stage === "Idea" || stage === "Scripting") {
    const timely = c.shelf === "timely";
    const wEnd = toMs(c.window_end);
    if (stage === "Idea" && timely && Number.isFinite(wEnd) && wEnd + DAY <= nowMs) return out("idea", "Idea", "window passed");
    const pd = toMs(c.publish_date);
    const near = Number.isFinite(pd) && Math.abs(pd - nowMs) <= 14 * DAY;
    const nearWindow = timely && Number.isFinite(wEnd) && wEnd - nowMs <= 14 * DAY;
    if (near || nearWindow) return out("claude", "Find a reference and write the plan", "dated within 14 days");
  }
  return out("idea", "Idea", "");
}

const bare = (a) => String(a || "").trim().replace(/^@/, "");
export function destinationsFrom(platforms, accounts) {
  const accs = (accounts || []).map(bare);
  const dylan = accs.includes("dylan");
  const brand = accs.includes("wearetenplus");
  const out = [];
  const seen = new Set();
  for (const raw of platforms || []) {
    const s = String(raw || "").toLowerCase();
    let d = null;
    if (s.startsWith("instagram")) {
      d = /collab/.test(s)
        ? { platform: "instagram", account: "dylan", collab: true }
        : { platform: "instagram", account: dylan ? "dylan" : "wearetenplus", collab: dylan && brand };
    } else if (s.startsWith("tiktok")) d = { platform: "tiktok", account: "wearetenplus" };
    else if (s.startsWith("linkedin")) d = { platform: "linkedin", account: null };
    else if (s.startsWith("youtube")) d = { platform: "youtube", account: "wearetenplus" };
    if (d && !seen.has(d.platform)) { seen.add(d.platform); out.push(d); }
  }
  return out;
}

export function reviewStatus(s) {
  if (s === "rejected") return "declined";
  if (s === "pending") return "review";
  return ["review", "approved", "changes", "declined"].includes(s) ? s : null;
}

const SCHED_KEY = { ig: "instagram", instagram: "instagram", tiktok: "tiktok", youtube: "youtube", linkedin: "linkedin" };
const mapSchedule = (sch) => {
  const out = {};
  if (!isObj(sch)) return out;
  for (const [k, v] of Object.entries(sch)) {
    const key = SCHED_KEY[String(k).toLowerCase()];
    if (!key || !isObj(v)) continue;
    const o = {};
    for (const f of ["status", "when", "note", "url", "mode"]) if (v[f] != null) o[f] = v[f];
    out[key] = o;
  }
  return out;
};

const label = (k) => k.replace(/_/g, " ").replace(/^./, (m) => m.toUpperCase());
const line = (v) => (typeof v === "string" ? v : isObj(v) ? Object.values(v).filter((x) => typeof x === "string" || typeof x === "number").join(": ") : String(v));
export function briefText(brief) {
  if (typeof brief === "string") return brief;
  if (!isObj(brief)) return null;
  const parts = [];
  for (const [k, v] of Object.entries(brief)) {
    if (!has(v)) continue;
    if (Array.isArray(v)) parts.push(`**${label(k)}**\n${v.map((x) => `- ${line(x)}`).join("\n")}`);
    else if (isObj(v)) parts.push(`**${label(k)}**\n${Object.entries(v).map(([a, b]) => `- ${a}: ${line(b)}`).join("\n")}`);
    else parts.push(`**${label(k)}**\n${v}`);
  }
  return parts.length ? parts.join("\n\n") : null;
}

export function studioToCard(post) {
  const p = post || {};
  const accounts = (p.accounts || []).map(bare);
  const schedule = mapSchedule(p.schedule);
  const destinations = destinationsFrom(p.platforms, p.accounts);
  for (const key of Object.keys(schedule)) {
    if (!destinations.some((d) => d.platform === key)) destinations.push(destinationsFrom([key], p.accounts)[0] || { platform: key, account: null });
  }
  const review = isObj(p.review) ? { ...p.review, status: reviewStatus(p.review.status) } : null;
  if (review && !review.status) delete review.status;
  const versions = (Array.isArray(p.versions) ? p.versions : []).map((v) => ({
    label: v.label ?? null, url: v.url ?? null, poster: v.poster ?? null,
    built_at: v.built_at ?? null, gemini: v.gemini ?? null, preflight: v.preflight ?? null,
  }));
  const liveUrl = isObj(p.result) && typeof p.result.url === "string" ? p.result.url : null;
  if (liveUrl) {
    const plat = /tiktok\.com/i.test(liveUrl) ? "tiktok" : /instagram\.com/i.test(liveUrl) ? "instagram" : /youtu/i.test(liveUrl) ? "youtube" : /linkedin\.com/i.test(liveUrl) ? "linkedin" : null;
    if (plat) schedule[plat] = { ...(schedule[plat] || {}), url: liveUrl, status: "posted" };
  }
  const card = {
    studio_id: p.id,
    title: p.title || "Untitled",
    publish_date: p.date || null,
    accounts,
    destinations,
    format_id: p.format_id ?? null,
    shelf: ["timely", "evergreen", "trend"].includes(p.shelf) ? p.shelf : null,
    window_end: p.window_end || null,
    reference: has(p.reference) ? p.reference : null,
    plan: has(p.plan) ? p.plan : null,
    hypothesis: has(p.hypothesis) ? p.hypothesis : null,
    review: review && has(review) ? review : null,
    schedule,
    audio: has(p.audio) ? p.audio : null,
    cover: has(p.cover) ? p.cover : null,
    caption: p.caption ?? null,
    hashtags: p.hashtags ?? null,
    pinned: p.pinned ?? null,
    archived: !!p.archived,
    verdict: has(p.result) ? { result: p.result } : null,
    brief: briefText(p.brief),
    workspace: isObj(p.brief) ? p.brief : null,
    owner: "dylan",
    studio_extra: extraOf(p),
  };
  card.status = statusOf(card, versions);
  return { card, versions };
}

const EXTRA_KEYS = ["files", "qa", "harvest", "candidates"];
function extraOf(p) {
  const out = {};
  for (const k of EXTRA_KEYS) if (has(p[k])) out[k] = p[k];
  return Object.keys(out).length ? out : null;
}

export function studioReference(ref, id) {
  const r = ref || {};
  const m = isObj(r.metrics) ? r.metrics : null;
  return {
    studio_id: id ?? r.id, url: r.url, creator: r.account ?? r.creator ?? null, note: r.note ?? null,
    source: r.source ?? null, views: m && Number.isFinite(+m.views) ? +m.views : null,
    multiple: r.multiple ?? null, why_it_works: r.why_relevant ?? r.why_it_works ?? null,
    status: ["new", "used", "dismissed"].includes(r.status) ? r.status : "new",
    mechanic: r.mechanic ?? null, metrics: m, bucket: r.bucket ?? null,
  };
}

export function studioRule(rule, id) {
  const r = rule || {};
  return {
    studio_id: id ?? r.id, rule: r.rule, kind: ["avoid", "prefer", "craft"].includes(r.kind) ? r.kind : null,
    quote: r.quote ?? null, evidence: Array.isArray(r.evidence) ? r.evidence : null, note: r.note ?? null,
    source: r.from ?? r.source ?? null, active: !!r.active,
  };
}

const FOOTAGE_COLUMNS = ["file", "path", "shot_at", "shot_day", "duration_s", "orientation", "tags"];
export function studioFootage(clip, id) {
  const c = clip || {};
  const detail = {};
  for (const [k, v] of Object.entries(c)) if (!FOOTAGE_COLUMNS.includes(k) && k !== "id") detail[k] = v;
  const bad = (x) => ["reject", "rejected"].includes(String(x || "").toLowerCase());
  return {
    clip_id: id ?? c.id, file: c.file ?? null, path: c.path ?? null, shot_at: c.shot_at ?? null, shot_day: c.shot_day ?? null,
    duration_s: c.duration_s ?? null, orientation: c.orientation ?? null, tags: Array.isArray(c.tags) ? c.tags : [],
    usable: !(bad(c.status) || bad(c.review)),
    used: Array.isArray(c.used) ? c.used.length > 0 : !!c.used,
    detail, source: "studio",
  };
}

const entries = (col) => (Array.isArray(col) ? col.map((v) => [v?.id, v]) : Object.entries(col || {}));
export function planImport({ studio, existing } = {}) {
  const cols = studio?.collections || studio || {};
  const ex = existing || {};
  const haveCard = new Set((ex.cards || []).map((c) => c.studio_id).filter(Boolean));
  const haveRule = new Set((ex.rules || []).map((c) => c.studio_id).filter(Boolean));
  const haveClip = new Set((ex.footage || []).map((c) => c.clip_id).filter(Boolean));
  const haveRef = new Set((ex.references || []).map((c) => c.studio_id).filter(Boolean));
  const references = { insert: [], update: [] };
  const cards = { insert: [], update: [] }, rules = { insert: [], update: [] }, footage = { insert: [], update: [] };
  const stageDiffs = [];
  for (const [id, post] of entries(cols.posts)) {
    if (!post) continue;
    const m = studioToCard({ ...post, id: post.id ?? id });
    (haveCard.has(m.card.studio_id) ? cards.update : cards.insert).push(m);
    const computed = stageOf(m.card, m.versions);
    if (post.stage && (OLD_STAGE[post.stage] || post.stage) !== computed) stageDiffs.push({ studio_id: m.card.studio_id, title: m.card.title, studio: post.stage, computed });
  }
  for (const [id, r] of entries(cols.rules)) if (r) { const row = studioRule(r, id); (haveRule.has(row.studio_id) ? rules.update : rules.insert).push(row); }
  for (const [id, f] of entries(cols.footage)) if (f) { const row = studioFootage(f, id); (haveClip.has(row.clip_id) ? footage.update : footage.insert).push(row); }
  for (const [id, r] of entries(cols.references)) if (r && r.url) { const row = studioReference(r, id); (haveRef.has(row.studio_id) ? references.update : references.insert).push(row); }
  return { cards, rules, footage, references, stageDiffs };
}

export const ACCOUNTS = ["dylan", "wearetenplus"];
export function accountsOf(card) {
  const out = new Set();
  for (const d of (card && card.destinations) || []) {
    if (d.platform === "instagram" && d.collab) { out.add("dylan"); out.add("wearetenplus"); }
    else if (d.account) out.add(d.account);
  }
  return [...out];
}
export function cadenceFor(posted, weekStart, cadence) {
  const aim = (cadence && cadence.aim_per_week) || 7, min = (cadence && cadence.min_per_week) || 3;
  const end = new Date(weekStart + "T00:00:00Z"); end.setUTCDate(end.getUTCDate() + 7);
  const endIso = end.toISOString().slice(0, 10);
  const count = Object.fromEntries(ACCOUNTS.map((a) => [a, 0]));
  for (const { card, on } of posted || []) {
    if (!on || on < weekStart || on >= endIso) continue;
    for (const a of accountsOf(card)) if (a in count) count[a] += 1;
  }
  return ACCOUNTS.map((a) => ({ account: a, posted: count[a], min, aim, met: count[a] >= min }));
}

export const moveOf = (card, now = new Date()) => whoseMove(card, (card && card.versions) || [], now);
const pad = (n) => String(n).padStart(2, "0");
export const isoDay = (v) => {
  const d = v instanceof Date ? v : new Date(toMs(v));
  return Number.isNaN(d.getTime()) ? null : `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
export const localDay = (d = new Date()) => { const x = d instanceof Date ? d : new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
export function weekStartOf(day) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const addDays = (day, n) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const PLATFORM = { instagram: "IG", tiktok: "TikTok", youtube: "YouTube", linkedin: "LinkedIn" };
export function destinationsText(card) {
  return ((card && card.destinations) || []).map((d) => `${PLATFORM[d.platform] || d.platform}${d.platform === "instagram" && d.collab ? " collab" : ""}${d.account === "hendra" ? " @hendra" : ""}`).join(" · ");
}
export function postedItems(cards) {
  const out = [];
  for (const card of cards || []) {
    if (!card || card.archived) continue;
    const ds = dests(card).filter((x) => x.status === "posted" || (typeof x.url === "string" && x.url.trim()));
    if (!ds.length) continue;
    const days = ds.map((x) => isoDay(x.posted_at || x.when)).filter(Boolean).sort();
    const on = days[0] || isoDay(card.publish_date);
    if (on) out.push({ card, on });
  }
  return out;
}
export function goesOutOn(card) {
  const w = dests(card).filter((x) => x.status === "scheduled").map((x) => isoDay(x.when)).filter(Boolean).sort();
  return w[0] || isoDay(card && card.publish_date);
}
export function goingOutSoon(card, now = new Date()) {
  const m = moveOf(card, now);
  if (m.who !== "going") return false;
  if (stageOf(card, card.versions || []) === "Posted") return true;
  const on = goesOutOn(card);
  return !on || on <= addDays(localDay(toMs(now)), 7);
}
export function flagsOf(card) {
  const out = [];
  for (const src of ["plan", "review"]) {
    const arr = card && isObj(card[src]) && Array.isArray(card[src].flags) ? card[src].flags : [];
    arr.forEach((text, i) => { if (typeof text === "string" && text.trim()) out.push({ src, i, text }); });
  }
  return out;
}
export const withoutFlag = (obj, i) => ({ ...(obj || {}), flags: ((obj && obj.flags) || []).filter((_, k) => k !== i) });
export const needsYouText = (n) => (n === 0 ? "Nothing needs you" : n === 1 ? "1 needs you" : `${n} need you`);
export const postsNeedYouTitle = (n) => (n === 1 ? "1 post needs you" : `${n} posts need you`);

export function pastPublishDate(cards, now = new Date()) {
  const today = localDay(now);
  return (cards || []).filter((c) => c && !c.archived && isoDay(c.publish_date)
    && isoDay(c.publish_date) < today && !["Scheduled", "Posted", "Scored"].includes(stageOf(c, c.versions || [])));
}

export function contentSummary(cards, now = new Date(), cadence = null) {
  const live = (cards || []).filter((c) => c && !c.archived);
  const moves = new Map(live.map((c) => [c.id, moveOf(c, now)]));
  const by = (who) => live.filter((c) => moves.get(c.id).who === who);
  const yours = by("you").sort((a, b) => String(a.updated_at || "").localeCompare(String(b.updated_at || "")));
  const claude = by("claude");
  const going = live.filter((c) => goingOutSoon(c, now));
  const scored = live.filter((c) => stageOf(c, c.versions || []) === "Scored");
  const today = localDay(toMs(now)), wk = weekStartOf(today);
  const postedAll = postedItems(live);
  const postedWeek = postedAll.filter((p) => p.on >= wk && p.on < addDays(wk, 7));
  const daysLeft = 7 - Math.round((new Date(today + "T00:00:00Z") - new Date(wk + "T00:00:00Z")) / DAY);
  const cad = cadenceFor(postedAll, wk, cadence).map((a) => ({ ...a, canReach: a.posted + daysLeft >= a.min }));
  const nextOut = going.map(goesOutOn).filter(Boolean).filter((d) => d >= today).sort()[0] || null;
  return { moves, yours, claude, stuck: claude.filter((c) => moves.get(c.id).stuck), going, nextOut, posted: postedWeek.map((p) => p.card), scored, cadence: cad };
}
