
function nextRun(event) {
  try {
    const b = JSON.parse(event?.body || "{}");
    if (b && typeof b.next_run === "string") return b.next_run;
  } catch {  }
  return new Date().toISOString();
}

module.exports = function scheduleRun(handler) {
  return (event) => handler({
    httpMethod: "POST",
    headers: { "x-nf-event": "schedule", "content-type": "application/json" },
    body: JSON.stringify({ next_run: nextRun(event) }),
  });
};
module.exports.nextRun = nextRun;
