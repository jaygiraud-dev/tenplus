
const MAX_TEXT = 12000;

function toMrkdwn(md) {
  const fences = [];
  let s = String(md ?? "").replace(/\r\n?/g, "\n");
  s = s.replace(/```[\s\S]*?```/g, (m) => { fences.push(m); return `\u0000${fences.length - 1}\u0000`; });

  s = s
    .replace(/^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm, "*$1*")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/__(.+?)__/g, "*$1*")
    .replace(/~~(.+?)~~/g, "~$1~")
    .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, "<$2|$1>")
    .replace(/^([ \t]*)[-*+][ \t]+/gm, "$1• ")
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$\n?/gm, "");

  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => fences[Number(i)]);
  return s.trim();
}

function slackText(md) {
  const t = toMrkdwn(md);
  return t.length > MAX_TEXT ? t.slice(0, MAX_TEXT - 40).trimEnd() + "\n… (cut — see the full report)" : t;
}

function webhookProblem(url) {
  let u;
  try { u = new URL(String(url || "").trim()); } catch { return "is not a URL (check for quotes or extra text around it)"; }
  if (u.protocol !== "https:") return "must start https://";
  if (u.host !== "hooks.slack.com") return `points at ${u.host}, not hooks.slack.com`;
  if (!u.pathname.startsWith("/services/")) return "is a hooks.slack.com URL but not an incoming webhook (it should continue /services/…)";
  return null;
}

module.exports = { toMrkdwn, slackText, webhookProblem, MAX_TEXT };
