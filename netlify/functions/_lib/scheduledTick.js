
module.exports = function isScheduledTick(event) {
  if (!event || event.httpMethod !== "POST") return false;
  const headers = event.headers || {};
  const nfEvent = Object.keys(headers).find((k) => k.toLowerCase() === "x-nf-event");
  if (nfEvent && String(headers[nfEvent]).toLowerCase() === "schedule") return true;
  try {
    const body = JSON.parse(event.body || "{}");
    return !!body && typeof body.next_run === "string";
  } catch {
    return false;
  }
};
