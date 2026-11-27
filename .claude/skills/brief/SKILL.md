---
name: brief
description: The on-demand brief for whoever's session this is (Hendra or Dylan — TENPLUS_USER) — where TenPlus stands right now, read live from Gmail and the OS, in under 25 lines, also posted to their Slack DM. Use when they type /brief, asks "where are we", "what needs me", or a day's session starts. Replaces the scheduled production / vendor / finance / inbox routines.
---

# /brief — live, on demand

Whose brief: the person this session works for (Hendra or Dylan — the session-start line, or `node scripts/person.mjs`). "You" below is that person; their mailbox board, handoff and Slack DM are theirs.

Everything is read NOW; nothing comes from a stored report. Keep raw data out
of this session: helpers read, this session gets their short answers.

1. **Read the state:**
   - `node --no-warnings scripts/brief-os.mjs` (Bash) — the OS half: run 1
     date and days left, vendors not ordered whose order-by is past or near,
     unconfirmed POs, inbound shipments, blocked / late / due-this-week
     Gantt tasks, Purchasing flags, invoices, bank lines.
     Its "Not tracked live, look up" line is every open shipment on a carrier
     the OS doesn't ask live (Echo, FFE, UPS — only FedEx is): open its Track
     link for each number (Echo: echo.com › Track a Shipment, enter the BOL,
     View Load) when you can reach it, and if the carrier says something new
     (picked up, PRO number, ETA, delivered) write it on the shipment
     (`os-clerk`) and say so in one line; if you can't reach it, list the line
     under Supply so the person looks it up.
     Its RUN 1 PULSE lines are Mail › Status: each supplier whose next move
     is Hendra's (send the PO, pay, reply) or that has gone quiet (nudge).
     Its MAIL lines come from that person's conversation board (`mail_threads`,
     synced from Gmail every 5 minutes): who is waiting on them and on whom
     they are waiting, one line each. Its MAIL TASKS lines are the email task
     tags (pay, sign, send, approve, PO, schedule, ship, check bank details)
     — each already a Gantt task, so one line per task, never repeat it as a
     Gantt line too.
   - Agent `inbox-scout` ONLY when the MAIL line says the board hasn't synced
     or is STALE — then it reads Gmail live ("what is waiting on <person> since
     <the last handoff's time, or 1 day>"). If Gmail isn't connected in this
     session either, say so in one line and carry on.
   - **Calls (Claude Meetings — the meetings Claude joined; not Granola since
     2026-11-13)**: `node --no-warnings scripts/calls.mjs window`, then agent
     `meeting-scout` with whose session it is and that window ("<Hendra|Dylan>'s
     TenPlus calls since <since>; skip <ids>") — in parallel with the line
     above. Its CALLS lines in brief-os are earlier calls whose writes still
     wait on a yes. If the scout says the Meetings connector isn't in this
     session, say "Calls: Claude Meetings not connected" in one line and
     carry on.
2. **Merge** into the brief below. Lead with the one or two things that
   matter most today. Merge duplicates (an overdue a vendor's invoice and a
   a vendor's email are one line). Say what's yours vs waiting on others. If the
   last handoff (session start context) has open loops, check them against
   what you just read: closed → drop; still open → keep with its age.
   Anything under "Settled in the OS" (session start, or `node --no-warnings
   scripts/relationship.mjs settled`) is never raised; before listing a
   payment or a nudge the brief-os lines don't already show, run
   `relationship.mjs check <who>`.
   ```
   **Brief — <Weekday Mon D, h:mm>** · Run 1 <date>, <n> days
   **Do today** — up to 5 bullets, each with the next action
   **Waiting on you (mail)** — Name (Org) · age · what · [draft waiting]
   **Waiting on others** — who · what · since
   **Supply / production** — late or due orders, unconfirmed POs, inbound
   **Money** — overdue / due-this-week invoices, books to-do
   **Calls since <day>** — per call: title · with whom · what it settled /
   who owes what, then its numbered writes to record ("1. Note on a vendor's:
   production COA by Nov 10 · 2. Q4 answer: …"); earlier calls still
   waiting, one line. A promise from a call is merged into Do today /
   Waiting on others like any other.
   ```
   Under 25 lines (calls may add up to 8). Amounts with currency. Dates "Fri Oct 2".
   **Log every call the scout read**, TenPlus or not, so no brief reads it again:
   `node --no-warnings scripts/calls.mjs log <the scout's cm: id> --at <session ISO> --title
   "…" --with "…" --link <url> --summary "<its settled / owe lines>" --propose
   "<write 1> | <write 2>"` (not TenPlus: `--skip personal`, nothing else).
   Before proposing a note, run `relationship.mjs check <who>`: drop anything
   already settled or contradicted, and say so in the line.
3. **Post it to Slack**: the person's DM with the Slack connector
   (`slack_send_message`, channel_id = the Slack id `scripts/person.mjs` prints —
   Hendra `SLACK_ID_HENDRA`, Dylan `SLACK_ID_DYLAN`). Without the connector,
   post through the OS: write `{"channel":"routines","title":"Brief — <day>","text":"<markdown>"}`
   to a file with node, then
   `curl -s -X POST https://tenplus-gtm.netlify.app/.netlify/functions/slack-post -H "Authorization: Bearer $TENPLUS_AGENT_KEY" -H "Content-Type: application/json" --data-binary @<file>`.
   If both fail, say "Slack: not posted — <why>" and stop there.
4. Show the brief here and offer the obvious next move in one line (e.g.
   "Draft the 4 replies?" → /reply-batch; "Record the call writes? all /
   numbers / none").
5. **Recording a call's writes — only on a yes** (a call summary is a lead:
   a wrong "settled" note would silence a real issue). For each one the
   person says yes to:
   - `note` → `node --no-warnings scripts/relationship.mjs note <who> "<fact>"
     --via "call <Mon D>: <title>"`
   - `answer` → `node --no-warnings scripts/questions.mjs answer <n> "<what
     they said>" --who … --price … --unit … --moq … --lead … --via call`
     (`questions.mjs list --all` finds the number; no matching question →
     a note on the vendor instead)
   - `reply` → one `mail-drafter` (several → /reply-batch); it files a draft,
     never sends.
   Then `calls.mjs recorded <call id> <n,n | all>`; a no is
   `calls.mjs decline <call id> <n,n | all>`. Unanswered ones stay open
   and the next /brief lists them (brief-os CALLS lines). In the unattended
   morning routine, record nothing — list them for the person.
