# Content engine — the cloud worker

**In the OS since 2026-11-19** (Hendra: "Build the content engine in the OS next"): the Board's columns, the Build tag, drag-to-start, the job queue (`content_jobs`), the shot plan and Gemini's check run in the app (`src/lib/contentEngine.js`, `src/lib/shotPlan.js`, `src/lib/geminiApi.js`, `netlify/functions/content-job-background.js`). This folder is what's left: the worker that edits, books and scores (`run.mjs jobs | claim | finish`, routine `docs/routines/content-engine.md`). The history below is how it was built.

## Before it moved in/19: automate each step of a post as far as it can go, **built outside the OS first, so it can move in easily once it's tested.** Nothing here is part of the app: no screen, no Netlify function, no schedule and no database change. It reads the OS, and writes to a card only with `--apply`, into the fields the OS already has.

## The Board, column by column

The columns, as they'll read once this moves in: **Idea · Reference · Shot Plan · Build · Scheduled · Posted · Scored**. The OS's "Plan" becomes "Shot Plan" and "Built" becomes "Build". A card in Build whose cut is done carries a bright **Built ✓** tag (`buildTag`).

| Move | Job (`nextJob`) | Who | Where it runs |
|---|---|---|---|
| Idea → Scripting | Her Yes on Ideas (a reference link is optional) | Dylan | the Ideas board |
| Reference | Write her lines → Claude reviews → Final | Dylan, then Claude | the card (review already in the OS) |
| → Shot Plan | Write the shot plan | Claude | background Claude job |
| Shot Plan | Film it | Dylan | phone → ↑ B-roll → Drive |
| → Build | **Edit** | Claude | cloud editing worker (this folder: Gemini plans the cut, ffmpeg renders) |
| Build | Gemini checks the cut, then Dylan watches | Claude, then Dylan | Gemini (`GEMINI_API_KEY`) · the card's 3 · Approve |
| Build → Scheduled | Book in Metricool | Claude | cloud Claude job with the Metricool connector (free plan) |
| → Posted | Check it went out | Claude | same job |
| → Scored | Score it at 7 days | Claude | same job |

`dropStarts(card, column)` is what a drag on the Board will ask once this is in the OS. It starts a job only when that job moves the card into the column it was dropped on ("Start the edit?").

## Running it

```bash
node --no-warnings content-engine/run.mjs next                       # every card's column and next job
node --no-warnings content-engine/run.mjs brief  --card <id>          # what the edit needs
node --no-warnings content-engine/run.mjs plan   --card <id> --takes <dir> [--broll <dir>]
node --no-warnings content-engine/run.mjs render --card <id> --takes <dir> [--broll <dir>] --label v1
node --no-warnings content-engine/run.mjs review --file <cut.mp4> --card <id>
node --no-warnings scripts/content-cut.mjs add --card <id> --file <cut.mp4> --label v1 --gemini <cut.mp4>.review.txt --apply
node --no-warnings content-engine/run.mjs book   --card <id>          # Metricool bookings for the connector job
```

Output goes to `content-engine/out/<card>/`, which git ignores. `npm run test:content-engine` covers the jobs, bookings, brief, cut check and a real ffmpeg render.

## What it needs

- **`GEMINI_API_KEY`** (Google AI Studio). Put it in the cloud environment's secrets now, and in Netlify's environment when this moves in. `GEMINI_MODEL` is optional; the default is the model Dylan's pipeline uses.
- `SUPABASE_URL` + `SUPABASE_SERVICE_KEY`, which this cloud environment already has.
- **ffmpeg**, already in the cloud container.
- **Not yet:**
  - **Downloading her takes from Drive.** For now `--takes` points at a local folder. Next comes a download from the Drive B-roll folder, with Google credentials in the cloud environment.
  - **The Manrope font file**, in `content-engine/fonts/`. Without it the captions fall back to a stock sans.
  - **Dylan's own pipeline scripts** (`video-pipeline/` on her Mac: face detection for text placement, the grade, covers). This renderer is a clean start written to her rules. Her scripts can replace or join parts of it once they're in the repo.

## Metricool: free plan for now

`bookingsFor` lays out each booking:
- only after Dylan approves the cut;
- Instagram and TikTok as reminders, YouTube and Facebook publishing by themselves;
- Instagram from Dylan's World as a collab with @wearetenplus, everything else from TenPlus.

A cloud Claude job with the Metricool connector books them exactly as written (`connectorInstructions`), then records each one on the card with `run.mjs booked … --apply`. Once Dylan is on the Advanced plan, the same bookings go to Metricool's API (`POST /v2/scheduler/posts`) and the job retires.

## Moving it into the OS

| Here | In the OS |
|---|---|
| `lib/stages.js` (`nextJob`, `buildTag`, `dropStarts`) | `src/lib/contentCards.js`: the Board's columns, the Build tag, drag starts a job |
| `lib/gemini.js` + `review` | a background function that checks every cut uploaded |
| `lib/editBrief.js` + `lib/render.js` + `plan` / `render` | the cloud editing worker, started by the drag (a routine the OS fires) |
| `lib/brollLook.js` + `broll` | the B-roll picker every edit uses (cloud edit and the Instagram Edits test): briefFor, then a look at each candidate's contact sheet |
| `lib/metricool.js` + `book` | the connector job now; the Metricool API on the Advanced plan |
| `rules/edit-rules.md` | stays a file the worker reads, copied verbatim from Dylan's Mac (change it there, re-copy) |

Every lib here is pure and imports the OS's own rules (`stageOf`, `mainRef`, `geminiOf`, `openAsks`, `mayWorkOn`, `searchClips`), so moving it in is wiring, not a rewrite.
