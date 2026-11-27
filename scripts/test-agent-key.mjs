#!/usr/bin/env node
import { createRequire } from "node:module";
import Module from "node:module";
const require = createRequire(import.meta.url);

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@supabase/supabase-js") return { createClient: () => ({ auth: { getUser: async () => ({ data: { user: null }, error: { message: "bad jwt" } }) } }) };
  return realLoad.call(this, request, ...rest);
};
const requireAuth = require("../netlify/functions/_lib/requireAuth.js");
Module._load = realLoad;

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const ev = (token) => ({ headers: token ? { authorization: `Bearer ${token}` } : {} });
const AGENT = "a".repeat(40), SERVICE = "service-key-for-tests";
Object.assign(process.env, { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_KEY: SERVICE, TENPLUS_AGENT_KEY: AGENT });

eq("agent key opens a function that opts in", (await requireAuth(ev(AGENT), { allowServiceKey: true }))?.id, "agent");
eq("agent key is refused where the function doesn't opt in", await requireAuth(ev(AGENT)), null);
eq("service key still works where opted in", (await requireAuth(ev(SERVICE), { allowServiceKey: true }))?.id, "service-role");
eq("a wrong key of the same length is refused", await requireAuth(ev("b".repeat(40)), { allowServiceKey: true }), null);
eq("a prefix of the agent key is refused", await requireAuth(ev(AGENT.slice(0, 39)), { allowServiceKey: true }), null);
eq("no header is refused", await requireAuth(ev(null), { allowServiceKey: true }), null);
process.env.TENPLUS_AGENT_KEY = "short-placeholder";
eq("an agent key under 32 characters is ignored", await requireAuth(ev("short-placeholder"), { allowServiceKey: true }), null);
delete process.env.TENPLUS_AGENT_KEY;
eq("unset agent key opens nothing", await requireAuth(ev(AGENT), { allowServiceKey: true }), null);

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
