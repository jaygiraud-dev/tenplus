// Help for every page: what it's for, how to use it, and what it needs set up.
// Shown by HelpPanel (the ? button). Pure data plus the page lookup, so it can be tested.

export const SETUP = {
  title: "Setting up the connections",
  intro: "The OS works on its own with just the database and sign-in. Each connection below switches on more of it. Keys go in Netlify › Site configuration › Environment variables, then redeploy. A screen whose connection isn't set says so instead of breaking.",
  sections: [
    { id: "core", title: "The core (needed first)", items: [
      "Supabase: create a project, run supabase/schema.sql in its SQL editor, then supabase/seed-tenplus-products.sql for the TenPlus products and ingredients.",
      "Who can sign in: Dylan (super admin) manages the team at his initial (top right) › Team & access. Someone added there presses \"New here? Create an account\" on the sign-in screen.",
      "Netlify: SUPABASE_URL and SUPABASE_ANON_KEY (public), SUPABASE_SERVICE_KEY (secret, server only).",
      "ANTHROPIC_API_KEY (console.anthropic.com): every AI feature — the Copilot, mail summaries, script reviews, shot plans, quick tasks, form filling, voice.",
    ] },
    { id: "google", title: "Google: Mail, Calendar, Drive", items: [
      "Google Cloud console › a project › enable the Gmail, Google Calendar and Google Drive APIs.",
      "OAuth consent screen: Internal if you use Google Workspace, else External with Dylan and Hendra as test users.",
      "Credentials › OAuth client (Web application). Authorised redirect URI: https://<your site>/auth/callback.",
      "Netlify: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Then each person opens Mail and presses Connect Gmail once.",
    ] },
    { id: "gemini", title: "Gemini (video checks and edit plans)", items: [
      "aistudio.google.com › Get API key.",
      "Netlify: GEMINI_API_KEY. This switches on \"Ask Gemini to check this cut\" on a post's Approve tab, and Gemini's look at each cut before you see it.",
      "Optional GEMINI_MODEL picks a different Gemini model.",
      "The editing worker (Claude Code running content-engine/run.mjs) needs GEMINI_API_KEY in its own environment too.",
    ] },
    { id: "worker", title: "The editing worker (automatic video edits)", items: [
      "The edits themselves run in a Claude Code cloud session (ffmpeg plus Gemini), not on Netlify, because a video edit takes minutes.",
      "Make a scheduled task in Claude Code (claude.ai/code › Scheduled) on this repository whose prompt is: \"Run the content engine: node --no-warnings content-engine/run.mjs jobs, claim each job, edit it, finish it.\" Give its environment SUPABASE_URL, SUPABASE_SERVICE_KEY, GEMINI_API_KEY and ANTHROPIC_API_KEY.",
      "Turn on its API trigger and copy the URL and token into Netlify as CONTENT_WORKER_FIRE_URL and CONTENT_WORKER_TOKEN. Now pressing Approve & build on a post starts an edit at once.",
      "Without them, the edit job waits on the post and says \"the editing worker isn't connected yet\". You can still run it by hand from Claude Code.",
      "The worker reads content-engine/rules/edit-rules.md — your editing rules. Change that file to change how every video is cut.",
    ] },
    { id: "shopify", title: "Shopify (orders, store visits)", items: [
      "Shopify admin › Settings › Apps › Develop apps (or the Dev Dashboard) › create an app with read_orders, read_customers and read_reports, and install it on the store.",
      "Netlify: SHOPIFY_SHOP (yourstore.myshopify.com), SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET. Orders sync hourly; Operations › Orders has Sync now.",
      "For payouts, also grant read_shopify_payments_payouts and read_shopify_payments_accounts.",
    ] },
    { id: "klaviyo", title: "Klaviyo (email list)", items: [
      "Klaviyo › Settings › API keys › a private key with lists:read, metrics:read and forms:read.",
      "Netlify: KLAVIYO_API_KEY, and KLAVIYO_LIST_ID = the list ids that make up your email list, comma-separated.",
    ] },
    { id: "metricool", title: "Metricool (social numbers, scheduling)", items: [
      "On Metricool's free plan, Claude reads it through the Metricool connector in a Claude chat and loads the week's numbers with scripts/social-daily.mjs.",
      "On a paid plan: METRICOOL_USER_ID and METRICOOL_API_TOKEN.",
    ] },
    { id: "ads", title: "Ads spend (Meta, Google)", items: [
      "Meta: META_ACCESS_TOKEN (a system user token with ads_read) and META_AD_ACCOUNT_ID (act_…).",
      "Google Ads: GOOGLE_ADS_DEVELOPER_TOKEN, GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET, GOOGLE_ADS_REFRESH_TOKEN, GOOGLE_ADS_CUSTOMER_ID (and GOOGLE_ADS_LOGIN_CUSTOMER_ID for a manager account).",
    ] },
    { id: "shipping", title: "Shipment tracking (FedEx, UPS)", items: [
      "developer.fedex.com › a project with the Track API, linked to your FedEx account: FEDEX_API_KEY and FEDEX_SECRET_KEY.",
      "developer.ups.com › an app with Tracking: UPS_CLIENT_ID and UPS_CLIENT_SECRET.",
      "Other carriers show the number with a link to look it up.",
    ] },
    { id: "other", title: "Everything else", items: [
      "Apollo (find a verified email for an investor, shop or journalist): APOLLO_API_KEY. Each lookup can cost an Apollo credit.",
      "Slack: incoming webhooks in SLACK_WEBHOOK_ROUTINES, SLACK_WEBHOOK_URL, SLACK_WEBHOOK_RAISE and SLACK_WEBHOOK_TASKS (#task-management pings).",
      "Claude routines and Claude in Slack: TENPLUS_AGENT_KEY and TENPLUS_RAISE_KEY, 32+ random characters each, made by you.",
      "Phone meeting reminders make their own keys the first time someone turns them on.",
    ] },
  ],
};

const P = (title, intro, sections, needs = []) => ({ title, intro, sections, needs });
const S = (id, title, items) => ({ id, title, items });

export const HELP = {
  thisweek: P("Dashboard", "How TenPlus is doing right now: cash, the raise, production, sales, content and creators, each against its normal range. Quiet when things are on course.", [
    S("read", "Reading it", [
      "The sentence on top says what is off course, in colour. Below it, each area is sorted into Off course · Watching · In range.",
      "Since you last looked lists what changed since your last visit.",
      "The four big numbers: cash now, raised, the next production run, first-time buyers.",
      "Flight path: month-end cash — actual, then the Budget's forecast, against your cash floor.",
      "Next 30 days: milestones and bills due.",
    ]),
    S("act", "Making it yours", [
      "Pin an area to keep it on top.",
      "The normal ranges (cash floor, runway, how many late items count as off course) are settings you can change.",
      "Tasks don't live here — what needs you is at the top of Gantt › List.",
    ]),
  ]),

  gantt: P("Gantt", "Every project on a timeline. Three styles behind one switch: Roadmap, Run 1 (the production countdown) and Classic (the editable week grid).", [
    S("use", "Using it", [
      "Click any bar to open the project. Drag to reschedule works in Classic.",
      "A project holds tasks (□ lines), each with its own date and owner (Dylan or Hendra).",
      "The filter at the top right picks whose work you see, and whether done work shows.",
      "Events marked Budgeted on Sales & Marketing › Events show up as bars too; dragging one moves the event.",
    ]),
    S("rules", "Good habits", [
      "Add new work under the project it belongs to, not as its own project, unless it really is separate.",
      "Mark a fine or filing date with ❗ (the ! switch on a task) so it never moves when the project does.",
    ]),
  ]),
  list: P("List", "The to-do view of the Gantt: what's overdue, due today, this week, and what's blocking what. Alarms for what needs you sit at the top.", [
    S("alarms", "Alarms", [
      "One alarm per cause, with why it matters and the button that fixes it. Snooze it to tomorrow or a week, or ✕ to clear it.",
      "Your view shows yours and shared ones; Everyone shows all.",
    ]),
    S("tasks", "Working the list", [
      "Quick add: type what needs doing and a due date; Claude puts it under the project it belongs to, or makes its own. Undo if it guessed wrong.",
      "Tick the circle to finish. Defer, Reschedule and Delete are on every row, each with Undo.",
      "Search finds a word in any project, task or description.",
      "By workstream groups the same projects by area.",
      "This week's workload warns when someone has more than their hours, and suggests what to push to next week. Nothing moves on its own.",
    ]),
  ]),
  formula: P("Formula", "Each product line's formula revisions and sample rounds: what changed, what was tested, what's blocking the next round.", [
    S("use", "Using it", ["Each line keeps its own revision number and rounds, so reformulating HYDRATION says nothing about the others.", "The ingredients themselves are on Operations › R&D / Formulation."]),
  ]),
  done: P("Done", "A recap of what got done in the last 7, 30 or 90 days, with a written summary on top.", [
    S("use", "Using it", ["Pick the period and whose work.", "The summary is written once per view; Update summary appears when more has been done since.", "Where the time went splits estimated hours into content, OS improvements and everything else."]),
  ]),

  overview: P("Finance overview", "Where Finance opens: cash now, runway, and every warning from the Finance screens in one list, each with the screen that fixes it.", [
    S("use", "Using it", ["Cash now is the latest bank reading rolled forward by what's been booked since. It shows how old the reading is.", "Every warning can be cleared with ✕; it comes back only if the fact changes."]),
  ], ["core"]),
  growth: P("Forecast", "The growth model: sales by channel, cost of goods, marketing spend and cash, month by month.", [
    S("use", "Using it", ["Change the drivers on the left; everything downstream updates.", "Cost per unit comes from the bill of materials (R&D / Formulation) and the pack prices from Unit economics — one number, one home."]),
  ]),
  budget: P("Budget", "The month-by-month plan against actuals. Planned commitments (payroll, purchase orders, events) are forecast until the month closes.", [
    S("use", "Using it", ["Actuals come from bank lines and booked receipts.", "Events only reach the budget once they're Budgeted or Confirmed."]),
  ]),
  unit_econ: P("Unit economics", "Price, cost and margin per sachet and per pack.", [
    S("packs", "Packs and prices", ["The sachet packs (3 and 12) and their prices are here; the seed loaded TenPlus's shop prices in rupiah. The labels still read $ — the numbers are IDR.", "Ships free is set per pack."]),
    S("cost", "Cost", ["Cost per sachet is the bill of materials from R&D / Formulation at your vendors' prices, plus packing. Fill in the ingredient amounts the site doesn't publish to get a real cost."]),
  ]),
  people: P("Payroll", "People costs: who, start date, salary, and when payroll begins. Feeds the Budget and Forecast.", [S("use", "Using it", ["Add a person with a start date; their cost appears from that month."])]),
  modelmap: P("How it works", "A map of how every finance number is built and where its inputs live. Read-only.", [S("use", "Using it", ["Follow a figure back to the screen that owns it."])]),
  cash: P("Bank", "The bank account: CSV imports, the reconciliation and money coming in.", [
    S("import", "Bringing in a statement", ["Export a CSV from the bank and drop it in. Each import can be undone.", "Each line is categorised by your rules; set a category by hand and it remembers that vendor."]),
    S("rec", "Reconciling", ["Opening + credits − debits should equal the statement. Any difference is shown, so nothing is plugged."]),
  ]),
  financing: P("Financing", "Rounds, loans and contributions: the money in from outside operations, and how each is accounted for.", [S("use", "Using it", ["A round holds its investors; the investors themselves are managed on Raise › Investors.", "Marking a round closed is its journal entry."])]),
  raise: P("Investors", "The raise: prospects, the board of investors from first contact to funded, and outreach.", [
    S("board", "Board and list", ["Prospects are people not contacted yet. The Board is everyone from Contacted on.", "Each investor's drawer holds the deal (stage, amount, next step) and the person (contact, notes, warm paths)."]),
    S("rules", "Rules built in", ["Only an approver (Dylan or Hendra) confirms someone is eligible.", "Outreach is off until you turn it on in Raise › Settings. Claude only drafts; you send."]),
  ], ["other"]),
  deck: P("Investor deck", "The deck, with its numbers read live from the model, and links you can send that track who opened them.", [S("use", "Using it", ["Each investor gets their own link.", "Edit the slides in deck/template.html."])]),
  pnl: P("P&L", "Profit and loss from the ledger, accrual basis: cost of goods only when product sells.", [S("use", "Using it", ["Click a line to see the entries behind it."])]),
  balance: P("Balance sheet", "Assets, liabilities and equity from the double-entry ledger. Inventory is an asset until it sells.", [S("use", "Using it", ["Click a line to see its entries. Fix a wrong number at its source record, never by typing a balance."])]),
  receipts: P("Expenses", "Receipts, invoices and bank lines, matched together.", [
    S("todo", "To do", ["Bank lines without a receipt, receipts without a bank line, and suggested matches to confirm."]),
    S("ledger", "Ledger", ["Drop receipts or invoices in; they're read automatically. The card that paid fills itself from that vendor's history.", "A possible duplicate is flagged before you save."]),
    S("setup", "Setup", ["Cards and accounts, CSV history, category rules and the Gmail receipt scan."]),
  ], ["google"]),

  plan_progress: P("Launch plan · Progress", "Are we doing the launch plan on time? Read live from the Gantt.", [S("use", "Using it", ["Phases and campaigns show done against time gone.", "What's late opens the List.", "+ Milestone adds a date to the Gantt."])]),
  scoreboard: P("Scoreboard", "Is it working? First-time buyers, repeat orders, subscriptions, cost per first order by channel, stock left.", [S("use", "Using it", ["All numbers come from Shopify orders and spend — nothing typed in.", "Flags (over target cost, something broke, order the next run) can be cleared with ✕."])], ["shopify", "ads"]),
  digital: P("Digital marketing", "Everything up to the first order: store visits, the email list, signup rate, social by platform, best posts, traffic by source.", [S("use", "Using it", ["Week = the last 7 whole days; month = 28.", "Social numbers are loaded weekly from Metricool."])], ["shopify", "klaviyo", "metricool"]),
  events: P("Events", "Events and activations: dates, costs, status and results. Status decides whether costs are forecast.", [S("use", "Using it", ["Consideration and Planned never reach the budget; Budgeted and Confirmed are forecast; Completed is actual.", "Budgeted events also appear on the Gantt."])]),
  usmap: P("Map", "Places on a map in layers, with targets and visits. Built for the US; add your own places.", [S("use", "Using it", ["Add a place by name; it's found on the map. Set it to target, visited or skip."])]),
  promo: P("Swag", "Promo materials: what you have, what's on order, what was used. Expensed when bought.", [S("use", "Using it", ["Open orders forecast into the budget in their expected month."])]),
  crm: P("Accounts", "Retail accounts: shops, gyms, cafés, distributors — their stage, contacts, activity and orders.", [S("use", "Using it", ["Move an account through its stages; Passed closes its conversations in Mail.", "Find emails asks Apollo for a verified address on the shop's own website."])], ["other"]),
  channels: P("Channel economics", "What each sales channel earns per unit: shelf price → what the retailer pays → your margin.", [S("use", "Using it", ["A channel can carry its own price per unit; others price off their margins."])]),
  influencer: P("Creators", "The creator pipeline: picked → contacted → said yes → kit sent → posted → selling.", [
    S("use", "Using it", ["Your move lists what needs you: approve applicants, OK a kit, send drafted invites.", "Open a creator's card to pick them, draft an invite email (never sent for you) or copy a suggested DM.", "Every stage move is logged on the card."]),
  ]),
  pr: P("Press", "Your press list: outlets, contacts and where each pitch stands.", [S("use", "Using it", ["Pitches are drafted as Gmail drafts from Mail › Outreach › Press — you rewrite the personal line and send.", "Find email asks Apollo."])], ["google", "other"]),
  gifts: P("Gifts", "Every free pack you send, whoever gets it, from idea to delivered and reviewed.", [S("use", "Using it", ["Add gift starts by finding the person, so one person keeps one record.", "A full address moves it to Ready to order. You make the $0 order in Shopify yourself."])]),
  campaign_calendar: P("Launch plan · Calendar", "The year's moments worth marketing around (holidays, seasons, your own news), and what you'll do for each.", [
    S("use", "Using it", [
      "Each moment is a big push (a full plan), a light touch (one post or one email line), a skip (with the reason), or part of a bigger push.",
      "A big push moves through research → waiting for a yes → approved → running → done. Answer Yes · Change · Skip this year on its row.",
      "A Yes adds the plan's tasks to the Gantt, under the campaign's one project, and queues its posts. Those reach Content › Ideas in the week they're for.",
      "It starts empty: add your own year's moments (for example Ramadan, Lebaran, Independence Day, Nyepi, your launch dates).",
    ]),
  ]),
  sponsors: P("Sponsors", "People and teams you back with product who give something back: a logo on their kit, your drink handed out at their events, posts.", [
    S("use", "Using it", [
      "One card per sponsor: who they are, the deal (what you give and what they give, each a line you tick when it's done), their discount code and their events.",
      "Stages: talking → agreed → active → paused or ended. Every move is logged on the card.",
      "Each product drop is a gift (Creators & Press › Gifts) linked to the sponsor, so its cost reaches the Budget like any gift.",
    ]),
  ]),
  meta: P("Meta ads", "Ad spend and results from Meta.", [S("use", "Using it", ["Spend feeds cost per first order on the Scoreboard."])], ["ads"]),

  content: P("Content", "The content engine: from an idea to a posted, scored video or carousel. Each post is a card that moves along the Board, and its page shows exactly what to do next.", [
    S("flow", "The flow, start to finish", [
      "1 · Idea — add one with + New ▾ › Idea from a reference: paste a TikTok or Instagram link of a video that worked, and a line about your idea. It waits on Ideas for a Yes.",
      "2 · Write — open the card. The Now bar at the top always says whose move it is and the one thing to do. Write your own line for each beat (the structure Claude mapped from the reference). Press Send my script to Claude for a review; take what you like with Use this as my line. Press ✓ Approve script when it's right.",
      "3 · Plan the shoot — Claude drafts the shot plan: camera for each line, extra B-roll, the cover photo. Change any shot, or Send to Claude with what should change.",
      "4 · Film — Start filming opens one line per screen on your phone. Afterwards, upload the clips on the Film tab (they go into the Drive B-roll folder and the Library).",
      "5 · Approve & build — tick the takes for this video. That starts the edit: Gemini plans the cut, the worker renders it, Gemini checks it.",
      "6 · Approve — watch the cut on the Approve tab with Gemini's notes. Ask for changes (a new version comes back) or approve it.",
      "7 · Post — the caption, sound and schedule. Mark it posted; results are pulled after 7 days and the card moves to Scored.",
    ]),
    S("views", "The views", [
      "This week — the week's posting plan by day and pillar. Drag a card to another day to move it.",
      "Board — every card in its column. Dragging opens the card where its next step is; it never starts a job by itself.",
      "Ideas — approve with Yes, make it · No (with a why, so Claude learns) · Not now.",
      "Library — every B-roll clip and photo, tagged, with where it came from.",
      "Plan — the strategy, targets, experiments and change log.",
    ]),
    S("broll", "B-roll and the Library", [
      "Paste your Google Drive B-roll folder's link on Library once. New videos dropped in it, or uploaded from the phone's ↑ B-roll, come in every hour.",
      "Clips are tagged (what's in them) so the editor can find the right one for each line. Your own B-roll note on a line always wins; write \"none\" for no cutaway.",
      "A line with no fitting clip gets no cutaway, and the card says so — no wrong clips.",
    ]),
    S("claude", "Talking to Claude", [
      "Talk to Claude (top of every card) is a chat about that post. Its suggestions only land when you press Use this — nothing you wrote is replaced without asking.",
      "Pass to … › hands the post to the other person with a note, and pings them.",
    ]),
    S("setup", "What it needs", [
      "ANTHROPIC_API_KEY for script reviews, shot plans and the chat.",
      "GEMINI_API_KEY for the cut plan and checks.",
      "Google (Drive) for B-roll uploads and the Library.",
      "The editing worker for automatic edits — see Setting up the connections.",
    ]),
  ], ["core", "gemini", "worker", "google", "metricool"]),

  rnd: P("R&D / Formulation", "Each product's ingredients and amounts (the bill of materials), and the research behind each line.", [
    S("bom", "Ingredients", [
      "Each SKU (Tropical Citrus, Mango Peach, Sea Salt Lemonade, Orange, Mixed Berry) lists every ingredient. A sachet is 7 g, so \"per 100 g\" is the share of the sachet.",
      "Sodium, chloride, potassium and magnesium carry the label amounts. The botanicals, vitamins and flavour are at 0 until you enter the real amounts from your formula sheet.",
      "Change an amount here and Unit economics, Purchasing and the Forecast all follow.",
    ]),
    S("research", "What's inside", ["The HYDRATION tab shows what's in a sachet and what each ingredient does, from mytenplus.com, plus the open questions."]),
  ]),
  questions: P("Questions", "What you're trying to find out from suppliers, and every answer. A quoted price shows what it would do to cost per unit.", [S("use", "Using it", ["+ Question, then + Answer as replies come in. The first answer marks it Answered."])]),
  vendors: P("Vendors", "One card per supplier: contacts, prices, terms, documents, lead times and their Drive folder.", [S("use", "Using it", ["Prices are tiers by quantity; Purchasing and costing read them.", "Ruled out retires a supplier and closes their open orders and conversations."])], ["google"]),
  purchasing: P("Purchasing", "Production runs and the purchase orders that feed them.", [S("use", "Using it", ["Set the run's order date and size; the planner works out what to buy from each vendor, in their minimum and step sizes.", "Generate POs drafts each one; a blocker (below a minimum, an unknown price) shows with a ✕ to order anyway.", "Mark a vendor Ordered or No PO needed when you bought another way."])], ["google"]),
  inventory: P("Inventory & Freight", "Stock on hand, inbound shipments and the inventory ledger at cost.", [S("use", "Using it", ["Check shipments reads new mail for tracking numbers and asks the carriers.", "Receiving a shipment puts it into stock at landed cost; it can be undone."])], ["shipping", "google"]),
  orders: P("Orders", "Every Shopify order on its road: pre-order → new → at the warehouse → shipped → delivered → paid out.", [S("use", "Using it", ["Need you lists orders stuck too long.", "Sync now pulls the latest from Shopify."])], ["shopify"]),

  mail: P("Mail", "Gmail inside the OS, plus Status (who owes whom), Calendar and Outreach.", [
    S("status", "Status", ["One row per supplier your production depends on, with each step (quote, account, PO, paid, shipped, landed) and the next move. Click a step's circle to set it."]),
    S("mail", "Mail", ["Inbox, search across every folder, reply, forward, attach from Drive. A compose window is a Gmail draft: it saves as you type.", "Task tags on an email (pay, sign, send…) are Gantt tasks too; ticking one ticks the other."]),
    S("calendar", "Calendar", ["Your Google calendars plus the OS's Events. Drag to move your own events. Add Claude sends Claude to a Google Meet."]),
    S("outreach", "Outreach", ["Templates and sends for investors, retailers, vendors, press and creators. Claude drafts; a person presses Send."]),
  ], ["google", "other"]),
  drive: P("Files", "Your Google Drive inside the OS.", [S("use", "Using it", ["Browse, search and open files. The OS never makes a folder unless you press New folder."])], ["google"]),
  resources: P("Company Resources", "Internal pages you share by link, and who read them for how long.", [S("use", "Using it", ["Add files from your computer or Drive; they become pages.", "Share writes one email per person with their own link — you press Send."])], ["google"]),
};

export function helpKey({ activeTab, activeView, pdNav } = {}) {
  if (activeTab === "powerman") return pdNav?.sub || null;
  if (activeTab === "timeline") return activeView || "gantt";
  return activeTab || null;
}

const ALIASES = { costmap: "modelmap", forecast: "growth", payables: "receipts", production: "purchasing", founders: "influencer", competitors: "content" };

export function helpFor(key) {
  if (!key) return null;
  const k = ALIASES[key] || key;
  const page = HELP[k];
  if (!page) return null;
  const needs = (page.needs || []).map((id) => SETUP.sections.find((s) => s.id === id)).filter(Boolean);
  return { key: k, ...page, needs };
}
