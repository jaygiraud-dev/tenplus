# TenPlus OS

The operating system for TenPlus (PT. G Herbal Indonesia), the hydration drink mix. One web app for finance, purchasing and production planning, inventory and freight, retail and wholesale CRM, outreach, content, creators and press, Gmail and Calendar, and a task Gantt. It comes with Claude Code helpers for a daily working session.

It ships with **no data** except TenPlus's products and ingredients, which `supabase/seed-tenplus-products.sql` loads. Dylan and Hendra are its two admin users.

**Help is built in:** every page has a **?** button (bottom right) that opens how to use that page, and a guide to setting up each connection (Google, Gemini, the editing worker, Shopify, Klaviyo, and more). The panel opens by itself the first time a page is visited; ✕ puts it away and **?** brings it back.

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

## What's set for TenPlus, and what's left

| Done | |
|---|---|
| Name, colours, icons | TenPlus navy, lime and white, light and dark themes |
| People | Dylan and Hendra, both admins. Sign-in emails are `dylan@mytenplus.com` and `hendra@mytenplus.com` in `ALLOWED_EMAILS` (`src/App.jsx`) and `scripts/person.mjs` — **check these are your real addresses** |
| Products | Five HYDRATION flavours (Tropical Citrus, Mango Peach, Sea Salt Lemonade, Orange, Mixed Berry) as 7 g sachets; 3- and 12-sachet packs at the shop's rupiah prices |
| Ingredients | Every ingredient on mytenplus.com under Operations › R&D / Formulation. Only the electrolytes have published amounts; fill in the rest from your formula sheet |

| Still from the original | |
|---|---|
| Currency | Screens label money in $; the TenPlus prices are rupiah |
| Units | The model was built for 12 oz cans; a sachet is a "can" of 7 g, which works for costing |
| Other lines | `INSPIRE` and `UPBEAT` (R&D lines, with some US state-rules screens for them) are left from the original; ignore or remove them |
| Example vendors | `Good Spring`, `Quartz`, `Kalani`, `CanSupply`, … appear in tests and defaults only |
