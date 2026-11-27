const ALLOWED_ORIGIN = process.env.URL || "https://tenplus-gtm.netlify.app";

module.exports = function corsHeaders(origin) {
  const allow = origin && (
    origin === ALLOWED_ORIGIN ||
    /^http:\/\/localhost(:\d+)?$/.test(origin)
  ) ? origin : ALLOWED_ORIGIN;

  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
};
