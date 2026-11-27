import assert from "node:assert/strict";
import { taskMeta, taskMetaLine } from "../src/lib/taskMeta.js";
import { stampChanged } from "../src/lib/ganttPatch.js";

const now = new Date(2026, 10, 13, 16, 42).getTime();
const [added] = stampChanged([], [{ id: "x", name: "A" }], now, "dylan");
assert.equal(added.ca, now); assert.equal(added.cb, "dylan"); assert.equal(added.ub, "dylan");
const [changed] = stampChanged([added], [{ ...added, name: "B" }], now + 60000, "hendra");
assert.equal(changed.cb, "dylan"); assert.equal(changed.ca, now); assert.equal(changed.ub, "hendra");
const [same] = stampChanged([changed], [changed], now + 120000, "dylan");
assert.equal(same.ub, "hendra");
const [server] = stampChanged([], [{ id: "y", name: "C", src: "mail" }], now, null);
assert.equal(server.cb, undefined);
console.log("ok   stampChanged records created and updated by");

assert.deepEqual(taskMeta({ id: "t_1794253370384_osw9", src: "chat", u: now }).createdBy, "Claude");
assert.equal(taskMeta({ id: "t_1794253370384_osw9" }).createdAt, 1794253370384);
assert.equal(taskMeta({ id: "pv2_x", src: "plan-v2" }).createdBy, "the launch plan import");
assert.equal(taskMeta({ id: "pv2_x" }).createdAt, null);

const line = taskMetaLine(changed);
assert.match(line, /^Created by Dylan · Nov 13, 2026 · Last updated Nov 13, 4:43 PM by Hendra$/);
assert.equal(taskMetaLine({ id: "z" }), "Created: not recorded");
console.log("ok   the created / updated line");
