export const W = 1080, H = 1920, FPS = 30;
export const SAFE = { x0: 180, x1: 900, y0: 220, y1: 1420 };
export const BONE = "&H00EBF0F5", INK = "&H00181111", ROSE = "0xE8175D";
export const clampY = (y) => Math.max(SAFE.y0 + 80, Math.min(SAFE.y1, Math.round(Number(y) || 520)));

const t2ass = (s) => { const cs = Math.max(0, Math.round(s * 100)); const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, sec = Math.floor(cs / 100) % 60; return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`; };
const esc = (t) => String(t).replace(/[{}\\]/g, "").replace(/\n/g, " ");

export function assFile({ words = [], hook = null, y = 520, font = "Manrope", size = 84 } = {}) {
  const yy = clampY(y), marginV = H - yy;
  const lines = [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${W}`, `PlayResY: ${H}`, "WrapStyle: 0", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Word,${font},${size},${BONE},${BONE},${INK},&H64111111,-1,0,0,0,100,100,0,0,1,0,3,2,${SAFE.x0},${W - SAFE.x1},${marginV},1`,
    `Style: Hook,${font},${size},${BONE},${BONE},${INK},&H64111111,-1,0,0,0,100,100,0,0,1,0,3,2,${SAFE.x0},${W - SAFE.x1},${marginV},1`,
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const hookUntil = hook?.text ? Math.max(0.5, Number(hook.until) || 3) : 0;
  if (hookUntil) lines.push(`Dialogue: 1,${t2ass(0)},${t2ass(hookUntil)},Hook,,0,0,0,,${esc(hook.text)}`);
  for (const w of words) if (w.start >= hookUntil && w.end > w.start) lines.push(`Dialogue: 0,${t2ass(w.start)},${t2ass(w.end)},Word,,0,0,0,,${esc(w.word)}`);
  return lines.join("\n") + "\n";
}

export function ffmpegArgs(plan, files, outPath, { assPath = null, fontsDir = null, hookUntil = 0, captionY = 520 } = {}) {
  const clips = [...new Set([...(plan.segments || []).map((s) => s.clip), ...(plan.broll || []).map((b) => b.clip)])];
  const missing = clips.filter((c) => !files[c]);
  if (missing.length) throw new Error(`No file for ${missing.join(", ")}`);
  const idx = Object.fromEntries(clips.map((c, i) => [c, i]));
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}`;
  const f = [];
  (plan.segments || []).forEach((s, k) => {
    const i = idx[s.clip];
    f.push(`[${i}:v]trim=start=${s.start}:end=${s.end},setpts=PTS-STARTPTS,${fit}[v${k}]`);
    f.push(`[${i}:a]atrim=start=${s.start}:end=${s.end},asetpts=PTS-STARTPTS[a${k}]`);
  });
  const n = (plan.segments || []).length;
  f.push(`${Array.from({ length: n }, (_, k) => `[v${k}][a${k}]`).join("")}concat=n=${n}:v=1:a=1[base][aud]`);
  let last = "base";
  (plan.broll || []).forEach((b, k) => {
    const i = idx[b.clip], dur = b.end - b.start;
    f.push(`[${i}:v]trim=start=${b.start}:end=${b.end},setpts=PTS-STARTPTS+${b.at}/TB,${fit}[b${k}]`);
    f.push(`[${last}][b${k}]overlay=enable='between(t,${b.at},${(b.at + dur).toFixed(3)})':eof_action=pass[o${k}]`);
    last = `o${k}`;
  });
  if (hookUntil > 0) {
    const ry = clampY(captionY) + 12;
    f.push(`[${last}]drawbox=x=${(W - 120) / 2}:y=${ry}:w=120:h=5:color=${ROSE}:t=fill:enable='between(t,0,${hookUntil})'[hk]`);
    last = "hk";
  }
  if (assPath) {
    const sub = `subtitles=filename='${assPath.replace(/'/g, "\\'")}'${fontsDir ? `:fontsdir='${fontsDir}'` : ""}`;
    f.push(`[${last}]${sub}[vout]`);
    last = "vout";
  }
  return [
    "-y", "-hide_banner", "-loglevel", "error",
    ...clips.flatMap((c) => ["-i", files[c]]),
    "-filter_complex", f.join(";"),
    "-map", `[${last}]`, "-map", "[aud]",
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outPath,
  ];
}
