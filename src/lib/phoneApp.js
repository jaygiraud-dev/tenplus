
const KEEP = ["/scan", "/auth/callback"];
const DEEP = ["task", "card", "popout"];
export const PHONE_MAX = 600;
export const FULL_OS_KEY = "tenplus_full_os";

export const isPhone = (shortSide) => shortSide > 0 && shortSide < PHONE_MAX;

export function wantsFullOs(search = "") {
  const p = new URLSearchParams(search || "");
  return p.get("full") === "1";
}

export function phoneAppRedirect({ path, search = "", hash = "", shortSide, fullOs = false }) {
  const p = String(path || "").replace(/\/+$/, "") || "/";
  if (!isPhone(shortSide)) return null;
  if (KEEP.includes(p) || p.startsWith("/r/")) return null;
  if (fullOs || wantsFullOs(search)) return null;
  const q = new URLSearchParams(search || "");
  if (DEEP.some((k) => q.has(k))) return null;
  return "/scan" + (search || "") + (hash || "");
}
