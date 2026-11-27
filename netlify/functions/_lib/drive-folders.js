
function folderSafeName(name) {
  const raw = String(name || "").trim();
  return raw.replace(/[^\p{L}\p{N}\s\-&.()'/]/gu, "").replace(/\s+/g, " ").trim() || raw;
}

const fold = (s) => String(s || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function vendorFolderClash(parentId, parentName, suppliers) {
  const list = suppliers || [];
  const byId = list.find((s) => s.drive_folder_id && s.drive_folder_id === parentId);
  if (byId) return byId.name || byId.id;
  const pn = fold(parentName);
  if (!pn) return null;
  const byName = list.find((s) => {
    const n = fold(s.name);
    return n && (n === pn || n.split(" ")[0] === pn || pn.split(" ")[0] === n);
  });
  return byName ? (byName.name || byName.id) : null;
}

const SUPPLIERS_FOLDER_ID = "YOUR_SUPPLIERS_FOLDER_ID";

const FOLDER_MIME = "application/vnd.google-apps.folder";
const escQ = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
async function findFolder(drive, parentId, name) {
  const want = fold(name);
  if (!parentId || !want) return null;
  const { data } = await drive.files.list({
    q: `'${escQ(parentId)}' in parents and mimeType = '${FOLDER_MIME}' and trashed=false`,
    pageSize: 1000, fields: "files(id,name,createdTime)", orderBy: "createdTime", supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  return (data.files || []).filter((f) => fold(f.name) === want).sort((a, b) => String(a.createdTime || "").localeCompare(String(b.createdTime || "")))[0] || null;
}
async function findPath(drive, parentId, path) {
  let at = null, parent = parentId;
  for (const name of path) {
    const f = await findFolder(drive, parent, name);
    if (!f) break;
    at = { id: f.id, depth: (at?.depth || 0) + 1 };
    parent = f.id;
  }
  return at;
}

module.exports = { folderSafeName, vendorFolderClash, fold, SUPPLIERS_FOLDER_ID, findFolder, findPath, FOLDER_MIME };
