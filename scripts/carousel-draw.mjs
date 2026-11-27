import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { LOOK, slidesOf, slideChecks, carouselChecks, lastSlideOf } from "../src/lib/carouselLook.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const TenPlus = process.env.TENPLUS_DIR || resolve(REPO, "../..");
const args = process.argv.slice(2);
const flag = (k) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : null; };
const flags = (k) => args.flatMap((a, i) => (a === k && args[i + 1] ? [args[i + 1]] : []));
const die = (m) => { console.error(m); process.exit(1); };
const apply = args.includes("--apply");

const fonts = flag("--fonts") || join(TenPlus, "Brand/fonts");
const yunet = flag("--yunet") || join(TenPlus, "Claude outputs/video-pipeline/yunet.onnx");
const grade = flag("--grade") || join(TenPlus, "Claude outputs/video-pipeline/grade.txt");
const wordmark = flag("--wordmark") || join(TenPlus, "Brand/Logos/TenPlus-Logo-Bone.png");
if (!existsSync(join(fonts, "Inter"))) die(`Brand fonts not found in ${fonts} (pass --fonts <dir>)`);

let card, db = null;
if (flag("--fixture")) card = JSON.parse(readFileSync(flag("--fixture"), "utf8"));
else {
  const key = flag("--card") || die("--card <id> is required (or --fixture <card.json>)");
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("Run it through Tools/os-run.sh (no database key)");
  const { createClient } = await import("@supabase/supabase-js");
  db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { data, error } = await db.from("content_cards").select("*").eq(/^[0-9a-f-]{36}$/i.test(key) ? "id" : "studio_id", key).maybeSingle();
  if (error || !data) die(`No card ${key}`);
  card = data;
}
if (card.format_id && card.format_id !== "photo-carousel") die(`"${card.title}" isn't a photo carousel`);
const slides = slidesOf(card);
if (!slides.length) die(`"${card.title}" has no slides yet (map them on Plan the slides)`);

const slug = String(card.title || "carousel").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const day = new Date().toISOString().slice(0, 10);
const out = resolve(flag("--out") || join(TenPlus, "Content/edits", `${day}_carousel_${slug}`));
const work = join(out, "_photos");
mkdirSync(work, { recursive: true });

const overrides = Object.fromEntries(flags("--photo").map((p) => { const m = p.match(/^(\d+)=(.+)$/) || die(`--photo takes N=file, not ${p}`); return [Number(m[1]), resolve(m[2])]; }));
async function localPhoto(s) {
  if (overrides[s.n]) return existsSync(overrides[s.n]) ? overrides[s.n] : die(`No file ${overrides[s.n]}`);
  const p = s.photo?.path;
  if (!p) return null;
  for (const c of [p, join(TenPlus, p)]) if (existsSync(c)) return resolve(c);
  const file = join(work, `slide-${s.n}${extname(p.split("?")[0]) || ".jpg"}`);
  if (/^https?:\/\//i.test(p)) {
    const r = await fetch(p);
    if (!r.ok) die(`Slide ${s.n}: couldn't fetch its photo (${r.status})`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    return file;
  }
  if (!db) die(`Slide ${s.n}: photo ${p} is in storage; run without --fixture`);
  const { data, error } = await db.storage.from("content-media").download(p);
  if (error) die(`Slide ${s.n}: couldn't download ${p}: ${error.message}`);
  writeFileSync(file, Buffer.from(await data.arrayBuffer()));
  return file;
}

const lastMode = flag("--last") || lastSlideOf(card);
if (!["ink", "photo", "both"].includes(lastMode)) die("--last is ink, photo or both");
const jobs = [];
for (const s of slides) {
  const photo = await localPhoto(s);
  const base = { n: s.n, kind: s.kind, title: s.title, line: s.line, photo };
  if (s.kind === "last" && lastMode === "both") {
    jobs.push({ ...base, last: "ink", file: `${String(s.n).padStart(2, "0")}-last-ink.png` });
    if (photo) jobs.push({ ...base, last: "photo", file: `${String(s.n).padStart(2, "0")}-last-photo.png` });
    else console.log(`! Slide ${s.n}: no photo for the last slide, so only the plain Ink version is drawn`);
  } else jobs.push({ ...base, last: s.kind === "last" ? lastMode : undefined, file: `${String(s.n).padStart(2, "0")}-${s.kind}.png` });
}

const spec = join(out, "spec.json");
writeFileSync(spec, JSON.stringify({ fonts, yunet, grade, wordmark, out_dir: out, look: LOOK, slides: jobs, sheet: "phone-proof.png" }, null, 1));
const run = spawnSync("python3", [join(HERE, "carousel_draw.py"), spec], { encoding: "utf8", maxBuffer: 1 << 26 });
if (run.status !== 0) die("Drawing failed:\n" + (run.stderr || run.stdout));
const drawn = run.stdout.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

console.log(`${card.title}\n${out}\n`);
for (const d of drawn) {
  const s = slides.find((x) => x.n === d.n);
  const job = jobs.find((j) => join(out, j.file) === d.file);
  const marks = slideChecks(s, { lastSlide: job?.last || "ink" });
  const ok = marks.every((m) => m.state === "ok") && !d.warn.length;
  console.log(`${ok ? "✓" : "!"} ${d.file.split("/").pop()}  ${s.title ? "“" + s.title + "”" : "(no words)"}`);
  for (const m of marks) if (m.state !== "ok") console.log(`     ! ${m.why}`);
  for (const w of d.warn) console.log(`     ! ${w}`);
  for (const n of d.notes) console.log(`     · ${n}`);
}
const post = carouselChecks(card).filter((c) => c.state !== "ok" && !c.slide);
for (const c of post) console.log(`${c.state === "wait" ? "·" : "!"} ${c.text}${c.why ? ": " + c.why : ""}`);
console.log(`\nPhone-size proof: ${join(out, "phone-proof.png")}`);

if (!apply) { console.log("Dry run. Add --apply --label v1 to put these on the card."); process.exit(0); }
if (lastMode === "both") die("Pick one last slide (--last ink or --last photo) before --apply");
if (!db) die("--apply needs the database (not --fixture)");
const label = flag("--label") || die("--label <v1> is required with --apply");
const files = drawn.map((d) => d.file);
const up = spawnSync("node", ["--no-warnings", join(HERE, "content-cut.mjs"), "slides", "--card", card.id, "--label", label, "--files", ...files, "--apply"], { stdio: "inherit", env: process.env });
process.exit(up.status ?? 1);
