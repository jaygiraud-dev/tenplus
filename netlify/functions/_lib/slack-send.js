
const { slackText, webhookProblem } = require("./slack-format");

const CHANNELS = {
  finance:    "SLACK_WEBHOOK_FINANCE",
  production: "SLACK_WEBHOOK_PRODUCTION",
  vendors:    "SLACK_WEBHOOK_VENDORS",
  raise:      "SLACK_WEBHOOK_RAISE",
  routines:   "SLACK_WEBHOOK_ROUTINES",
};

async function postToSlack(channelName, { title, text: raw } = {}) {
  const channel = String(channelName || "").toLowerCase();
  if (!CHANNELS[channel]) return { status: 400, body: { error: `channel must be one of: ${Object.keys(CHANNELS).join(", ")}` } };
  const text = slackText([title ? `# ${title}` : null, raw].filter(Boolean).join("\n\n"));
  if (!text) return { status: 400, body: { error: "text required" } };

  const ownVar = CHANNELS[channel];
  const url = process.env[ownVar] || process.env.SLACK_WEBHOOK_ROUTINES;
  if (!url) return { status: 200, body: { ok: false, skipped: true, error: `No Slack webhook: set ${ownVar} (or SLACK_WEBHOOK_ROUTINES) in Netlify` } };
  const via = process.env[ownVar] ? ownVar : "SLACK_WEBHOOK_ROUTINES";
  const problem = webhookProblem(url);
  if (problem) return { status: 500, body: { ok: false, via, error: `${via} ${problem}. Paste the Webhook URL from the Slack app's Incoming Webhooks page — it starts https://hooks.slack.com/services/ — then redeploy.` } };

  try {
    const r = await fetch(url.trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
    });
    const said = await r.text();
    if (!r.ok) {
      const why = /^\s*</.test(said) ? "a web page instead of a webhook reply — the URL isn't a live incoming webhook" : said.slice(0, 200);
      return { status: 502, body: { ok: false, via, status: r.status, error: `Slack refused (${r.status}): ${why}` } };
    }
    return { status: 200, body: { ok: true, via, chars: text.length } };
  } catch (err) {
    return { status: 502, body: { ok: false, via, error: err.message } };
  }
}

module.exports = { CHANNELS, postToSlack };
