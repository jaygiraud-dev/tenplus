import { Fragment, useEffect, useState, useTransition } from "react";
import Wordmark from "./Wordmark";
import { sectionAccent, accentTokens } from "../lib/theme";
import { openOutreach } from "../lib/appNav";
import { canOpen } from "../lib/teamAccess";
import { RAISE_ON } from "../lib/features";

const MOVED = {
  outreach: "raise", retail_outreach: "retail",
  press_outreach: (cur) => (cur === "influencer" || cur === "founders" ? "creator" : "press"),
};
export const movedTo = (k, cur) => { const v = MOVED[k]; return typeof v === "function" ? v(cur) : v; };


const RAW_NAV = [
  { k: "thisweek", label: "Dashboard" },
  {
    k: "timeline",
    label: "Gantt",
    subs: [
      { k: "gantt",   l: "Gantt" },
      { k: "list",    l: "List" },
      { k: "formula", l: "⚗ Formula" },
      { k: "done",    l: "☑ Done" },
    ],
  },
  {
    k: "powerman",
    label: "Finance",
    layer: "financial",
    dot: "goldText",
    home: "overview",
    subs: [
      { g: "Overview",   k: "overview",   l: "Overview" },
      { g: "Plan",       k: "growth",     l: "Forecast" },
      { g: "Plan",       k: "budget",     l: "Budget" },
      { g: "Plan",       k: "unit_econ",  l: "Unit economics" },
      { g: "Plan",       k: "people",     l: "Payroll" },
      { g: "Plan",       k: "modelmap",   l: "How it works" },
      { g: "Plan",       k: "costmap",    of: "modelmap", hidden: true },
      { g: "Plan",       k: "forecast",   of: "growth", hidden: true },
      { g: "Cash",       k: "cash",       l: "Bank" },
      { g: "Cash",       k: "financing",  l: "Financing" },
      { g: "Raise",      k: "raise",      l: "Investors" },
      { g: "Raise",      k: "outreach",   l: "Outreach ›" },
      { g: "Raise",      k: "deck",       l: "Investor deck" },
      { g: "Statements", k: "pnl",        l: "P&L" },
      { g: "Statements", k: "balance",    l: "Balance sheet" },
      { g: "Books",      k: "receipts",   l: "Expenses" },
      { g: "Books",      k: "payables",   of: "receipts", hidden: true },
    ],
  },
  {
    k: "powerman",
    label: "Sales & Marketing",
    layer: "marketing",
    dot: "violetDot",
    subs: [
      { g: "Launch plan", k: "plan_progress", l: "Progress" },
      { g: "Launch plan", k: "scoreboard", l: "Scoreboard" },
      { g: "Launch plan", k: "digital", l: "Digital marketing" },
      { g: "Launch plan", k: "campaign_calendar", l: "Calendar" },
      { g: "Events",    k: "events",     l: "Events" },
      { g: "Events",    k: "usmap",      l: "Map" },
      { g: "Events",    k: "promo",      l: "Swag" },
      { g: "Retail",    k: "crm",        l: "Accounts" },
      { g: "Retail",    k: "retail_outreach", l: "Outreach ›" },
      { g: "Retail",    k: "channels",   l: "Channel economics" },
      { g: "Content",   k: "content",    l: "Content" },
      { g: "Creators & Press", k: "influencer", l: "Creators" },
      { g: "Creators & Press", k: "founders",   of: "influencer", hidden: true },
      { g: "Creators & Press", k: "pr",         l: "Press" },
      { g: "Creators & Press", k: "gifts",      l: "Gifts" },
      { g: "Creators & Press", k: "sponsors",   l: "Sponsors" },
      { g: "Creators & Press", k: "press_outreach", l: "Outreach ›" },
      { g: "Paid ads",  k: "meta",       l: "Meta ads" },
      { g: "Content",   k: "competitors", of: "content", hidden: true },
    ],
  },
  {
    k: "powerman",
    label: "Operations",
    layer: "supply",
    dot: "tealDot",
    subs: [
      { g: "R&D / Formulation",   k: "rnd",        l: "Formulation" },
      { g: "R&D / Formulation",   k: "questions",  l: "Questions" },
      { g: "Vendors",             k: "vendors",    l: "Vendors" },
      { g: "Purchasing",          k: "purchasing", l: "Purchasing" },
      { g: "Purchasing",          k: "production", of: "purchasing", hidden: true },
      { g: "Inventory & Freight", k: "inventory",  l: "Inventory & Freight" },
      { g: "Orders",              k: "orders",     l: "Orders" },
    ],
  },
  { k: "mail", label: "Mail" },
  {
    k: "drive",
    label: "Files",
    subs: [
      { k: "drive",     l: "Files",             tab: true },
      { k: "resources", l: "Company Resources", tab: true },
    ],
  },
];

// Sections switched off in src/lib/features.js are left out of the menu.
export const NAV = RAW_NAV.map((n) => (n.subs && !RAISE_ON ? { ...n, subs: n.subs.filter((s) => s.g !== "Raise") } : n));

const QUIET = [
  { k: "changes", label: "Change Requests", path: <><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></> },
  { k: "whatsnew", label: "What's New", path: <path d="M12 2l2.4 5 5.6.8-4 3.9 1 5.6L12 15l-5 2.6 1-5.6-4-3.9 5.6-.8z"/> },
];

const SUB_KEY = { financial: "financialSub", marketing: "marketingSub", supply: "supplySub" };

const sectionOf = (layer) => NAV.find((n) => n.layer === layer);
const subFor = (section, key) => section?.subs?.find((s) => s.k === key) || null;
const groupsOf = (section) => {
  const out = [];
  for (const s of section?.subs || []) if (s.g && !out.includes(s.g)) out.push(s.g);
  return out;
};
const lastKey = (layer, g) => `tenplus_nav_last_${layer}_${g}`;
const rememberSub = (layer, sub) => { if (sub?.g && !sub.hidden && !MOVED[sub.k]) { try { localStorage.setItem(lastKey(layer, sub.g), sub.k); } catch {  } } };
const pageTarget = (section, g) => {
  let k = null; try { k = localStorage.getItem(lastKey(section.layer, g)); } catch {  }
  const members = section.subs.filter((s) => s.g === g && !s.hidden);
  return members.find((s) => s.k === k && !MOVED[s.k]) || members.find((s) => !MOVED[s.k]) || members[0];
};

export function SectionTabs({ C, layer, sub, onPick }) {
  const section = sectionOf(layer);
  const cur = subFor(section, sub);
  if (!cur?.g) return null;
  const members = section.subs.filter((s) => s.g === cur.g && !s.hidden);
  if (members.length < 2) return null;
  const active = cur.of || cur.k;
  return (
    <div role="tablist" aria-label={cur.g} style={{ display: "inline-flex", flexWrap: "wrap", gap: 4, background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: 4, marginBottom: 20 }}>
      {members.map((m) => {
        const on = m.k === active;
        return (
          <button key={m.k} role="tab" aria-selected={on} onClick={() => { if (MOVED[m.k]) return openOutreach(movedTo(m.k, active)); rememberSub(layer, m); onPick(m.k); }}
            style={{ border: "none", background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.text2, font: "inherit", fontSize: 14, fontWeight: on ? 800 : 700, padding: "7px 15px", borderRadius: 9, minHeight: 36, cursor: "pointer", whiteSpace: "nowrap" }}>
            {m.l}
          </button>
        );
      })}
    </div>
  );
}

export default function TopNav({ C, role = null, activeTab, setActiveTab, activeView, setActiveView, pdNav, setJacuzziNav, right, subRight }) {
  const [pending, setPending] = useState(null);
  const [, startTransition] = useTransition();
  const isActive = (item) => {
    if (item.layer) return activeTab === "powerman" && pdNav?.layer === item.layer;
    return activeTab === item.k || !!item.subs?.some((s) => s.tab && s.k === activeTab);
  };
  const isActiveSub = (item, sub) => {
    if (sub.tab) return activeTab === sub.k;
    if (sub.page) return isActive(item) && subFor(item, pdNav?.sub)?.g === sub.page;
    if (item.layer) return isActive(item) && pdNav?.sub === sub.k;
    if (item.k === "timeline") return activeTab === "timeline" && activeView === sub.k;
    return false;
  };
  const go = (item, sub) => {
    if (sub && MOVED[sub.k]) return openOutreach(movedTo(sub.k, pdNav?.sub));
    if (item.layer) {
      setActiveTab("powerman");
      const target = { layer: item.layer, _t: Date.now() };
      const k = sub ? sub.k : item.home;
      if (k) target[SUB_KEY[item.layer]] = k;
      if (sub) rememberSub(item.layer, subFor(item, sub.k));
      setJacuzziNav(target);
    } else {
      setActiveTab(sub?.tab ? sub.k : item.k);
      if (item.k === "timeline" && sub) setActiveView(sub.k);
    }
  };

  const current = NAV.find(isActive);
  const row2 = current?.subs && groupsOf(current).length
    ? groupsOf(current).map((g) => ({ ...pageTarget(current, g), l: g, page: g }))
    : current?.subs;
  if (current?.layer && pdNav?.sub) rememberSub(current.layer, subFor(current, pdNav.sub));
  useEffect(() => { setPending(null); }, [activeTab, pdNav?.layer]);
  useEffect(() => { if (!pending) return undefined; const t = setTimeout(() => setPending(null), 4000); return () => clearTimeout(t); }, [pending]);
  const tabBtn = (item) => {
    const on = pending ? pending === item.label : isActive(item);
    const dot = accentTokens(C.mode, sectionAccent(item.k, item.layer)).accDot;
    return (
      <button key={item.label} className={"tn-tab" + (on ? " tn-active" : "")} onClick={() => { if (!isActive(item)) setPending(item.label); startTransition(() => go(item)); }} aria-current={on ? "page" : undefined}
        style={{
          border: "none", font: "inherit", cursor: "pointer", whiteSpace: "nowrap",
          display: "flex", alignItems: "center", gap: 8, minHeight: 40, padding: "8px 14px", borderRadius: 10,
          fontSize: 14, fontWeight: on ? 800 : 700,
          background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.text2,
        }}>
        {dot && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: on ? (C.accOn || C.bg) : dot }} />}
        {item.label}
      </button>
    );
  };

  return (
    <div style={{ background: C.nav, borderBottom: "1px solid " + C.border }}>
      <nav aria-label="Sections" style={{ display: "flex", alignItems: "center", gap: 18, padding: "10px 20px", flexWrap: "wrap" }}>
        <button onClick={() => setActiveTab("thisweek")} aria-label="TenPlus — Dashboard" style={{ background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex" }}>
          <Wordmark size={18} />
        </button>
        <div className="tn-subs" style={{ display: "flex", gap: 4, overflowX: "auto", flex: "1 1 360px", minWidth: 0 }}>
          {NAV.filter((item) => canOpen(role, item.layer ? "powerman" : item.k, item.layer)).map(tabBtn)}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginLeft: "auto" }}>
          {right}
          {QUIET.map((q) => {
            const on = activeTab === q.k;
            return (
              <button key={q.k} className={"tn-tab" + (on ? " tn-active" : "")} onClick={() => setActiveTab(q.k)} aria-label={q.label} title={q.label} aria-current={on ? "page" : undefined}
                style={{ width: 36, height: 36, borderRadius: 10, border: "1px solid " + (on ? (C.accSolid || C.text) : C.border), background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.text2, cursor: "pointer", display: "grid", placeItems: "center" }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{q.path}</svg>
              </button>
            );
          })}
        </div>
      </nav>
      {(row2 || subRight) && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 20px", borderTop: "1px solid " + C.border, boxShadow: "inset 0 3px 0 " + (C.accDot || C.border), background: C.bg }}>
          <div className="tn-subs" role="tablist" aria-label={current?.label} style={{ display: "flex", alignItems: "center", gap: 4, overflowX: "auto", flex: "1 1 auto", minWidth: 0 }}>
            {row2?.map((sub) => {
              const on = isActiveSub(current, sub);
              return (
                <Fragment key={sub.page || sub.k}>
                  <button role="tab" aria-selected={on} className={"tn-sub" + (on ? " tn-active" : "")} onClick={() => go(current, sub)}
                    style={{
                      border: "none", font: "inherit", cursor: "pointer", whiteSpace: "nowrap", minHeight: 36,
                      padding: "7px 13px", borderRadius: 9, fontSize: 14, fontWeight: on ? 800 : 600,
                      background: on ? C.card : "transparent", color: on ? C.text : C.text2,
                      boxShadow: on ? "inset 0 0 0 1px " + C.borderLight + ", inset 0 -3px 0 " + (C.accDot || C.borderLight) + ", " + C.shadow : "none",
                    }}>
                    {sub.l}
                  </button>
                </Fragment>
              );
            })}
          </div>
          {subRight}
        </div>
      )}
    </div>
  );
}
