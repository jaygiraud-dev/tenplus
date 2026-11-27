
const Anthropic = require("@anthropic-ai/sdk");
const { createClient } = require("@supabase/supabase-js");

const MODEL = "claude-sonnet-4-6";
const MAX_TOOL_ITERATIONS = 6;

const READABLE_TABLES = new Set([
  "receipts",
  "transactions",
  "vendors",
  "vendor_communications",
  "content_pieces",
  "content_attachments",
  "content_comments",
  "content_reactions",
  "notifications",
  "settings",
  "crm_accounts",
  "channels",
  "events",
  "pack_formats",
  "unit_economics",
  "revenue_forecast",
  "finance_settings",
  "bom_items",
  "bom_unit_cost",
  "vendor_prices",
  "vendor_coa",
  "seeding_campaigns",
]);

const SCHEMA_SUMMARY = `\
Tables you can read with query_table:

receipts            — captured docs. type ∈ receipt|invoice|contract|quote|other.
                      Cols: id, type, vendor, vendor_id, date, due_date, payment_terms,
                      invoice_number, amount, currency, amount_usd, exchange_rate,
                      category, bucket, paid_from, paid_date, status (unmatched|pending|
                      matched|paid|ignored), confidence, month, scanned_from, image_url,
                      gmail_message_id, created_at.

transactions        — bank-CSV-imported or invoice-paid txns. Cols: id, date, vendor,
                      vendor_id, amount, amount_usd, currency, category, bucket, month,
                      source, receipt_id, status, paid_from, notes.

vendors             — supplier catalog. Cols: id, name, email_domain, category, bucket,
                      payment_terms, status.

vendor_communications — non-invoice email threads from known vendor domains
                      (quotes-in-body, status updates, scheduling, anything
                      that isn't an invoice). Invoices/receipts go to the
                      receipts table; use this for "what's the latest with
                      <vendor>?" or "has Saffron replied?" questions.
                      Cols: id, vendor_id, vendor_name, gmail_message_id,
                      gmail_thread_id, subject, from_address, from_domain,
                      snippet, body_text, sent_at, direction (inbound/outbound).

content_pieces      — content board. status ∈ backlog|filming|editing|scheduled|posted.
                      Gantt tasks can link to content_pieces via task.linked_content_ids
                      (stored in the tenplus JSONB blob — not queryable from here directly,
                      but the user may ask "what's blocking the organic sprint?" — that
                      means looking at posted vs total content for that task's linked IDs).
                      Cols: id, short_id (V1/S2/O17/N1), title, hook, type
                      (reel|carousel|static|written), audience (a|b|both), paid, week,
                      status, owner, caption, asset_url, scheduled_date, posted_date,
                      funnel_stage (tof|mof|bof|organic), platform[], review_requested_from,
                      review_requested_by, review_requested_at.

content_attachments — files uploaded to a piece. Cols: piece_id, filename, file_url,
                      content_type, size_bytes, uploaded_by, created_at.

content_comments    — Cols: piece_id, author, body, created_at.

content_reactions   — 👍/👎. Cols: piece_id, author, reaction ('up'|'down').

notifications       — Cols: target_user, source_user, type, title, body, link, read_at.

settings            — kv config (last scan time, connected mailboxes, fx rates). Credentials are never returned.

── Finance / GTM (read-only) ──────────────────────────────────────────────

crm_accounts        — Sales & Marketing CRM: retail/channel prospects & their
                      order forecasts. account_type ∈ retail|kava_bar|lifestyle_club (premium clubs)
                      (venue lists). stage ∈ prospect|contacted|sampling|
                      negotiating|won|lost. Cols: id, name, account_type, stage,
                      priority, owner, city, state, area, website, instagram,
                      phone, email, contact_name, next_action, next_action_at,
                      last_contact_at, est_value, tags, notes, channel_type
                      (matches channels.key), order_pack (4-pack|8-pack|12-pack|24-pack),
                      order_units (packs/shipment), order_cadence (once|monthly|
                      quarterly|custom), order_interval_months, order_occurrences,
                      order_start_ym ('YYYY-MM'), order_budget_mode (off|forecast),
                      order_freight_override.

channels            — the 8 wholesale channel TYPES + their margin stack. key ∈
                      specialty_retail|gyms|natural_grocer|distributor|cruise_line|
                      event_venue|amazon|big_box. margin_pct = the buyer's margin
                      (retailer for direct lanes, distributor for the distributor
                      lane, 25% default). retail_margin_pct = downstream retailer
                      margin, only non-zero for the distributor lane (42%).
                      commission_pct = broker/inside fees. freight_absorbed = true
                      means TenPlus prepays outbound freight (FOB dest); default false
                      = buyer pays (pass-through). Cols: id, name, key, type,
                      margin_pct, retail_margin_pct, commission_pct, freight_absorbed,
                      pack, status, notes.

events            — field/sampling events. status ∈ consideration|scheduled|
                      confirmed|completed|cancelled. Cols: id, name, event_date,
                      end_date, application_deadline, location, audience_type,
                      cans_distributed, qr_scans, email_optins, sms_optins,
                      discount_code, code_redemptions, new_ig_follows, dtc_orders_7d,
                      dtc_orders_30d, cost_travel, cost_product, cost_shipping,
                      cost_other, budget_forecast, budget_mode (off|forecast),
                      status, link, notes.

pack_formats        — the sellable pack SKUs. Cols: id, cans (1|6|12), price_per_can,
                      msrp (pack shelf price), fc_discount_pct, outbound_ship_cost
                      (what the 3PL charges us), shipping_charged (what the
                      customer pays for DTC shipping — margin line), ship_absorbed
                      (true = free shipping, we eat it), is_primary, active, note.

unit_economics      — VIEW: per-SKU per-pack landed economics, recomputed from
                      pack_formats + BOM + rate cards. Cols: sku_id, sku_name, pack,
                      cans, run_size, mfg_cogs_per_can, pack_mfg_cogs,
                      pack_inbound_freight, pack_fulfillment, pack_outbound_ship
                      (NET we bear on shipping: cost − charge, negative = we make
                      margin), pack_total_cogs, price_full, price_fc,
                      contribution_full, contribution_fc, margin_pct_full,
                      margin_pct_fc. NOTE: pack_mfg_cogs here is a stale static
                      BOM cost; the REAL manufactured cost per can is
                      finance_settings.prod_cogs_per_can (from the live production
                      run) — prefer that for COGS questions.

revenue_forecast    — DTC unit forecast by scenario. scenario ∈ low|med|high.
                      Cols: scenario, sixpacks, twelvepacks, growth_pct.

finance_settings    — kv finance config. key/num/txt rows. Notable keys:
                      prod_cogs_per_can (REAL manufactured cost/can, ~1.31),
                      price_single / price_6pack / price_12pack (pack sell prices),
                      msrp_per_can, reorder_point_pct, forecast_active_scenario.
                      Query the 'num' col for numeric values, 'txt' for text.

skus                — one row per SKU. Cols: id, name, flavor, can_ml, label_basis_g,
                      active, ph, brix, density_g_ml, formula_note, stage
                      ('production' | 'rnd'). PRODUCTION: pear-green-tea and
                      lime-hibiscus (HYDRATION). R&D ONLY: pear-green-tea-inspire and
                      lime-hibiscus-inspire (INSPIRE kratom variants, 35 mg
                      mitragynine/can, no kava) — they have a BOM so the formula can
                      be shown, but are NOT made, costed, bought or sold: exclude
                      stage = 'rnd' from any run, COGS, purchasing or revenue answer.

bom_items           — the bill of materials: one row per ingredient per SKU.
                      Cols: id, sku_id (see skus; join and filter stage), cost_code,
                      ingredient, supplier, grams_per_100g (usage on the 100 g label
                      basis), cost_per_100g, vendor_id, vendor_product_code,
                      purchase_unit (kg|lb), unit_grams (g per purchase unit: kg=1000,
                      lb=453.592), moq_qty (min order in purchase_unit), step, note.
                      PER-CAN QUANTITY = grams_per_100g × 3.55 (a 12 oz / 355 mL can).
                      For "how much <ingredient> to make N cans": grams_per_100g ×
                      3.55 × N. e.g. stevia (cost_code 130012834) grams_per_100g
                      0.0120 → 0.0426 g/can → 426 g (0.43 kg) for 10k cans.

bom_unit_cost       — VIEW over bom_items with grams_per_can and multiplier already
                      computed. Cols: id, sku_id, sku_name, can_ml, multiplier
                      (can_ml/100 = 3.55), ingredient, grams_per_can, cost_per_can,
                      vendor_id, vendor_product_code, purchase_unit, unit_grams,
                      moq_qty. Prefer this when you want grams_per_can directly.

vendor_prices       — tiered vendor price book. Cols: vendor_id, product_code, label,
                      unit (kg|lb), min_qty (lower bound of the tier, in unit),
                      price_per_unit, note. Tier rule: for order qty q, use the row
                      with the greatest min_qty ≤ q.

vendor_coa          — certificates of analysis (lab results) per vendor lot. Use this
                      for kava chemotype / potency / heavy-metal / micro questions.
                      Cols: vendor_id, vendor_name, product, item_code, lot, mfd,
                      source (inhouse|lab name), botanical_name, species_noble,
                      noble_assessment, chemotype (6-digit kavalactone rank order),
                      total_kavalactones (% w/w), kavalactones (jsonb of each
                      kavalactone %), flavokavain_a, flavokavain_b, heavy_metals
                      (jsonb ppm), microbiological (jsonb), doc_name, note. The lot of record is the newest row for that vendor (created_at).

seeding_campaigns   — creator-seeding waves (lives under Influencers, not Events).
                      One row = one wave: gift product to N creators, track the
                      signals. Cols: id, name, campaign_date, end_date,
                      audience_type, status, seed_creators, seed_pack (4-pack|
                      8-pack|12-pack|24-pack), influencer_ids (jsonb — roster ids in the
                      wave), discount_code, qr_scans, email_optins, sms_optins,
                      code_redemptions, new_ig_follows, dtc_orders_7d,
                      dtc_orders_30d, branded_search_lift, cost_product (gifted
                      inventory, non-cash), cost_shipping + cost_other (the cash
                      cost → Influencer & Affiliate budget line), budget_mode
                      (off|forecast|actual — only 'actual' hits the cash budget;
                      forecast is owned by the Growth Engine), notes.
`;

const TOOLS = [
  {
    name: "query_table",
    description: "Read rows from one of the whitelisted tables. Use filters to narrow down (eq, gte, lte, ilike, in). Returns up to `limit` rows. Always prefer specific filters over fetching everything.",
    input_schema: {
      type: "object",
      required: ["table"],
      properties: {
        table:   { type: "string", description: "Table name (see schema)." },
        columns: { type: "string", description: "Comma-separated columns. Default '*'.", default: "*" },
        filters: {
          type: "array",
          description: "Array of filter clauses. Each: { col, op, value }. Ops: eq, neq, gt, gte, lt, lte, ilike (use %x%), in (value is array).",
          items: {
            type: "object",
            required: ["col", "op", "value"],
            properties: {
              col:   { type: "string" },
              op:    { type: "string", enum: ["eq", "neq", "gt", "gte", "lt", "lte", "ilike", "in", "is"] },
              value: { description: "Filter value. For 'in' pass an array. For 'is' use 'null' or 'not null'." },
            },
          },
        },
        order_by: { type: "string", description: "Column to order by." },
        ascending: { type: "boolean", description: "Default false (descending)." },
        limit:    { type: "number", description: "Max rows. Default 25, cap 200." },
      },
    },
  },
  {
    name: "aggregate",
    description: "Sum/count/avg a numeric column across rows in a table, optionally grouped. Use for totals and cohort math. Returns one row per group.",
    input_schema: {
      type: "object",
      required: ["table", "agg"],
      properties: {
        table:   { type: "string" },
        agg:     { type: "string", enum: ["sum", "count", "avg"] },
        column:  { type: "string", description: "Numeric column to aggregate. Omit for count." },
        group_by:{ type: "string", description: "Optional column to group by." },
        filters: {
          type: "array",
          items: {
            type: "object",
            required: ["col", "op", "value"],
            properties: {
              col:   { type: "string" },
              op:    { type: "string", enum: ["eq", "neq", "gt", "gte", "lt", "lte", "ilike", "in", "is"] },
              value: {},
            },
          },
        },
      },
    },
  },
  {
    name: "today",
    description: "Return today's date in ISO format and the current model month (1=Jan2026, 2=Feb2026, ...). Use when you need to filter by 'this month' or 'overdue'.",
    input_schema: { type: "object", properties: {} },
  },

  {
    name: "set_piece_status",
    description: "Move a content piece to a new column on the content board. Use this when the user asks to advance/move a piece (e.g. 'move V3 to editing', 'mark V1 posted'). For destructive transitions (posted → backlog), confirm with the user first.",
    input_schema: {
      type: "object",
      required: ["piece_id", "status"],
      properties: {
        piece_id: { type: "number", description: "content_pieces.id" },
        status:   { type: "string", enum: ["backlog","filming","editing","scheduled","posted"] },
        scheduled_date: { type: "string", description: "ISO date when status='scheduled'. Optional." },
        posted_date:    { type: "string", description: "ISO date when status='posted'. Defaults to today if omitted." },
      },
    },
  },
  {
    name: "set_piece_review",
    description: "Mark a content piece as 'awaiting review from <person>'. Pass review_requested_from='' to clear. The current user passes review_requested_by as their handle ('hendra' or 'dylan').",
    input_schema: {
      type: "object",
      required: ["piece_id"],
      properties: {
        piece_id: { type: "number" },
        review_requested_from: { type: "string", description: "Handle of the reviewer ('hendra'|'dylan') or empty string to clear." },
        review_requested_by:   { type: "string", description: "Handle of the requester. Default 'hendra'." },
      },
    },
  },
  {
    name: "add_piece_comment",
    description: "Drop a comment on a content piece's thread.",
    input_schema: {
      type: "object",
      required: ["piece_id", "body"],
      properties: {
        piece_id: { type: "number" },
        author:   { type: "string", description: "Handle ('hendra'|'dylan'). Default 'hendra'." },
        body:     { type: "string" },
      },
    },
  },
  {
    name: "mark_invoice_paid",
    description: "Mark a receipts row (type='invoice') as paid. Used for the Payables flow when the user confirms an invoice was paid. ALWAYS confirm the invoice details (vendor + amount) with the user before calling — invoices are money-touching, not reversible without user intervention.",
    input_schema: {
      type: "object",
      required: ["receipt_id"],
      properties: {
        receipt_id: { type: "number", description: "receipts.id" },
        paid_from:  { type: "string", enum: ["shareholder_loan","business_visa","business_checking","wire","other"], description: "Which account the payment came from. Required for proper bank reconciliation." },
        paid_date:  { type: "string", description: "ISO date paid. Defaults to today if omitted." },
      },
    },
  },
  {
    name: "update_receipt_category",
    description: "Re-categorize a receipts row. Useful when the user disagrees with the OCR-suggested category or wants to bulk-reassign. Pass `bucket` to also update bucket; otherwise it mirrors category.",
    input_schema: {
      type: "object",
      required: ["receipt_id", "category"],
      properties: {
        receipt_id: { type: "number" },
        category:   { type: "string", description: "One of the CATEGORIES list (e.g. 'GTM - Content', 'COGS - Product', 'G&A - Legal'). Pass 'Ignore' to mark as junk." },
        bucket:     { type: "string", description: "Bucket for budget rollup. Defaults to category if omitted." },
      },
    },
  },
  {
    name: "propose_vendor_upload",
    description: "Propose uploading an attached file to a specific vendor's Drive folder. Use this ONLY when the user has dropped files into the Copilot (you'll see them listed in <attachments> in the system prompt). attachment_index is 0-based per the listed order. Returns the folder_id; the frontend then performs the actual upload locally. For each attachment, infer the vendor from the filename (e.g. 'Saffron_quote_2026.pdf' → Saffron); ALWAYS confirm with the user in chat before calling this — list which file goes to which vendor + ask 'OK to upload?'. If ambiguous, ask the user.",
    input_schema: {
      type: "object",
      required: ["attachment_index", "vendor_id"],
      properties: {
        attachment_index: { type: "number", description: "0-based index into the attachment list shown in <attachments>." },
        vendor_id: { type: "string", description: "vendors.id (uuid)." },
      },
    },
  },
  {
    name: "add_notification",
    description: "Send an in-app notification to hendra or dylan. Use this when the user asks you to ping the other person about something specific.",
    input_schema: {
      type: "object",
      required: ["target_user", "type", "title"],
      properties: {
        target_user: { type: "string", enum: ["hendra", "dylan"] },
        source_user: { type: "string", description: "Handle of the sender. Default 'hendra'." },
        type:        { type: "string", description: "Free-form category, e.g. 'mention','reminder','fyi'." },
        title:       { type: "string" },
        body:        { type: "string" },
        link:        { type: "string", description: "Optional internal link, e.g. '?card=42' for a content piece." },
      },
    },
  },
];

const supabaseService = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error("Supabase service env vars not configured");
  return createClient(url, key, { auth: { persistSession: false } });
};

const applyFilters = (q, filters) => {
  for (const f of filters || []) {
    if (!f?.col || !f?.op) continue;
    const { col, op, value } = f;
    switch (op) {
      case "eq":    q = q.eq(col, value); break;
      case "neq":   q = q.neq(col, value); break;
      case "gt":    q = q.gt(col, value); break;
      case "gte":   q = q.gte(col, value); break;
      case "lt":    q = q.lt(col, value); break;
      case "lte":   q = q.lte(col, value); break;
      case "ilike": q = q.ilike(col, value); break;
      case "in":    q = q.in(col, Array.isArray(value) ? value : [value]); break;
      case "is":    q = q.is(col, value); break;
    }
  }
  return q;
};

const SECRET_KEY_PATTERNS = ["%token%", "%secret%", "%password%", "%credential%"];
const hideSecrets = (q, table) => {
  if (table !== "settings") return q;
  for (const p of SECRET_KEY_PATTERNS) q = q.not("key", "ilike", p);
  return q;
};

const runTool = async (name, input, sb) => {
  if (name === "today") {
    const d = new Date();
    const iso = d.toISOString().slice(0, 10);
    const modelMonth = (d.getFullYear() - 2026) * 12 + d.getMonth() + 1;
    return { date: iso, model_month: modelMonth };
  }

  if (name === "query_table") {
    const table = input.table;
    if (!READABLE_TABLES.has(table)) return { error: `Table '${table}' is not readable.` };
    const columns = input.columns || "*";
    const limit = Math.min(Math.max(parseInt(input.limit ?? 25, 10) || 25, 1), 200);
    let q = hideSecrets(sb.from(table).select(columns).limit(limit), table);
    q = applyFilters(q, input.filters);
    if (input.order_by) q = q.order(input.order_by, { ascending: !!input.ascending });
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { rows: data || [], row_count: (data || []).length };
  }

  if (name === "set_piece_status") {
    const { piece_id, status, scheduled_date, posted_date } = input;
    const allowed = ["backlog","filming","editing","scheduled","posted"];
    if (!allowed.includes(status)) return { error: `Invalid status '${status}'` };
    const patch = { status };
    if (status === "scheduled" && scheduled_date) patch.scheduled_date = scheduled_date;
    if (status === "posted") patch.posted_date = posted_date || new Date().toISOString().slice(0, 10);
    const { data, error } = await sb.from("content_pieces").update(patch).eq("id", piece_id).select("id, short_id, title, status").single();
    if (error) return { error: error.message };
    return { ok: true, summary: `${data.short_id || "piece"} → ${data.status}`, row: data };
  }

  if (name === "set_piece_review") {
    const { piece_id, review_requested_from, review_requested_by } = input;
    const patch = {
      review_requested_from: review_requested_from || null,
      review_requested_by:   review_requested_by   || "hendra",
      review_requested_at:   review_requested_from ? new Date().toISOString() : null,
    };
    const { data, error } = await sb.from("content_pieces").update(patch).eq("id", piece_id).select("id, short_id, title, review_requested_from").single();
    if (error) return { error: error.message };
    return { ok: true, summary: review_requested_from ? `${data.short_id || "piece"} → awaiting review from ${review_requested_from}` : `${data.short_id || "piece"} → review cleared`, row: data };
  }

  if (name === "add_piece_comment") {
    const { piece_id, author, body } = input;
    if (!body) return { error: "body required" };
    const { data, error } = await sb.from("content_comments").insert({ piece_id, author: author || "hendra", body }).select().single();
    if (error) return { error: error.message };
    return { ok: true, summary: `comment added to piece ${piece_id}`, row: data };
  }

  if (name === "mark_invoice_paid") {
    const { receipt_id, paid_from, paid_date } = input;
    const patch = {
      status: "paid",
      paid_date: paid_date || new Date().toISOString().slice(0, 10),
    };
    if (paid_from) patch.paid_from = paid_from;
    const { data, error } = await sb.from("receipts").update(patch).eq("id", receipt_id).select("id, vendor, amount, currency, invoice_number, status, paid_from").single();
    if (error) return { error: error.message };
    return { ok: true, summary: `invoice #${data.invoice_number || receipt_id} (${data.vendor || "?"}, ${data.currency || ""}${data.amount}) → paid${paid_from ? ` from ${paid_from}` : ""}`, row: data };
  }

  if (name === "update_receipt_category") {
    const { receipt_id, category, bucket } = input;
    const patch = { category, bucket: bucket || category };
    const { data, error } = await sb.from("receipts").update(patch).eq("id", receipt_id).select("id, vendor, category, bucket").single();
    if (error) return { error: error.message };
    return { ok: true, summary: `receipt ${receipt_id} (${data.vendor || "?"}) → category=${data.category}`, row: data };
  }

  if (name === "propose_vendor_upload") {
    const { vendor_id, attachment_index } = input;
    const { data: vendor, error } = await sb
      .from("vendors")
      .select("id, name, drive_folder_id")
      .eq("id", vendor_id)
      .single();
    if (error) return { error: error.message };
    if (!vendor) return { error: `No vendor with id ${vendor_id}` };
    if (!vendor.drive_folder_id) return { error: `Vendor '${vendor.name}' has no Drive folder yet. Run 'Sync to Drive' on the Supply tab first.` };
    return {
      ok: true,
      summary: `proposed upload of attachment #${attachment_index} → ${vendor.name}`,
      attachment_index,
      vendor_id: vendor.id,
      vendor_name: vendor.name,
      folder_id: vendor.drive_folder_id,
    };
  }

  if (name === "add_notification") {
    const { target_user, source_user, type, title, body, link } = input;
    const { data, error } = await sb.from("notifications").insert({
      target_user, source_user: source_user || "hendra", type, title, body: body || null, link: link || null,
    }).select().single();
    if (error) return { error: error.message };
    return { ok: true, summary: `notified ${target_user}: ${title}`, row: data };
  }

  if (name === "aggregate") {
    const table = input.table;
    if (!READABLE_TABLES.has(table)) return { error: `Table '${table}' is not readable.` };
    const cols = input.group_by ? `${input.group_by},${input.column || "id"}` : (input.column || "id");
    let q = hideSecrets(sb.from(table).select(cols), table);
    q = applyFilters(q, input.filters);
    const { data, error } = await q.limit(5000);
    if (error) return { error: error.message };
    const rows = data || [];
    const reducer = (group) => {
      if (input.agg === "count") return { value: group.length };
      if (input.agg === "sum") {
        const s = group.reduce((a, r) => a + (parseFloat(r[input.column]) || 0), 0);
        return { value: Math.round(s * 100) / 100 };
      }
      if (input.agg === "avg") {
        const vs = group.map((r) => parseFloat(r[input.column])).filter((x) => isFinite(x));
        return { value: vs.length ? Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 100) / 100 : null };
      }
      return { value: null };
    };
    if (input.group_by) {
      const groups = {};
      rows.forEach((r) => {
        const k = r[input.group_by];
        (groups[k] ||= []).push(r);
      });
      return {
        groups: Object.entries(groups).map(([k, g]) => ({ [input.group_by]: k, ...reducer(g) })),
        scanned_rows: rows.length,
      };
    }
    return { ...reducer(rows), scanned_rows: rows.length };
  }

  return { error: `Unknown tool: ${name}` };
};

const out = (status, body) => ({ status, body });

async function runCopilot({ messages, context, attachments } = {}) {
  if (!Array.isArray(messages) || messages.length === 0) return out(400, { error: "messages[] required" });
  if (!process.env.ANTHROPIC_API_KEY) return out(500, { error: "ANTHROPIC_API_KEY missing" });

  let sb;
  try { sb = supabaseService(); } catch (e) { return out(500, { error: e.message }); }

  const today = new Date().toISOString().slice(0, 10);
  const systemPrompt = `You are TenPlus's operational copilot — embedded in the founders' (Hendra & Dylan) day-to-day ops dashboard for a kava-beverage CPG company.

ABOUT TenPlus:
- A beverage brand. Its products, packs, co-packer and founders are in the database: read them with the tools rather than assuming.
- The dashboard tracks: vendor catalog & supplier docs, receipts/invoices (OCR'd + FX-aware), bank-CSV reconciliation, a content board for organic + paid social, a Retail/channel CRM + wholesale channel economics, unit economics, production planning and the cash forecast.

US GAAP (accrual): inventory is an ASSET — buying materials or manufacturing does NOT hit the P&L; COGS is recognized at the point of sale. Cash outlay ≠ expense. Keep the two distinct when reasoning about budgets/forecasts.

YOUR ROLE:
- Answer questions about Hendra & Dylan's actual data using the tools. Never invent numbers.
- Be concise. The UI is a narrow right-side panel — prefer short paragraphs and tight bullet lists. Use bold sparingly.
- When asked a factual question, USE A TOOL. Don't guess.
- When you don't know which table holds something, ask the user once instead of fishing.
- Money: USD is the reporting currency. Use \`amount_usd\` when summing across mixed currencies.

CONTEXT THE USER IS LOOKING AT RIGHT NOW:
${JSON.stringify(context || {}, null, 2)}

The context above may include a "page_snapshot" object — a LIVE summary of the
computed numbers currently on the user's screen (pack margins, channel GM, budget
totals, cash runway, forecast dips). These are calculated client-side and are NOT
in the database, so you cannot re-derive them with tools — trust the snapshot as
the source of truth for "what am I looking at?" / "explain this number" questions.
When the snapshot already answers the question, use it directly instead of querying.
If the snapshot is absent or stale-looking, fall back to the tools.

${(Array.isArray(attachments) && attachments.length) ? `<attachments>
The user just dropped these files into the Copilot. Each is 0-indexed. The actual file bytes live on the frontend — you can't read them. Use propose_vendor_upload({attachment_index, vendor_id}) per file. Infer the vendor from the filename if possible; ALWAYS confirm in chat first.
${attachments.map((a, i) => `  [${i}] ${a.name} (${a.type || "?"}, ${a.size || 0} bytes)`).join("\n")}
</attachments>` : ""}

Today's date: ${today}.

${SCHEMA_SUMMARY}

You can read AND write. Write tools available:
- set_piece_status (move a content piece between backlog/filming/editing/scheduled/posted)
- set_piece_review (request or clear review from hendra/dylan)
- add_piece_comment (post a comment on a piece's thread)
- mark_invoice_paid (flip a receipt-row invoice to paid, with paid_from + paid_date)
- update_receipt_category (re-categorize an expense)
- add_notification (ping the other founder in-app)

WRITE BEHAVIOR — IMPORTANT:
1. For routine writes (moving a piece, requesting review, adding a comment), just do it and report what changed in one short line.
2. For MONEY writes (mark_invoice_paid) and REGRESSIVE status changes (posted → backlog, paid → unpaid, etc.), ALWAYS confirm with the user first in chat: state the rows you're about to touch and the change, wait for explicit "yes" / "do it" / "confirmed" before calling the tool.
3. When a user says "do all of them" or similar batch instructions, list what you're about to do (concise — one line per item), then confirm before firing all the tools at once.
4. Never invent IDs. Use query_table first to find the actual row(s).
5. If a write tool errors, surface the actual error message — don't paper over it.`;

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  let convo = [...messages];
  const toolLog = [];

  for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
    let response;
    try {
      response = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 1500,
        system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
        tools: TOOLS,
        messages: convo,
      });
    } catch (err) {
      return out(502, { error: "Anthropic API error", detail: err.message || String(err) });
    }

    if (response.stop_reason !== "tool_use") {
      const text = (response.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      return out(200, { text, tool_calls: toolLog, stop_reason: response.stop_reason });
    }

    convo.push({ role: "assistant", content: response.content });

    const toolResults = [];
    for (const block of response.content) {
      if (block.type !== "tool_use") continue;
      const result = await runTool(block.name, block.input || {}, sb);
      toolLog.push({ name: block.name, input: block.input, ok: !result?.error, result });
      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: JSON.stringify(result),
        is_error: !!result?.error,
      });
    }
    convo.push({ role: "user", content: toolResults });
  }

  return out(200, { text: "I needed too many lookups to answer cleanly. Try a more specific question.", tool_calls: toolLog, stop_reason: "max_iterations" });
}

module.exports = { runCopilot, supabaseService, hideSecrets, SECRET_KEY_PATTERNS };
