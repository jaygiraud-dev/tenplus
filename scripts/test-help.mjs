// Every page in the menu has help, and the ? panel finds it for the page that's open.
import { readFileSync } from "node:fs";
import { HELP, SETUP, helpKey, helpFor } from "../src/lib/helpContent.js";

let fail = 0;
const ok = (name, cond) => { if (!cond) { fail++; console.log("FAIL", name); } };

// TopNav.jsx is JSX, so read its page keys from the source rather than import it.
const nav = readFileSync(new URL("../src/components/TopNav.jsx", import.meta.url), "utf8");
const navBlock = nav.slice(nav.indexOf("export const NAV"), nav.indexOf("const QUIET"));
const keys = [...navBlock.matchAll(/\bk: "([a-z_]+)"/g)].map((m) => m[1]).filter((k) => !["powerman", "timeline"].includes(k));
ok("found the menu's pages", keys.length > 30);
const MOVED = new Set(["outreach", "retail_outreach", "press_outreach"]);
for (const k of keys) if (!MOVED.has(k)) ok(`help for ${k}`, helpFor(k));
ok("help for mail", helpFor("mail"));
ok("hidden screens land on their page's help", helpFor("costmap")?.key === "modelmap" && helpFor("production")?.key === "purchasing");
ok("finance page key", helpKey({ activeTab: "powerman", pdNav: { layer: "financial", sub: "budget" } }) === "budget");
ok("gantt view key", helpKey({ activeTab: "timeline", activeView: "list" }) === "list");
ok("top tab key", helpKey({ activeTab: "mail" }) === "mail");
ok("unknown page has none", helpFor("nope") === null && helpFor(null) === null);

const setupIds = new Set(SETUP.sections.map((s) => s.id));
for (const [k, p] of Object.entries(HELP)) {
  ok(`${k} has a title and sections`, p.title && p.sections.length > 0);
  for (const s of p.sections) ok(`${k}.${s.id} has steps`, s.id && s.title && s.items.length > 0 && s.items.every((t) => typeof t === "string" && t.length > 0));
  for (const id of p.needs) ok(`${k} needs a real setup section (${id})`, setupIds.has(id));
  const ids = p.sections.map((s) => s.id);
  ok(`${k} section ids are unique`, new Set(ids).size === ids.length);
}
ok("content explains Gemini and the editing worker", helpFor("content").needs.some((n) => n.id === "gemini") && helpFor("content").needs.some((n) => n.id === "worker"));
ok("setup names the Gemini key", SETUP.sections.find((s) => s.id === "gemini").items.join(" ").includes("GEMINI_API_KEY"));

if (fail) { console.log(fail + " failed"); process.exit(1); }
console.log("all passed");
