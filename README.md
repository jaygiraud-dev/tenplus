# Operating system

One web app to run a small beverage company: finance, purchasing and production planning, inventory and freight, retail and wholesale CRM, outreach, content, creators and press, Gmail and Calendar, and a task Gantt. It comes with Claude Code helpers for a daily working session.

It ships with **no data**. Every company, person, vendor and product name in it is a placeholder (see [Placeholders](#placeholders)).

Use is governed by [LICENSE.md](LICENSE.md).

## What's inside

| Path | What it is |
|---|---|
| `src/` | The React app (Vite). `App.jsx` is the shell and Gantt; `Jacuzzi.jsx` is Finance; screens live in `src/components/`, rules in `src/lib/` |
| `netlify/functions/` | Server functions (Netlify): Gmail, Calendar, Drive, Shopify, Klaviyo, FedEx/UPS, Apollo, Slack, the AI features |
| `supabase/schema.sql` | The whole database: tables, functions, triggers, row-level security, storage buckets, realtime. Structure only, no rows |
| `scripts/` | Unit tests (`npm run test:*`) and command-line tools Claude Code uses (`relationship.mjs`, `questions.mjs`, `content-plan.mjs`, …) |
| `content-engine/` | The video-editing worker for the Content screen |
| `.claude/` | Claude Code helpers: `/brief`, `/handoff`, `/reply-batch`, and helper agents for mail and meetings |
| `deck/template.html` | A placeholder investor deck (numbers fill in from the app) |

## Quick start

```bash
npm install
npm run dev
```

The app needs a Supabase project to sign in to. Follow **[SETUP.md](SETUP.md)** for the full setup: database, sign-in, hosting, integrations and replacing the placeholders.

## Tests

```bash
npm run build
```

Every `npm run test:*` script runs without a network or database. To run them all:

```bash
for t in $(node -e 'console.log(Object.keys(require("./package.json").scripts).filter(k=>k.startsWith("test:")).join(" "))'); do npm run -s $t >/dev/null 2>&1 || echo "FAIL $t"; done
```

`test:mail-files` has one known failing check (mail sort order).

## Placeholders

| Placeholder | Stands for |
|---|---|
| `TenPlus` / `TenPlus` / `tenplus` | your brand (also the `tenplus` database table, `tenplus_*` browser keys and `TENPLUS_*` environment variables) |
| `TenPlus` | your legal company name |
| `Hendra` (`hendra`) and `Dylan` (`dylan`) | the two founders the app is built around; `hendra@mytenplus.com`, `dylan@mytenplus.com` are their sign-in emails |
| `HYDRATION`, `INSPIRE`, `UPBEAT` | product lines (a SKU's line is the word in its name) |
| `Pear Green Tea`, `Lime Hibiscus` | flavours |
| `Good Spring`, `Quartz`, `Kalani`, `CanSupply`, … | example vendors in tests and defaults |
| `*.example` addresses | example contacts |

SETUP.md has the find-and-replace steps.
