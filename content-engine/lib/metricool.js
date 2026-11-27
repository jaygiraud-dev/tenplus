export const BRANDS = { dylan: { id: 6462128, name: "Dylan's World" }, tenplus: { id: 6462234, name: "TenPlus" } };
export const NETWORKS = {
  instagram: { brand: "dylan", autoPublish: false, collaborators: ["wearetenplus"] },
  tiktok:    { brand: "tenplus",  autoPublish: false },
  youtube:   { brand: "tenplus",  autoPublish: true },
  facebook:  { brand: "tenplus",  autoPublish: true },
};
export const TIMEZONE = "America/Vancouver";
const DEFAULT_TIME = "13:00";
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");

export function networksFor(card) {
  const sch = isObj(card?.schedule) ? card.schedule : {};
  const fromDest = (Array.isArray(card?.destinations) ? card.destinations : []).map((d) => d?.platform).filter(Boolean);
  const list = fromDest.length ? fromDest : Object.keys(sch).length ? Object.keys(sch) : ["instagram", "tiktok", "youtube", "facebook"];
  return [...new Set(list)].filter((n) => NETWORKS[n] && !(isObj(sch[n]) && sch[n].status === "none"));
}

const dayOf = (card) => str(card?.publish_date).slice(0, 10) || null;
const caption = (card) => [str(card?.caption), str(card?.hashtags)].filter(Boolean).join("\n\n");

export function bookingsFor(card, cut, { publicUrl = null, coverUrl = null } = {}) {
  const holds = [];
  if (card?.review?.status !== "approved") holds.push("Dylan hasn't approved the cut");
  if (!publicUrl) holds.push("the cut has no public link (upload it with content-cut.mjs first)");
  if (!str(card?.caption)) holds.push("no caption on the card");
  const sch = isObj(card?.schedule) ? card.schedule : {};
  const bookings = [];
  for (const net of networksFor(card)) {
    const slot = isObj(sch[net]) ? sch[net] : {};
    if (slot.status === "scheduled" || slot.status === "posted") continue;
    const when = str(slot.when) || (dayOf(card) ? `${dayOf(card)}T${DEFAULT_TIME}` : null);
    if (!when) { holds.push(`${net}: no date (set the card's date or the slot's time)`); continue; }
    const n = NETWORKS[net];
    bookings.push({
      network: net,
      brandId: BRANDS[n.brand].id, brand: BRANDS[n.brand].name,
      publicationDate: { dateTime: when.length === 16 ? `${when}:00` : when, timezone: TIMEZONE },
      text: caption(card),
      firstCommentText: str(card?.pinned) || null,
      media: publicUrl ? [publicUrl] : [],
      videoThumbnailUrl: coverUrl,
      autoPublish: n.autoPublish,
      ...(net === "instagram" ? { instagramData: { type: "REEL", showReelOnFeed: true, collaborators: n.collaborators.map((u) => ({ username: u })) } } : {}),
      ...(net === "youtube" ? { youtubeData: { title: str(card?.title).slice(0, 100), type: "SHORT", privacy: "public", madeForKids: false } } : {}),
      cutLabel: cut?.label || null,
    });
  }
  return { ok: holds.length === 0 && bookings.length > 0, bookings: holds.length ? [] : bookings, holds };
}

export function connectorInstructions(card, result) {
  if (!result.ok) return `Don't book "${card?.title || "this post"}": ${result.holds.join("; ")}.`;
  return [
    `Book "${card.title}" in Metricool with the Metricool connector (createScheduledPost), one call per booking below, exactly as given. Don't change the text, time or media.`,
    "Instagram and TikTok are reminders (autoPublish false). YouTube and Facebook publish by themselves.",
    "After each booking, record it: node content-engine/run.mjs booked --card <id> --network <network> --when <dateTime> --metricool-id <id> --apply",
    "If a call fails, stop and report the error; never retry a different way.",
    "",
    JSON.stringify(result.bookings, null, 2),
  ].join("\n");
}

export function bookedSlot(prev, { when, metricoolId, autoPublish }) {
  return { ...(isObj(prev) ? prev : {}), status: "scheduled", when, metricool_id: metricoolId || null, mode: autoPublish ? "auto" : "reminder", booked_at: new Date().toISOString() };
}
