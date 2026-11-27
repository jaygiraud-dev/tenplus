import { useRef, useEffect, useState, useCallback } from "react";
import { sanitizeHtml, isHtmlEmpty, textToHtml } from "../lib/sanitizeHtml";

const asHtml = (v) => {
  const raw = typeof v === "string" ? v : "";
  if (!raw) return "";
  return /<[a-zA-Z/]/.test(raw) ? sanitizeHtml(raw) : textToHtml(raw);
};


const TOOLBAR = [
  { cmd: "bold", label: "B", title: "Bold (⌘B)", style: { fontWeight: 800 } },
  { cmd: "italic", label: "I", title: "Italic (⌘I)", style: { fontStyle: "italic", fontFamily: "Georgia, serif" } },
  { cmd: "insertUnorderedList", label: "•—", title: "Bullet list" },
  { cmd: "insertOrderedList", label: "1.", title: "Numbered list" },
  { cmd: "removeFormat", label: "⌫", title: "Clear formatting" },
];

export default function RichText({
  C, value, onChange, placeholder = "", minHeight = 84, storageKey, disabled = false,
}) {
  const ref = useRef(null);
  const lastEmitted = useRef(null);
  const [focused, setFocused] = useState(false);
  const [height, setHeight] = useState(() => {
    if (!storageKey) return null;
    try { const v = parseInt(localStorage.getItem("tenplus_rt_h_" + storageKey), 10); return v > 0 ? v : null; } catch { return null; }
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const incoming = asHtml(value);
    if (incoming === lastEmitted.current) return;
    if (incoming !== el.innerHTML) el.innerHTML = incoming;
    lastEmitted.current = incoming;
  }, [value]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !storageKey || typeof ResizeObserver === "undefined") return;
    let t = null;
    const ro = new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => {
        const h = Math.round(el.getBoundingClientRect().height);
        if (h > 0 && h !== height) {
          setHeight(h);
          try { localStorage.setItem("tenplus_rt_h_" + storageKey, String(h)); } catch {  }
        }
      }, 250);
    });
    ro.observe(el);
    return () => { clearTimeout(t); ro.disconnect(); };
  }, [storageKey, height]);

  const emit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const html = isHtmlEmpty(el.innerHTML) ? "" : sanitizeHtml(el.innerHTML);
    lastEmitted.current = html;
    onChange(html);
  }, [onChange]);

  const exec = (cmd) => {
    ref.current?.focus();
    document.execCommand(cmd, false, null);
    emit();
  };

  const onPaste = (e) => {
    e.preventDefault();
    const text = e.clipboardData?.getData("text/plain") || "";
    document.execCommand("insertHTML", false, textToHtml(text));
    emit();
  };

  const empty = isHtmlEmpty(value);
  const border = focused ? C.accent : C.borderLight;

  return (
    <div style={{ border: "1px solid " + border, borderRadius: 4, background: C.inputBg, overflow: "hidden" }}>
      <div style={{ display: "flex", gap: 3, padding: "3px 4px", borderBottom: "1px solid " + C.border, background: C.card }}>
        {TOOLBAR.map((b) => (
          <button key={b.cmd} title={b.title} disabled={disabled}
            onMouseDown={(e) => { e.preventDefault(); if (!disabled) exec(b.cmd); }}
            style={{ minWidth: 24, padding: "2px 6px", fontSize: 11, lineHeight: 1.4, fontFamily: "inherit",
              background: "transparent", border: "1px solid transparent", borderRadius: 3,
              color: C.muted, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.4 : 1, ...b.style }}
            onMouseEnter={(e) => { if (!disabled) { e.currentTarget.style.background = C.cardHover; e.currentTarget.style.color = C.text; } }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = C.muted; }}>
            {b.label}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 9, color: C.muted, alignSelf: "center", paddingRight: 4, userSelect: "none" }}>drag ⌟ to resize</span>
      </div>
      <div style={{ position: "relative" }}>
        {empty && !focused && (
          <div style={{ position: "absolute", top: 8, left: 10, right: 10, fontSize: 11.5, color: C.muted, pointerEvents: "none", lineHeight: 1.6 }}>
            {placeholder}
          </div>
        )}
        <div
          ref={ref}
          contentEditable={!disabled}
          suppressContentEditableWarning
          onInput={emit}
          onBlur={() => { setFocused(false); emit(); }}
          onFocus={() => setFocused(true)}
          onPaste={onPaste}
          className="tenplus-richtext"
          style={{
            minHeight, height: height || undefined,
            padding: "8px 10px",
            color: C.text, fontSize: 11.5, lineHeight: 1.6, fontFamily: "inherit",
            outline: "none", overflowY: "auto", resize: disabled ? "none" : "vertical",
            cursor: disabled ? "default" : "text",
          }}
        />
      </div>
      <style>{`
        .tenplus-richtext p { margin: 0 0 4px; }
        .tenplus-richtext p:last-child { margin-bottom: 0; }
        .tenplus-richtext ul, .tenplus-richtext ol { margin: 4px 0; padding-left: 20px; }
        .tenplus-richtext li { margin: 1px 0; }
        .tenplus-richtext b, .tenplus-richtext strong { font-weight: 700; }
        .tenplus-richtext a { color: inherit; text-decoration: underline; }
        .tenplus-richtext blockquote { margin: 4px 0 4px 8px; padding-left: 8px; border-left: 2px solid currentColor; opacity: 0.75; }
      `}</style>
    </div>
  );
}

export function RichTextView({ html, style }) {
  if (isHtmlEmpty(html)) return null;
  return <div className="tenplus-richtext" style={style} dangerouslySetInnerHTML={{ __html: asHtml(html) }} />;
}
