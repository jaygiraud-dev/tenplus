import { W, H, FPS, clampY, assFile } from "./render.js";
import { liveHooks } from "../../src/lib/trialHooks.js";
import { isOneLiner } from "../../src/lib/contentCards.js";
import { pickedSound } from "../../src/lib/contentView.js";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");

export function oneLinerBrief(card) {
  const plan = isObj(card?.plan) ? card.plan : {};
  const sc = isObj(plan.script) ? plan.script : {};
  const ol = isObj(plan.one_liner) ? plan.one_liner : {};
  const shot = isObj(ol.shot) ? ol.shot : {};
  const noLine = ol.no_line === true;
  const main = noLine ? "" : str(isObj(sc.lines) ? sc.lines[0] : "");
  const lines = noLine ? [{ key: "main", label: "no words", text: "" }]
    : [{ key: "main", label: "her line", text: main }, ...liveHooks(sc).map((h) => ({ key: "hook" + String(h.label).replace(/^hook\s*/i, "").replace(/\s+/g, "").toLowerCase(), label: "Hook " + String(h.label).replace(/^hook\s*/i, ""), text: h.text }))];
  const s = pickedSound(card);
  const sound = s ? { name: s.name, artist: s.artist || null, start: str(plan.sound?.start) || null } : null;
  const takes = Array.isArray(plan.build?.takes) ? plan.build.takes : [];
  const holds = [];
  if (!isOneLiner(card)) holds.push("not a one-liner");
  if (!noLine && !main) holds.push("no line yet: write it on Line");
  if (!sound) holds.push("no sound picked: the cut is timed to it, pick it on Line");
  if (ol.make === "app") holds.push("filmed in the app: there is no clip to edit");
  return {
    card: card?.id || null, title: card?.title || "", lines, sound, holds, takes,
    shot: { what: str(Array.isArray(plan.shots) ? plan.shots[0]?.text : ""), where: str(shot.where), hit: str(shot.hit) },
    note: str(plan.build?.note),
  };
}

export const oneLinerPlanSchema = {
  type: "object",
  properties: {
    clip: { type: "string", description: "the file name of the take used" },
    start: { type: "number", description: "seconds into the take where the cut starts" },
    end: { type: "number", description: "seconds into the take where the cut ends" },
    song_from: { type: "string", description: "what of the song is heard at the cut's start, e.g. 'the chorus, ~0:23'" },
    hit_at: { type: "number", description: "seconds into the CUT where her move lands on the beat" },
    caption_y: { type: "number", description: "y (0-1920, 1080x1920 frame) of the bottom of the text: above her head, never on her face" },
    note: { type: "string", description: "one plain line on anything Dylan should know" },
  },
  required: ["clip", "start", "end", "hit_at", "caption_y"],
};
export function oneLinerPlanPrompt(brief, clipNames, rules = "") {
  const s = brief.sound;
  return [
    "You are editing a TenPlus one-liner: ONE continuous piece of one clip, one line of text on screen, a song added later in the app.",
    `Takes: ${clipNames.join(", ")}. Pick the best one.`,
    `She filmed with the song playing out loud: "${s?.name || "the song"}"${s?.artist ? " by " + s.artist : ""}. ${s?.start ? `The part to use starts at ${s.start} in the song.` : "Use the strongest part (the drop or the chorus)."}`,
    "Start the cut where that part of the song begins in the clip's audio, so when the song is added in the app at that point it lines up.",
    brief.shot.hit ? `Her move ("${brief.shot.hit}") must land on a beat. Say where, in seconds into the cut.` : "Say where in the cut the strongest move lands on a beat.",
    "The cut is 5 to 10 seconds. No dead air at the start. Never cut her move in half.",
    brief.shot.what ? `The shot: ${brief.shot.what}` : "",
    brief.note ? `Her note for the editor: ${brief.note}` : "",
    "Give caption_y: the bottom of the text block, above her head for the whole cut (never over her face), inside y 300-1420.",
    rules ? "House rules:\n" + rules : "",
  ].filter(Boolean).join("\n");
}

export function oneLinerCheck(plan, clipNames = []) {
  const out = [];
  if (!isObj(plan)) return [{ kind: "no_plan", detail: "no plan" }];
  const st = Number(plan.start), en = Number(plan.end), len = en - st;
  if (clipNames.length && !clipNames.includes(plan.clip)) out.push({ kind: "bad_clip", detail: `no take called ${plan.clip}` });
  if (!(Number.isFinite(st) && Number.isFinite(en) && st >= 0 && en > st)) out.push({ kind: "bad_segment", detail: "the end isn't after the start" });
  else if (len < 3 || len > 12) out.push({ kind: "length", detail: `${len.toFixed(1)} s long: a one-liner is 5 to 10 s` });
  const hit = Number(plan.hit_at);
  if (len > 0 && Number.isFinite(hit) && (hit < 0 || hit > len)) out.push({ kind: "hit_outside", detail: `the move at ${hit}s is outside the cut` });
  return out;
}

export function oneLinerRenders(brief, label) {
  return brief.lines.map((l) => ({ ...l, label: l.key === "main" ? label : `${label}-${l.key}` }));
}
export function oneLinerAss(text, duration, y) {
  if (!str(text)) return null;
  return assFile({ words: [{ word: str(text), start: 0, end: Math.max(0.5, Number(duration) || 0) }], y: clampY(y) });
}
export function oneLinerFfmpegArgs(file, plan, outPath, { assPath = null, fontsDir = null } = {}) {
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}`;
  const sub = assPath ? `,subtitles=filename='${assPath.replace(/'/g, "\\'")}'${fontsDir ? `:fontsdir='${fontsDir}'` : ""}` : "";
  return [
    "-y", "-hide_banner", "-loglevel", "error",
    "-ss", String(plan.start), "-to", String(plan.end), "-i", file,
    "-vf", fit + sub, "-an",
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outPath,
  ];
}

export function crosspostPlan(card) {
  const s = pickedSound(card);
  const raw = (() => {
    if (!s) return null;
    const a = isObj(card?.audio) ? card.audio : {};
    const all = [...(Array.isArray(a.ig) ? a.ig : []), ...(Array.isArray(a.tiktok) ? a.tiktok : [])].filter(isObj);
    return all.find((p) => str(p.name).toLowerCase() === str(s.name).toLowerCase()) || null;
  })();
  const fb = !s ? { how: "swap", why: "no song picked" } : s.state === "commercial" ? { how: "copy", why: "a Commercial sound: Meta's library covers Facebook" }
    : { how: "swap", why: s.state === "not" ? "not a Commercial sound" : "not checked as Commercial" };
  const yt = s && raw?.yt_ok === true ? { how: "copy", why: "confirmed for YouTube" } : { how: "swap", why: s ? "Instagram's licence doesn't cover YouTube" : "no song picked" };
  const ol = isObj(card?.plan?.one_liner) ? card.plan.one_liner : {};
  const cut = (card?.versions || [])[0] || null;
  const source = ol.make === "app" || !cut
    ? { kind: "posted_reel", text: "No cut file: fetch the posted reel's video (apify/instagram-scraper, its videoUrl) and use that." }
    : { kind: "cut", text: `The cut on the card (${cut.label || "newest"}), with the song muxed on.` };
  return { song: s ? { name: s.name, artist: s.artist || null, start: str(card?.plan?.sound?.start) || null } : null, youtube: yt, facebook: fb, source };
}
export function crosspostPatch(plan, platform, { song, how }, at) {
  if (!["youtube", "facebook"].includes(platform) || !str(song) || !["copied", "swapped"].includes(how)) return null;
  const p = isObj(plan) ? plan : {};
  const ol = isObj(p.one_liner) ? p.one_liner : {};
  const xp = isObj(ol.crosspost) ? ol.crosspost : {};
  return { ...p, one_liner: { ...ol, crosspost: { ...xp, [platform]: { song: str(song), how, at } } } };
}
