import assert from "node:assert/strict";
import { phoneAppRedirect, wantsFullOs } from "../src/lib/phoneApp.js";

const phone = { shortSide: 390 };
assert.equal(phoneAppRedirect({ ...phone, path: "/" }), "/scan");
assert.equal(phoneAppRedirect({ ...phone, path: "" }), "/scan");
assert.equal(phoneAppRedirect({ ...phone, path: "/", hash: "#access_token=x" }), "/scan#access_token=x");
assert.equal(phoneAppRedirect({ shortSide: 430, path: "/" }), "/scan");
console.log("ok   a phone opens the phone screens, in the browser or the home-screen app");

assert.equal(phoneAppRedirect({ ...phone, path: "/scan" }), null);
assert.equal(phoneAppRedirect({ ...phone, path: "/scan/" }), null);
assert.equal(phoneAppRedirect({ ...phone, path: "/auth/callback" }), null);
assert.equal(phoneAppRedirect({ ...phone, path: "/r/abc123" }), null);
console.log("ok   the phone app, the sign-in return and shared pages stay put");

assert.equal(phoneAppRedirect({ ...phone, path: "/", search: "?task=t_1" }), null);
assert.equal(phoneAppRedirect({ ...phone, path: "/", search: "?card=abc" }), null);
console.log("ok   a link to one project or card opens it in the full OS");

assert.equal(phoneAppRedirect({ ...phone, path: "/", search: "?full=1" }), null);
assert.equal(phoneAppRedirect({ ...phone, path: "/", fullOs: true }), null);
assert.equal(wantsFullOs("?full=1"), true);
assert.equal(wantsFullOs(""), false);
console.log("ok   Full OS keeps the desktop in that tab");

assert.equal(phoneAppRedirect({ shortSide: 820, path: "/" }), null);
assert.equal(phoneAppRedirect({ shortSide: 1080, path: "/" }), null);
assert.equal(phoneAppRedirect({ shortSide: 0, path: "/" }), null);
console.log("ok   iPads and computers keep the full OS");
