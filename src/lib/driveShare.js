
export const MY_DRIVE_LINK = "https://drive.google.com/drive/my-drive";

export function folderLink(id, webViewLink) {
  if (!id || id === "root") return MY_DRIVE_LINK;
  if (webViewLink && /^https:\/\/drive\.google\.com\//.test(webViewLink)) return webViewLink;
  return `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;
}

const inheritedOnly = (p) => {
  const d = Array.isArray(p.permissionDetails) ? p.permissionDetails : [];
  return d.length > 0 && d.every((x) => x.inherited);
};

const ROLE_WORD = { reader: "view", commenter: "comment", writer: "edit", fileOrganizer: "edit", organizer: "edit", owner: "edit" };

export function shareSummary(perms, meta = {}) {
  const list = Array.isArray(perms) ? perms.filter(Boolean) : [];
  const anyone = list.filter((p) => p.type === "anyone");
  const domain = list.filter((p) => p.type === "domain");
  const people = list.filter((p) => p.type === "user" || p.type === "group").length;
  const isMyDriveRoot = !meta.id || meta.id === "root";
  const isDriveRoot = !!meta.driveId && meta.id === meta.driveId;
  const canShare = meta.capabilities ? meta.capabilities.canShare !== false : true;

  let access = "restricted", role = null, dom = null;
  if (anyone.length) { access = "anyone"; role = anyone[0].role; }
  else if (domain.length) { access = "domain"; role = domain[0].role; dom = domain[0].domain || null; }

  const anyoneIds = anyone.filter((p) => !inheritedOnly(p)).map((p) => p.id).filter(Boolean);
  const inherited = anyone.length > 0 && anyoneIds.length === 0;

  let why = null;
  if (isMyDriveRoot) why = "My Drive itself can't be shared by link. Open a folder in it.";
  else if (isDriveRoot) why = "A shared drive can't be opened to anyone with the link. Open a folder in it.";
  else if (!canShare) why = "Your Google account can't change sharing on this folder.";
  else if (inherited) why = "Link sharing comes from a folder above this one. Turn it off there.";

  const verb = ROLE_WORD[role] || "view";
  const who = people === 1 ? "1 person" : `${people} people`;
  const line = access === "anyone" ? `Anyone with the link can ${verb}.`
    : access === "domain" ? `Anyone at ${dom || "your organisation"} with the link can ${verb}.`
    : isMyDriveRoot ? "Only you."
    : `Only people added to it can open it${people ? ` (${who})` : ""}.`;

  return { access, role, domain: dom, people, anyoneIds, inherited, canToggle: !why, why, line };
}

export function shareError(err) {
  const msg = String((err && (err.message || err.error)) || err || "");
  if (/publishOutNotPermitted|cannotShareTeamDriveWithNonGoogleAccounts|domain|outside/i.test(msg))
    return "This drive's settings don't allow sharing outside TenPlus. A drive manager can change that in Google Drive.";
  if (/insufficient|forbidden|permission/i.test(msg))
    return "Google says this account can't change sharing on this folder.";
  return msg || "Couldn't change sharing.";
}
