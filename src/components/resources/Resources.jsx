import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader, Tile, TileRow, Card, Pill, Button, Segmented, Skeleton, Flag } from "../ui";
import MoreInfo from "../MoreInfo";
import ShareDialog from "./ShareDialog";
import DriveAddDialog from "./DriveAddDialog";
import { supabase } from "../../lib/supabase";
import { authFetch } from "../../lib/authFetch";
import { onComposeDone } from "../../lib/composeDock";
import { ACCEPT, groupShares, recentShares, peopleLine, isFromDrive, linkStats, fmtDuration, fmtAgo, fmtSize } from "../../lib/resources";
import { loadResources, pageHtml, renameResource, deleteResource, addFile, addDriveFile, markSent, turnOffLink, turnOnLink } from "../../lib/resourcesData";

const SOURCE = { claude_doc: "Claude doc", artifact: "Artifact", upload: "Added here", drive: "From Drive" };
const VIEW_KEY = "tenplus_resources_view";

export default function Resources({ C, currentUser }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [view, setView] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || "library"; } catch { return "library"; } });
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch {  } }, [view]);
  const [picked, setPicked] = useState(() => new Set());
  const [sharing, setSharing] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(null);
  const [open, setOpen] = useState(null);
  const [filter, setFilter] = useState("all");
  const fileRef = useRef(null);
  const [addMenu, setAddMenu] = useState(false);
  const [fromDrive, setFromDrive] = useState(false);

  const load = useCallback(() => loadResources(supabase).then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let t;
    const soon = () => { clearTimeout(t); t = setTimeout(load, 600); };
    const ch = supabase.channel("company-resources")
      .on("postgres_changes", { event: "*", schema: "public", table: "resource_views" }, soon)
      .on("postgres_changes", { event: "*", schema: "public", table: "company_resources" }, soon)
      .subscribe();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60000);
    return () => { clearTimeout(t); clearInterval(id); supabase.removeChannel(ch); };
  }, [load]);

  useEffect(() => onComposeDone((how, item) => {
    const b = item?.init?.resourceBatch;
    if (how === "sent" && b) markSent(supabase, b).then(load).catch(() => {});
  }), [load]);

  const resources = data?.resources || [];
  const shares = useMemo(() => groupShares(data?.links || [], data?.viewsByLink || {}), [data]);
  const perResource = useMemo(() => {
    const m = {};
    for (const l of data?.links || []) {
      const r = (m[l.resource_id] ||= { people: new Set(), opened: new Set() });
      r.people.add(l.recipient_email);
      if (linkStats(data.viewsByLink[l.id] || []).opens) r.opened.add(l.recipient_email);
    }
    return m;
  }, [data]);

  const opened = shares.filter((s) => s.stats.opens > 0);
  const totalSec = shares.reduce((s, x) => s + x.stats.seconds, 0);
  const people = new Set(shares.map((s) => s.email)).size;
  const readingNow = shares.filter((s) => s.reading).length;

  const flash = (msg, tone = "teal") => setNote({ msg, tone });

  const onFiles = async (files, { drive = false } = {}) => {
    const list = [...(files || [])];
    if (!list.length) return;
    const problems = [];
    let added = 0, converting = 0;
    for (const f of list) {
      setBusy(`Adding ${f.name}…`);
      try {
        const { row, needsConvert } = drive ? await addDriveFile(supabase, f, { by: currentUser || null }) : await addFile(supabase, f, { by: currentUser || null });
        added++;
        if (needsConvert) { converting++; convert(row.id); }
      } catch (e) { problems.push(e.message); }
    }
    setBusy("");
    if (fileRef.current) fileRef.current.value = "";
    await load();
    setView("library");
    const done = `Added ${added === 1 ? "1 page" : `${added} pages`}${converting ? ` — ${converting === 1 ? "one is" : `${converting} are`} converting, a minute or two` : ""}.`;
    if (problems.length) flash((added ? done + " " : "") + problems.join(" · "), "amber");
    else flash(done);
  };
  const convert = (id) => authFetch("/.netlify/functions/resources-background", { method: "POST", body: JSON.stringify({ id }) }).catch(() => {});

  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pickedRows = resources.filter((r) => picked.has(r.id) && r.convert_status === "done");

  const openPreview = async (r) => {
    setPreview({ id: r.id, title: r.title, html: null });
    try { const html = await pageHtml(supabase, r.id); setPreview({ id: r.id, title: r.title, html }); }
    catch (e) { setPreview(null); flash(e.message, "amber"); }
  };
  const rename = async (r, title) => {
    const t = title.trim();
    if (!t || t === r.title) return;
    try { await renameResource(supabase, r.id, t); load(); } catch (e) { flash(e.message, "amber"); }
  };
  const remove = async (r) => {
    const n = perResource[r.id]?.people.size || 0;
    if (!window.confirm(`Delete “${r.title}”?${n ? ` Its links to ${n} ${n === 1 ? "person" : "people"} stop working.` : ""}`)) return;
    try { await deleteResource(supabase, r.id); setPicked((s) => { const x = new Set(s); x.delete(r.id); return x; }); load(); }
    catch (e) { flash(e.message, "amber"); }
  };
  const setLink = async (l, on) => {
    try { await (on ? turnOnLink(supabase, l.id) : turnOffLink(supabase, l.id)); load(); } catch (e) { flash(e.message, "amber"); }
  };

  const recent = useMemo(() => recentShares(data?.links || [], data?.viewsByLink || {}, resources), [data, resources]);
  const shownShares = shares.filter((s) => filter === "all" || (filter === "opened" ? s.stats.opens > 0 : s.stats.opens === 0));

  return (
    <div>
      <PageHeader C={C} title="Company Resources"
        info={<MoreInfo inline>Internal pages to share with stakeholders. Add files from your computer or from Drive (a Google Doc keeps its look; Slides, Sheets and PDFs are converted by Claude). Recent lists the pages you've shared, newest first. Tick one or more and press Share: each person gets an email with their own links, written in Mail for you to send. When they open a link you see it here: how many times, and how long the page was on their screen (the tab visible). An open counts only once the page has been on screen for 2 seconds, so a mail scanner checking the link isn't counted. From the computer: HTML, Markdown, text, Word or PDF.</MoreInfo>}
        right={<>
          <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => onFiles(e.target.files)} />
          <div style={{ position: "relative" }}>
            <Button C={C} onClick={() => setAddMenu((o) => !o)} disabled={!!busy} aria-haspopup="menu" aria-expanded={addMenu}>{busy || "+ Add files ▾"}</Button>
            {addMenu && <>
              <div onClick={() => setAddMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
              <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 41, background: C.card, border: "1px solid " + C.border, borderRadius: 12, boxShadow: C.shadowLoud, padding: 6, minWidth: 200 }}>
                {[["From computer", () => fileRef.current?.click()], ["From Drive", () => setFromDrive(true)]].map(([l, f]) => (
                  <button key={l} role="menuitem" onClick={() => { setAddMenu(false); f(); }}
                    style={{ display: "block", width: "100%", textAlign: "left", border: "none", background: "transparent", color: C.text, font: "inherit", fontSize: 14.5, fontWeight: 700, padding: "10px 12px", borderRadius: 8, cursor: "pointer" }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = C.inset; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>{l}</button>
                ))}
              </div>
            </>}
          </div>
          <Button C={C} kind="primary" disabled={!pickedRows.length} onClick={() => setSharing(pickedRows)} style={{ opacity: pickedRows.length ? 1 : 0.45 }}>
            Share{pickedRows.length ? ` ${pickedRows.length}` : ""} ›
          </Button>
        </>} />

      {note && <Flag C={C} tone={note.tone} onDismiss={() => setNote(null)} style={{ marginBottom: 16 }}>{note.msg}</Flag>}
      {err && <Flag C={C} tone="rose" onDismiss={() => setErr("")} style={{ marginBottom: 16 }}>{err}</Flag>}

      <TileRow min={220}>
        <Tile C={C} value={resources.length} label="Pages" sub={`${resources.filter((r) => r.source === "upload" || r.source === "drive").length} added here`} onClick={() => setView("library")} selected={view === "library"} />
        <Tile C={C} value={people} label="People shared with" sub={`${shares.length} ${shares.length === 1 ? "email" : "emails"}`} onClick={() => { setView("shared"); setFilter("all"); }} selected={view === "shared" && filter === "all"} />
        <Tile C={C} value={opened.length} unit={`of ${shares.length}`} label="Opened" tone={readingNow ? "teal" : undefined} loud={!!readingNow}
          sub={readingNow ? `${readingNow} reading now` : shares.length - opened.length ? `${shares.length - opened.length} not opened yet` : "every one"}
          onClick={() => { setView("shared"); setFilter("opened"); }} selected={view === "shared" && filter === "opened"} />
        <Tile C={C} value={fmtDuration(totalSec)} label="On screen" sub="all opens together" />
      </TileRow>

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <Segmented C={C} label="View" value={view} onChange={setView} options={[{ value: "library", label: "Library" }, { value: "recent", label: "Recent" }, { value: "shared", label: "Shared" }]} />
        {view === "shared" && <Segmented C={C} label="Show" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "opened", label: "Opened" }, { value: "unopened", label: "Not opened" }]} />}
        {view === "library" && picked.size > 0 && <button onClick={() => setPicked(new Set())} style={{ border: "none", background: "none", color: C.text2, font: "inherit", fontSize: 14, cursor: "pointer" }}>Clear {picked.size} ticked</button>}
      </div>

      {!data && !err && <Card C={C}><Skeleton C={C} rows={5} /></Card>}

      {data && view === "library" && (
        <Card C={C} flush>
          {!resources.length && <div style={{ padding: 20, color: C.text2, fontSize: 14 }}>No pages yet — + Add files.</div>}
          {resources.map((r, i) => {
            const pr = perResource[r.id];
            const ready = r.convert_status === "done";
            return (
              <div key={r.id} style={{ display: "flex", gap: 14, alignItems: "center", padding: "13px 20px", borderTop: i ? "1px solid " + C.border : "none", flexWrap: "wrap", background: picked.has(r.id) ? C.inset : "transparent" }}>
                <input type="checkbox" checked={picked.has(r.id)} disabled={!ready} onChange={() => toggle(r.id)} aria-label={`Pick ${r.title}`} style={{ width: 20, height: 20, accentColor: C.text, cursor: ready ? "pointer" : "default" }} />
                <div style={{ flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 3 }}>
                  <input defaultValue={r.title} key={r.title} aria-label="Title" onBlur={(e) => rename(r, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    style={{ font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, background: "transparent", border: "1px solid transparent", borderRadius: 6, padding: "2px 4px", margin: "-3px -5px", minWidth: 0 }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = C.border; }} />
                  {r.summary && <div style={{ fontSize: 13.5, color: C.text2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 720 }}>{r.summary}</div>}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 12.5, color: C.faint }}>
                    <Pill C={C}>{isFromDrive(r) ? SOURCE.drive : SOURCE[r.source] || r.source}</Pill>
                    {r.convert_status === "pending" || r.convert_status === "converting" ? <Pill C={C} tone="amber">Converting the PDF…</Pill> : null}
                    {r.convert_status === "error" && <><Pill C={C} tone="rose">Couldn’t convert: {r.convert_error}</Pill>
                      <button onClick={() => { convert(r.id); flash("Converting again — a minute or two."); }} style={{ border: "none", background: "none", color: C.tealText, font: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Convert again</button></>}
                    {ready && r.convert_error && <Pill C={C} tone="amber">{r.convert_error}</Pill>}
                    {ready && <span>{fmtSize(r.size_bytes)}</span>}
                    <span>updated {fmtAgo(r.updated_at)}</span>
                    {pr && <span>· shared with {pr.people.size} · opened by {pr.opened.size}</span>}
                    {r.source_url && <a href={r.source_url} target="_blank" rel="noreferrer" style={{ color: C.text2 }}>source ↗</a>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {ready && <Button C={C} onClick={() => openPreview(r)}>Preview</Button>}
                  {ready && <Button C={C} onClick={() => setSharing([r])}>Share</Button>}
                  <Button C={C} onClick={() => remove(r)} aria-label={`Delete ${r.title}`} title="Delete">Delete</Button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {data && view === "recent" && (
        <Card C={C} flush>
          {!recent.length && <div style={{ padding: 20, color: C.text2, fontSize: 14 }}>Nothing shared yet. Pages you share show here, newest first.</div>}
          {recent.map((x, i) => (
            <div key={x.resource.id} style={{ display: "flex", gap: 14, alignItems: "center", padding: "13px 20px", borderTop: i ? "1px solid " + C.border : "none", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 3 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{x.resource.title}</div>
                <div style={{ fontSize: 13.5, color: C.text2 }}>Shared {fmtAgo(x.lastShared)} · with {peopleLine(x.people)}</div>
              </div>
              {x.reading ? <Pill C={C} tone="teal" strong>● Reading now</Pill>
                : x.stats.opens ? <Pill C={C} tone="teal">Opened {x.stats.opens}× · {fmtDuration(x.stats.seconds)}</Pill>
                : <Pill C={C}>Not opened yet</Pill>}
              <div style={{ display: "flex", gap: 8 }}>
                <Button C={C} onClick={() => openPreview(x.resource)}>Preview</Button>
                <Button C={C} onClick={() => setSharing([x.resource])}>Share again</Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {data && view === "shared" && (
        <Card C={C} flush>
          {!shownShares.length && <div style={{ padding: 20, color: C.text2, fontSize: 14 }}>{shares.length ? "None here." : "Nothing shared yet — tick pages in the Library and press Share."}</div>}
          {shownShares.map((s, i) => {
            const isOpen = open === s.batch_id;
            const titles = s.links.map((l) => resources.find((r) => r.id === l.resource_id)?.title || "A deleted page");
            return (
              <div key={s.batch_id} style={{ borderTop: i ? "1px solid " + C.border : "none" }}>
                <button onClick={() => setOpen(isOpen ? null : s.batch_id)} aria-expanded={isOpen}
                  style={{ width: "100%", textAlign: "left", font: "inherit", color: C.text, background: "transparent", border: "none", padding: "13px 20px", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", cursor: "pointer" }}>
                  <span style={{ fontSize: 13, color: C.faint, width: 12 }}>{isOpen ? "▾" : "▸"}</span>
                  <div style={{ flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 2 }}>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{s.name || s.email}{s.name && <span style={{ fontWeight: 600, color: C.text2, fontSize: 13.5 }}> · {s.email}</span>}</div>
                    <div style={{ fontSize: 13.5, color: C.text2 }}>{titles.join(" · ")}</div>
                  </div>
                  <span style={{ fontSize: 12.5, color: C.faint }}>{s.sent_at ? `sent ${fmtAgo(s.sent_at)}` : `written ${fmtAgo(s.created_at)}`}</span>
                  {s.reading ? <Pill C={C} tone="teal" strong>● Reading now</Pill>
                    : s.stats.opens ? <Pill C={C} tone="teal">Opened {s.stats.opens}× · {fmtDuration(s.stats.seconds)} · {fmtAgo(s.stats.lastSeen)}</Pill>
                    : <Pill C={C}>Not opened yet</Pill>}
                </button>
                {isOpen && (
                  <div style={{ padding: "0 20px 16px 46px", display: "flex", flexDirection: "column", gap: 12 }}>
                    {!s.sent_at && <div style={{ fontSize: 13, color: C.text2 }}>The OS hasn’t seen this email go out from Mail. If you sent it from Gmail, opens still show here.</div>}
                    {s.links.map((l) => {
                      const title = resources.find((r) => r.id === l.resource_id)?.title || "A deleted page";
                      return (
                        <div key={l.id} style={{ background: C.inset, borderRadius: 12, padding: "12px 14px" }}>
                          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                            <div style={{ flex: 1, minWidth: 180, fontSize: 14.5, fontWeight: 700 }}>{title}</div>
                            <span style={{ fontSize: 13, color: C.text2 }}>{l.stats.opens ? `${l.stats.opens} ${l.stats.opens === 1 ? "open" : "opens"} · ${fmtDuration(l.stats.seconds)} on screen` : "not opened"}</span>
                            {l.revoked_at
                              ? <><Pill C={C} tone="amber">Turned off</Pill><button onClick={() => setLink(l, true)} style={linkBtn(C)}>Turn on</button></>
                              : <button onClick={() => setLink(l, false)} style={linkBtn(C)} title="The link stops working">Turn off link</button>}
                          </div>
                          {l.views.length > 0 && (
                            <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "auto auto 1fr", gap: "4px 16px", fontSize: 13, color: C.text2 }}>
                              {l.views.map((v) => (
                                <Fragmentish key={v.id} cells={[
                                  new Date(v.opened_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
                                  fmtDuration(v.visible_seconds),
                                  [v.device, v.place].filter(Boolean).join(" · "),
                                ]} />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {fromDrive && <DriveAddDialog C={C} onClose={() => setFromDrive(false)} onAdd={(files) => { setFromDrive(false); onFiles(files, { drive: true }); }} />}

      {sharing && <ShareDialog C={C} resources={sharing} currentUser={currentUser}
        onClose={() => setSharing(null)}
        onShared={(n) => { setSharing(null); setPicked(new Set()); load(); flash(`${n} ${n === 1 ? "email is" : "emails are"} open in Mail’s compose window — check and press Send.`); }} />}

      {preview && <Preview C={C} preview={preview} onClose={() => setPreview(null)}
        onShare={() => { const r = resources.find((x) => x.id === preview.id); setPreview(null); if (r) setSharing([r]); }} />}
    </div>
  );
}

const linkBtn = (C) => ({ border: "none", background: "none", color: C.text2, font: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", textDecoration: "underline" });
const Fragmentish = ({ cells }) => cells.map((c, i) => <span key={i}>{c}</span>);

function Preview({ C, preview, onClose, onShare }) {
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="tv-overlay" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 900, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={preview.title}
        style={{ width: "min(1100px, 100%)", height: "min(92vh, 100%)", background: C.card, borderRadius: 16, boxShadow: C.shadowLoud, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid " + C.border }}>
          <div style={{ flex: 1, fontSize: 17, fontWeight: 800, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{preview.title}</div>
          <Button C={C} kind="primary" onClick={onShare}>Share ›</Button>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text, fontSize: 18, width: 40, height: 40, cursor: "pointer" }}>✕</button>
        </div>
        {preview.html == null
          ? <div style={{ padding: 20 }}><Skeleton C={C} rows={6} /></div>
          : <iframe title={preview.title} srcDoc={preview.html} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" style={{ flex: 1, border: "none", background: "#fff", width: "100%" }} />}
      </div>
    </div>
  );
}
