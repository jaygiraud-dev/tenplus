import assert from "node:assert/strict";
import { toEditorHtml, fromEditorHtml, pasteHtml, chipHtml, chipLabel, lengthMeter, normLink } from "../src/lib/templateEditor.js";

let n = 0;
const ok = (label, fn) => { fn(); n++; console.log(`ok  ${label}`); };

ok("a field's chip reads its plain label", () => {
  assert.equal(chipLabel({ key: "first_name", label: "First name (or “there” for a desk)" }), "First name");
  assert.equal(chipLabel({ key: "outlet", label: "Outlet" }), "Outlet");
  assert.match(chipHtml("outlet", "press"), /data-mf="outlet"[^>]*>Outlet<\/span>/);
  assert.match(chipHtml("nope", "press"), /tv-mf-unknown/);
});
ok("stored copy → chips in the write view, deck link kept as a link", () => {
  const ed = toEditorHtml('<p>Hi {{first_name}},</p><p>See <a href="{{deck_link}}">the deck</a> from {{firm}}.</p>', "raise");
  assert.match(ed, /data-mf="first_name"/);
  assert.match(ed, /data-mf="firm"/);
  assert.match(ed, /<a href="\{\{deck_link\}\}">the deck<\/a>/);
  assert.equal(toEditorHtml("", "raise"), "<p><br></p>");
});
ok("round trip: what the write view holds goes back to the same stored copy", () => {
  const body = '<p>Hi {{first_name}},</p><p>A kava can for <b>{{outlet}}</b>. <a href="https://mytenplus.com">mytenplus.com</a></p>';
  assert.equal(fromEditorHtml(toEditorHtml(body, "press")), body);
});
ok("browser leftovers are cleaned: divs, styles, nbsp, empty paragraphs, encoded deck link", () => {
  const raw = '<div style="color:red">Hi <span data-mf="first_name" contenteditable="false" class="tv-mf">First name</span>,&nbsp;there</div><p><br></p><div><a href="%7B%7Bdeck_link%7D%7D">deck</a></div><p></p>';
  assert.equal(fromEditorHtml(raw), '<p>Hi {{first_name}}, there</p><p><a href="{{deck_link}}">deck</a></p>');
  assert.equal(fromEditorHtml("<span style='x'>plain</span>"), "plain");
  assert.equal(fromEditorHtml('<p><script>alert(1)</script>ok</p>'), "<p>ok</p>");
});
ok("pasted text keeps its paragraphs", () => {
  assert.equal(pasteHtml("one line"), "one line");
  assert.equal(pasteHtml("First para\nsecond line\n\nNext <para>"), "<p>First para<br>second line</p><p>Next &lt;para&gt;</p>");
  assert.equal(pasteHtml("  "), "");
});
ok("length meter against the audience's playbook", () => {
  const words = (k) => `<p>${Array.from({ length: k }, () => "word").join(" ")}</p>`;
  assert.equal(lengthMeter("", "retail").tone, "grey");
  assert.equal(lengthMeter(words(20), "retail").tone, "amber");
  assert.match(lengthMeter(words(20), "retail").note, /short of 50/);
  assert.equal(lengthMeter(words(80), "retail").tone, "teal");
  assert.match(lengthMeter(words(140), "retail").note, /cut about/);
  assert.equal(lengthMeter("<p>Hi {{first_name}} there</p>", "retail").words, 3);
});
ok("links typed in the Link box", () => {
  assert.equal(normLink("mytenplus.com"), "https://mytenplus.com");
  assert.equal(normLink("https://x.com/a"), "https://x.com/a");
  assert.equal(normLink("dylan@mytenplus.com"), "mailto:dylan@mytenplus.com");
  assert.equal(normLink("not a link"), null);
  assert.equal(normLink("javascript:alert(1)"), null);
});
console.log(`\n${n} ok`);
