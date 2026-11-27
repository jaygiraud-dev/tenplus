#!/usr/bin/env node

import { createRequire } from "node:module";
import Module from "node:module";

const require = createRequire(import.meta.url);

const SERVICE_KEY = "service-key-for-tests";
const USER_TOKEN = "signed-in-user-token";
process.env.GOOGLE_CLIENT_ID = "client";
process.env.GOOGLE_CLIENT_SECRET = "secret";
process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY = "anon";
process.env.SUPABASE_SERVICE_KEY = SERVICE_KEY;

const gmailCalls = [];

const supabaseStub = {
  createClient: () => ({
    auth: {
      getUser: async (token) => token === USER_TOKEN
        ? { data: { user: { id: "u1", email: "hendra@mytenplus.com" } }, error: null }
        : { data: { user: null }, error: { message: "invalid JWT" } },
    },
    from: () => ({
      select: () => ({
        eq: (_col, key) => ({
          maybeSingle: async () => ({
            data: key.startsWith("gmail_refresh_token_") ? { value: "refresh" }
                : key.startsWith("gmail_email_") ? { value: "hendra@mytenplus.com" } : null,
          }),
        }),
      }),
    }),
  }),
};

const googleStub = {
  google: {
    auth: { OAuth2: class { setCredentials() {} } },
    gmail: () => ({
      users: {
        drafts: {
          create: async () => { gmailCalls.push("create"); return { data: { id: "d-new", message: { id: "m1" } } }; },
          update: async ({ id }) => { gmailCalls.push(`update:${id}`); return { data: { id, message: { id: "m2" } } }; },
        },
      },
    }),
  },
};

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@supabase/supabase-js") return supabaseStub;
  if (request === "googleapis") return googleStub;
  return realLoad.call(this, request, ...rest);
};
const { handler } = require("../netlify/functions/gmail-draft.js");
Module._load = realLoad;

const draft = { to: "blake@kalani.example", subject: "TenPlus — PO", body: "Hi Blake," };
const post = (body, headers = {}) => handler({ httpMethod: "POST", headers, body: JSON.stringify(body) });

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const run = async (name, req, wantStatus, wantGmail) => {
  gmailCalls.length = 0;
  const r = await req;
  eq(`${name} → ${wantStatus}`, r.statusCode, wantStatus);
  eq(`${name} → Gmail calls`, gmailCalls, wantGmail);
  return r;
};

await run("no Authorization header", post({ account: "hendra", drafts: [draft] }), 401, []);
await run("draft_id rewrite with no header", post({ account: "hendra", drafts: [{ ...draft, draft_id: "d-po" }] }), 401, []);
await run("Dylan's account with no header", post({ account: "dylan", drafts: [draft] }), 401, []);
await run("empty bearer", post({ account: "hendra", drafts: [draft] }, { authorization: "Bearer " }), 401, []);
await run("a token Supabase rejects", post({ account: "hendra", drafts: [draft] }, { authorization: "Bearer forged" }), 401, []);
await run("the anon key is not the service key",
  post({ account: "hendra", drafts: [draft] }, { authorization: "Bearer anon" }), 401, []);
await run("the service key with a byte missing",
  post({ account: "hendra", drafts: [draft] }, { authorization: `Bearer ${SERVICE_KEY.slice(0, -1)}` }), 401, []);

await run("signed-in user (Production Planner via authFetch)",
  post({ account: "hendra", drafts: [draft] }, { Authorization: `Bearer ${USER_TOKEN}` }), 200, ["create"]);
await run("service key (vendor follow-up routine's curl)",
  post({ account: "hendra", drafts: [draft] }, { authorization: `Bearer ${SERVICE_KEY}` }), 200, ["create"]);
await run("service key replacing a draft in place",
  post({ account: "hendra", drafts: [{ ...draft, draft_id: "d-po" }] }, { authorization: `Bearer ${SERVICE_KEY}` }), 200, ["update:d-po"]);

const pre = await handler({ httpMethod: "OPTIONS", headers: {} });
eq("OPTIONS → 204", pre.statusCode, 204);
eq("CORS allows the Authorization header", /Authorization/.test(pre.headers["Access-Control-Allow-Headers"]), true);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
