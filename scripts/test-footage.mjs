import assert from "node:assert/strict";
import { folderIdFrom, orientationOf, driveClipRow, newClips, tagPatch, librarySummary, searchClips, sortClips, isTagged, takenNamesOf, nasClipRow, nasPathPatch, attachDrive, nasTagInput } from "../src/lib/footage.js";

assert.equal(folderIdFrom("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing"), "1AbCdEfGhIjKlMnOp");
assert.equal(folderIdFrom("https://drive.google.com/drive/u/1/folders/1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp");
assert.equal(folderIdFrom("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp");
assert.equal(folderIdFrom("1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp");
assert.equal(folderIdFrom("B-roll"), null);
assert.equal(folderIdFrom(""), null);

assert.equal(orientationOf(1080, 1920), "vertical");
assert.equal(orientationOf(1920, 1080), "horizontal");
assert.equal(orientationOf(1080, 1080), "square");
assert.equal(orientationOf(null, 1080), null);

const file = { id: "f1", name: "IMG_8001.MOV", mimeType: "video/quicktime", createdTime: "2026-11-18T20:00:00Z", size: "123456", webViewLink: "https://drive.google.com/file/d/f1/view", videoMediaMetadata: { width: 1080, height: 1920, durationMillis: "12470" } };
const row = driveClipRow(file, { id: "sub1", name: "Day 5 reel" }, "TenPlus B-roll");
assert.equal(row.clip_id, "drive-f1");
assert.equal(row.path, "TenPlus B-roll/Day 5 reel/IMG_8001.MOV");
assert.equal(row.duration_s, 12.47);
assert.equal(row.orientation, "vertical");
assert.equal(row.source, "drive");
assert.equal(row.tags, null);
assert.equal(row.detail.review, "untagged");
assert.equal(row.detail.drive.id, "f1");
assert.equal(row.detail.drive.folder, "Day 5 reel");
assert.equal(driveClipRow(file, { id: "root", name: "TenPlus B-roll" }, "TenPlus B-roll").path, "TenPlus B-roll/IMG_8001.MOV");

const listed = [
  { file, folder: { id: "root", name: "TenPlus B-roll" } },
  { file, folder: { id: "root", name: "TenPlus B-roll" } },
  { file: { id: "f2", name: "notes.pdf", mimeType: "application/pdf" }, folder: {} },
  { file: { id: "f3", name: "b.mp4", mimeType: "video/mp4" }, folder: {} },
  { file: { id: "f4", name: "c.mp4", mimeType: "video/mp4" }, folder: {} },
];
assert.deepEqual(newClips(listed, ["drive-f3"]).map((x) => x.file.id), ["f1", "f4"]);

const cur = { clip_id: "drive-f1", usable: null, duration_s: 12.47, orientation: "vertical", detail: { title: "IMG_8001", review: "untagged", drive: { id: "f1" } } };
const good = tagPatch({ tags: ["Dylan", "kitchen", "can", "dylan"], description: "Dylan opens a can of Pear HYDRATION at the counter.", people: ["Dylan"], is_self: true, shot_type: "medium",
  moments: [{ start: 0, end: 3.2, note: "Can opens" }, { start: 5, end: 4, note: "bad span" }, { start: 6, end: 8 }], best_start: 0.4, tagged_by: "mac-tagger" }, cur);
assert.ok(good.patch);
assert.deepEqual(good.patch.tags, ["dylan", "kitchen", "can"]);
assert.equal(good.patch.usable, true);
assert.equal(good.patch.detail.review, "tagged");
assert.equal(good.patch.detail.drive.id, "f1");
assert.equal(good.patch.detail.moments.length, 1);
assert.equal(good.patch.detail.is_self, true);
assert.equal(good.patch.detail.tagged_by, "mac-tagger");
assert.equal(good.patch.duration_s, undefined);
assert.equal(tagPatch({ tags: [], description: "x" }, cur).error, "No tags");
assert.equal(tagPatch({ tags: ["a"] }, cur).error, "No description");
assert.equal(tagPatch(null, cur).error, "Tags must be a JSON object");
assert.equal(tagPatch({ tags: ["a"], description: "d", usable: false }, cur).patch.usable, false);

const now = new Date("2026-11-18T22:00:00Z");
const clips = [
  { clip_id: "a", source: "studio", tags: ["x"], created_at: "2026-11-06T00:00:00Z", detail: {} },
  { clip_id: "b", source: "drive", tags: null, detail: { drive: { added: "2026-11-16T00:00:00Z" } } },
  { clip_id: "c", source: "drive", tags: ["kitchen"], detail: { description: "Pear can on the counter", drive: { added: "2026-11-18T10:00:00Z" } } },
  { clip_id: "d", source: "drive", tags: null, detail: { status: "removed", drive: { added: "2026-11-18T10:00:00Z" } } },
];
const s = librarySummary(clips, now);
assert.equal(s.total, 3);
assert.equal(s.untagged, 1);
assert.equal(s.fromDrive, 2);
assert.equal(s.thisWeek, 2);
assert.equal(s.lastAdded, "2026-11-18T10:00:00.000Z");
assert.equal(s.daysSinceLast, 0);
assert.equal(s.waitingDays, 2);
assert.equal(librarySummary([], now).lastAdded, null);

assert.deepEqual(searchClips(clips, "pear COUNTER").map((c) => c.clip_id), ["c"]);
assert.deepEqual(searchClips(clips, "").length, 4);
assert.deepEqual(sortClips(clips.slice(0, 3)).map((c) => c.clip_id), ["b", "c", "a"]);
assert.ok(!isTagged(clips[1]) && isTagged(clips[2]));

const { isDriveSession, chunksOf, isUploadable, CHUNK } = await import("../src/lib/footage.js");
assert.equal(isDriveSession("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=ABC123"), true);
assert.equal(isDriveSession("https://evil.example/upload/drive/v3/files?upload_id=ABC"), false);
assert.equal(isDriveSession("http://www.googleapis.com/upload/drive/v3/files?upload_id=ABC"), false);
assert.equal(isDriveSession("https://www.googleapis.com/drive/v3/files?upload_id=ABC"), false);
assert.equal(isDriveSession("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable"), false);
assert.equal(isDriveSession("not a url"), false);
assert.equal(CHUNK % (256 * 1024), 0);
assert.deepEqual(chunksOf(10, 4), [{ start: 0, end: 4 }, { start: 4, end: 8 }, { start: 8, end: 10 }]);
assert.deepEqual(chunksOf(0, 4), []);
assert.ok(isUploadable({ type: "video/quicktime", name: "IMG_1.MOV" }) && isUploadable({ type: "", name: "IMG_2.mov" }) && isUploadable({ type: "image/heic", name: "a.heic" }));
assert.ok(!isUploadable({ type: "application/pdf", name: "x.pdf" }));

const libRows = [
  { clip_id: "img-1-a", file: "IMG_1_A.MOV", source: "studio" },
  { clip_id: "img-2-b", file: "IMG_2_B.MOV", source: "nas" },
  { clip_id: "drive-x", file: "IMG_0833.MOV", source: "drive" },
];
const taken = takenNamesOf(libRows);
assert.deepEqual(taken, ["IMG_1_A.MOV", "IMG_2_B.MOV"]);
const drop = [
  { file: { id: "w1", name: "IMG_1_A.MOV", mimeType: "video/quicktime" }, folder: { id: "r", name: "B-Roll" } },
  { file: { id: "w2", name: "IMG_9_NEW.MOV", mimeType: "video/quicktime" }, folder: { id: "r", name: "B-Roll" } },
];
assert.deepEqual(newClips(drop, ["drive-x"], taken).map((x) => x.file.id), ["w2"]);
assert.deepEqual(newClips(drop, []).map((x) => x.file.id), ["w1", "w2"]);

const nas = nasClipRow({ clip_id: "img-3-c", file: "IMG_3_C.MOV", type: "video", duration_s: 7.6, orientation: "vertical", shot_at: "2026-10-28T15:18:47-0700" });
assert.equal(nas.source, "nas");
assert.equal(nas.path, "Inbox/TenPlus/IMG_3_C.MOV");
assert.equal(nas.detail.nas_path, "Inbox/TenPlus/IMG_3_C.MOV");
assert.equal(nas.shot_day, "2026-10-28");
assert.equal(nas.detail.review, "untagged");
const ph = nasClipRow({ clip_id: "img-9-p", file: "IMG_9_P.HEIC", type: "photo", duration_s: 3, shot_at: "2026-11-02T10:00:00-0700" });
assert.equal(ph.detail.kind, "photo");
assert.equal(ph.duration_s, null);
assert.equal(ph.detail.nas_path, "Inbox/TenPlus/IMG_9_P.HEIC");
assert.equal(ph.source, "nas");
assert.equal(nasClipRow({ clip_id: "p2", file: "b.jpg" }).detail.kind, "photo");
assert.equal(nasClipRow({ clip_id: "v2", file: "c.mov" }).detail.kind, undefined);
assert.equal(nasClipRow({ clip_id: "a", file: "notes.txt", type: "doc" }), null);
{
  const { ATTACH_EXT, isImageName, isPhotoRow, stemOf: st } = await import("../src/lib/footage.js");
  assert.deepEqual(["a.MOV", "b.jpg", "c.JPEG", "d.png", "e.heic", "f.webp", "g.pdf"].map((n) => ATTACH_EXT.test(n)), [true, true, true, true, true, true, false]);
  assert.equal(isImageName("IMG_9_P.jpg"), true); assert.equal(isImageName("x.mov"), false);
  assert.equal(isPhotoRow(ph), true);
  assert.equal(st("IMG_9_P.jpg"), st(ph.file));
}

assert.equal(nasPathPatch({ file: "IMG_1_A.MOV", path: "Inbox/TenPlus/IMG_1_A.MOV", detail: { title: "x" } }).nas_path, "Inbox/TenPlus/IMG_1_A.MOV");
assert.equal(nasPathPatch({ file: "IMG_1_A.MOV", detail: { nas_path: "Inbox/TenPlus/IMG_1_A.MOV" } }), null);

const att = attachDrive({ detail: { title: "x", description: "kept" } }, { id: "w1", link: "L" });
assert.equal(att.drive.id, "w1");
assert.equal(att.drive.working_copy, true);
assert.equal(att.description, "kept");
assert.equal(attachDrive({ detail: { drive: { id: "w0" } } }, { id: "w1" }), null);

const nt = nasTagInput({ tags: ["suitcase"], description: "A suitcase.", moments: [{ start_s: 0, end_s: 7.6, what: "opens it" }], best_moment: { id: "m01", start_s: 0, end_s: 7.6, why: "clear" } });
const ntp = tagPatch(nt, nas).patch;
assert.deepEqual(ntp.detail.moments, [{ start: 0, end: 7.6, note: "opens it" }]);
assert.equal(ntp.detail.nas_path, "Inbox/TenPlus/IMG_3_C.MOV");
assert.equal(ntp.detail.tagged_by, "nas-tagger");
const F2 = await import("../src/lib/footage.js");
assert.equal(F2.stemOf("IMG_7435_QWVqdTB.MOV"), "img_7435_qwvqdtb");
assert.equal(F2.stemOf("IMG_7435_QWVqdTB__wc.mp4"), "img_7435_qwvqdtb");
assert.equal(F2.stemOf("Inbox/TenPlus/IMG_7435_QWVqdTB.MOV"), "img_7435_qwvqdtb");
assert.ok(F2.isWorkingCopy("A__wc.mp4") && !F2.isWorkingCopy("A.mp4"));
assert.ok(F2.isTagsFile({ name: "tags.json", mimeType: "application/json" }) && F2.isTagsFile({ name: "tags-2026-11-19.json" }) && !F2.isTagsFile({ name: "notes.json" }));
const studio = { clip_id: "img-7435-studio", source: "studio", file: "IMG_7435_QWVqdTB.MOV", path: "Inbox/TenPlus/IMG_7435_QWVqdTB.MOV", tags: ["dylan"], detail: { title: "Dylan vlog" } };
const vid = (id, name) => ({ file: { id, name, mimeType: "video/mp4", createdTime: "2026-11-19T10:00:00Z", thumbnailLink: `https://t/${id}` }, folder: { id: "F", name: "B-Roll" } });
const sp = F2.syncPlan([vid("w1", "IMG_7435_QWVqdTB__wc.mp4"), vid("w2", "IMG_9001__wc.mp4"), vid("o2", "IMG_9001.MOV"), vid("o3", "IMG_9002.MOV")], [studio], "B-Roll");
assert.deepEqual(sp.updates.map((u) => [u.clip_id, u.detail.drive?.id, u.detail.drive?.working_copy]), [["img-7435-studio", "w1", true]]);
assert.equal(F2.whereText({ detail: sp.updates[0].detail }), "Working copy in Drive");
assert.equal(sp.updates[0].detail.title, "Dylan vlog");
assert.deepEqual(sp.inserts.map((r) => [r.clip_id, r.file, !!r.detail.working, !!r.detail.drive]), [["drive-w2", "IMG_9001.mp4", true, true], ["drive-o3", "IMG_9002.MOV", false, true]]);
assert.equal(sp.inserts.length, 2);
assert.equal(sp.thumbs["img-7435-studio"], "https://t/w1");
const after = [{ ...studio, detail: sp.updates[0].detail }, ...sp.inserts.map((r) => (r.clip_id === "drive-w2" ? { ...r, detail: { ...r.detail, drive: { id: "o2" } } } : r))];
const again = F2.syncPlan([vid("w1", "IMG_7435_QWVqdTB__wc.mp4"), vid("w2", "IMG_9001__wc.mp4"), vid("o2", "IMG_9001.MOV"), vid("o3", "IMG_9002.MOV")], after, "B-Roll");
assert.deepEqual([again.inserts.length, again.updates.length], [0, 0]);

const rowsForTags = [
  { clip_id: "drive-w2", file: "IMG_9001.mp4", tags: null, detail: { working: { id: "w2" } } },
  { clip_id: "img-7435-studio", file: "IMG_7435_QWVqdTB.MOV", tags: ["dylan"], detail: { title: "Dylan vlog" } },
];
const tj = [
  { file: "IMG_9001.MOV", path: "TenPlus-Footage/Inbox/TenPlus/IMG_9001.MOV", tags: ["Kitchen", "can"], description: "A can on the counter", usable: true },
  { file: "IMG_7435_QWVqdTB.MOV", path: "TenPlus-Footage/Inbox/TenPlus/IMG_7435_QWVqdTB.MOV", tags: ["other"], description: "x" },
  { file: "IMG_5555.MOV", path: "TenPlus-Footage/Inbox/TenPlus/IMG_5555.MOV", tags: ["a"], description: "y" },
  { path: "", tags: ["a"] },
];
const ip = F2.tagsImportPlan(tj, rowsForTags);
assert.deepEqual(ip.writes.map((w) => [w.clip_id, w.tags, w.detail.nas_path]), [
  ["drive-w2", ["kitchen", "can"], "TenPlus-Footage/Inbox/TenPlus/IMG_9001.MOV"],
  ["img-7435-studio", undefined, "TenPlus-Footage/Inbox/TenPlus/IMG_7435_QWVqdTB.MOV"],
]);
assert.equal(ip.writes[0].detail.working.id, "w2");
assert.equal(ip.writes[0].detail.tagged_by, "nas tags.json");
assert.deepEqual(ip.waiting, ["IMG_5555.MOV"]);
assert.equal(ip.skipped.length, 1);
assert.equal(F2.tagsImportPlan({ "img-9001": { file: "IMG_9001.MOV", tags: ["x"], description: "d" } }, rowsForTags).writes.length, 1);

const both = { clip_id: "c1", created_at: "2026-10-01T00:00:00Z", detail: { title: "c1", drive: { id: "o1", added: "2026-10-01T00:00:00Z", size: 400e6 }, working: { id: "w1" }, nas_path: "TenPlus-Footage/x.MOV" } };
assert.equal(F2.whereText(both), "Working copy in Drive · Original in Drive and on the NAS");
assert.equal(F2.whereText({ detail: { working: { id: "w" }, nas_path: "n" } }), "Working copy in Drive · Original on the NAS");
assert.deepEqual(F2.originalOf({ detail: { drive: { id: "o", link: "L" }, working: { id: "w", link: "WL" } } }), { where: "drive", link: "L", id: "o" });
assert.deepEqual(F2.originalOf({ detail: { drive: { id: "w", link: "WL", working_copy: true }, nas_path: "n" } }), { where: "nas", nas_path: "n" });
assert.equal(F2.originalOf({ detail: { working: { id: "w", link: "WL" } } }), null);
assert.equal(F2.whereText({ detail: {} }), "Not stored here");
const lp = F2.leaveDrivePlan([
  both,
  { ...both, clip_id: "young", detail: { ...both.detail, drive: { ...both.detail.drive, added: "2026-11-10T00:00:00Z" } } },
  { ...both, clip_id: "no-wc", detail: { ...both.detail, working: null } },
  { ...both, clip_id: "no-nas", detail: { ...both.detail, nas_path: null } },
  { ...both, clip_id: "gone", detail: { ...both.detail, drive: { ...both.detail.drive, trashed_at: "2026-11-01" } } },
], { now: new Date("2026-11-19T00:00:00Z") });
assert.deepEqual(lp.items.map((x) => x.clip_id), ["c1"]);
assert.equal(F2.gb(lp.bytes), "400 MB");
assert.equal(F2.whereText({ detail: { ...both.detail, drive: { ...both.detail.drive, trashed_at: "x" } } }), "Working copy in Drive · Original on the NAS");

const nasRow = { clip_id: "img-6001-nas", source: "nas", file: "IMG_6001.MOV", detail: { nas_path: "Inbox/TenPlus/IMG_6001.MOV", drive: { id: "d6001", working_copy: true, added: "2026-09-01T00:00:00Z", size: 9e7 } } };
assert.equal(F2.whereText(nasRow), "Working copy in Drive · Original on the NAS");
assert.deepEqual(F2.leaveDrivePlan([nasRow], { now: new Date("2026-11-19T00:00:00Z") }).items, []);
const sameName = F2.syncPlan([vid("d6001", "IMG_6001.MOV"), vid("d6002", "IMG_6002.MOV")], [nasRow, { clip_id: "img-6002-nas", source: "nas", file: "IMG_6002.MOV", detail: { nas_path: "Inbox/TenPlus/IMG_6002.MOV" } }], "B-Roll");
assert.deepEqual([sameName.inserts.length, sameName.updates.map((u) => [u.clip_id, u.detail.drive.id, u.detail.drive.working_copy])], [0, [["img-6002-nas", "d6002", true]]]);
assert.equal(sameName.thumbs["img-6001-nas"], "https://t/d6001");
const ntw = F2.tagsImportPlan([{ clip_id: "img-6002-nas", file: "IMG_6002.MOV", tags: ["pour"], description: "Pouring a can", moments: [{ start_s: 0, end_s: 2, what: "the pour" }] }], [{ clip_id: "img-6002-nas", source: "nas", file: "IMG_6002.MOV", tags: null, detail: { nas_path: "Inbox/TenPlus/IMG_6002.MOV" } }]);
assert.deepEqual([ntw.writes[0].tags, ntw.writes[0].detail.moments[0].note, ntw.writes[0].detail.nas_path], [["pour"], "the pour", "Inbox/TenPlus/IMG_6002.MOV"]);

console.log("footage: all good");

{
  const { isPhoto, isMedia, isPhotoRow, syncPlan: sp, driveClipRow: dcr } = await import("../src/lib/footage.js");
  assert.ok(isPhoto({ mimeType: "image/jpeg" }) && isPhoto({ mimeType: "image/heic" }) && !isPhoto({ mimeType: "image/gif" }) && !isPhoto({ mimeType: "video/mp4" }));
  assert.ok(isMedia({ mimeType: "video/quicktime" }) && isMedia({ mimeType: "image/png" }) && !isMedia({ mimeType: "application/json" }));
  assert.ok(!isMedia({ name: "._IMG_0659.MOV", mimeType: "video/quicktime" }) && !isMedia({ name: "._IMG_7376.jpeg", mimeType: "image/jpeg" }) && isMedia({ name: "IMG_0659.MOV", mimeType: "video/quicktime" }), "a macOS ._ sidecar is never footage");
  const photo = { id: "P1", name: "IMG_9001.HEIC", mimeType: "image/heic", createdTime: "2026-11-23T20:00:00Z", imageMediaMetadata: { width: 3024, height: 4032 } };
  const row = dcr(photo, { id: "root", name: "B-Roll" }, "B-Roll");
  assert.equal(row.detail.kind, "photo"); assert.equal(row.duration_s, null); assert.equal(row.orientation, "vertical"); assert.ok(isPhotoRow(row));
  assert.equal(dcr({ id: "V1", name: "a.mov", mimeType: "video/quicktime" }, null, "B-Roll").detail.kind, undefined);
  const plan = sp([{ file: photo, folder: { id: "root", name: "B-Roll" } }], [], "B-Roll");
  assert.equal(plan.inserts.length, 1); assert.equal(plan.inserts[0].clip_id, "drive-P1");
  console.log("photos: ok");
}

{
  const { usePatch, usesOf, recentCards, recencyRank, byUse, clipByName } = await import("../src/lib/footage.js");
  const fresh = { clip_id: "x", used: false, detail: { title: "x", used: [] } };
  const p1 = usePatch(fresh, { card: "c1", at: "2026-11-20T10:00:00Z", label: "v1" });
  assert.equal(p1.used, true);
  assert.deepEqual(p1.detail.used, [{ card: "c1", at: "2026-11-20T10:00:00Z", label: "v1" }]);
  assert.equal(p1.detail.title, "x");
  const once = { ...fresh, used: true, detail: p1.detail };
  assert.equal(usePatch(once, { card: "c1", at: "2026-11-21T10:00:00Z", label: "v1" }), null);
  const p2 = usePatch(once, { card: "c1", at: "2026-11-21T10:00:00Z", label: "v2" });
  assert.deepEqual(p2.detail.used, [{ card: "c1", at: "2026-11-21T10:00:00Z", label: "v2" }]);
  assert.equal(usePatch(once, { card: "c2", at: "2026-11-22T10:00:00Z", label: "v1" }).detail.used.length, 2);
  assert.equal(usePatch({ detail: {} }, { card: "c1" }).detail.used.length, 1);
  assert.equal(usePatch(fresh, {}), null);
  assert.deepEqual(usesOf({ detail: { used: ["old", null, { card: "c" }] } }), [{ card: "c" }]);
  const use = (card, day) => ({ card, at: `2026-11-${String(day).padStart(2, "0")}T10:00:00Z` });
  const lib = [
    { clip_id: "never", detail: { used: [] } },
    { clip_id: "old", detail: { used: [use("k0", 1)] } },
    { clip_id: "recentA", detail: { used: [use("k5", 15)] } },
    { clip_id: "recentB", detail: { used: [use("k9", 19)] } },
    ...Array.from({ length: 10 }, (_, i) => ({ clip_id: `f${i}`, detail: { used: [use(`k${i + 1}`, 11 + i)] } })),
  ];
  const recent = recentCards(lib);
  assert.equal(recent.size, 10);
  assert.ok(!recent.has("k0") && recent.has("k10"));
  const rank = recencyRank(lib);
  assert.deepEqual(rank(lib[0]), { tier: 0, last: 0 });
  assert.equal(rank(lib[1]).tier, 1);
  assert.equal(rank(lib[2]).tier, 2);
  const fit = [{ c: lib[3], score: 5 }, { c: lib[2], score: 2 }, { c: lib[1], score: 2 }, { c: lib[0], score: 2 }, { c: { clip_id: "never2", detail: {} }, score: 4 }];
  assert.deepEqual(fit.sort(byUse(rank)).map((x) => x.c.clip_id), ["never2", "never", "old", "recentA", "recentB"]);
  const rows = [{ clip_id: "img-7435", file: "IMG_7435_QWVqdTB.MOV", path: "Inbox/TenPlus/IMG_7435_QWVqdTB.MOV", detail: {} }];
  assert.equal(clipByName(rows, "img-7435").clip_id, "img-7435");
  assert.equal(clipByName(rows, "IMG_7435_QWVqdTB__wc.mp4").clip_id, "img-7435");
  assert.equal(clipByName(rows, "nope.mov"), null);
  console.log("use order + recording: ok");
}

{
  const { ownClipIds, isOwnClip, forCardRow, forCardPatch, isCardId } = await import("../src/lib/footage.js");
  const cid = "11111111-2222-3333-4444-555555555555";
  const card = { id: cid, plan: { build: { takes: [{ clip_id: "a" }, { clip_id: "b" }] } } };
  assert.deepEqual([...ownClipIds(card)], ["a", "b"]);
  assert.equal(isOwnClip({ clip_id: "a", detail: {} }, card), true);
  assert.equal(isOwnClip({ clip_id: "z", detail: { for_card: cid } }, card), true);
  assert.equal(isOwnClip({ clip_id: "z", detail: { for_card: "other" } }, card), false);
  assert.equal(isOwnClip({ clip_id: "z", detail: {} }, { id: cid, plan: {} }), false);
  assert.equal(isCardId(cid), true); assert.equal(isCardId("drop table"), false);
  assert.equal(forCardRow({ clip_id: "n", detail: { review: "untagged" } }, cid).detail.for_card, cid);
  assert.equal(forCardRow({ clip_id: "n", detail: {} }, "nope").detail.for_card, undefined);
  assert.deepEqual(forCardPatch({ detail: { title: "t" } }, cid), { title: "t", for_card: cid });
  assert.equal(forCardPatch({ detail: { for_card: cid } }, cid), null);
  assert.equal(forCardPatch({ detail: {} }, "x"), null);
  console.log("own footage: ok");
}

{
  const { sheetPath, sheetPatch } = await import("../src/lib/footage.js");
  assert.equal(sheetPath("img-7435-qwvqdtb-1a2b3c"), "footage-sheets/img-7435-qwvqdtb-1a2b3c.jpg");
  assert.equal(sheetPath("../x y"), "footage-sheets/..-x-y.jpg");
  assert.deepEqual(sheetPatch({ detail: { title: "t" } }, "footage-sheets/a.jpg", "2026-11-24T10:00:00Z"), { title: "t", sheet: { path: "footage-sheets/a.jpg", at: "2026-11-24T10:00:00Z" } });
  assert.equal(sheetPatch(null, "p"), null);
  console.log("sheets: ok");
}

{
  const { takeGroups } = await import("../src/lib/footage.js");
  const cid = "84b72d82-069b-4f94-9657-7ed6314787b8";
  const now = Date.parse("2026-11-24T20:00:00Z");
  const card = { id: cid, plan: { script: { final_at: "2026-11-24T18:50:00Z" } } };
  const clip = (id, created_at, extra = {}) => ({ clip_id: id, file: id + ".MOV", source: "drive", created_at, detail: {}, ...extra });
  const clips = [
    clip("own", "2026-11-24T18:51:54Z", { detail: { for_card: cid } }),
    clip("after", "2026-11-24T19:00:00Z"),
    clip("old", "2026-11-10T00:00:00Z"),
    clip("photo", "2026-11-24T19:00:00Z", { detail: { kind: "photo" } }),
    clip("gone", "2026-11-24T19:00:00Z", { detail: { status: "removed" } }),
    clip("ancient", "2026-09-01T00:00:00Z"),
  ];
  let g = takeGroups([...clips, clips[0]], card, { now });
  assert.deepEqual(g.own.map((c) => c.clip_id), ["own"]);
  assert.deepEqual(g.picked, ["own"]);
  assert.deepEqual(g.rest.map((c) => c.clip_id), ["after", "old"]);
  g = takeGroups(clips.filter((c) => c.clip_id !== "own"), card, { now });
  assert.deepEqual(g.picked, []);
  assert.deepEqual(takeGroups(clips, { id: cid, plan: { build: { takes: [{ clip_id: "after" }] } } }, { now }).picked.sort(), ["after", "own"]);
  console.log("ok   Approve & build: only this post's own clips ticked, never a guess");
}

{
  const { findExisting, copyStem, uniqueName, linkCardPatch, forCardsOf, isOwnClip } = await import("../src/lib/footage.js");
  const A = "11111111-2222-3333-4444-555555555555", B = "99999999-2222-3333-4444-555555555555";
  const rows = [
    { clip_id: "drive-1", file: "IMG_1234.MOV", detail: { drive: { id: "1", size: 5000 } } },
    { clip_id: "nas-2", file: "IMG_0500.MOV", detail: { nas_path: "x" } },
    { clip_id: "drive-3", file: "Gone.MOV", detail: { status: "removed", drive: { size: 10 } } },
  ];
  assert.equal(findExisting(rows, { name: "IMG_1234.MOV", size: 5000 }).row.clip_id, "drive-1");
  assert.equal(findExisting(rows, { name: "img_1234.mov", size: 5000 }).how, "name");
  assert.equal(findExisting(rows, { name: "IMG_1234 2.MOV", size: 5000 }).how, "copy");
  assert.equal(findExisting(rows, { name: "IMG_1234 (1).MOV", size: 5000 }).row.clip_id, "drive-1");
  assert.equal(findExisting(rows, { name: "IMG_1234 copy.MOV", size: 5000 }).row.clip_id, "drive-1");
  assert.equal(findExisting(rows, { name: "IMG_1234 2.MOV", size: 4999 }), null, "renamed copy, other size: a new clip");
  assert.equal(findExisting(rows, { name: "IMG_0500.MOV", size: 777 }).row.clip_id, "nas-2", "size unknown on record: same name is the clip");
  const clash = findExisting(rows, { name: "IMG_1234.MOV", size: 42 });
  assert.equal(clash.row, null); assert.equal(clash.rename, "IMG_1234_2.MOV", "same name, different file: goes up under a free name");
  assert.equal(findExisting(rows, { name: "Gone.MOV", size: 10 }), null, "a removed clip doesn't count");
  assert.equal(findExisting(rows, { name: "New.MOV", size: 1 }), null);
  assert.equal(copyStem("IMG_1 (3).mov"), "img_1");
  assert.equal(uniqueName("a.mov", [{ file: "a.mov" }, { file: "a_2.mov" }]), "a_3.mov");
  const d1 = linkCardPatch({ detail: { title: "t" } }, A);
  assert.deepEqual(d1, { title: "t", for_card: A });
  const d2 = linkCardPatch({ detail: d1 }, B);
  assert.deepEqual(d2, { title: "t", for_card: A, for_cards: [B] });
  assert.equal(linkCardPatch({ detail: d2 }, B), null);
  assert.equal(linkCardPatch({ detail: d2 }, "x"), null);
  assert.deepEqual(forCardsOf({ detail: d2 }), [A, B]);
  assert.ok(isOwnClip({ clip_id: "c", detail: d2 }, { id: B }) && isOwnClip({ clip_id: "c", detail: d2 }, { id: A }));
  console.log("ok   duplicates on upload: found by name or a renamed copy of the same size, linked to the post");
}

{
  const { pageAll } = await import("../src/lib/footage.js");
  const all = Array.from({ length: 2345 }, (_, i) => ({ clip_id: "c" + i }));
  const calls = [];
  const make = (a, b) => { calls.push([a, b]); return Promise.resolve({ data: all.slice(a, b + 1), error: null }); };
  const r = await pageAll(make);
  assert.equal(r.data.length, 2345);
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999]]);
  assert.equal((await pageAll((a, b) => Promise.resolve({ data: all.slice(0, 1000).slice(a, b + 1), error: null }))).data.length, 1000);
  const bad = await pageAll((a) => Promise.resolve(a ? { data: null, error: { message: "x" } } : { data: all.slice(0, 1000), error: null }));
  assert.equal(bad.error.message, "x"); assert.equal(bad.data.length, 1000);
  console.log("paging: ok");
}
{
  const { nasImportPlan } = await import("../src/lib/footage.js");
  const rows = [
    { clip_id: "drive-a", file: "IMG_0957.mp4", source: "drive", duration_s: 12.4, detail: { drive: { id: "a" } } },
    { clip_id: "drive-b", file: "IMG_7851.MOV", source: "drive", duration_s: 8, detail: {} },
    { clip_id: "img-1-x", file: "IMG_1_X.MOV", source: "nas", detail: { nas_path: "Inbox/TenPlus/IMG_1_X.MOV" } },
    { clip_id: "drive-c1", file: "IMG_0001.MOV", source: "drive", duration_s: 5, detail: {} },
    { clip_id: "drive-c2", file: "IMG_0001.mp4", source: "drive", duration_s: 5.4, detail: {} },
    { clip_id: "drive-p", file: "IMG_2000.jpg", source: "drive", detail: { kind: "photo" } },
    { clip_id: "drive-junk", file: "._IMG_3000.MOV", source: "drive", detail: {} },
  ];
  const entries = [
    { clip_id: "img-0957-n", file: "IMG_0957.MOV", type: "video", duration_s: 12.6 },
    { clip_id: "img-7851-n", file: "IMG_7851.MOV", type: "video" },
    { clip_id: "img-1-x", file: "IMG_1_X.MOV", type: "video" },
    { clip_id: "img-0001-n", file: "IMG_0001.HEVC", type: "video", duration_s: 5.2 },
    { clip_id: "img-2000-v", file: "IMG_2000.MOV", type: "video" },
    { clip_id: "img-3000-n", file: "IMG_3000.MOV", type: "video" },
    { clip_id: "img-4444-n", file: "IMG_4444.MOV", type: "video", duration_s: 30 },
  ];
  const p = nasImportPlan(entries, rows);
  assert.deepEqual(p.paths.map((x) => [x.clip_id, x.patch.detail.nas_path]), [["drive-a", "Inbox/TenPlus/IMG_0957.MOV"], ["drive-b", "Inbox/TenPlus/IMG_7851.MOV"]]);
  assert.equal(p.paths[0].patch.detail.drive.id, "a");
  assert.deepEqual(p.add.map((r) => r.clip_id), ["img-2000-v", "img-3000-n", "img-4444-n"]);
  assert.equal(p.unsure, 1); assert.equal(p.byStem, 1);
  assert.equal(nasImportPlan([{ clip_id: "n", file: "IMG_0957.MOV", type: "video", duration_s: 40 }], rows).add.length, 1);
  const after = [...rows, ...p.add];
  assert.equal(nasImportPlan(entries.filter((e) => e.clip_id !== "img-0001-n"), after.map((r) => (r.clip_id === "drive-a" ? { ...r, detail: { ...r.detail, nas_path: "Inbox/TenPlus/IMG_0957.MOV" } } : r))).add.length, 0);
  console.log("import-nas by stem: ok");
}
{
  const { sidecarRows } = await import("../src/lib/footage.js");
  const rows = [
    { clip_id: "a", file: "._IMG_1.JPG", detail: {} },
    { clip_id: "b", file: "._IMG_2.MOV", tags: ["x"], detail: {} },
    { clip_id: "c", file: "._IMG_3.MOV", detail: { used: [{ card: "k", at: "x" }] } },
    { clip_id: "d", file: "._IMG_4.MOV", detail: { for_cards: ["k"] } },
    { clip_id: "e", file: "._IMG_5.MOV", detail: { sheet: { path: "p" } } },
    { clip_id: "f", file: "IMG_6.MOV", detail: {} },
    { clip_id: "g", file: ".hidden.MOV", detail: {} },
  ];
  assert.deepEqual(sidecarRows(rows).map((r) => r.clip_id), ["a"]);
  console.log("sidecar rows: ok");
}
