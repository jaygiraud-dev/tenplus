import { readFileSync } from "node:fs";
const T = JSON.parse(readFileSync(new URL("./db.json", import.meta.url), "utf8"));
const q = (rows) => { const b = { select: () => b, eq: (k, v) => q(rows.filter((r) => r[k] === v)), in: (k, vs) => q(rows.filter((r) => vs.includes(r[k]))), order: () => b, limit: () => b, range: (a, z) => q(rows.slice(a, z + 1)), maybeSingle: async () => ({ data: rows[0] || null }), then: (ok) => ok({ data: rows }), update: () => { throw new Error("write in a test"); }, insert: () => { throw new Error("write in a test"); } }; return b; };
export const createClient = () => ({ from: (t) => q(T[t] || []), storage: { from: (bucket) => ({ getPublicUrl: (p) => ({ data: { publicUrl: `https://db.test/${bucket}/${p}` } }) }) } });
