
export const COMMISSION_RATE = 0.15;
export const MEMBER_CODE = "MEMBER-CODE";
export const CREATORS_INBOX = "creators@mytenplus.com";

export const STAGES = [
  { key: "applied",   label: "Applied",   blurb: "Applied through Collabs — yours to approve or pass" },
  { key: "shortlist", label: "Shortlist", blurb: "Picked from the criteria — yours to choose who to invite" },
  { key: "contacted", label: "Contacted", blurb: "Invite sent — waiting for a reply" },
  { key: "said_yes",  label: "Said yes",  blurb: "Wants the cans — kit next" },
  { key: "kit_sent",  label: "Kit sent",  blurb: "The $0 order shipped — follow-ups day 3, 7, 14" },
  { key: "posted",    label: "Posted",    blurb: "Posted about TenPlus" },
  { key: "selling",   label: "Selling",   blurb: "Sales came in with their code or link" },
  { key: "regular",   label: "Regular",   blurb: "Posts and sells month after month" },
  { key: "dropped",   label: "Dropped",   blurb: "Went quiet or not a fit — their mail is closed" },
];
export const STAGE = Object.fromEntries(STAGES.map((s) => [s.key, s]));
export const STAGE_KEYS = STAGES.map((s) => s.key);
export const PIPELINE = ["applied", "shortlist", "contacted", "said_yes", "kit_sent", "posted", "selling", "regular", "dropped"];
export const stageLabel = (k) => STAGE[k]?.label || k || "—";
export const stageIndex = (k) => PIPELINE.indexOf(k);

export const GROUPS = {
  hosting: "Hosting & ambiance",
  boat_days: "Boat days & golden hour",
  fitness: "Fitness & wellness",
  couples: "Couples & date night",
  sober_curious: "Sober-curious",
};
export const groupLabel = (g) => GROUPS[g] || "No group yet";

export const VERDICT_TONE = { Invite: "teal", Stretch: "amber", Wildcard: "violet", Maybe: "grey", Host: "gold" };

export const cleanHandle = (h) => String(h || "").trim().replace(/^https?:\/\/(www\.)?(instagram|tiktok)\.com\/@?/i, "").replace(/^@+/, "").replace(/\/.*$/, "");
export const handleOf = (c) => { const h = cleanHandle(c?.handle); return h ? `@${h}` : ""; };
export const nameOf = (c) => String(c?.name || "").trim() || handleOf(c) || "Unnamed creator";
export function profileLink(c) {
  const h = cleanHandle(c?.handle);
  if (!h) return "";
  return String(c?.platform || "instagram").toLowerCase().startsWith("tik") ? `https://www.tiktok.com/@${h}` : `https://www.instagram.com/${h}/`;
}
export function shortNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "";
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, "")}k`;
  return String(Math.round(v));
}
export function viewsText(c) {
  const lo = shortNum(c?.views_low), hi = shortNum(c?.views_high);
  if (lo && hi) return `${lo}–${hi}`;
  return lo || hi || String(c?.views_note || "").trim() || "";
}
export const daysSince = (iso, now = new Date()) => (iso ? Math.floor((now - new Date(iso)) / 86400000) : null);
export const isLive = (c) => c && c.stage !== "dropped";

export function stagePatch(c, to, { why = "", by = "" } = {}) {
  if (!STAGE[to]) throw new Error(`Unknown stage: ${to}`);
  if (c?.stage === to) return null;
  if (to === "dropped" && !String(why).trim()) throw new Error("Say why they're dropped");
  return { stage: to, stage_why: String(why).trim() || null, ...(by ? { updated_by: by } : {}) };
}
export const pickPatch = (on, by = "") => (on ? { picked_at: new Date().toISOString(), picked_by: by || null } : { picked_at: null, picked_by: null });

export function latestPitches(pitches = []) {
  const by = {};
  for (const p of pitches || []) {
    if (!p || p.status === "discarded" || p.audience !== "creator") continue;
    const at = p.reply_at || p.sent_at || p.drafted_at || p.created_at || "";
    const k = String(p.pr_id);
    if (!by[k] || String(at) > String(by[k].at)) by[k] = { ...p, at };
  }
  return by;
}
export function stageFromPitch(c, pitch) {
  if (!c || !pitch || c.stage !== "shortlist") return null;
  return ["sent", "replied"].includes(pitch.status) ? "contacted" : null;
}

export function moneyBand(creators = [], kits = []) {
  const live = (creators || []).filter(Boolean);
  const sales = live.reduce((s, c) => s + (Number(c.sales_usd) || 0), 0);
  const orders = live.reduce((s, c) => s + (Number(c.orders) || 0), 0);
  const kitCost = (kits || []).reduce((s, k) => s + (Number(k.cost_usd) || 0), 0);
  const commission = Math.round(sales * COMMISSION_RATE * 100) / 100;
  const spend = kitCost + commission;
  return {
    sales, orders, commission, kitCost, kits: (kits || []).length,
    costPerSale: orders > 0 ? Math.round((spend / orders) * 100) / 100 : null,
  };
}
export const stageCounts = (creators = []) => Object.fromEntries(PIPELINE.map((k) => [k, (creators || []).filter((c) => c.stage === k).length]));

export function yourMove(creators = [], pitches = [], { now = new Date() } = {}) {
  const items = [];
  const live = (creators || []).filter(isLive);
  const pi = latestPitches(pitches);
  const pitchOf = (c) => pi[String(c.id)] || null;

  const applied = live.filter((c) => c.stage === "applied");
  if (applied.length) items.push({ key: "applied", tone: "rose", title: `${applied.length} applied through Collabs — approve or pass`, ids: applied.map((c) => c.id) });

  const yes = live.filter((c) => c.stage === "said_yes");
  for (const c of yes) items.push({ key: `kit:${c.id}`, tone: "rose", title: `${nameOf(c)} said yes — OK the $0 kit order`, sub: c.address ? "Address on the card" : "Ask for their address first", ids: [c.id] });

  const replied = live.filter((c) => c.stage === "contacted" && pitchOf(c)?.status === "replied");
  for (const c of replied) items.push({ key: `reply:${c.id}`, tone: "gold", title: `${nameOf(c)} replied — read it in Mail`, sub: "Claude moves the card once it's clear", ids: [c.id] });

  const drafted = live.filter((c) => pitchOf(c)?.status === "drafted");
  if (drafted.length) items.push({ key: "drafts", tone: "rose", title: `${drafted.length} invite${drafted.length === 1 ? "" : "s"} drafted — send in Gmail`, sub: "Rewrite the line in brackets, then Send", ids: drafted.map((c) => c.id) });

  const toEmail = live.filter((c) => c.stage === "shortlist" && c.picked_at && !pitchOf(c) && emailOf(c));
  if (toEmail.length) items.push({ key: "emails", tone: "amber", title: `${toEmail.length} picked with an email — draft the invite or DM them`, sub: "Draft invite email is on each card; nothing sends", ids: toEmail.map((c) => c.id) });

  const dms = live.filter((c) => c.stage === "shortlist" && c.picked_at && !pitchOf(c) && !emailOf(c));
  if (dms.length) items.push({ key: "dms", tone: "amber", title: `${dms.length} picked to DM`, sub: "Suggested text on each card — you send it, then press I sent the DM", ids: dms.map((c) => c.id) });

  const toPick = live.filter((c) => c.stage === "shortlist" && !c.picked_at && c.kind !== "community_host");
  if (toPick.length) items.push({ key: "pick", tone: "amber", title: `Pick who to invite — ${toPick.length} on the shortlist`, sub: "The why is on each card", ids: toPick.map((c) => c.id) });

  return items;
}
export function claudeNext(creators = []) {
  const noEmail = (creators || []).filter((c) => isLive(c) && c.stage === "shortlist" && c.picked_at && c.reach_by === "email" && !emailOf(c));
  return noEmail.length ? [`Finding an email for ${noEmail.map(nameOf).join(", ")}`] : [];
}

export const emailOf = (c) => { const m = String(c?.email || "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m) ? m : ""; };
export const dmOnly = (c) => c?.reach_by === "dm" || (!emailOf(c) && c?.reach_by !== "email");
export function inviteDm(c) {
  const first = String(c?.name || "").trim().split(/\s+/)[0];
  const hi = first && !first.startsWith("@") ? `Hi ${first}!` : "Hi!";
  return [
    `${hi} [One line about something they posted]`,
    "I'm Dylan, co-founder of TenPlus. We make a kava social tonic in a can, Pear Green Tea and Lime Hibiscus, and we're launching in Florida.",
    "Could I send you a 4-pack to try? It's on us. Just send me the best address for it.",
  ].join("\n\n");
}
export function inviteTemplate(templates = []) {
  const live = (templates || []).filter((t) => t && t.audience === "creator" && t.status !== "retired");
  const by = (a, b) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || ""));
  return live.filter((t) => t.status === "active").sort(by)[0] || live.sort(by)[0] || null;
}

export function toRosterEntry(c) {
  return {
    id: c.id, name: c.name || "", handle: c.handle ? `@${cleanHandle(c.handle)}` : "", platform: c.platform === "tiktok" ? "TikTok" : "IG",
    email: c.email || "", status: c.stage === "dropped" ? "Dropped" : stageLabel(c.stage), stage: c.stage,
    group: c.creator_group || null, picked: !!c.picked_at, discountCode: c.discount_code || "",
  };
}
export const rosterFrom = (rows = []) => (rows || []).map(toRosterEntry);
