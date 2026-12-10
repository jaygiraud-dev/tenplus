# Working notes for Claude

The company's operating system: one React app (Vite) on Netlify, with Netlify functions and a Supabase database. See README.md for the map and SETUP.md for setup.

## Before you call work done
- `npm run build` passes, and the `npm run test:*` scripts for anything you touched pass. Tests sit in `scripts/test-*.mjs`, run with plain Node, and need no network or database. New logic worth trusting gets a test.
- When you change the database, write the change as a new SQL file under `supabase/` (and keep `supabase/schema.sql` the full picture). SQL is not applied automatically; say when someone has to run it in the Supabase SQL editor.

## Rules the code depends on
- **Every Netlify function requires a signed-in user**: `requireAuth` from `netlify/functions/_lib/requireAuth.js` right after the method check, and browser callers go through `authFetch` (`src/lib/authFetch.js`). The service key (`{ allowServiceKey: true }`) only where a server-side or scheduled caller needs it.
- **Scheduled jobs** are `[functions."<name>-tick"] schedule = "<cron, UTC>"` in `netlify.toml`, and the tick file only hands the job to `<name>.js`. Never put a schedule on a function the app calls (Netlify answers those URLs with an empty 403).
- **Row-level security on every table.** A new table gets its policy in the same change. If only a server function should write it, give it no write policy and use the service role.
- **Nothing sends email but a person pressing Send.** AI features and helpers write drafts.
- **No Save buttons**: edit windows save as you type and on close (`useAutoSave` / `useCommitOnClose` in `src/lib/useAutoSave.js`).
- **Every warning or flag the app shows can be dismissed** (a ✕ that is stored).
- **One number, one home**: a figure is computed in one pure function in `src/lib/` and every screen calls it.
- **Accounting is US GAAP, accrual**: buying inventory is not an expense; cost of goods is recognised when the product sells; cash out is not the same as expense.

## UI
- Build screens from the kit in `src/components/ui.jsx` (`Card`, `Tile`, `TileRow`, `Pill`, `Flag`, `Row`, `Button`, `Segmented`). Theme colours come from `C`, never a hard-coded hex. Light and dark both work.
- Explanations go behind `<MoreInfo>`, not as subtext under titles.

## The team and who decides (Dylan + Hendra)
- **Dylan is the super admin, Hendra an admin.** Both change the OS with Claude Code: open this repository in Claude Code (claude.ai/code, or the desktop app) and ask for the change. Work on a branch, keep `npm run build` and the tests green, open a pull request; merging to `main` deploys (Netlify).
- **Who can sign in is data, not code**: `app_users` (email, name, person id, role) and `app_roles` (which sections a role can open, whether it manages the team), in `supabase/team-access.sql`. Dylan manages both in the app: his initial at the top right › **Team & access**. A new person is added there, then presses "New here? Create an account" on the sign-in screen (`create_team_account`, which only works for an email on the team). Never add people by editing `ALLOWED_EMAILS` — that is only the fallback for a database without the team tables.
- **Every TenPlus table and bucket is members-only** (a RESTRICTIVE "team members only" policy on top of each table's own). A new table gets that policy too, in the same change.
- **What a role means is Dylan's call** (super admin). Change roles in the app, not in code; never widen a role or add a team member from a chat unless Dylan asked. Section visibility (`src/lib/teamAccess.js`, `canOpen`) hides menu sections; it is not a data lock — say so if someone treats it as one.

## Sections that are switched off
- `src/lib/features.js` turns whole sections off without deleting them. **Raise is off** (Jay, 2026-11-28: "remove the Raise section"): Finance › Raise (investors, investor outreach, the investor deck) is out of the menu, the Finance Overview and Dashboard raise tiles, Financing's "Manage on Raise" button and Mail › Outreach's Investors audience. Its code and tables stay; `RAISE_ON = true` brings it all back.

## Bringing over improvements from the original OS
- This OS began as a copy of another company's OS (taken 2026-11-27 at its commit 34e4bc2). On 2026-12-10 its general improvements up to that date were brought over (bug fixes, production runs as Gantt projects, event prep projects, Sponsors, the campaign calendar, one-liner posts, Files drag-and-drop and sharing, the CSV import review, the Forecast and Growth Engine work). Its company-specific changes (its deck, its 3PL, its packs and prices, its retail lead lists) were left out. Database side: `supabase/2026-12-10-upstream-features.sql`.

## Data model, in short
- The Gantt document, vendor cards and the creator/press roster are JSON documents in the `tenplus` table (rows 2, 3 and 4). Write them with compare-and-swap on `updated_at` and keep each task's `u` stamp; prefer `src/lib/ganttPatch.js`.
- People are the two ids in `scripts/person.mjs`; `TENPLUS_USER` says whose session it is.
