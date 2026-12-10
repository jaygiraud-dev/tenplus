#!/usr/bin/env node
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SET = JSON.parse(arg("--set", "{}"));
const RUNS = arg("--runs") ? JSON.parse(arg("--runs")) : null;
const FROM = Number(arg("--from", 13)), TO = Number(arg("--to", 36));
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY not set"); process.exit(1); }
const ROOT = "/opt/pw-browsers";
const dir = existsSync(ROOT) ? readdirSync(ROOT).find((d) => /^chromium-\d+$/.test(d)) : null;
const exe = dir ? [`${ROOT}/${dir}/chrome-linux/chrome`, `${ROOT}/${dir}/chrome-linux64/chrome`].find(existsSync) : null;

const REPO = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({ root: REPO, configFile: REPO + "vite.config.js", logLevel: "error", server: { port: 5231, strictPort: false, hmr: false } });
await vite.listen();
const base = `http://localhost:${vite.config.server.port}/`;
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "hendra@gherbal.com", app_metadata: {}, user_metadata: {} };
const session = { access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user };

const patchSettings = (rows) => rows.map((r) => {
  if (r.key === "growth_engine_drivers" && Object.keys(SET).length) return { ...r, txt: JSON.stringify({ ...JSON.parse(r.txt || "{}"), ...SET }) };
  if (r.key === "production_run_overrides" && RUNS) return { ...r, txt: JSON.stringify(RUNS) };
  return r;
});
await page.route(/supabase\.co/, async (r) => {
  const url = r.request().url(), method = r.request().method();
  if (url.includes("/auth/v1/user")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
  if (url.includes("/auth/v1/")) return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  if (url.includes("/realtime/")) return r.abort();
  if (!url.includes("/rest/v1/")) return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  if (method !== "GET" && method !== "HEAD") return r.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  const path = url.split("/rest/v1/")[1];
  const headers = { ...r.request().headers(), apikey: SUPABASE_SERVICE_KEY, authorization: `Bearer ${SUPABASE_SERVICE_KEY}` };
  delete headers.host;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
  let body = await res.text();
  if (path.startsWith("finance_settings") && res.ok) { try { const j = JSON.parse(body); body = JSON.stringify(Array.isArray(j) ? patchSettings(j) : patchSettings([j])[0]); } catch {  } }
  return r.fulfill({ status: res.status, contentType: res.headers.get("content-type") || "application/json", headers: { "content-range": res.headers.get("content-range") || "" }, body });
});
page.on("websocket", () => {});
await page.goto(base);
await page.evaluate(({ s }) => {
  for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k);
  localStorage.setItem("sb-your-project-ref-auth-token", JSON.stringify(s));
  localStorage.setItem("tenplus_user", "hendra");
  localStorage.setItem("tenplus_active_tab", "powerman");
  localStorage.setItem("tenplus_pd_layer", "financial");
  localStorage.setItem("tenplus_pd_financial_sub", "growth");
}, { s: session });
await page.goto(base);
const got = await page.waitForFunction(() => window.__geProj && window.__geProj.rows && window.__geProj.rows.length > 20, null, { timeout: 60000 }).then(() => true, () => false);
if (!got) { console.error("The Growth Engine didn't load."); await browser.close(); await vite.close(); process.exit(1); }
await page.waitForTimeout(3000);
const out = await page.evaluate(({ FROM, TO }) => {
  const p = window.__geProj;
  const pick = (r) => ({ m: r.m, cash: Math.round(r.cash), net: Math.round(r.net), d2cRev: Math.round(r.d2cRev), wsRev: Math.round(r.wsRev), prodCash: Math.round(r.prodCash), matCash: Math.round(r.matCash), copackCash: Math.round(r.copackCash), opex: Math.round(r.opex), payroll: Math.round(r.payroll || 0), adSpend: Math.round(r.adSpend || 0), travel: Math.round(r.travel || 0), eventCash: Math.round(r.eventCash || 0), finIn: Math.round(r.finIn || 0), canInv: Math.round(r.canInv), shortCans: Math.round(r.shortCans), doors: Math.round(r.doors || 0), demand: Math.round(r.demandCans || 0), served: r.served ?? 1, lostRev: Math.round(r.lostRev || 0), rawMatInv: Math.round(r.rawMatInv || 0) });
  const rows = p.rows.filter((r) => r.m >= FROM && r.m <= TO).map(pick);
  const low = rows.reduce((a, r) => (r.cash < a.cash ? r : a), rows[0]);
  return { minCash: Math.round(p.minCash ?? low.cash), low: { m: low.m, cash: low.cash }, shortfall: Math.round(p.shortfallTotal), firstShortMonth: p.firstShortMonth, runMonths: p.runMonths, rows };
}, { FROM, TO });
console.log(JSON.stringify(out));
await browser.close();
await vite.close();
