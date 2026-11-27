---
name: reply-batch
description: Drafts replies or follow-ups to several people at once (vendors, the co-packer, labs, anyone) — one mail-drafter helper per person, all in parallel, each reading its own Gmail thread live — and returns three lines per person. Use whenever Hendra or Dylan asks to reply to / follow up with / chase more than one person, or says "draft the replies".
---

# /reply-batch — many replies, one short answer

For the person this session works for (Hendra or Dylan — the session-start line, or `node scripts/person.mjs`): every brief to a `mail-drafter` starts "For <Name>:" so it drafts from their mailbox, in their voice.

The point: email bodies never enter this session. Each helper reads its own
thread, writes its draft and hands back three lines.

1. **Who**: the people they named, or — for "everyone waiting on me" — the
   board's "waiting on you" rows (`node --no-warnings scripts/brief-os.mjs`
   prints them; `inbox-scout` only if the board is stale). Confirm the list in one line only if it's ambiguous.
2. **Fan out**: one `mail-drafter` Agent call per person, ALL in one message
   so they run at once. Each brief is 2–4 lines: who (name, address or
   domain, subject if known), what they want said or decided, anything from
   this session the thread won't show (a decision made here, a number to
   use). Never paste email text into the brief.
3. **Report** the helpers' three-line blocks, stacked, then one line:
   "N drafts waiting in Gmail › Drafts, unsent." Put every "<Person> decides"
   item together at the end as a numbered list so they can answer in one
   message. A helper's `No draft: …` line is a correct answer — report it as
   is, never re-brief it to force a draft. An `Enter in Finance: …` on an OS
   line means the email carries an invoice / proforma Finance lacks: enter
   it in `receipts` (type invoice, status pending, the gmail ids) in this
   session, then say so.
4. A follow-up on one draft ("make Blake's firmer") is a new `mail-drafter`
   with that instruction and the draft id — it re-reads the thread; don't
   redo it here.

Never send. Drafts only — the person sends from Gmail or from the OS's Mail screen (its Drafts folder).
