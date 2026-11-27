#!/usr/bin/env node
import { sanitizeHtml, isHtmlEmpty, htmlToText, textToHtml } from "../src/lib/sanitizeHtml.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

eq("paragraphs and bold pass through", sanitizeHtml("<p>hi <b>there</b></p>"), "<p>hi <b>there</b></p>");
eq("bullet lists pass through", sanitizeHtml("<ul><li>one</li><li>two</li></ul>"), "<ul><li>one</li><li>two</li></ul>");
eq("numbered lists pass through", sanitizeHtml("<ol><li>a</li></ol>"), "<ol><li>a</li></ol>");
eq("a line break passes through", sanitizeHtml("<p>a<br/>b</p>"), "<p>a<br>b</p>");
eq("plain text is left alone", sanitizeHtml("kvl 200 → 150"), "kvl 200 → 150");

eq("a script tag takes its contents with it", sanitizeHtml("<script>alert(1)</script><p>ok</p>"), "<p>ok</p>");
eq("so does a style block", sanitizeHtml("<style>p{color:red}</style><p>ok</p>"), "<p>ok</p>");
eq("an iframe is dropped whole", sanitizeHtml("<iframe src='evil'></iframe>x"), "x");
eq("event handlers are stripped with every other attribute",
  sanitizeHtml('<p onclick="steal()" style="color:red">click</p>'), "<p>click</p>");
eq("an unknown tag is unwrapped, its text kept", sanitizeHtml("<font color=red>styled</font>"), "styled");
eq("a nested script inside allowed markup still goes",
  sanitizeHtml("<div><p>a</p><script>x()</script><p>b</p></div>"), "<div><p>a</p><p>b</p></div>");

eq("an https link keeps its href and opens safely",
  sanitizeHtml('<a href="https://x.com">good</a>'),
  '<a href="https://x.com" target="_blank" rel="noopener noreferrer">good</a>');
eq("a mailto link is fine", sanitizeHtml('<a href="mailto:a@b.co">mail</a>').includes('href="mailto:a@b.co"'), true);
eq("a javascript: link is unwrapped, text kept", sanitizeHtml('<a href="javascript:alert(1)">bad</a>'), "bad");
eq("a data: link is unwrapped too", sanitizeHtml('<a href="data:text/html,x">bad</a>'), "bad");

eq("an unclosed tag is closed", sanitizeHtml("<p>unclosed"), "<p>unclosed</p>");
eq("a stray close tag is ignored", sanitizeHtml("</p>stray"), "stray");
eq("nesting is closed in the right order", sanitizeHtml("<ul><li><b>a"), "<ul><li><b>a</b></li></ul>");
eq("angle brackets in text are escaped", sanitizeHtml("5 < 6 & 7 > 2"), "5 &lt; 6 &amp; 7 &gt; 2");
eq("comments are dropped", sanitizeHtml("<!-- hi --><p>a</p>"), "<p>a</p>");
eq("a non-string is empty", sanitizeHtml(null), "");

eq("an empty editor reads as empty", isHtmlEmpty("<p><br></p>"), true);
eq("whitespace only reads as empty", isHtmlEmpty("<p>&nbsp; </p>"), true);
eq("actual content does not", isHtmlEmpty("<p>a</p>"), false);

eq("bullets become bullet characters", htmlToText("<ul><li>a</li><li>b</li></ul><p>c</p>"), "• a\n• b\nc");
eq("entities come back as characters", htmlToText("<p>5 &lt; 6</p>"), "5 < 6");
eq("a plain-text paste keeps its line breaks", textToHtml("a\nb"), "<p>a</p><p>b</p>");
eq("a blank line survives the round trip", textToHtml("a\n\nb"), "<p>a</p><p><br></p><p>b</p>");
eq("a paste can't inject markup", textToHtml("<script>x</script>"), "<p>&lt;script&gt;x&lt;/script&gt;</p>");

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
