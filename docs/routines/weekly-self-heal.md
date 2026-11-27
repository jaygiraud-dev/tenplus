# TenPlus weekly OS health (self-heal)

- cron: `CRON_TZ=America/Vancouver 23 5 * * 1` (Mondays 5:23 Pacific)
- notify: push
- fresh session each firing, in the TenPlus environment (`SUPABASE_URL`,
  `SUPABASE_SERVICE_KEY`; `TENPLUS_AGENT_KEY` for the Slack fallback), with the
  repository **hendra-dev/tenplus-gtm attached in the routine's
  Repositories** and the GitHub access to open branches, PRs and issues on
  it; connector **Slack** (Hendra's DM)

An engineering health check, not a department report (those stay off since
2026-10-13): once a week it checks the whole OS, fixes what it safely can and
tells Hendra what it found and what it corrected — one Slack DM and one GitHub
issue, "Weekly OS health — YYYY-MM-DD", so there's a history. It replaces the
6-hourly `.github/workflows/self-heal.yml`, which never ran (no API key) and
was removed on 2026-10-17: one healer, and it needs no Anthropic key.

The checks are code (`scripts/os-health.mjs`, read-only), the data fixes are
an allowlist in code (`DATA_FIXES` in `src/lib/osHealth.js`, applied by
`scripts/os-health-fix.mjs`, logged and undoable in `self_heal_log`), and the
rules of both are pinned by `npm run test:os-health`. Change what it checks
or fixes there, by PR — never in the prompt.

| # | Check | How |
|---|---|---|
| 1 | Runtime errors | `client_errors`, last 7 days, by fingerprint, loudest first; noise (extensions, network blips) counted, a stale chunk after a deploy watched |
| 2 | Code health | `build`, `lint:undef`, every `test:*` in package.json, the in-memory browser checks (`check:app-smoke`, `check:mail`, `check:raise`, `check:outreach`, `check:pwa`, `check:gantt-directions`) |
| 3 | Live guards | every `scripts/test-*-guards.sql` — each rolls back; every line must read ok (the PO guard spends one PO number, by design) |
| 4 | Data integrity | `DATA_CHECKS` (POs, shipments, invoices, receipts, duplicates by `documentKey`, the bank CSV past 35 days, the data audit's BOM / COGS / books checks) and `DOC_CHECKS` (mail tags on deleted Gantt tasks or invoices, retired vendors' open conversations and POs) |
| 5 | Security | `test:function-auth`, RLS off or open to the anon key, `npm audit` high / critical, secrets in tracked files (never printed) |
| 6 | Standing rules | `STANDING_RULES`: retired code names, "TenPlus Beverage Co.", a 6-pack in the lineup, OCR outside `parseReceipt`, bare `fetch` to a function; Gmail send outside the two senders is `test:raise`'s scan |

---

Weekly OS health check for TenPlus (TenPlus; Hendra, Slack DM SLACK_ID_HENDRA). Unattended: ask nothing, decide nothing that is Hendra's. Today = the date in America/Vancouver (YYYY-MM-DD); call it DATE.

0. The repo. hendra-dev/tenplus-gtm is attached, so it is checked out here and its CLAUDE.md is loaded — its rules apply throughout. If the repo isn't here, send Hendra one Slack DM: "Weekly OS health didn't run: the tenplus-gtm repo isn't attached — claude.ai › Routines › TenPlus weekly OS health › Edit › Repositories." and stop. Run `git fetch origin main && git checkout -B main origin/main` and `npm ci` (quietly). Make a scratch folder; call it OUT.

1. Check everything: `npm run -s health -- --out OUT` (a few minutes; read-only). Its lines read ok / FAIL / FIND / ERR. Read OUT/os-health.json only for the sections that aren't ok.

2. What's already being handled: list the OPEN pull requests and issues labelled `self-heal` on hendra-dev/tenplus-gtm (GitHub tools). Each carries a marker `<!-- self-heal:<topic> -->` in its body. A finding whose topic is already open is not worked again — it goes under Watching as "<what> — #<n> open". Topic = a short slug of the root cause (the same slug for the same cause every week: `rls-open-to-anon`, `npm-audit`, `test-<suite>`, `rule-<rule id>`, `error-<fingerprint>`, `data-<check id>`).

3. Data fixes — the allowlist only: `npm run -s health:fix` prints what it would change. If it printed `would:` lines, run `npm run -s health:fix -- --apply --run DATE` and put one Fixed line per fix ("Closed 1 open conversation with retired vendor The Ginger Folk — undo: npm run health:fix -- --undo DATE"). Nothing else is changed in the database, ever: every other data finding is reported. Never delete user content; never touch invoices, payments, receipts, bank lines (`transactions`), financing or POs; never send email.

4. Code fixes — one small PR per root cause, at most 3 a run (the rest become issues or Watching). For each failing build / test / browser check, standing-rule hit, actionable error group or `npm audit` high/critical with a non-major fix:
   - Find the root cause in the code; a test or check that is itself wrong is an issue, never an edit to make it pass.
   - Confident and small → branch `self-heal/<topic>` from origin/main; the minimal change; run the check that failed, `npm run build`, `npm run lint:undef` and every `test:*` that imports a file you touched (all of them if you touched `src/lib/`); everything green → commit, `git push -u origin self-heal/<topic>`, open a PR labelled `self-heal` titled "Self-heal: <what>", body: the finding, the root cause, Before / After behaviour, the checks you ran, the marker line. Then `git checkout main`.
   - Not confident, too big, a decision of Hendra's, or a red check you can't make green → an issue labelled `self-heal` instead: what fails, where, your best read of the cause, a proposed patch if you have one, the marker line.
   Never merge, never push to `main`, never deploy, never touch secrets, environment variables or `.github/`, never `npm audit fix --force` or a major upgrade, never skip, disable or loosen a test, never add a Drive folder, never send email.

5. Needs you — decisions only Hendra can make, each one line with where to act: money-record findings (invoices, receipts, bank lines, duplicates), a received PO with no lines, the bank CSV past 35 days ("import the US Bank CSV in Setup › Bank CSV uploads"), tables open to the anon key, a secret found in the repo ("rotate <kind>, then remove it from <file>" — never the value), an audit finding with only a major fix. A security or RLS finding that isn't already open gets ONE issue labelled `self-heal` with its marker, so next week it is Watching, not repeated.

6. The report. Write OUT/lines.json = {"date":"DATE","fixed":[…],"needsYou":[…],"watching":[…],"clear":[…]} — short plain lines, PR / issue links inline, no hype; clear = the checks that passed, a few words each ("build", "64 test suites", "6 browser checks", "4 live guards", "16 data checks", "function auth", "no secrets", "7 rules"). Then `node --no-warnings scripts/os-health.mjs --report OUT/lines.json` prints the Slack text and writes OUT/lines.issue.md.
   - Slack: send that text to Hendra's DM with the Slack connector (`slack_send_message`, channel_id SLACK_ID_HENDRA). Without the connector, write {"channel":"routines","title":"Weekly OS health — DATE","text":"<the text>"} to a file with node and `curl -s -X POST https://tenplus-gtm.netlify.app/.netlify/functions/slack-post -H "Authorization: Bearer $TENPLUS_AGENT_KEY" -H "Content-Type: application/json" --data-binary @<file>`. If both fail, add "Slack: not posted — <why>" to the issue.
   - GitHub: create the issue "Weekly OS health — DATE" with OUT/lines.issue.md as its body, labelled `os-health` (not `self-heal`, so it never blocks a fix), then close it as completed — it is the record, not a to-do.

7. Your final message is the Slack text.
