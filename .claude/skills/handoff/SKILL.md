---
name: handoff
description: Ends the day for whoever's session this is (Hendra or Dylan — TENPLUS_USER) — writes the short list of open loops (who owes what, what was decided, what's next), saves it to the OS so their next session opens with it, posts it to their Slack DM. Use when they type /handoff, says "wrap up", "end of day", or "that's it for today".
---

# /handoff — close the day in under 20 lines

Whose handoff: the person this session works for (Hendra or Dylan — the session-start line, or `node scripts/person.mjs`) — `handoff.mjs` saves and reads it under their name only.

**At 9 pm PT it runs by itself** (the daily session schedules it each
morning — docs/routines/daily-session.md): first `node scripts/handoff.mjs
today`; "saved" means the person already handed off today → stop. Unattended,
ask nothing — write it from the session and the OS as they are, and put
anything that needed their answer under "Waiting on me".

The handoff is the ONLY thing tomorrow's session inherits from today. It must
stand alone: names, numbers, dates — no "as discussed", no thread links
needed to understand it.

1. **Collect** from this session: replies drafted (and whether Hendra sent them
   — check list_drafts via `inbox-scout` only if unsure), decisions Hendra made,
   promises made to or by vendors, OS changes, anything parked. Also read the
   previous handoff (`node scripts/handoff.mjs latest`, or the session-start
   context) and carry forward a loop only after `node --no-warnings
   scripts/relationship.mjs check <who>` shows it still open, keeping its
   original date — a paid invoice, a cancelled PO or a retired vendor is
   dropped.
2. **Make sure the OS holds what other screens care about** before writing
   the handoff (CLAUDE.md: "a tick that only hides a reminder is not a
   record"): a vendor's promise → a dated vendor-card note; a done step →
   the Gantt subtask ticked; vendor news → `vendor_flags`; a fact Hendra settled
   → `relationship.mjs note <who> "<fact>"` (if it wasn't written when he
   said it). Delegate each to
   `os-clerk` (in parallel) and list what changed.
3. **Write** the handoff to a scratch file:
   ```
   **Handoff — <Weekday Mon D>** · Run 1 <date>, <n> days
   **Waiting on me** — what · for whom · by when
   **Waiting on them** — who · what · since <date> · nudge on <date>
   **Decided today** — one line each (only what changes future work)
   **Drafts in Gmail, unsent** — who · subject
   **Tomorrow first** — the 1–3 things to open the day with
   ```
   and the same loops as JSON (`[{ "who", "what", "owner": "us"|"them", "since", "due" }]`).
   Under 20 lines; drop anything closed.
4. **Save**: `node scripts/handoff.mjs save <file.md> <loops.json>`. The next
   session prints it at start (.claude/hooks/session-start.sh), and the daily
   session routine opens with /brief on top of it.
5. **Post** the handoff to the person's Slack DM the same way /brief does
   (connector → their id from `scripts/person.mjs`, else slack-post `routines`).
6. Tell them in one line that it's saved and this session can be closed.
