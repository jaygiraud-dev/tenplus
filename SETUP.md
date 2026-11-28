# Setup

The same steps are in the app: press **?** on any page › *Setting up the connections*.

About an hour for the core (database, sign-in, hosting), then each integration as you need it. Claude Code can do most of these steps if you open this repo in it and point it at this file.

## 1. Check the TenPlus details

The name, colours, products and the two admin users (Dylan and Hendra) are already set. Check:

1. **The team.** Dylan (`dylan@gherbal.com`, super admin) and Hendra (`hendra@gherbal.com`, admin) are on it once `schema.sql` has run. Each opens the site, presses **New here? Create an account**, and picks a password. Dylan adds anyone else, and decides what each role can open, in the app: his initial at the top right › **Team & access**.
2. **Slack IDs** in `scripts/person.mjs` (`SLACK_ID_DYLAN`, `SLACK_ID_HENDRA`), if you use Slack.
3. **Colours** live in `src/lib/theme.js` and `src/styles/*.css`; icons in `public/`.

## 2. Database (Supabase)

1. Create a project at supabase.com.
2. SQL editor → paste all of `supabase/schema.sql` → Run. It creates every table, function, trigger, row-level-security policy, the storage buckets and the realtime publication.
3. Then paste `supabase/seed-tenplus-products.sql` → Run. It loads the five flavours, the sachet packs, every ingredient and the company's legal name. Safe to run again.
4. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". Every signed-in user can read and write the company's data, so only your own people should have accounts. Nobody needs adding here: people on the team create their own account from the sign-in screen, and the database lets only them in.
5. Optional, for "Sign in with Google": enable the Google provider with a Google Cloud OAuth client.
6. Note the project URL, the anon (publishable) key and the service-role key (Settings → API).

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
| Content engine (video checks and edit plans) | `GEMINI_API_KEY` | Google AI Studio |
| Content engine (automatic edits) | `CONTENT_WORKER_FIRE_URL`, `CONTENT_WORKER_TOKEN` | the API trigger of a Claude Code scheduled task that runs `content-engine/run.mjs` (in-app: ? › Setting up the connections › The editing worker) |
| Routines and Claude Tag | `TENPLUS_AGENT_KEY`, `TENPLUS_RAISE_KEY` (32+ random characters each) | you make them |

Phone push reminders make their own keys on first use (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` are optional).

## 5. First run in the app

1. Sign in, open the hamburger menu → **Company profile** and fill it in: legal name, addresses, ship-to, officers, trade references. Purchase orders and vendor forms read from it.
2. Operations → **Vendors**: add your suppliers. Operations → **R&D / Formulation**: the five flavours are there; fill in the ingredient amounts the website doesn't publish (botanicals, vitamins, flavour).
3. Finance → **Plan › Unit economics**: set prices and pack sizes. Finance → **Cash › Bank**: import a bank CSV.
4. **Gantt**: add your first projects.

## 6. Changing the OS with Claude

Dylan and Hendra both change the OS by asking Claude:

1. Give each of them access to this GitHub repository (Settings › Collaborators › Add people, with their GitHub usernames).
2. Each connects GitHub in Claude (claude.ai › Settings › Connectors, or the Claude desktop app) and opens a Claude Code session on this repository.
3. They ask for the change in plain words. Claude works on a branch, runs the build and tests, and opens a pull request; merging it to `main` deploys.

## 7. Claude Code

Open the repository in Claude Code. `CLAUDE.md` holds the engineering conventions. The helpers in `.claude/` expect `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` in the session's environment, and the Gmail and Claude Meetings connectors for `/brief` and the mail helpers. `TENPLUS_USER=<your id>` tells a session whose it is (`scripts/person.mjs`).
