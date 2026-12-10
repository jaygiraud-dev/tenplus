import { folderLink, shareSummary, shareError, MY_DRIVE_LINK } from "../src/lib/driveShare.js";
import { readFileSync } from "node:fs";

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log("  ✓", msg); else { fails++; console.log("  ✗", msg); } };

console.log("the link");
ok(folderLink("root") === MY_DRIVE_LINK, "My Drive's root opens My Drive");
ok(folderLink("abc") === "https://drive.google.com/drive/folders/abc", "a folder without Drive's link gets the folders address");
ok(folderLink("abc", "https://drive.google.com/drive/folders/abc?usp=x") === "https://drive.google.com/drive/folders/abc?usp=x", "Drive's own link wins");
ok(folderLink("abc", "javascript:alert(1)") === "https://drive.google.com/drive/folders/abc", "a link that isn't Drive's is never used");

console.log("who can open it");
const owner = { id: "p1", type: "user", role: "owner" };
const dylan = { id: "p2", type: "user", role: "writer" };
let s = shareSummary([owner, dylan], { id: "f1", capabilities: { canShare: true } });
ok(s.access === "restricted" && s.canToggle && s.line === "Only people added to it can open it (2 people).", "restricted folder: people counted, can be opened up");
s = shareSummary([owner, { id: "anyoneWithLink", type: "anyone", role: "reader" }], { id: "f1" });
ok(s.access === "anyone" && s.line === "Anyone with the link can view." && s.anyoneIds[0] === "anyoneWithLink", "anyone with the link: removable");
s = shareSummary([{ id: "d", type: "domain", role: "writer", domain: "mytenplus.com" }], { id: "f1" });
ok(s.access === "domain" && s.line === "Anyone at mytenplus.com with the link can edit.", "domain sharing reads the domain");
s = shareSummary([{ id: "a", type: "anyone", role: "reader", permissionDetails: [{ inherited: true }] }], { id: "f2", driveId: "sd1" });
ok(s.access === "anyone" && s.inherited && !s.canToggle && /folder above/.test(s.why), "inherited link sharing can't be turned off here");

console.log("where it can't be turned on");
s = shareSummary([], { id: "root" });
ok(!s.canToggle && /My Drive/.test(s.why) && s.line === "Only you.", "My Drive's root");
s = shareSummary([owner], { id: "sd1", driveId: "sd1" });
ok(!s.canToggle && /shared drive/.test(s.why), "a shared drive's root");
s = shareSummary([owner], { id: "f1", capabilities: { canShare: false } });
ok(!s.canToggle && /can't change sharing/.test(s.why), "no canShare");

console.log("Drive's refusals");
ok(/outside TenPlus/.test(shareError("publishOutNotPermitted Sharing outside the domain is not allowed")), "shared drive blocks outside sharing");
ok(/can't change sharing/.test(shareError("insufficientFilePermissions The user does not have sufficient permissions")), "no permission");
ok(shareError("Something else") === "Something else", "anything else as Drive said it");

console.log("wiring");
const fn = readFileSync(new URL("../netlify/functions/drive.js", import.meta.url), "utf8");
ok(/case "share_link"/.test(fn) && /type: "anyone", role: "reader", allowFileDiscovery: false/.test(fn), "share_link adds a view-only, unlisted anyone permission");
ok(/if \(!before\.canToggle\) return resp\(400/.test(fn), "the server refuses where the screen does");
const ui = readFileSync(new URL("../src/components/drive/ShareFolderDialog.jsx", import.meta.url), "utf8");
ok(/setAsk\("on"\)/.test(ui) && /Turn it on\?/.test(ui), "turning it on asks first");

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
