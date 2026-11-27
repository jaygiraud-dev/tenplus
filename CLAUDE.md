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

## Data model, in short
- The Gantt document, vendor cards and the creator/press roster are JSON documents in the `tenplus` table (rows 2, 3 and 4). Write them with compare-and-swap on `updated_at` and keep each task's `u` stamp; prefer `src/lib/ganttPatch.js`.
- People are the two ids in `scripts/person.mjs`; `TENPLUS_USER` says whose session it is.
