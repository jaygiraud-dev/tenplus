import { useEffect, useRef, useState } from "react";
import { Card, Pill, Skeleton, DISPLAY } from "../ui.jsx";
import { digestKey, summaryKey } from "../../lib/doneRecap.js";

const PACE = {
  more: { tone: "teal", text: (p) => `More than the ${p} before` },
  less: { tone: null, text: (p) => `Less than the ${p} before` },
  same: { tone: null, text: (p) => `About the same as the ${p} before` },
  first: { tone: null, text: () => "Nothing to compare yet" },
};
const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

function Line({ C, label, children, dot }) {
  if (!children) return null;
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "baseline", fontSize: 14.5, lineHeight: 1.5 }}>
      <span style={{ flex: "none", width: 118, fontSize: 12.5, fontWeight: 800, color: C.text2, display: "inline-flex", gap: 6, alignItems: "center" }}>
        {dot && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: dot }} />}{label}
      </span>
      <span style={{ color: C.text, flex: 1, minWidth: 0 }}>{children}</span>
    </div>
  );
}

function staleNote(cached, digest) {
  if (!cached || cached.key === digestKey(digest)) return null;
  const was = cached.counts || {};
  const more = (digest.projects_finished + digest.tasks_ticked + (digest.posts_published || 0)) - ((was.projects || 0) + (was.tasks || 0) + (was.posts || 0));
  if (cached.counts && more > 0) return `${more} more ${more === 1 ? "thing" : "things"} done since this was written`;
  if (cached.from && cached.from !== digest.from) return "Written before the dates moved on";
  return "Some work changed since this was written";
}

export default function DoneSummary({ C, digest, period, who, periodLabel, api }) {
  const key = digestKey(digest);
  const store = summaryKey(period, who);
  const [state, setState] = useState({ cached: null, busy: true, error: null, loaded: false });
  const live = useRef(0);

  const write = async () => {
    const run = ++live.current;
    setState((s) => ({ ...s, busy: true, error: null }));
    try {
      const summary = await api.write(digest);
      if (run !== live.current) return;
      const cached = { key, at: Date.now(), from: digest.from, counts: { projects: digest.projects_finished, tasks: digest.tasks_ticked, posts: digest.posts_published || 0 }, summary };
      setState({ cached, busy: false, error: null, loaded: true });
      api.set(store, cached);
    } catch (e) {
      if (run !== live.current) return;
      setState((s) => ({ ...s, busy: false, error: e.message || String(e) }));
    }
  };
  useEffect(() => {
    const run = ++live.current;
    setState({ cached: null, busy: true, error: null, loaded: false });
    api.get(store).then((cached) => {
      if (run !== live.current) return;
      if (cached?.summary) setState({ cached, busy: false, error: null, loaded: true });
      else write();
    }).catch(() => { if (run === live.current) write(); });
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps

  const S = state.cached?.summary;
  const note = S && !state.busy ? staleNote(state.cached, digest) : null;
  const pace = S && (PACE[S.pace] || PACE.same);
  const right = (
    <span style={{ display: "inline-flex", gap: 10, alignItems: "center", fontSize: 12.5, color: C.faint }}>
      {state.busy ? (S ? "Updating…" : "Writing…") : state.cached?.at ? `Written by Claude · ${ago(state.cached.at)}` : null}
      {!state.busy && !note && S && <button onClick={write} aria-label="Rewrite the summary"
        style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 8, padding: "4px 10px", font: "inherit", fontSize: 12.5, fontWeight: 700, color: C.text2, cursor: "pointer" }}>↻ Rewrite</button>}
    </span>
  );
  return (
    <Card C={C} title="Summary" right={right} style={{ marginBottom: 20 }}>
      <div data-summary={S ? (note ? "stale" : "ready") : state.error ? "error" : "loading"} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {note && (
          <div data-stale style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", background: C.inset, borderRadius: 10, padding: "8px 12px", fontSize: 13.5, color: C.text2 }}>
            <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: C.amberDot }} />
            <span style={{ flex: 1, minWidth: 160 }}>{note}</span>
            <button onClick={write} style={{ background: C.accSolid || C.text, color: C.accOn || C.bg, border: "none", borderRadius: 8, padding: "6px 12px", font: "inherit", fontSize: 13, fontWeight: 800, cursor: "pointer" }}>Update summary</button>
          </div>
        )}
        {!S && state.busy && <Skeleton C={C} rows={3} />}
        {!S && !state.busy && state.error && (
          <div style={{ fontSize: 14, color: C.text2, display: "flex", gap: 12, alignItems: "center" }}>{state.error}
            <button onClick={write} style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 8, padding: "4px 10px", font: "inherit", fontSize: 12.5, fontWeight: 700, color: C.text2, cursor: "pointer" }}>Try again</button>
          </div>
        )}
        {S && (<>
          <div style={{ fontFamily: DISPLAY, fontSize: 21, fontWeight: 600, lineHeight: 1.35, color: C.text }}>{S.headline}</div>
          {S.highlights.length > 0 && (
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 7 }}>
              {S.highlights.map((h, i) => (
                <li key={i} style={{ display: "flex", gap: 10, alignItems: "baseline", fontSize: 15, color: C.text }}>
                  <span aria-hidden="true" style={{ color: C.tealText, fontWeight: 800 }}>✓</span><span>{h}</span>
                </li>
              ))}
            </ul>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid " + C.border, paddingTop: 12 }}>
            <Line C={C} label="What drove it">{S.drivers}</Line>
            <Line C={C} label="Pace">
              <span style={{ display: "inline-flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                <Pill C={C} tone={pace.tone}>{pace.text(periodLabel)}</Pill><span>{S.pace_line}</span>
              </span>
            </Line>
            <Line C={C} label="Keep an eye on" dot={C.amberDot}>{S.watch}</Line>
            <Line C={C} label="Coming up">{S.next}</Line>
          </div>
          {state.error && <div style={{ fontSize: 13, color: C.text2 }}>Couldn't update: {state.error}</div>}
        </>)}
      </div>
    </Card>
  );
}
