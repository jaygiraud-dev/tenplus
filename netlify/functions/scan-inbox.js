
const { google } = require("googleapis");
const { findPath } = require("./_lib/drive-folders");
const Anthropic  = require("@anthropic-ai/sdk");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const { CATEGORIES, bucketFromCategory } = require("../../src/lib/categories.js");
const { resolveCurrency } = require("../../src/lib/currencyRule.js");
const { cardNumbers } = require("../../src/lib/cardNumbers.js");
const { loadRules, categorize, recordHit } = require("./_lib/category-rules");

const { INVOICE_QUERY } = require("./_lib/receipt-search");
const { parseForward, rankAttachments, looksPaid } = require("./_lib/scan-mail");

const DEFAULT_LOOKBACK_DAYS = 30;

const MAX_NEW_PER_INVOCATION = 6;
const BUDGET_MS = 5500;

exports.handler = async (event) => {
  const t0 = Date.now();
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST" && event.httpMethod !== "GET") {
    return resp(405, { error: "Method not allowed" });
  }

  const user = await requireAuth(event, { allowServiceKey: true });
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });

  const supabaseUrl     = process.env.SUPABASE_URL;
  const supabaseService = process.env.SUPABASE_SERVICE_KEY;
  const clientId        = process.env.GOOGLE_CLIENT_ID;
  const clientSecret    = process.env.GOOGLE_CLIENT_SECRET;
  const anthropicKey    = process.env.ANTHROPIC_API_KEY;
  if (!supabaseUrl || !supabaseService) return resp(500, { error: "Supabase env vars missing" });
  if (!clientId || !clientSecret)       return resp(500, { error: "Google OAuth env vars missing" });
  if (!anthropicKey)                    return resp(500, { error: "ANTHROPIC_API_KEY missing" });

  const supabase  = createClient(supabaseUrl, supabaseService, { auth: { persistSession: false } });
  const anthropic = new Anthropic({ apiKey: anthropicKey });

  const { data: settingsRows, error: settingsErr } = await supabase
    .from("settings")
    .select("key, value")
    .in("key", [
      "gmail_refresh_token_hendra", "gmail_email_hendra",
      "gmail_refresh_token_dylan", "gmail_email_dylan",
      "scan_watermark_ts", "scan_pending_newest_ts",
    ]);
  if (settingsErr) return resp(500, { error: "Could not read settings", detail: settingsErr.message });

  const settings = {};
  (settingsRows || []).forEach((r) => { settings[r.key] = r.value; });

  let receiptsDriveClient = null;
  const hendraDriveToken = settings.gmail_refresh_token_hendra;
  if (hendraDriveToken) {
    const driveAuth = new google.auth.OAuth2(clientId, clientSecret);
    driveAuth.setCredentials({ refresh_token: hendraDriveToken });
    receiptsDriveClient = google.drive({ version: "v3", auth: driveAuth });
  }

  const accounts = [
    { handle: "hendra",   refreshToken: settings.gmail_refresh_token_hendra,   email: settings.gmail_email_hendra   || "hendra@mytenplus.com"   },
    { handle: "dylan", refreshToken: settings.gmail_refresh_token_dylan, email: settings.gmail_email_dylan || "dylan@mytenplus.com" },
  ].filter((a) => !!a.refreshToken);

  if (accounts.length === 0) {
    return resp(200, { scanned: 0, new_documents: 0, message: "No Gmail accounts connected yet." });
  }

  let body = {};
  if (event.httpMethod === "POST" && !tick) {
    try { body = JSON.parse(event.body || "{}"); } catch {  }
  }
  const WATERMARK_BUFFER_MS = 2 * 24 * 60 * 60 * 1000;
  const SAFETY_FLOOR_DAYS = 45;
  const floorAfter = Math.floor((Date.now() - SAFETY_FLOOR_DAYS * 24 * 60 * 60 * 1000) / 1000);
  const watermarkMs = Number(settings.scan_watermark_ts) || 0;
  let after;
  if (body.since && /^\d{4}-\d{2}-\d{2}$/.test(body.since)) {
    after = Math.floor(new Date(body.since + "T00:00:00Z").getTime() / 1000);
  } else if (watermarkMs > 0 && !body.full) {
    after = Math.min(Math.floor((watermarkMs - WATERMARK_BUFFER_MS) / 1000), floorAfter);
  } else {
    const days = Number(body.days) > 0 ? Number(body.days) : DEFAULT_LOOKBACK_DAYS;
    after = Math.floor((Date.now() - days * 24 * 60 * 60 * 1000) / 1000);
  }
  const allMessages = [];
  const perAccount = {};

  const { data: vendorsPre } = await supabase
    .from("vendors")
    .select("id, name, email_domain, category, bucket, payment_terms");
  const categoryRules = await loadRules();

  const { data: cardRows } = await supabase.from("card_registry").select("id, last4, former_last4, home_currency");
  const cardByLast4 = new Map();
  (cardRows || []).forEach((c) => { for (const n of cardNumbers({ former_last4: c.former_last4 })) cardByLast4.set(n, c); });
  (cardRows || []).forEach((c) => { if (c.last4) cardByLast4.set(String(c.last4).trim(), c); });
  const vendorDomainsForSearch = Array.from(new Set(
    (vendorsPre || [])
      .map((v) => (v.email_domain || "").trim().toLowerCase())
      .filter((d) => d && d.includes("."))
  ));
  const baseQuery = `(${INVOICE_QUERY}) after:${after}`;
  const extraDomainClauses = vendorDomainsForSearch.map((d) => `from:${d}`);
  const DOMAIN_CHUNK = 60;
  const domainChunks = [];
  for (let i = 0; i < extraDomainClauses.length; i += DOMAIN_CHUNK) {
    domainChunks.push(extraDomainClauses.slice(i, i + DOMAIN_CHUNK));
  }
  const queries = [baseQuery];
  domainChunks.forEach((chunk) => {
    queries.push(`(${chunk.join(" OR ")}) after:${after}`);
  });

  for (const acct of accounts) {
    const oauth = new google.auth.OAuth2(clientId, clientSecret);
    oauth.setCredentials({ refresh_token: acct.refreshToken });
    const gmail = google.gmail({ version: "v1", auth: oauth });

    let countForAccount = 0;
    for (const q of queries) {
      let pageToken;
      try {
        do {
          const r = await gmail.users.messages.list({
            userId: "me",
            q,
            maxResults: 100,
            pageToken,
          });
          const msgs = r.data.messages || [];
          msgs.forEach((m) => allMessages.push({ id: m.id, gmail, account: acct }));
          countForAccount += msgs.length;
          pageToken = r.data.nextPageToken;
        } while (pageToken && allMessages.length < 1500);
      } catch (err) {
        console.error(`Gmail list failed for ${acct.handle}:`, err.message);
        perAccount[acct.handle] = { email: acct.email, count: countForAccount, error: err.message };
        break;
      }
    }
    if (!perAccount[acct.handle]) {
      perAccount[acct.handle] = { email: acct.email, count: countForAccount };
    }
  }

  const seen = new Set();
  const unique = allMessages.filter((m) => seen.has(m.id) ? false : (seen.add(m.id), true));

  const ledgerAfter = body.since ? (body.ledger_after || new Date(t0).toISOString()) : null;
  let toProcess = unique;
  if (unique.length > 0) {
    const ids = unique.map((m) => m.id);
    const existingIds = new Set();
    for (let i = 0; i < ids.length; i += 100) {
      const slice = ids.slice(i, i + 100);
      let ledgerQ = supabase.from("scanned_emails").select("gmail_message_id").in("gmail_message_id", slice);
      if (ledgerAfter) ledgerQ = ledgerQ.gte("scanned_at", ledgerAfter);
      const [{ data: rec }, { data: com }, { data: seen }] = await Promise.all([
        supabase.from("receipts").select("gmail_message_id").in("gmail_message_id", slice),
        supabase.from("vendor_communications").select("gmail_message_id").in("gmail_message_id", slice),
        ledgerQ,
      ]);
      (rec || []).forEach((r) => existingIds.add(r.gmail_message_id));
      (com || []).forEach((r) => existingIds.add(r.gmail_message_id));
      (seen || []).forEach((r) => existingIds.add(r.gmail_message_id));
    }
    toProcess = unique.filter((m) => !existingIds.has(m.id));
  }
  const totalToProcess = toProcess.length;
  toProcess = toProcess.slice(0, MAX_NEW_PER_INVOCATION);
  let remainingAfterBatch = Math.max(0, totalToProcess - toProcess.length);

  const vendors = vendorsPre || [];
  const vendorByDomain = new Map();
  (vendors || []).forEach((v) => { if (v.email_domain) vendorByDomain.set(v.email_domain.toLowerCase(), v); });

  const normName = (s) => (s || "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\b(inc|llc|ltd|co|corp|company|corporation|holdings|group)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const vendorByNormName = new Map();
  (vendors || []).forEach((v) => { const n = normName(v.name); if (n) vendorByNormName.set(n, v); });

  const matchVendorByName = (text) => {
    const needle = normName(text);
    if (!needle) return null;
    if (vendorByNormName.has(needle)) return vendorByNormName.get(needle);
    for (const [norm, v] of vendorByNormName.entries()) {
      if (needle.includes(norm) || norm.includes(needle)) return v;
    }
    return null;
  };

  const parseTermsDays = (terms) => {
    if (!terms) return null;
    const t = String(terms).toLowerCase();
    const m = [...t.matchAll(/net\s*(\d+)/g)];
    if (m.length) return parseInt(m[m.length - 1][1], 10);
    if (/\b(due\s+(on|upon)\s+receipt|on\s+receipt|upon\s+receipt|cod|prepay|pre\s*-?\s*paid)\b/.test(t)) return 0;
    const bare = t.match(/(\d+)\s*(?:day|days)\b/);
    if (bare) return parseInt(bare[1], 10);
    return null;
  };
  const addDays = (iso, days) => {
    if (!iso || days == null) return null;
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return null;
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const logComm = async ({ vendor, fullMsg, id, subject, fromHeader, senderDomain, bodyText, scannedFrom, direction = "inbound" }) => {
    if (!vendor && !senderDomain) return false;
    const snippet = (fullMsg.data.snippet || bodyText || "").slice(0, 200);
    const sentAt = new Date(parseInt(fullMsg.data.internalDate, 10) || Date.now()).toISOString();
    const row = {
      vendor_id: vendor?.id || null,
      vendor_name: vendor?.name || null,
      gmail_message_id: id,
      gmail_thread_id: fullMsg.data.threadId || null,
      subject: subject || null,
      from_address: fromHeader || null,
      from_domain: senderDomain || null,
      snippet,
      body_text: (bodyText || "").slice(0, 4000),
      sent_at: sentAt,
      direction,
      scanned_from: scannedFrom,
    };
    const { error } = await supabase.from("vendor_communications").insert(row);
    if (error) console.warn("vendor_communications insert failed:", error.message);
    return true;
  };

  let newestProcessedMs = 0;
  const newDocs = [];
  const newComms = [];
  const errors = [];
  const skipped = [];
  const scannedSubjects = [];

  const processed = [];
  for (const { id, gmail, account } of toProcess) {
    if (processed.length > 0 && Date.now() - t0 > BUDGET_MS) break;
    processed.push(id);
    try {
      const fullMsg = await gmail.users.messages.get({ userId: "me", id, format: "full" });
      const internalMs = parseInt(fullMsg.data.internalDate, 10) || 0;
      if (internalMs > newestProcessedMs) newestProcessedMs = internalMs;

      const headers = fullMsg.data.payload?.headers || [];
      const fromHeader = (headers.find((h) => h.name === "From")?.value) || "";
      const subject    = (headers.find((h) => h.name === "Subject")?.value) || "";
      if (scannedSubjects.length < 30) scannedSubjects.push({ subject, from: fromHeader });

      const attachments = [];
      const walk = (parts) => {
        if (!parts) return;
        for (const p of parts) {
          if (p.filename && p.body?.attachmentId && (p.mimeType?.includes("pdf") || p.mimeType?.includes("image"))) {
            const fn = (p.filename || "").toLowerCase();
            const hint =
              /receipt/.test(fn)           ? "receipt" :
              /invoice|inv[_\-\s]?\d/.test(fn) ? "invoice" :
              null;
            const ph = p.headers || [];
            const dispo = (ph.find((h) => /^content-disposition$/i.test(h.name))?.value || "").trim().toLowerCase().split(";")[0];
            const contentId = ph.find((h) => /^content-id$/i.test(h.name))?.value || null;
            attachments.push({ attachmentId: p.body.attachmentId, filename: p.filename, mimeType: p.mimeType, hint, disposition: dispo || null, contentId, size: p.body.size });
          }
          if (p.parts) walk(p.parts);
        }
      };
      walk(fullMsg.data.payload?.parts);

      const bodyParts = [];
      const walkBody = (parts) => {
        if (!parts) return;
        for (const p of parts) {
          if (!p.filename && p.body?.data && (p.mimeType === "text/plain" || p.mimeType === "text/html")) {
            bodyParts.push({ mime: p.mimeType, data: p.body.data });
          }
          if (p.parts) walkBody(p.parts);
        }
      };
      if (fullMsg.data.payload?.body?.data && !fullMsg.data.payload.parts) {
        bodyParts.push({ mime: fullMsg.data.payload.mimeType || "text/plain", data: fullMsg.data.payload.body.data });
      }
      walkBody(fullMsg.data.payload?.parts);

      const decodeBody = (b64url) => {
        try { return Buffer.from(b64url.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); }
        catch { return ""; }
      };
      const stripHtml = (html) => html
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&#?\w+;/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      const plain = bodyParts.find((b) => b.mime === "text/plain");
      const html  = bodyParts.find((b) => b.mime === "text/html");
      const bodyText = (plain
        ? decodeBody(plain.data)
        : html ? stripHtml(decodeBody(html.data)) : "").slice(0, 8000);

      const fwd = parseForward({ subject, bodyText });
      const senderHeader = (fwd.forwarded && fwd.from) ? fwd.from : fromHeader;
      const domainMatch = senderHeader.match(/@([\w.-]+)/);
      const senderDomain = domainMatch?.[1]?.toLowerCase() || null;

      let vendor = null;
      if (senderDomain) {
        for (const [domain, v] of vendorByDomain.entries()) {
          if (senderDomain === domain || senderDomain.endsWith("." + domain)) { vendor = v; break; }
        }
      }
      if (!vendor) {
        const nameInFrom = senderHeader.replace(/<.*>/, "").replace(/"/g, "").trim();
        vendor = matchVendorByName(nameInFrom);
      }

      const ranked = rankAttachments(attachments, { hasBody: !!bodyText });
      const att = (() => {
        if (ranked.length <= 1) return ranked[0];
        const top = ranked.filter((a) => a.inline === ranked[0].inline && /pdf/i.test(a.mimeType || "") === /pdf/i.test(ranked[0].mimeType || ""));
        return top.find((a) => a.hint === "receipt") || top.find((a) => a.hint === "invoice") || top[0];
      })();

      if (ranked.length === 0 && !bodyText) {
        if ((vendor || senderDomain) && subject) {
          await logComm({ vendor, fullMsg, id, subject, fromHeader, senderDomain, bodyText: "", scannedFrom: account.email });
          newComms.push({ id, subject, vendor: vendor?.name || senderDomain });
        } else {
          skipped.push({ id, subject, reason: "no attachment, no body text" });
        }
        continue;
      }

      let attBuf = null;
      let storagePathFromAtt = null;
      let attMime = null;

      if (att) {
        const attResp = await gmail.users.messages.attachments.get({
          userId: "me", messageId: id, id: att.attachmentId,
        });
        attBuf = Buffer.from(attResp.data.data.replace(/-/g, "+").replace(/_/g, "/"), "base64");
        attMime = att.mimeType;
      }

      const forwardNote = fwd.forwarded
        ? `
THIS EMAIL IS A FORWARD. "${fromHeader}" only forwarded it and is NOT the vendor.
The actual message is the forwarded content below the forwarded-message header${fwd.from ? ` — original sender: ${fwd.from}` : ""}${fwd.date ? `, sent ${fwd.date}` : ""}.
Judge and extract from that original message. A forwarded receipt is a receipt.
`
        : "";
      const inlineNote = att?.inline
        ? `
The attached image is an inline image from the email (likely a logo or banner), not necessarily the document. If it shows no charge, read the email body as the document.
`
        : "";
      const contextText = `Subject: ${subject}
From:    ${fromHeader}
${forwardNote}${inlineNote}
Email body (truncated):
${bodyText || "(no body text)"}

FIRST decide whether this email is a genuine BILL or PAYMENT RECEIPT.
If it is anything else — a marketing/promotional email, newsletter, an email
signature or footer/banner (e.g. a "Company, an X Company" tagline), an
order/shipping/tracking notification, an account or security alert, or general
correspondence — it is NOT a document: set document_type to "other", amount to
null, invoice_number to null, and category_suggestion to "Ignore". Only extract
an amount when there is a REAL charge on an actual invoice or receipt — a total
due, a total paid, or itemised line items. A number that merely appears in a
banner, signature, address, or marketing copy is NOT an amount.

Return ONLY valid JSON, no markdown:
{
  "document_type": "receipt | invoice | other",
  "vendor": "company name or null",
  "date": "YYYY-MM-DD or null",
  "due_date": "YYYY-MM-DD or null",
  "payment_terms": "string or null",
  "invoice_number": "string or null",
  "amount": 00.00,
  "amount_printed": "the grand-total line EXACTLY as printed, with its currency marker — e.g. \\"CA$152.88\\", \\"$45.10\\", \\"€12,00\\" — or null",
  "currency": "USD | CAD | EUR | GBP | …",
  "card_last4": "4-digit string or null",
  "category_suggestion": "ONE of: ${CATEGORIES.join(" | ")}",
  "confidence": "high | medium | low"
}
Rules:
- amount must be a number, not a string. Use null for any unclear field.
- currency: DEFAULT IS USD. Only mark CAD when there is an explicit Canadian signal. Apply IN ORDER:
    1. CAD if the amount is prefixed with "CA$", "CA ", "C$", "CDN$", or the document says "CAD".
    2. CAD if the document shows a Canadian sales-tax line — GST, HST, PST, QST, "Goods and Services Tax", "Provincial Sales Tax", or a Canadian GST/HST business number.
    3. EUR if €, GBP if £.
    4. Otherwise USD — including a bare "$" with no currency marker (most US receipts look exactly like this). Do NOT infer CAD from anything other than rules 1–2.
  A plain "$" amount with no "CA"/"C$" prefix and no GST/PST/HST/QST line is USD.
- card_last4: if the document clearly prints the last 4 digits of the payment card (e.g. "Visa ****4759", "Card ending 3333", "charged to ****2567"), extract exactly those 4 digits. Null if not visible.
- date: the day the document was PAID or ISSUED ("Paid August 30, 2026", "Date: …", "Invoice date"). NEVER a billing-period or service-period date ("Jul 30–Aug 30, 2026" is a period, not the date). If only a period is printed, use its END date.
- due_date: ONLY fill if a literal calendar date is printed ("Due Apr 28, 2026"). Do NOT compute it from terms — put any stated terms in payment_terms instead and leave due_date null.
- payment_terms: copy stated terms verbatim ("Net 10", "Net 30", "Due on receipt", "2/10 Net 30", "Prepay"). Null if none stated.
- document_type: a document that shows the money has ALREADY MOVED — "Charged: CA$291.20", "Amount paid", "Payment received", "Thanks for your purchase", a card that was charged — is a "receipt", even when its title says "Invoice" or "Tax Invoice". "invoice" is only for a bill still to be paid: an amount due, a due date, payment instructions.
- If the email has an attached PDF/image that IS the document, prefer the file's contents over the email body when they disagree. An inline logo or banner image is not the document.`;

      const messageContent = [];
      if (attBuf) {
        const b64 = attBuf.toString("base64");
        const isPdf = (attMime || "").includes("pdf");
        messageContent.push(isPdf
          ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }
          : { type: "image",    source: { type: "base64", media_type: attMime || "image/jpeg", data: b64 } });
      }
      messageContent.push({ type: "text", text: contextText });

      const ocr = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 600,
        messages: [{ role: "user", content: messageContent }],
      });

      let extracted;
      try {
        const text = (ocr.content[0]?.text || "").trim().replace(/^```json\s*/i, "").replace(/^```\s*/, "").replace(/\s*```$/, "").trim();
        extracted = JSON.parse(text);
      } catch (e) {
        errors.push({ id, subject, error: "OCR parse failed", raw: (ocr.content[0]?.text || "").slice(0, 200) });
        continue;
      }

      const extractedAmt = typeof extracted.amount === "number" ? extracted.amount : parseFloat(extracted.amount) || 0;
      const extractedType = ["receipt", "invoice", "contract", "quote", "other"].includes(extracted.document_type) ? extracted.document_type : "other";
      const isInvoiceish = extractedType === "invoice" || extractedType === "quote";
      const isJunk =
        extracted.category_suggestion === "Ignore" ||
        (extractedAmt <= 0 && !isInvoiceish) ||
        (extractedType === "other" && !extracted.invoice_number);
      if (isJunk) {
        if ((vendor || senderDomain) && (bodyText || subject)) {
          await logComm({ vendor, fullMsg, id, subject, fromHeader, senderDomain, bodyText, scannedFrom: account.email });
          newComms.push({ id, subject, vendor: vendor?.name || senderDomain });
        } else {
          skipped.push({ id, subject, reason: `junk filter: type=${extractedType} amount=${extractedAmt} category=${extracted.category_suggestion || ""}` });
        }
        continue;
      }

      const docDate = extracted.date ? new Date(extracted.date) : new Date(parseInt(fullMsg.data.internalDate, 10) || Date.now());
      const year  = docDate.getFullYear();
      const month = String(docDate.getMonth() + 1).padStart(2, "0");

      let storagePath, uploadBody, uploadMime;
      if (attBuf && att) {
        const safeName = att.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
        storagePath = `inbox/${year}/${month}/${Date.now()}_${safeName}`;
        uploadBody  = attBuf;
        uploadMime  = att.mimeType;
      } else {
        const htmlPart = bodyParts.find((b) => b.mime === "text/html");
        const txtPart  = bodyParts.find((b) => b.mime === "text/plain");
        const raw = htmlPart ? decodeBody(htmlPart.data)
                  : txtPart  ? decodeBody(txtPart.data)
                             : bodyText;
        const ext = htmlPart ? "html" : "txt";
        storagePath = `inbox/${year}/${month}/${Date.now()}_email_${id}.${ext}`;
        uploadBody  = Buffer.from(raw, "utf8");
        uploadMime  = htmlPart ? "text/html" : "text/plain";
      }

      const { error: uploadErr } = await supabase.storage.from("receipts").upload(storagePath, uploadBody, {
        contentType: uploadMime, upsert: false,
      });
      if (uploadErr) { errors.push({ id, error: uploadErr.message, subject }); continue; }

      const { data: { publicUrl } } = supabase.storage.from("receipts").getPublicUrl(storagePath);

      const modelMonth = (docDate.getFullYear() - 2026) * 12 + (docDate.getMonth() + 1);

      const dateISO = docDate.toISOString().slice(0, 10);
      const isAutoCharge = looksPaid(bodyText, subject);
      let type = ["receipt", "invoice", "contract", "quote", "other"].includes(extracted.document_type) ? extracted.document_type : "invoice";
      if (isAutoCharge && type === "invoice") type = "receipt";
      const isInvoiceOrQuote = (type === "invoice" || type === "quote");

      if (!vendor && extracted.vendor) vendor = matchVendorByName(extracted.vendor);

      const termsString = extracted.payment_terms || vendor?.payment_terms || null;
      const receivedDate = new Date(parseInt(fullMsg.data.internalDate, 10) || Date.now());
      const receivedISO  = receivedDate.toISOString().slice(0, 10);
      let computedDue = null;
      if (isInvoiceOrQuote) {
        const days = parseTermsDays(termsString);
        const termsDue = days != null ? addDays(receivedISO, days) : null;
        const ocrDue   = extracted.due_date || null;
        if (termsDue && ocrDue) {
          computedDue = (new Date(ocrDue) > new Date(termsDue)) ? ocrDue : termsDue;
        } else {
          computedDue = termsDue || ocrDue || null;
        }
      }

      const amt = typeof extracted.amount === "number" ? extracted.amount : parseFloat(extracted.amount) || 0;

      const matchedCard = extracted.card_last4 ? cardByLast4.get(String(extracted.card_last4).trim()) : null;
      const resolvedCurr = resolveCurrency({
        printed: extracted.amount_printed,
        context: `${subject}\n${bodyText}`,
        card: matchedCard?.home_currency || null,
        model: extracted.currency,
      });
      let curr = resolvedCurr.currency;

      let amountUsd    = curr === "USD" ? amt : null;
      let exchangeRate = curr === "USD" ? 1   : null;
      if (curr !== "USD" && amt > 0) {
        const rate = await usdRate(curr);
        if (rate) { amountUsd = Math.round(amt * rate * 100) / 100; exchangeRate = rate; }
      }

      {
        const vName = extracted.vendor || vendor?.name;
        const invNum = extracted.invoice_number ? String(extracted.invoice_number).trim().toLowerCase() : null;
        let isDupe = false;

        if (invNum) {
          const { data: byInv } = await supabase
            .from("receipts").select("id, date").ilike("invoice_number", invNum);
          if ((byInv || []).some((e) => (e.date || "") === (dateISO || ""))) isDupe = true;
        }

        if (!isDupe && vName && amt > 0) {
          const nn = normName(vName);
          const firstWord = nn.split(" ")[0] || vName.slice(0, 8);
          const { data: existing } = await supabase
            .from("receipts").select("id, amount, invoice_number, date, vendor")
            .ilike("vendor", `%${firstWord.replace(/%/g, "")}%`);
          const newTokens = new Set(nn.split(" ").filter((w) => w.length > 2));
          isDupe = (existing || []).some((e) => {
            const sameDate = (e.date || "") === (dateISO || "");
            if (invNum && e.invoice_number) {
              return String(e.invoice_number).trim().toLowerCase() === invNum ? sameDate : false;
            }
            const en = normName(e.vendor);
            const sharesToken = en.split(" ").some((w) => w.length > 2 && newTokens.has(w));
            if (!sharesToken) return false;
            const amtClose = Math.abs((parseFloat(e.amount) || 0) - amt) <= Math.max(0.5, amt * 0.01);
            return amtClose && sameDate;
          });
        }

        if (isDupe) {
          skipped.push({ id, subject, reason: "duplicate — this charge is already recorded" });
          continue;
        }
      }

      let category = null, categorySource = null;
      const ruleHit = categorize([extracted.vendor, vendor?.name, senderDomain, senderHeader], categoryRules);
      if (ruleHit) { category = ruleHit.category; categorySource = "rule"; recordHit(ruleHit.rule); }
      else if (vendor?.category) { category = vendor.category; categorySource = "vendor"; }
      else if (extracted.category_suggestion && CATEGORIES.includes(extracted.category_suggestion)) { category = extracted.category_suggestion; categorySource = "ocr"; }

      const insertRow = {
        type,
        vendor: extracted.vendor || vendor?.name || null,
        vendor_id: vendor?.id || null,
        date: dateISO,
        due_date: isInvoiceOrQuote ? computedDue : null,
        payment_terms: isInvoiceOrQuote ? termsString : null,
        invoice_number: extracted.invoice_number || null,
        amount: amt,
        currency: curr,
        amount_usd: amountUsd,
        exchange_rate: exchangeRate,
        category: category,
        bucket: bucketFromCategory(category) || null,
        category_source: categorySource,
        image_path: storagePath,
        image_url: publicUrl,
        gmail_message_id: id,
        gmail_thread_id: fullMsg.data.threadId,
        email_date: receivedDate.toISOString(),
        scanned_from: account.email,
        extracted_by: "claude",
        confidence: extracted.confidence || null,
        month: modelMonth,
        status: isInvoiceOrQuote ? "pending" : "unmatched",
      };

      const { data: saved, error: insertErr } = await supabase.from("receipts").insert(insertRow).select().single();
      if (insertErr) { errors.push({ id, error: insertErr.message, subject }); continue; }
      newDocs.push(saved);

      if (receiptsDriveClient && uploadBody) {
        try {
          const { Readable } = require("stream");
          const at = await findPath(receiptsDriveClient, "root", ["Operations", "Receipts", String(year), `${year}-${month}`]);
          if (!at || at.depth < 2) throw new Error("no OPERATIONS › Receipts folder in Drive — not copied");
          const monthFolderId = at.id;
          const driveName = att ? att.filename.replace(/[^a-zA-Z0-9._\- ]/g, "_") : `receipt_${dateISO}_${id}.${uploadMime.includes("html") ? "html" : "txt"}`;
          const driveUpload = await receiptsDriveClient.files.create({
            requestBody: { name: driveName, parents: [monthFolderId] },
            media: { mimeType: uploadMime, body: Readable.from(uploadBody) },
            fields: "id,webViewLink",
          });
          if (saved?.id && driveUpload.data?.webViewLink) {
            await supabase.from("receipts").update({ drive_url: driveUpload.data.webViewLink }).eq("id", saved.id);
            saved.drive_url = driveUpload.data.webViewLink;
          }
        } catch (driveErr) {
          console.warn("Drive upload failed (non-fatal):", driveErr.message);
        }
      }
    } catch (err) {
      errors.push({ id, error: err.message });
    }
  }

  remainingAfterBatch = Math.max(0, totalToProcess - processed.length);

  if (processed.length) {
    const stamp = new Date().toISOString();
    await supabase
      .from("scanned_emails")
      .upsert(processed.map((id) => ({ gmail_message_id: id, scanned_at: stamp })), { onConflict: "gmail_message_id" })
      .then(() => {}, () => {});
  }

  {
    const pendingPrev = Number(settings.scan_pending_newest_ts) || 0;
    const pendingNewest = Math.max(pendingPrev, watermarkMs, newestProcessedMs);
    const rows = [];
    if (remainingAfterBatch === 0) {
      if (pendingNewest > 0) rows.push({ key: "scan_watermark_ts", value: String(pendingNewest) });
      rows.push({ key: "scan_pending_newest_ts", value: "0" });
    } else if (pendingNewest > pendingPrev) {
      rows.push({ key: "scan_pending_newest_ts", value: String(pendingNewest) });
    }
    if (rows.length) await supabase.from("settings").upsert(rows, { onConflict: "key" }).then(() => {}, () => {});
  }

  const autoRetired = [];
  const newReceipts = newDocs.filter((d) => d.type === "receipt");
  if (newReceipts.length > 0) {
    for (const receipt of newReceipts) {
      if (!receipt.vendor) continue;
      const vendorSlug = receipt.vendor.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 30);
      const { data: matchedInvoices } = await supabase
        .from("receipts")
        .select("id, amount, currency, paid_from")
        .in("status", ["pending"])
        .in("type", ["invoice", "quote"])
        .ilike("vendor", `%${receipt.vendor.slice(0, 20).replace(/%/g, "")}%`);
      for (const inv of matchedInvoices || []) {
        const diff = Math.abs(parseFloat(inv.amount) - parseFloat(receipt.amount));
        const pct  = parseFloat(inv.amount) > 0 ? diff / parseFloat(inv.amount) : 1;
        if (diff > 1 && pct > 0.02) continue;
        await supabase.from("receipts").update({
          status:     "paid",
          paid_date:  receipt.date,
          paid_from:  receipt.paid_from || inv.paid_from || null,
          payment_ref: `Auto-retired: matched receipt ${receipt.id}`,
        }).eq("id", inv.id);
        autoRetired.push({ invoice_id: inv.id, receipt_id: receipt.id, vendor: receipt.vendor });
      }
    }
  }

  const scanSummary = {
    scanned_at: new Date().toISOString(),
    new_documents: newDocs.length,
    new_communications: newComms.length,
    auto_retired: autoRetired.length,
    new_rows: newDocs.map((d) => ({
      id: d.id, type: d.type, vendor: d.vendor, amount: d.amount,
      currency: d.currency, date: d.date, due_date: d.due_date,
      invoice_number: d.invoice_number, status: d.status,
    })),
  };
  await supabase.from("settings").upsert([
    { key: "last_inbox_scan_at",     value: new Date().toISOString() },
    { key: "last_weekly_scan_result", value: JSON.stringify(scanSummary) },
  ], { onConflict: "key" });

  const chain = Number(body.chain) || 0;
  if (remainingAfterBatch > 0 && chain < 20 && body.driver !== "client") {
    try {
      const base = process.env.URL || process.env.DEPLOY_PRIME_URL || "https://tenplus-gtm.netlify.app";
      fetch(`${base}/.netlify/functions/scan-inbox`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-scan-chain": "1", Authorization: `Bearer ${supabaseService}` },
        body: JSON.stringify({ ...body, chain: chain + 1, ...(ledgerAfter ? { ledger_after: ledgerAfter } : {}) }),
      }).catch(() => {});
    } catch {  }
  }

  if (tick) {
    return resp(200, { processed: processed.length, new_documents: newDocs.length, remaining: remainingAfterBatch });
  }

  return resp(200, {
    processed: processed.length,
    elapsed_ms: Date.now() - t0,
    ledger_after: ledgerAfter,
    scanned: unique.length,
    new_documents: newDocs.length,
    new_communications: newComms.length,
    auto_retired: autoRetired.length,
    scan_mode: (body.since || (watermarkMs > 0 && !body.full)) ? "incremental" : "full",
    since_epoch: after,
    vendor_domains_searched: vendorDomainsForSearch.length,
    remaining: remainingAfterBatch,
    accounts: accounts.map((a) => a.email),
    per_account: perAccount,
    already_saved: unique.length - totalToProcess,
    skipped: skipped.length ? skipped : undefined,
    errors: errors.length ? errors : undefined,
    sample_subjects: scannedSubjects,
    new_rows: newDocs.map((d) => ({
      id: d.id,
      type: d.type,
      vendor: d.vendor,
      amount: d.amount,
      currency: d.currency,
      date: d.date,
      due_date: d.due_date,
      invoice_number: d.invoice_number,
      status: d.status,
      image_url: d.image_url,
    })),
  });
};

const resp = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

async function usdRate(from) {
  if (!from || from === "USD") return 1;
  try {
    const r = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=USD`);
    if (!r.ok) return null;
    const j = await r.json();
    return j?.rates?.USD || null;
  } catch {
    return null;
  }
}
