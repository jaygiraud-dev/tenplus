import { useEffect, useRef, useState } from "react";
import { toEditorHtml, fromEditorHtml, pasteHtml, chipHtml, chipLabel, fieldsFor, normLink, lengthMeter } from "../../lib/templateEditor";

const btn = (C, on) => ({ minWidth: 34, height: 32, padding: "0 10px", borderRadius: 8, border: "1px solid " + C.border, background: on ? (C.accTint || C.inset) : C.inset, color: C.text, font: "inherit", fontSize: 13.5, fontWeight: 700, cursor: "pointer" });

export default function RichBody({ C, audience, value, onChange }) {
  const box = useRef(null);
  const range = useRef(null);
  const [menu, setMenu] = useState(false);
  const [link, setLink] = useState(null);
  const fields = fieldsFor(audience).filter((f) => f.key !== "deck_link");

  useEffect(() => { if (box.current) box.current.innerHTML = toEditorHtml(value, audience); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const emit = () => { if (box.current) onChange(fromEditorHtml(box.current.innerHTML)); };
  const remember = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && box.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    const el = box.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (range.current && sel) { sel.removeAllRanges(); sel.addRange(range.current); }
  };
  const run = (name, arg) => { restore(); document.execCommand(name, false, arg); emit(); remember(); };
  const selectedText = () => (range.current ? range.current.toString() : "");
  const keep = (e) => e.preventDefault();

  const addField = (key) => { setMenu(false); run("insertHTML", `${chipHtml(key, audience)}&nbsp;`); };
  const addLink = () => {
    const url = normLink(link?.url);
    if (!url) return setLink((l) => ({ ...l, err: "That doesn't look like a link — try mytenplus.com or an https:// address" }));
    const text = selectedText();
    setLink(null);
    if (text) run("createLink", url);
    else run("insertHTML", `<a href="${url}">${url.replace(/^mailto:/, "").replace(/^https?:\/\//, "")}</a>&nbsp;`);
  };
  const addDeck = () => {
    const text = selectedText() || "the deck";
    run("insertHTML", `<a href="{{deck_link}}">${text.replace(/[<>&"]/g, "")}</a>&nbsp;`);
  };
  const onPaste = (e) => {
    const text = e.clipboardData?.getData("text/plain");
    if (text == null) return;
    e.preventDefault();
    remember();
    const html = pasteHtml(text);
    if (html.startsWith("<p>")) run("insertHTML", html); else run("insertText", text);
  };

  const meter = lengthMeter(value, audience);
  const meterColor = meter.tone === "teal" ? C.tealDot : meter.tone === "amber" ? C.amberDot : C.faint;

  return (
    <div>
      <style>{`
        .tv-rich { outline: none; min-height: 260px; }
        .tv-rich p { margin: 0 0 12px; }
        .tv-rich a { color: #055787; text-decoration: underline; }
        .tv-rich ul, .tv-rich ol { margin: 0 0 12px; padding-left: 22px; }
        .tv-rich .tv-mf { display: inline-block; padding: 0 7px; margin: 0 1px; border-radius: 6px; border: 1px solid #055787; color: #055787; font-weight: 700; font-size: 0.92em; line-height: 1.45; user-select: all; cursor: default; }
        .tv-rich .tv-mf-unknown { border-color: #D7262B; color: #D7262B; }
      `}</style>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 8, position: "relative" }}>
        <button type="button" onMouseDown={keep} onClick={() => run("bold")} title="Bold" aria-label="Bold" style={btn(C)}><b>B</b></button>
        <button type="button" onMouseDown={keep} onClick={() => run("italic")} title="Italic" aria-label="Italic" style={btn(C)}><i>I</i></button>
        <button type="button" onMouseDown={keep} onClick={() => run("insertUnorderedList")} title="Bullet list" aria-label="Bullet list" style={btn(C)}>• List</button>
        <button type="button" onMouseDown={keep} onClick={() => { remember(); setLink({ url: "", err: null }); setMenu(false); }} title="Link" style={btn(C, !!link)}>🔗 Link</button>
        {audience === "raise" && <button type="button" onMouseDown={keep} onClick={addDeck} title="Link the selected words to this investor's own deck" style={btn(C)}>Deck link</button>}
        <button type="button" onMouseDown={keep} onClick={() => { remember(); setMenu((m) => !m); setLink(null); }} aria-expanded={menu} style={{ ...btn(C, menu), color: C.violet }}>+ Insert field ▾</button>
        <button type="button" onMouseDown={keep} onClick={() => run("removeFormat")} title="Clear bold, italic and links from the selection" style={{ ...btn(C), marginLeft: "auto", color: C.text2 }}>Clear formatting</button>
        {menu && (
          <div role="menu" style={{ position: "absolute", top: 38, left: 0, zIndex: 5, background: C.card, border: "1px solid " + C.border, borderRadius: 10, boxShadow: C.shadow, padding: 6, minWidth: 260 }}>
            {fields.map((f) => (
              <button key={f.key} type="button" role="menuitem" onMouseDown={keep} onClick={() => addField(f.key)}
                style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: "100%", textAlign: "left", background: "none", border: "none", borderRadius: 8, padding: "8px 10px", font: "inherit", color: C.text, cursor: "pointer" }}>
                <span style={{ fontWeight: 700, color: C.violet }}>{chipLabel(f)}</span>
                <span style={{ fontSize: 12.5, color: C.text2 }}>{f.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {link && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, flexWrap: "wrap" }}>
          <input autoFocus value={link.url} placeholder="Paste a link (mytenplus.com, https://…, or an email)" onChange={(e) => setLink({ url: e.target.value, err: null })}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } if (e.key === "Escape") setLink(null); }}
            style={{ flex: "1 1 260px", background: C.inset, border: "1px solid " + C.border, borderRadius: 8, padding: "7px 10px", font: "inherit", fontSize: 14, color: C.text }} />
          <button type="button" onClick={addLink} style={btn(C)}>Add link</button>
          <button type="button" onClick={() => setLink(null)} aria-label="Close" style={{ ...btn(C), minWidth: 30 }}>✕</button>
          <span style={{ flexBasis: "100%", fontSize: 12.5, color: link.err ? C.rose : C.text2 }}>{link.err || (selectedText() ? `Links “${selectedText().slice(0, 40)}”` : "Select words first to link them, or the link is added where the cursor is")}</span>
        </div>
      )}
      <div style={{ background: "#FAFAFA", color: "#1F1F24", borderRadius: 12, padding: "18px 22px", fontFamily: "Arial, Helvetica, sans-serif", fontSize: 14.5, lineHeight: 1.6, border: "1px solid " + C.border }}>
        <div ref={box} className="tv-rich" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Email body" spellCheck
          onInput={() => { emit(); remember(); }} onKeyUp={remember} onMouseUp={remember} onBlur={remember}
          onFocus={() => { try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch {  } }}
          onPaste={onPaste} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
        <div style={{ flex: "0 0 160px", height: 6, background: C.inset, borderRadius: 999, overflow: "hidden" }}>
          <span style={{ display: "block", height: "100%", width: `${Math.min(100, (meter.words / meter.range.maxWords) * 100)}%`, background: meterColor }} />
        </div>
        <span style={{ fontSize: 12.5, color: C.text2 }}><b style={{ color: C.text }}>{meter.words} words</b> · {meter.note}</span>
      </div>
    </div>
  );
}
