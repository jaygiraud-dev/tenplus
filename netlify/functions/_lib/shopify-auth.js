
const configured = () => !!process.env.SHOPIFY_SHOP && (!!process.env.SHOPIFY_ACCESS_TOKEN || (!!process.env.SHOPIFY_CLIENT_ID && !!process.env.SHOPIFY_CLIENT_SECRET));

async function accessToken(shop) {
  if (process.env.SHOPIFY_ACCESS_TOKEN) return { token: process.env.SHOPIFY_ACCESS_TOKEN, scopes: null };
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: process.env.SHOPIFY_CLIENT_ID, client_secret: process.env.SHOPIFY_CLIENT_SECRET }).toString(),
  });
  const text = res.text ? await res.text() : JSON.stringify(await res.json());
  let body = {};
  try { body = JSON.parse(text); } catch {  }
  if (!res.ok || !body.access_token) {
    const why = body.error_description || body.error || body.errors || text.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    throw new Error(`Shopify token ${res.status}: ${String(typeof why === "string" ? why : JSON.stringify(why)).replace(process.env.SHOPIFY_CLIENT_SECRET || "\u0000", "…").slice(0, 300) || "no token"}`);
  }
  return { token: body.access_token, scopes: body.scope ? String(body.scope).split(",").map((x) => x.trim()).filter(Boolean) : null };
}

async function gql({ shop, ver, token }, query, variables) {
  const res = await fetch(`https://${shop}/admin/api/${ver}/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Shopify ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  if (body.errors && body.errors.length) throw new Error("Shopify: " + body.errors.map((e) => e.message).join("; ").slice(0, 300));
  return body.data || {};
}


module.exports = { configured, accessToken, gql };
