#!/usr/bin/env node
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { toMrkdwn, slackText, webhookProblem, MAX_TEXT } = require("../netlify/functions/_lib/slack-format.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

eq("heading becomes a bold line", toMrkdwn("## Invoices due"), "*Invoices due*");
eq("closing hashes on a heading are dropped", toMrkdwn("### Vendors ###"), "*Vendors*");
eq("**bold** becomes *bold*", toMrkdwn("Total **$1,240.00** due"), "Total *$1,240.00* due");
eq("__bold__ becomes *bold*", toMrkdwn("__Kalani__ late"), "*Kalani* late");
eq("~~strike~~ becomes ~strike~", toMrkdwn("~~done~~"), "~done~");
eq("link becomes <url|text>", toMrkdwn("See [the PO](https://tenplus-gtm.netlify.app/?po=12)"), "See <https://tenplus-gtm.netlify.app/?po=12|the PO>");
eq("dash and star bullets become •", toMrkdwn("- one\n* two\n  - nested"), "• one\n• two\n  • nested");
eq("a bold line is not mistaken for a bullet", toMrkdwn("**Canva** $291"), "*Canva* $291");
eq("table rule rows are dropped, cells kept", toMrkdwn("| Vendor | Due |\n|---|---|\n| Kalani | Oct 3 |"), "| Vendor | Due |\n| Kalani | Oct 3 |");
eq("aligned table rule row is dropped", toMrkdwn("| a | b |\n| :--- | ---: |\n| 1 | 2 |"), "| a | b |\n| 1 | 2 |");
eq("code blocks pass through untouched", toMrkdwn("```\n**not bold** - x\n```"), "```\n**not bold** - x\n```");
eq("plain text is unchanged", toMrkdwn("Nothing due today."), "Nothing due today.");
eq("Windows line endings are normalised", toMrkdwn("a\r\nb"), "a\nb");
eq("empty and null give empty text", [toMrkdwn(""), toMrkdwn(null)], ["", ""]);
eq("Slack's own <url|text> links are left alone", toMrkdwn("<https://x.com|open>"), "<https://x.com|open>");

const long = slackText("x".repeat(MAX_TEXT + 500));
eq("over-long text is capped with a visible marker", [long.length <= MAX_TEXT, long.endsWith("(cut — see the full report)")], [true, true]);
eq("short text is not capped", slackText("## Hi"), "*Hi*");

const hook = "https://hooks.slack.com/services/T000/B000/abc123";
eq("a real incoming-webhook URL passes", webhookProblem(hook), null);
eq("surrounding spaces are tolerated", webhookProblem("  " + hook + "\n"), null);
eq("the app settings page is named by host", webhookProblem("https://api.slack.com/apps/A0123/incoming-webhooks"), "points at api.slack.com, not hooks.slack.com");
eq("a channel link is named by host", webhookProblem("https://tenplus.slack.com/archives/C0C655H8Z6D"), "points at tenplus.slack.com, not hooks.slack.com");
eq("a workflow trigger URL is not an incoming webhook", /not an incoming webhook/.test(webhookProblem("https://hooks.slack.com/triggers/T0/1/abc")), true);
eq("a quoted value is not a URL", /^is not a URL/.test(webhookProblem('"' + hook + '"')), true);
eq("http is refused", webhookProblem("http://hooks.slack.com/services/T/B/x"), "must start https://");
eq("empty is not a URL", /^is not a URL/.test(webhookProblem("")), true);
eq("the secret path never appears in the message", [webhookProblem("https://api.slack.com/services/T9/B9/secret")].some((m) => m.includes("secret")), false);

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
