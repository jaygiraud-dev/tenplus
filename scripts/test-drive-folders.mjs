import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { folderSafeName, vendorFolderClash, findFolder, findPath } = require("../netlify/functions/_lib/drive-folders.js");
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log("  ✓", msg); else { fails++; console.log("  ✗", msg); } };

console.log("folder names");
ok(folderSafeName("Dörfler") === "Dörfler", "keeps the ö (was \"Dhler\")");
ok(folderSafeName("NV Nutra / Monterey Bay Herb Co.") === "NV Nutra / Monterey Bay Herb Co.", "keeps / and .");
ok(folderSafeName("Saffron Flavors & Fragrances") === "Saffron Flavors & Fragrances", "keeps &");
ok(folderSafeName("A\"B*C?") === "ABC", "drops quote, star, question mark");
ok(folderSafeName("  Orchid   Tonghai (Lifeline) ") === "Orchid Tonghai (Lifeline)", "collapses spaces");

console.log("Suppliers-parent guard");
const suppliers = [
  { id: "dorfler", name: "Dörfler", drive_folder_id: "12Hy" },
  { id: "saffron", name: "Saffron Flavors & Fragrances", drive_folder_id: "15yv" },
  { id: "greenfield", name: "Greenfield Associates" },
];
ok(vendorFolderClash("12Hy", "Dörfler", suppliers) === "Dörfler", "a card's own folder is refused");
ok(vendorFolderClash("new1", "Dorfler", suppliers) === "Dörfler", "a folder named like a vendor is refused (Dorfler ≈ Dörfler) — the 2026-08-19 case");
ok(vendorFolderClash("new2", "Saffron", suppliers) === "Saffron Flavors & Fragrances", "a vendor's first word is refused");
ok(vendorFolderClash("root", "Suppliers", suppliers) === null, "the Suppliers folder passes");
ok(vendorFolderClash("root", null, suppliers) === null, "an unreadable name falls back to the id check only");

console.log("never make a folder");
const tree = {
  root: [{ id: "OPS", name: "OPERATIONS", createdTime: "2025-01-01" }, { id: "dupOps", name: "Operations", createdTime: "2026-06-18" }],
  OPS: [{ id: "VEN", name: "Vendors", createdTime: "2025-01-02" }, { id: "REC", name: "Receipts", createdTime: "2025-01-03" }],
  REC: [{ id: "Y26", name: "2026", createdTime: "2026-01-01" }],
};
const creates = [];
const fakeDrive = { files: {
  list: async ({ q }) => ({ data: { files: tree[(q.match(/^'([^']+)' in parents/) || [])[1]] || [] } }),
  create: async (args) => { creates.push(args); return { data: { id: "NEW" } }; },
} };
ok((await findFolder(fakeDrive, "root", "Operations"))?.id === "OPS", "\"Operations\" finds OPERATIONS (capitals don't matter), the oldest of the two");
ok((await findFolder(fakeDrive, "OPS", "vendors"))?.id === "VEN", "\"vendors\" finds Vendors");
const deep = await findPath(fakeDrive, "root", ["Operations", "Receipts", "2026", "2026-10"]);
ok(deep?.id === "Y26" && deep.depth === 3, "a receipt path stops at the deepest folder that exists (2026), no 2026-10 made");
ok((await findPath(fakeDrive, "root", ["Finance", "Receipts"])) === null, "a path whose first folder is missing → null");
ok(creates.length === 0, "finding never creates");

const FOLDER_WRITE = /mimeType\s*:\s*(FOLDER_MIME|["'`]application\/vnd\.google-apps\.folder["'`])/g;
const offenders = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (/node_modules|dist|\.git/.test(path)) continue;
    if (statSync(path).isDirectory()) { walk(path); continue; }
    if (!/\.(m?js|jsx|cjs)$/.test(name) || /^test-/.test(name)) continue;
    const n = (readFileSync(path, "utf8").match(FOLDER_WRITE) || []).length;
    if (n) offenders.push(`${path}:${n}`);
  }
};
["netlify", "src", "scripts"].forEach(walk);
ok(JSON.stringify(offenders) === JSON.stringify(["netlify/functions/drive.js:1"]), `only drive.js mkdir makes a folder (found: ${offenders.join(", ") || "none"})`);
const driveSrc = readFileSync("netlify/functions/drive.js", "utf8");
ok(!/case "(ensure_path|sync_vendor_folders)"/.test(driveSrc), "the Operations/vendors builders are gone");

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
