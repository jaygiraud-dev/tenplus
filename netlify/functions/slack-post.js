
const requireAuth = require("./_lib/requireAuth");
const { postToSlack } = require("./_lib/slack-send");

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" });

  const user = await requireAuth(event, { allowServiceKey: true });
  if (!user) return resp(401, { error: "Not signed in" });

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }

  const out = await postToSlack(body.channel, { title: body.title, text: body.text });
  return resp(out.status, out.body);
};

function resp(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}
