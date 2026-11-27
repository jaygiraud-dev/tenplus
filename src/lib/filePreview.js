
import Papa from "papaparse";

export { PREVIEW_MAX_BYTES } from "./mailFiles.js";

const EXT = {
  pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image", bmp: "image",
  txt: "text", log: "text", md: "text", json: "text", xml: "text", ics: "text", eml: "text",
  csv: "csv", tsv: "csv",
  xlsx: "sheet", xlsm: "sheet",
};

const extOf = (name) => (String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";

export function previewKind(filename, mime = "") {
  const byExt = EXT[extOf(filename)];
  if (byExt) return byExt;
  const m = String(mime).toLowerCase();
  if (m === "application/pdf") return "pdf";
  if (m.startsWith("image/")) return "image";
  if (m === "text/csv" || m === "text/tab-separated-values") return "csv";
  if (m.startsWith("text/")) return "text";
  if (m.includes("spreadsheetml.sheet")) return "sheet";
  return null;
}

export function previewMime(kind, mime = "", filename = "") {
  if (kind === "pdf") return "application/pdf";
  if (kind === "image") return extOf(filename) === "svg" ? "image/svg+xml" : String(mime).startsWith("image/") ? mime : `image/${extOf(filename) === "jpg" ? "jpeg" : extOf(filename) || "png"}`;
  return "text/plain";
}

export const b64ToBytes = (b64) => {
  const bin = atob(String(b64 || "").replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export const bytesToText = (bytes) => new TextDecoder("utf-8").decode(bytes);

export function parseCsv(text, filename = "") {
  const r = Papa.parse(String(text || ""), { delimiter: extOf(filename) === "tsv" ? "\t" : "", skipEmptyLines: "greedy" });
  return r.data.map((row) => row.map((v) => String(v ?? "")));
}

const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

export function unzip(bytes) {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Not a zip file");
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (u32(bytes, p) !== 0x02014b50) throw new Error("Damaged zip directory");
    const method = u16(bytes, p + 10), size = u32(bytes, p + 20);
    const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
    const local = u32(bytes, p + 42);
    const name = bytesToText(bytes.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    const data = bytes.subarray(start, start + size);
    files[name] = () => (method === 0 ? Promise.resolve(data) : method === 8 ? inflate(data) : Promise.reject(new Error(`Zip method ${method} isn't supported`)));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

async function inflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const XML_ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unxml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : XML_ENT[e] ?? all);
const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
const texts = (xml) => [...String(xml).matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join("");

export const colIndex = (ref) => [...String(ref).replace(/\d+$/, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export function sheetRows(xml, shared = []) {
  const rows = [];
  for (const rm of String(xml).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(rm[1], "r")) || rows.length + 1;
    const cells = [];
    for (const cm of String(rm[2] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = cm[1], inner = cm[2] || "";
      const ref = attr(at, "r");
      const i = ref ? colIndex(ref) : cells.length;
      const t = attr(at, "t");
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      cells[i] = t === "s" ? shared[Number(v)] ?? "" : t === "inlineStr" ? texts(inner) : t === "b" ? (v === "1" ? "TRUE" : "FALSE") : v != null ? unxml(v) : "";
    }
    rows[r - 1] = Array.from(cells, (c) => c ?? "");
  }
  return Array.from(rows, (row) => row || []);
}

export async function readXlsx(bytes) {
  const zip = unzip(bytes);
  const read = async (path) => (zip[path] ? bytesToText(await zip[path]()) : "");
  const [book, rels, sst] = await Promise.all([read("xl/workbook.xml"), read("xl/_rels/workbook.xml.rels"), read("xl/sharedStrings.xml")]);
  if (!book) throw new Error("Not an Excel workbook");
  const shared = [...sst.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const target = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) target[attr(m[0], "Id")] = attr(m[0], "Target");
  const sheets = [...book.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: unxml(attr(m[0], "name") || "Sheet"), rid: attr(m[0], "r:id") }));
  return Promise.all(sheets.map(async (s) => {
    const t = String(target[s.rid] || "").replace(/^\/?xl\//, "").replace(/^\//, "");
    return { name: s.name, rows: sheetRows(await read(`xl/${t}`), shared) };
  }));
}
