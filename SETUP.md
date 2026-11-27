# Setup

About an hour for the core (database, sign-in, hosting), then each integration as you need it. Claude Code can do most of these steps if you open this repo in it and point it at this file.

## 1. Make it yours (find and replace)

Do this first, in one commit, so nothing you create later carries the placeholder names.

1. **Brand.** Replace `TenPlus` / `TenPlus` / `tenplus` with your brand. This also renames the `tenplus` database table, the `tenplus.change_reason` / `tenplus.change_by` settings in `supabase/schema.sql`, the `tenplus_*` browser keys and the `TENPLUS_*` environment variables, so replace it everywhere at once (including `supabase/schema.sql`) and the code and database stay in step.
2. **Legal name.** Replace `TenPlus` with your company's legal name.
3. **The two founders.** The app is built for two people, `hendra` and `dylan` (stored as owners on tasks, cards, mailboxes and settings). Replace `Hendra`/`hendra` and `Dylan`/`dylan` with your two people's first names (lower case for the ids), and `hendra@mytenplus.com` / `dylan@mytenplus.com` with the emails they will sign in with. Sign-in is limited to the emails in `ALLOWED_EMAILS` in `src/App.jsx`; `scripts/person.mjs` holds each person's name, title and Slack ID.
4. **Products.** Product lines are `HYDRATION`, `INSPIRE` and `UPBEAT` (a SKU's line is that word in its name, for example `Pear HYDRATION`); flavours are `Pear Green Tea` and `Lime Hibiscus`. Replace them with yours, or leave them and add your SKUs in the app.
5. **Icons and wordmark.** Replace `public/favicon.png`, `public/apple-touch-icon.png`, `public/icon-*.png` and `public/tenplus-wordmark.png` (white on transparent; the app tints it).
6. **Colours and fonts** are in `src/lib/theme.js`, `src/styles/*.css` and the `C` / `B` colour objects in `src/App.jsx` and `src/Jacuzzi.jsx`.

Run `npm run build` and the tests afterwards (see README.md).

## 2. Database (Supabase)

1. Create a project at supabase.com.
2. SQL editor → paste all of `supabase/schema.sql` → Run. It creates every table, function, trigger, row-level-security policy, the storage buckets and the realtime publication. It inserts no rows.
3. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". Every signed-in user can read and write the company's data, so only your own people should have accounts. Invite them under Authentication → Users.
4. Optional, for "Sign in with Google": enable the Google provider with a Google Cloud OAuth client.
5. Note the project URL, the anon (publishable) key and the service-role key (Settings → API).

## 3. Hosting (Netlify)

1. Create a site from your repository. Build command and publish folder come from `netlify.toml`.
2. In `netlify.toml`, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to your project's (both are public by design). `src/lib/supabase.js` has the same two values as a fallback; set them there too, or set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` as build environment variables.
3. Site settings → Environment variables, at minimum:

| Variable | What it's for |
|---|---|
| `SUPABASE_SERVICE_KEY` | server functions that write with the service role (never put it in the browser) |
| `ANTHROPIC_API_KEY` | every AI feature: the Copilot, mail summaries, form filling, script reviews, quick tasks, voice |

4. Deploy. Scheduled jobs run from `[functions."<name>-tick"]` entries in `netlify.toml` on the published site only.

## 4. Integrations (add as you need them)

| Integration | Environment variables | Where to get them |
|---|---|---|
| Gmail, Calendar and Drive (Mail tab, Drive tab, receipts scan) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud OAuth client (web); redirect URI `https://<your site>/auth/callback`; enable the Gmail, Drive and Calendar APIs |
| Shopify orders and store visits | `SHOPIFY_SHOP`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | a Dev Dashboard app installed on your store with read_orders, read_customers, read_reports |
| Klaviyo email list | `KLAVIYO_API_KEY`, `KLAVIYO_LIST_ID` | a private key with lists:read, metrics:read, forms:read |
| FedEx / UPS tracking | `FEDEX_API_KEY`, `FEDEX_SECRET_KEY`, `UPS_CLIENT_ID`, `UPS_CLIENT_SECRET` | developer.fedex.com, developer.ups.com |
| Apollo email lookups | `APOLLO_API_KEY` | apollo.io |
| Meta / Google ads spend | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID`, `GOOGLE_ADS_*` | Meta Business, Google Ads API |
| Slack posts | `SLACK_WEBHOOK_ROUTINES`, `SLACK_WEBHOOK_URL`, `SLACK_WEBHOOK_RAISE` | Slack incoming webhooks |
| Metricool | `METRICOOL_USER_ID`, `METRICOOL_API_TOKEN` | Metricool |
| Content engine (video edits) | `GEMINI_API_KEY` | Google AI Studio |
| Routines and Claude Tag | `TENPLUS_AGENT_KEY`, `TENPLUS_RAISE_KEY` (32+ random characters each) | you make them |

Phone push reminders make their own keys on first use (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` are optional).

## 5. First run in the app

1. Sign in, open the hamburger menu → **Company profile** and fill it in: legal name, addresses, ship-to, officers, trade references. Purchase orders and vendor forms read from it.
2. Operations → **Vendors**: add your suppliers. Operations → **R&D / Formulation**: add your SKUs and their bill of materials.
3. Finance → **Plan › Unit economics**: set prices and pack sizes. Finance → **Cash › Bank**: import a bank CSV.
4. **Gantt**: add your first projects.

## 6. Claude Code

Open the repository in Claude Code. `CLAUDE.md` holds the engineering conventions. The helpers in `.claude/` expect `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` in the session's environment, and the Gmail and Claude Meetings connectors for `/brief` and the mail helpers. `TENPLUS_USER=<your id>` tells a session whose it is (`scripts/person.mjs`).
