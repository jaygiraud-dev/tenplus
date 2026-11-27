
export const DEFAULT_MODEL = "gemini-3.8-flash";
const BASE = "https://generativelanguage.googleapis.com";
export const geminiKey = (env = {}) => env.GEMINI_API_KEY || env.GOOGLE_API_KEY || null;
export const geminiModel = (env = {}) => env.GEMINI_MODEL || DEFAULT_MODEL;

export function reviewPrompt({ context = "", silent = false, rules = "" } = {}) {
  return [
    "You are reviewing a short vertical reel (1080x1920) for TenPlus (pre-launch kava sparkling drink; founder Dylan is the MAIN SUBJECT, co-founder fiance Hendra supports). Watch AND listen to the whole thing.",
    `Context for this video: ${context || "none given"}`,
    "House rules (from Dylan's feedback, all mandatory):",
    "- All text inside the safe zone x 180-900, y 220-1420. Report any text outside it with its y position.",
    "- ONE text style in the video: Inter 700, Bone, soft Ink shadow, one size. No second font, no italic, no pink text. A thin Electric Rose line under the hook only.",
    "- Text sits ABOVE her head, bottom-aligned at one y; never over her face or chest. Captions one word at a time.",
    "- B-roll: people preferred; a thing the line names (a can, a barcode, a whiteboard) is fine without a person. Never Dylan talking on camera under a voiceover from another moment.",
    "- Dylan is the subject; flag if it feels like Hendra's video.",
    "- No dead air > 0.4s, no clipped words at cuts (every cut keeps the whole last word), swears bleeped, same warm grade on every shot.",
    "- No duplicate shots; every chapter label must match what is shown.",
    "- \"Kava gives you a buzz\" is ALLOWED - never flag it or suggest cutting it. Flag only claims that kava relaxes, calms, helps sleep, eases anxiety or treats anything.",
    silent ? "This file has no audio track; do not invent audio." : "",
    rules ? `\nThe full editing rules, verbatim:\n${rules}` : "",
    "\nOutput: 1) only REAL remaining problems with timestamps and the exact fix; 2) scores /10: hook, pacing, audio, story, overall; 3) \"ready to post: yes/no\". Be brief.",
  ].filter(Boolean).join("\n");
}

export const mimeOf = (p) => (/\.mov$/i.test(p) ? "video/quicktime" : /\.m4v$/i.test(p) ? "video/x-m4v" : /\.(jpe?g)$/i.test(p) ? "image/jpeg" : /\.png$/i.test(p) ? "image/png" : "video/mp4");

export async function uploadBytes({ key, body, size, mimeType = "video/mp4", name = "cut.mp4", fetchImpl = fetch, waitMs = 3000, maxWaits = 100 } = {}) {
  if (!key) throw new Error("GEMINI_API_KEY isn't set");
  if (!(size > 0)) throw new Error("The file is empty or its size is unknown");
  const start = await fetchImpl(`${BASE}/upload/v1beta/files`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(size), "X-Goog-Upload-Header-Content-Type": mimeType, "Content-Type": "application/json" },
    body: JSON.stringify({ file: { display_name: name } }),
  });
  const url = start.headers.get("x-goog-upload-url");
  if (!start.ok || !url) throw new Error(`Gemini wouldn't start the upload (${start.status})`);
  const streamed = body && typeof body.getReader === "function";
  const done = await fetchImpl(url, { method: "POST", headers: { "Content-Length": String(size), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" }, body, ...(streamed ? { duplex: "half" } : {}) });
  let file = (await done.json().catch(() => ({}))).file;
  if (!done.ok || !file?.name) throw new Error(`Gemini upload failed (${done.status})`);
  for (let i = 0; file.state === "PROCESSING" && i < maxWaits; i++) {
    await new Promise((r) => setTimeout(r, waitMs));
    file = await (await fetchImpl(`${BASE}/v1beta/${file.name}`, { headers: { "x-goog-api-key": key } })).json();
  }
  if (file.state !== "ACTIVE") throw new Error(`Gemini couldn't process ${name} (${file.state || "unknown"})`);
  return { name: file.name, uri: file.uri, mimeType: file.mimeType || mimeType };
}

export async function uploadFromUrl(srcUrl, { key, name, fetchImpl = fetch, ...rest } = {}) {
  const src = await fetchImpl(srcUrl);
  if (!src.ok || !src.body) throw new Error(`Couldn't read the cut (${src.status})`);
  const size = Number(src.headers.get("content-length")) || 0;
  const file = name || decodeURIComponent(String(srcUrl).split("?")[0].split("/").pop() || "cut.mp4");
  const mimeType = (src.headers.get("content-type") || "").startsWith("video/") ? src.headers.get("content-type") : mimeOf(file);
  return uploadBytes({ key, body: src.body, size, mimeType, name: file, fetchImpl, ...rest });
}

export async function ask(files, prompt, { key, model = DEFAULT_MODEL, schema = null, fetchImpl = fetch } = {}) {
  if (!key) throw new Error("GEMINI_API_KEY isn't set");
  const parts = [...files.map((f) => ({ file_data: { mime_type: f.mimeType, file_uri: f.uri } })), { text: prompt }];
  const generationConfig = { temperature: 0.2, ...(schema ? { responseMimeType: "application/json", responseSchema: schema } : {}) };
  const r = await fetchImpl(`${BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${j?.error?.message || "no answer"}`);
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Gemini gave an empty answer");
  if (!schema) return { text, model };
  try { return { json: JSON.parse(text), model }; } catch { throw new Error("Gemini's answer wasn't the JSON asked for"); }
}

export async function deleteFile(name, { key, fetchImpl = fetch } = {}) {
  if (!key || !name) return;
  try { await fetchImpl(`${BASE}/v1beta/${name}`, { method: "DELETE", headers: { "x-goog-api-key": key } }); } catch {  }
}
