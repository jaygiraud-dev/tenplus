// Team & access: what a role can open. The roles and the team live in the database
// (supabase/team-access.sql: app_roles, app_users); this is the pure part every screen shares.

export const SECTIONS = [
  { k: "dashboard", label: "Dashboard" },
  { k: "gantt", label: "Gantt" },
  { k: "finance", label: "Finance" },
  { k: "marketing", label: "Sales & Marketing" },
  { k: "operations", label: "Operations" },
  { k: "mail", label: "Mail" },
  { k: "files", label: "Files" },
];
export const ALL_SECTIONS = SECTIONS.map((s) => s.k);
export const ROLE_ORDER = ["super_admin", "admin", "member"];

const LAYER_SECTION = { financial: "finance", marketing: "marketing", supply: "operations" };
const TAB_SECTION = { thisweek: "dashboard", timeline: "gantt", mail: "mail", drive: "files", resources: "files" };

// The section a nav item or the open page belongs to; null = always open (What's New, Change Requests).
export function sectionOf(tab, layer) {
  if (tab === "powerman") return LAYER_SECTION[layer] || null;
  return TAB_SECTION[tab] || null;
}

export function sectionsOf(role) {
  if (!role) return [];
  if (role.role === "super_admin") return ALL_SECTIONS;
  const s = Array.isArray(role.sections) ? role.sections : [];
  return ALL_SECTIONS.filter((k) => s.includes(k));
}

export function canOpen(role, tab, layer) {
  const sec = sectionOf(tab, layer);
  if (!sec) return true;
  if (!role) return true; // no roles table yet: everything, as before
  return sectionsOf(role).includes(sec);
}

export const canManageTeam = (role) => !!role && (role.role === "super_admin" || role.can_manage_team === true);

export function firstOpenTab(role) {
  const s = sectionsOf(role);
  if (!role || s.includes("dashboard")) return { tab: "thisweek" };
  const map = { gantt: { tab: "timeline" }, finance: { tab: "powerman", layer: "financial" }, marketing: { tab: "powerman", layer: "marketing" }, operations: { tab: "powerman", layer: "supply" }, mail: { tab: "mail" }, files: { tab: "drive" } };
  return map[s[0]] || null;
}

export const normEmail = (e) => String(e || "").trim().toLowerCase();

export function toggleSection(sections, k) {
  const s = new Set(Array.isArray(sections) ? sections : []);
  s.has(k) ? s.delete(k) : s.add(k);
  return ALL_SECTIONS.filter((x) => s.has(x));
}

// "Create account" and sign-in errors, in plain words.
export function accountError(message) {
  const m = String(message || "");
  if (/not_invited/.test(m)) return "That email isn't on the TenPlus team. Ask Dylan to add it (his initial at the top right › Team & access).";
  if (/account_exists/.test(m)) return "That email already has an account — sign in instead.";
  if (/password_short/.test(m)) return "Use a password of at least 8 characters.";
  if (/Invalid login credentials/i.test(m)) return "Wrong email or password.";
  return m || "Something went wrong — try again.";
}

// The person id tasks and owners use: the team row's, else the built-in two.
export function personFor(member, email) {
  if (member?.person) return member.person;
  return { "hendra@gherbal.com": "hendra", "dylan@gherbal.com": "dylan" }[normEmail(email)] || null;
}

export function memberErrors(m, team = []) {
  const e = normEmail(m?.email);
  const out = [];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) out.push("Enter an email address");
  if (team.some((t) => normEmail(t.email) === e)) out.push("Already on the team");
  if (m?.role && !ROLE_ORDER.includes(m.role)) out.push("Pick a role");
  return out;
}
