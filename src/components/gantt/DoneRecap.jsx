import { useEffect, useMemo, useState } from "react";
import { PageHeader, Card, Tile, TileRow, Segmented, StackBar, SeeAll, Button } from "../ui.jsx";
import MoreInfo from "../MoreInfo.jsx";
import { PERIODS, buildRecap, rangeLabel, whenLabel, recapDigest } from "../../lib/doneRecap.js";
import DoneSummary from "./DoneSummary.jsx";
import { HOURS_SETTING, postHours, CONTENT_POST_HOURS, kindOf } from "../../lib/workKind.js";
import { destinationsText } from "../../lib/contentCards.js";

const KIND_CHIP = { content: "Content", os: "OS" };
function KindChip({ C, task }) {
  const k = kindOf(task);
  if (!KIND_CHIP[k]) return null;
  return <span data-kind={k} style={{ fontSize: 12, fontWeight: 800, color: k === "content" ? C.violet : C.text2, background: k === "content" ? C.violetTint : C.inset, borderRadius: 999, padding: "1px 8px" }}>{KIND_CHIP[k]}</span>;
}
const kindColor = (C, k) => (k === "content" ? C.violetDot : k === "os" ? C.text : C.faint);
const hrs = (h) => (h >= 10 ? Math.round(h) : Math.round(h * 2) / 2);

function TimeCard({ C, R, perPost, onPerPost }) {
  const [draft, setDraft] = useState(String(perPost));
  useEffect(() => setDraft(String(perPost)), [perPost]);
  const T = R.time;
  const detail = (k) => [
    k.posts && plural(k.posts, "post"),
    k.projects && plural(k.projects, "project") + " finished",
    k.tasks && plural(k.tasks, "task"),
  ].filter(Boolean).join(" · ") || "nothing yet";
  return (
    <Card C={C} title="Where the time went"
      right={<span style={{ fontSize: 13, color: C.text2 }}>about {hrs(T.total)} h, estimated</span>}>
      <StackBar C={C} height={12} parts={T.kinds.map((k) => ({ n: k.hours, color: kindColor(C, k.kind) }))} />
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
        {T.kinds.map((k) => (
          <div key={k.kind} data-time={k.kind} style={{ display: "flex", gap: 10, alignItems: "baseline", fontSize: 14, flexWrap: "wrap" }}>
            <WsDot color={kindColor(C, k.kind)} />
            <b style={{ color: C.text, minWidth: 140 }}>{k.label}</b>
            <span style={{ color: C.text, fontWeight: 800, minWidth: 92 }}>~{hrs(k.hours)} h · {k.share}%</span>
            <span style={{ color: C.text2 }}>{detail(k)}</span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontSize: 13, color: C.text2, flexWrap: "wrap" }}>
        <label htmlFor="done-post-hours">Hours per post</label>
        <input id="done-post-hours" type="number" min="0.5" step="0.5" value={draft} onChange={(e) => setDraft(e.target.value)}
          onBlur={() => { const n = Number(draft); if (Number.isFinite(n) && n > 0 && n !== perPost) onPerPost(n); else setDraft(String(perPost)); }}
          style={{ width: 64, background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 8, padding: "4px 8px", font: "inherit", fontSize: 13 }} />
        <MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>
          Nobody tracks hours, so this is a rough guide. A project's Size (S ≈ 1 h, M ≈ half a day, L ≈ 2 days, XL ≈ a week;
          not sized counts as M) is shared out over its tasks as they're ticked, and a project finished counts what its ticked
          tasks didn't. Each post that went out counts the hours per post set here (default {CONTENT_POST_HOURS}). A project is
          Content or OS by its Kind in the project window; left on Auto it's read from the name (OS, Gantt, Content Studio,
          Dashboard… → OS; reel, video, post, TikTok, shoot, caption… → Content). Set the Size and Kind on a project to make this sharper.
        </MoreInfo>
      </div>
    </Card>
  );
}

function PostsCard({ C, posts, now }) {
  const [all, setAll] = useState(false);
  const list = all ? posts : posts.slice(0, SHOW);
  return (
    <Card C={C} title={`Posts that went out · ${posts.length}`} flush
      right={posts.length > SHOW ? <SeeAll C={C} onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `See all ${posts.length}`}</SeeAll> : null}>
      {list.map((p, i) => (
        <div key={(p.card?.id || i) + p.on} data-post={p.card?.id} style={{ borderTop: i ? "1px solid " + C.border : "none", padding: "12px 20px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <WsDot color={C.violetDot} />
          <span style={{ flex: 1, minWidth: 200, fontSize: 15, fontWeight: 700, color: C.text }}>{p.card?.title || "Untitled post"}</span>
          <span style={{ fontSize: 13, color: C.text2 }}>{destinationsText(p.card)}</span>
          <span style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap", minWidth: 84, textAlign: "right" }}>{whenLabel(p.at, now)}</span>
        </div>
      ))}
    </Card>
  );
}

const PERIOD_KEY = "tenplus_done_period";
const WHO_KEY = "tenplus_done_who";
const OWNER = { dylan: "Dylan", hendra: "Hendra", both: "Both" };
const SHOW = 8;

function usePersist(key, init, allowed) {
  const [v, setV] = useState(() => { try { const s = localStorage.getItem(key); return allowed.includes(s) ? s : init; } catch { return init; } });
  const set = (x) => { setV(x); try { localStorage.setItem(key, x); } catch {  } };
  return [v, set];
}

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

function WsDot({ color }) {
  return <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: color, flex: "none", display: "inline-block" }} />;
}

function Owner({ C, o }) {
  return <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text2, background: C.inset, borderRadius: 999, padding: "2px 9px", whiteSpace: "nowrap" }}>{OWNER[o] || "No owner"}</span>;
}

function SubList({ C, subs, task, now, onToggle }) {
  return (
    <div style={{ padding: "2px 20px 12px 52px", display: "flex", flexDirection: "column", gap: 6 }}>
      {subs.map((s) => (
        <div key={s.idx} data-sub={task.id + ":" + s.idx} style={{ display: "flex", gap: 10, alignItems: "baseline", fontSize: 14, color: C.text2 }}>
          <button onClick={() => onToggle(task.id, s.idx)} title="Untick" aria-label={"Untick " + s.text}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: C.tealText, fontSize: 15, lineHeight: 1 }}>☑</button>
          <span style={{ flex: 1, minWidth: 0 }}>{s.text}{s.assignee && s.assignee !== task.o ? <span style={{ color: C.faint }}> · {OWNER[s.assignee] || s.assignee}</span> : null}</span>
          <span style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap" }}>{whenLabel(s.at, now)}{s.approx ? " (due date)" : ""}</span>
        </div>
      ))}
    </div>
  );
}

function FinishedRow({ C, f, ws, first, now, onEdit, onToggle }) {
  const [open, setOpen] = useState(false);
  const w = ws[f.task.ws] || { color: C.faint, label: "" };
  return (
    <div data-finished={f.task.id} style={{ borderTop: first ? "none" : "1px solid " + C.border }}>
      <div style={{ padding: "12px 20px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <span aria-hidden="true" style={{ width: 22, height: 22, minWidth: 22, borderRadius: "50%", background: C.tealDot, color: "#FFFFFF", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 800 }}>✓</span>
        <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 2 }}>
          <button onClick={() => onEdit(f.task.id)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, textAlign: "left", cursor: "pointer" }}>{f.task.name}</button>
          <span style={{ fontSize: 13, color: C.text2, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <WsDot color={w.color} />{w.label}<KindChip C={C} task={f.task} />
            {f.subs.length > 0 && <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
              style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 13, fontWeight: 700, color: C.text2, cursor: "pointer" }}>
              · {open ? "▾" : "▸"} {plural(f.subs.length, "task")} ticked
            </button>}
          </span>
        </div>
        <Owner C={C} o={f.task.o} />
        <span style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap", minWidth: 84, textAlign: "right" }} title={f.approx ? "Finished before dates were recorded — shown on its end date" : undefined}>
          {whenLabel(f.at, now)}{f.approx ? "*" : ""}
        </span>
      </div>
      {open && <SubList C={C} subs={f.subs} task={f.task} now={now} onToggle={onToggle} />}
    </div>
  );
}

function MovedRow({ C, m, ws, first, now, onEdit, onToggle }) {
  const [open, setOpen] = useState(false);
  const w = ws[m.task.ws] || { color: C.faint, label: "" };
  const pct = m.total ? Math.round((m.doneN / m.total) * 100) : 0;
  return (
    <div data-moved={m.task.id} style={{ borderTop: first ? "none" : "1px solid " + C.border }}>
      <div style={{ padding: "12px 20px", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <WsDot color={w.color} />
        <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
            <button onClick={() => onEdit(m.task.id)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, textAlign: "left", cursor: "pointer" }}>{m.task.name}</button>
            <KindChip C={C} task={m.task} />
            <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
              style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 13, fontWeight: 800, color: C.tealText, cursor: "pointer" }}>
              {open ? "▾" : "▸"} +{plural(m.subs.length, "task")}
            </button>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <div style={{ flex: 1, maxWidth: 320 }}><StackBar C={C} height={8} parts={[{ n: m.doneN, color: C.tealDot }, { n: m.total - m.doneN, color: C.inset }]} /></div>
            <span style={{ fontSize: 12.5, color: C.text2, whiteSpace: "nowrap" }}>{m.doneN} of {m.total} · {pct}%</span>
          </div>
        </div>
        <Owner C={C} o={m.task.o} />
        <span style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap", minWidth: 84, textAlign: "right" }}>{whenLabel(m.subs[0].at, now)}</span>
      </div>
      {open && <SubList C={C} subs={m.subs} task={m.task} now={now} onToggle={onToggle} />}
    </div>
  );
}

export default function DoneRecap({ C, tasks, ws = {}, now = Date.now(), currentUser, onEdit, onToggle, onOpenList, summaryApi, loadPosts }) {
  const [period, setPeriod] = usePersist(PERIOD_KEY, "week", PERIODS.map((p) => p.key));
  const [who, setWho] = usePersist(WHO_KEY, "everyone", ["everyone", "dylan", "hendra"]);
  const [allF, setAllF] = useState(false);
  const [allM, setAllM] = useState(false);
  const [posts, setPosts] = useState(loadPosts ? null : []);
  const [hoursSet, setHoursSet] = useState(null);
  useEffect(() => { let live = true; loadPosts?.().then((p) => live && setPosts(p || [])).catch(() => live && setPosts([])); return () => { live = false; }; }, [loadPosts]);
  useEffect(() => { let live = true; summaryApi?.get?.(HOURS_SETTING).then((v) => live && setHoursSet(v)).catch(() => {}); return () => { live = false; }; }, [summaryApi]);
  const perPost = postHours(hoursSet);
  const savePerPost = (n) => { const v = { ...(hoursSet || {}), content_post: n }; setHoursSet(v); summaryApi?.set?.(HOURS_SETTING, v); };
  const R = useMemo(() => buildRecap(tasks, { period, now, who, posts: posts || [], perPost }), [tasks, period, now, who, posts, perPost]);
  const p = R.period;
  const before = `the ${p.label.toLowerCase()} before`;
  const whoOpts = [
    { value: "everyone", label: "Everyone" },
    ...["dylan", "hendra"].map((k) => ({ value: k, label: k === currentUser ? "Me" : OWNER[k] })),
  ];
  const empty = !R.finished.length && !R.moved.length && !R.posts.length;
  const day = new Date(now).toDateString();
  const digest = useMemo(() => recapDigest(R, { tasks, ws, who, now }), [R, tasks, ws, who, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const finished = allF ? R.finished : R.finished.slice(0, SHOW);
  const moved = allM ? R.moved : R.moved.slice(0, SHOW);

  return (
    <div data-recap={period} style={{ padding: "20px 24px 40px" }}>
      <PageHeader C={C} eyebrow={rangeLabel(R.from, R.to)} title="What got done"
        info={<MoreInfo inline style={{ fontSize: 13, color: C.text2, fontFamily: "Inter, system-ui, sans-serif", fontWeight: 400 }}>
          Counts the past 7, 30 or 90 days up to today. A project counts the day it was ticked done; one finished before
          dates were kept (Nov 4) counts on its end date (marked *). A task counts the day it was ticked (kept from Nov 5); a content post counts the day it went out;
          an older ticked task with a 📅 date counts on that date, one without a date can't be placed and is left out.
          Merged and closed projects don't count. Nothing open or late shows here — that's the List.
        </MoreInfo>}
        right={<>
          <Segmented C={C} label="Period" value={period} onChange={setPeriod} options={PERIODS.map((x) => ({ value: x.key, label: x.label }))} />
          <Segmented C={C} label="Whose work" value={who} onChange={setWho} options={whoOpts} />
        </>} />

      {!empty && summaryApi && posts && <DoneSummary C={C} digest={digest} period={period} who={who} periodLabel={p.label.toLowerCase()} api={summaryApi} />}

      <TileRow min={160}>
        <Tile C={C} tone="teal" value={R.counts.projects} label={R.counts.projects === 1 ? "Project finished" : "Projects finished"} sub={`${R.prev.projects} ${before}`} />
        <Tile C={C} tone="teal" value={R.counts.tasks} label={R.counts.tasks === 1 ? "Task ticked" : "Tasks ticked"} sub={`${R.prev.tasks} ${before}`} />
        <Tile C={C} value={R.moved.length} label="Projects moved forward" sub="open, with tasks ticked" />
        {who !== "hendra" && <Tile C={C} value={R.counts.posts} label={R.counts.posts === 1 ? "Post went out" : "Posts went out"} sub={`${R.prev.posts || 0} ${before}`} />}
        <Tile C={C} value={R.days} unit={`of ${p.days}`} label="Days with progress" />
      </TileRow>

      {empty ? (
        <Card C={C}>
          <div style={{ padding: "28px 8px", textAlign: "center", display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: C.text }}>Nothing ticked off in {p.long} yet</div>
            <div style={{ fontSize: 14, color: C.text2 }}>Tick a project or a task in the List and it shows up here.</div>
            {onOpenList && <Button C={C} onClick={onOpenList}>Open the List ›</Button>}
          </div>
        </Card>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {R.time.total > 0 && <TimeCard C={C} R={R} perPost={perPost} onPerPost={savePerPost} />}

          {R.byWs.length > 1 && (
            <Card C={C} title="Where it went">
              <StackBar C={C} height={12} parts={R.byWs.map((x) => ({ n: x.projects * 3 + x.tasks, color: (ws[x.ws] || {}).color || C.faint }))} />
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 12 }}>
                {R.byWs.map((x) => (
                  <span key={x.ws} data-ws={x.ws} style={{ display: "inline-flex", gap: 7, alignItems: "center", fontSize: 13.5, color: C.text2 }}>
                    <WsDot color={(ws[x.ws] || {}).color || C.faint} />
                    <b style={{ color: C.text }}>{(ws[x.ws] || {}).label || x.ws}</b>
                    {[x.projects && plural(x.projects, "project"), x.tasks && plural(x.tasks, "task")].filter(Boolean).join(" · ")}
                  </span>
                ))}
              </div>
            </Card>
          )}

          {R.finished.length > 0 && (
            <Card C={C} tone="teal" title={`Finished · ${R.finished.length}`} flush
              right={R.finished.length > SHOW ? <SeeAll C={C} onClick={() => setAllF((v) => !v)}>{allF ? "Show fewer" : `See all ${R.finished.length}`}</SeeAll> : null}>
              {finished.map((f, i) => <FinishedRow key={f.task.id} C={C} f={f} ws={ws} first={i === 0} now={now} onEdit={onEdit} onToggle={onToggle} />)}
            </Card>
          )}

          {R.posts.length > 0 && <PostsCard C={C} posts={R.posts} now={now} />}

          {R.moved.length > 0 && (
            <Card C={C} title={`Moved forward · ${R.moved.length}`} flush
              right={R.moved.length > SHOW ? <SeeAll C={C} onClick={() => setAllM((v) => !v)}>{allM ? "Show fewer" : `See all ${R.moved.length}`}</SeeAll> : null}>
              {moved.map((m, i) => <MovedRow key={m.task.id} C={C} m={m} ws={ws} first={i === 0} now={now} onEdit={onEdit} onToggle={onToggle} />)}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
