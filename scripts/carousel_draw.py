#!/usr/bin/env python3
"""Draws TenPlus carousel slides in the one approved look (project doc claude/carousel-style.md: Version A, "as native as possible").

Called by scripts/carousel-draw.mjs with one JSON spec; not meant to be run by hand.
Pillow + OpenCV + ffmpeg (all already on Dylan's Mac VM; Chrome can't be installed there).

Spec: { "fonts": dir, "yunet": path, "grade": path, "wordmark": path, "out_dir": dir,
        "look": LOOK from src/lib/carouselLook.js,
        "slides": [{ "n", "kind": cover|middle|last, "title", "line", "photo": path|null, "last": ink|photo, "file" }] }
Prints one JSON line per slide: { n, file, notes: [...], warn: [...] }.
"""
import json, os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
import numpy as np

spec = json.load(open(sys.argv[1]))
L = spec["look"]
W, H = L["width"], L["height"]
SAFE = L["safe"]
SQUARE = L["square"]
hexrgb = lambda h: tuple(int(h.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
INK, BONE, ROSE = hexrgb(L["ink"]), hexrgb(L["bone"]), hexrgb(L["rose"])
GRADE = open(spec["grade"]).read().strip() if spec.get("grade") and os.path.exists(spec["grade"]) else None
FONTS = spec["fonts"]

SIZE = {"cover": 112, "title": 86, "line": 54, "last": 90, "number": 150}
LEAD = {"title": 1.12, "line": 1.32}
MAXW = SAFE["x1"] - SAFE["x0"]          # 900

def font(kind, px):
    if kind == "title":
        f = ImageFont.truetype(os.path.join(FONTS, "Fraunces", "Fraunces-Italic-Variable.ttf"), px, layout_engine=ImageFont.Layout.RAQM)
        axes = {"wght": 600, "opsz": min(144, max(9, px * 0.75)), "SOFT": 0, "WONK": 0}
    elif kind == "number":
        path = next((os.path.join(dp, fn) for dp, _, fs in os.walk(os.path.join(FONTS, "JetBrains_Mono")) for fn in fs if fn.endswith(".ttf") and "Italic" not in fn and ("Variable" in fn or "VariableFont" in fn)), None)
        f = ImageFont.truetype(path, px, layout_engine=ImageFont.Layout.RAQM)
        axes = {"wght": 500}
    else:
        f = ImageFont.truetype(os.path.join(FONTS, "Manrope", "Manrope-VariableFont_wght.ttf"), px, layout_engine=ImageFont.Layout.RAQM)
        axes = {"wght": 650}
    try:
        names = [a.get("name", b"").decode() if isinstance(a.get("name"), bytes) else str(a.get("name", "")) for a in f.get_variation_axes()]
        tags = {"Weight": "wght", "Optical size": "opsz", "Optical Size": "opsz", "Softness": "SOFT", "Wonky": "WONK"}
        vals = []
        for a, nm in zip(f.get_variation_axes(), names):
            tag = tags.get(nm, nm)
            vals.append(axes.get(tag, a.get("default", a["minimum"])))
        f.set_variation_by_axes(vals)
    except Exception:
        pass
    return f

def wrap(text, f, maxw):
    words, rows, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if f.getlength(t) <= maxw or not cur: cur = t
        else: rows.append(cur); cur = w
    if cur: rows.append(cur)
    if len(rows) >= 2 and len(rows[-1].split()) == 1 and len(rows[-2].split()) > 2:
        a = rows[-2].split(); rows[-2] = " ".join(a[:-1]); rows[-1] = a[-1] + " " + rows[-1]
    return rows

def block(text, kind, px, maxw=MAXW):
    f = font("title" if kind == "title" else kind, px)
    rows = wrap(text, f, maxw)
    lh = int(px * LEAD.get(kind, 1.2))
    return f, rows, lh, lh * len(rows)

def graded(path):
    """The photo scaled to fill 1080 wide (or 1440 tall), uncropped, with the grade. The crop is picked later,
    once the faces are known (natural crop: centred, unless her face needs the headroom the photo has)."""
    img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    s = max(W / img.width, H / img.height)
    img = img.resize((max(W, round(img.width * s)), max(H, round(img.height * s))), Image.LANCZOS)
    if GRADE:
        with tempfile.TemporaryDirectory() as d:
            a, b = os.path.join(d, "a.png"), os.path.join(d, "b.png")
            img.save(a)
            r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", a, "-vf", GRADE, b])
            if r.returncode == 0 and os.path.exists(b):
                img = Image.blend(img, Image.open(b).convert("RGB"), L.get("grade", 0.5))
    return img

def crop_for(img, need_top):
    """Centre crop, slid up (toward the photo's own top) when that keeps the face below `need_top`."""
    x = (img.width - W) // 2
    y = (img.height - H) // 2
    fs = faces(img)
    if fs and img.height > H:
        band = face_band(fs)
        if band[1] - y < need_top:
            y = max(0, min(y, band[1] - need_top))
    return img.crop((x, y, x + W, y + H)), y != (img.height - H) // 2

_det = None
def faces(img):
    global _det
    try:
        import cv2
    except Exception:
        return None
    if not spec.get("yunet") or not os.path.exists(spec["yunet"]): return None
    arr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
    if _det is None: _det = cv2.FaceDetectorYN.create(spec["yunet"], "", (W, H), 0.80, 0.3, 5000)
    _det.setInputSize((arr.shape[1], arr.shape[0]))
    _, f = _det.detect(arr)
    out = []
    if f is not None:
        for r in f:
            x, y, w, h = (int(v) for v in r[:4])
            if h >= 70: out.append((x, y, w, h))
    return out

def face_band(fs, pad=40, hair=0.45):
    if not fs: return None
    return (min(x for x, y, w, h in fs) - pad, min(y - int(h * hair) for x, y, w, h in fs) - pad,
            max(x + w for x, y, w, h in fs) + pad, max(y + h for x, y, w, h in fs) + pad)

def lum(rgb):
    c = np.asarray(rgb, dtype=np.float64) / 255.0
    c = np.where(c <= 0.03928, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]
L_BONE, L_INK = float(lum(BONE)), float(lum(INK))

def fade_for(img, y0, y1):
    """Strength (0..0.85) of the Ink fade behind type in rows y0..y1: none when the photo is already
    dark and calm there (a soft shadow on the type does it), else the least that gives Bone a 4.5:1
    contrast against the brightest tenth of that band (busy photos need a little more)."""
    band = np.asarray(img.crop((SAFE["x0"], max(0, y0), SAFE["x1"], min(H, y1))))
    if band.size == 0: return 0.0
    l = lum(band).ravel()
    bright = float(np.percentile(l, 90))
    calm = float(np.std(l)) < 0.08
    if (L_BONE + 0.05) / (bright + 0.05) >= 4.5 and calm: return 0.0
    for a in np.arange(0.2, 0.93, 0.05):
        if (L_BONE + 0.05) / (bright * (1 - a) + L_INK * a + 0.05) >= 4.5: return round(float(a), 2)
    return 0.92

def ink_fade(img, edge, reach, strength):
    """Full-width Ink fade from the top or bottom edge (never a box), easing out over `reach` px."""
    if strength <= 0: return img
    g = np.zeros((H, 1), dtype=np.float64)
    ys = np.arange(H, dtype=np.float64)
    t = np.clip((ys if edge == "top" else (H - 1 - ys)) / max(1, reach), 0, 1)
    g[:, 0] = strength * (1 - t) ** 1.6
    a = Image.fromarray(np.repeat((g * 255).astype(np.uint8), W, axis=1), "L")
    return Image.composite(Image.new("RGB", (W, H), INK), img, a)

def draw_rows(img, f, rows, lh, top, shadow=True):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i, r in enumerate(rows):
        w = f.getlength(r)
        d.text(((W - w) / 2, top + i * lh), r, font=f, fill=BONE + (255,))
    if shadow:
        sa = layer.getchannel("A").filter(ImageFilter.GaussianBlur(8)).point(lambda v: int(v * 0.8))
        sh = Image.new("RGBA", (W, H), INK + (255,)); sh.putalpha(sa)
        sh = sh.transform((W, H), Image.AFFINE, (1, 0, 0, 0, 1, -3))
        img = Image.alpha_composite(img.convert("RGBA"), sh)
    return Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")

def rule(img, cy):
    d = ImageDraw.Draw(img)
    rw, rh = L["rule"]["w"], L["rule"]["h"]
    d.rectangle(((W - rw) // 2, cy, (W + rw) // 2 - 1, cy + rh - 1), fill=ROSE)
    return img

def wordmark(img, bottom=1300, width=150):
    p = spec.get("wordmark")
    if not p or not os.path.exists(p): return img
    m = Image.open(p).convert("RGBA")
    m = m.resize((width, round(m.height * width / m.width)), Image.LANCZOS)
    img = img.convert("RGBA"); img.alpha_composite(m, ((W - width) // 2, bottom - m.height))
    return img.convert("RGB")

def is_number(s): return bool(s) and all(ch.isdigit() or ch in "$,.%¢+" for ch in s.replace(" ", "")) and any(ch.isdigit() for ch in s)

def draw(s):
    notes, warn = [], []
    kind = s["kind"]
    on_photo = bool(s.get("photo")) and not (kind == "last" and s.get("last") != "photo")
    title_kind = "number" if kind == "middle" and not s.get("photo") and is_number(s["title"]) else "title"
    px = SIZE["number"] if title_kind == "number" else SIZE["cover"] if kind == "cover" else SIZE["last"] if kind == "last" else SIZE["title"]
    tf, trows, tlh, th = block(s["title"], title_kind, px)
    lf, lrows, llh, lhh = block(s["line"], "line", SIZE["line"]) if s.get("line") else (None, [], 0, 0)
    top = SQUARE["y0"] if kind == "cover" else SAFE["y0"] + 20
    rule_gap = 34 if kind in ("cover", "last") else 0
    title_bottom = top + th + (rule_gap + L["rule"]["h"] if rule_gap else 0)
    line_top = SAFE["y1"] - lhh
    if lrows and kind in ("cover", "middle"):
        line_top = title_bottom + (30 if rule_gap else 26)
        title_bottom = line_top + lhh
    if kind == "last" and on_photo:
        line_top = SAFE["y1"]  # no supporting line; the wordmark sits at the bottom

    if not on_photo:
        img = Image.new("RGB", (W, H), INK)
        if kind == "last":
            top = int(H * 0.40) - th // 2
            img = draw_rows(img, tf, trows, tlh, top, shadow=False)
            img = rule(img, top + th + rule_gap)
            img = wordmark(img)
            notes.append("Plain Ink last slide")
        else:
            top = (H - th - (lhh + 40 if lrows else 0)) // 2
            img = draw_rows(img, tf, trows, tlh, top, shadow=False)
            if lrows: img = draw_rows(img, lf, lrows, llh, top + th + 40, shadow=False)
            notes.append("Plain slide (no photo)")
        return img, notes, warn

    img, slid = crop_for(graded(s["photo"]), title_bottom + 24)
    if slid: notes.append("Cropped from higher up the photo so the title clears her face")
    fs = faces(img)
    if fs is None: warn.append("Face check didn't run (no face finder here)")
    band = face_band(fs or [])
    moved_by = 0
    if kind == "cover" and not fs: warn.append("No face found on the cover photo")
    if band and band[1] < title_bottom + 24:
        shift = title_bottom + 24 - band[1]
        if shift > H * 0.42:
            warn.append("Her face is too high for the title, even moving the photo down. Pick another photo.")
        else:
            back = img.filter(ImageFilter.GaussianBlur(28))
            moved = back.copy(); moved.paste(img.crop((0, 0, W, H - shift)), (0, shift))
            ramp = np.clip((np.arange(H) - shift) / 40.0, 0, 1)[:, None]
            mask = Image.fromarray(np.repeat((ramp * 255).astype(np.uint8), W, axis=1), "L")
            img = Image.composite(moved, back, mask)
            moved_by = shift
            band = (band[0], band[1] + shift, band[2], band[3] + shift)
            notes.append(f"Photo moved down {shift}px so the title clears her face")
    if band and lrows and line_top > H * 0.6 and band[3] > line_top - 16:
        warn.append("The supporting line touches her face. Shorten it or pick another photo.")

    a = fade_for(img, top, title_bottom)
    if moved_by: a = max(a, 0.55)      # the blurred band and its seam sit under the fade (as on reels)
    img = ink_fade(img, "top", max(title_bottom + 200, moved_by + 180), a) if a else img
    notes.append(f"Top fade {int(a * 100)}%" if a else "No top fade: photo is calm there (shadow only)")
    bottom_need = (lrows and line_top > H * 0.6) or kind == "last"
    if bottom_need:
        b0 = line_top if lrows else 1180
        b = fade_for(img, b0, SAFE["y1"]) if lrows else max(0.35, fade_for(img, 1180, 1320))
        img = ink_fade(img, "bottom", H - b0 + 160, b) if b else img
        notes.append(f"Bottom fade {int(b * 100)}%" if b else "No bottom fade: photo is calm there (shadow only)")

    img = draw_rows(img, tf, trows, tlh, top)
    if kind in ("cover", "last"): img = rule(img, top + th + rule_gap)
    if lrows: img = draw_rows(img, lf, lrows, llh, line_top)
    if kind == "last": img = wordmark(img)
    return img, notes, warn

out = []
for s in spec["slides"]:
    img, notes, warn = draw(s)
    path = os.path.join(spec["out_dir"], s["file"])
    img.save(path)
    out.append({"n": s["n"], "file": path, "notes": notes, "warn": warn})
    print(json.dumps(out[-1]), flush=True)

if spec.get("sheet") and out:
    tw, thh, gap = 390, 520, 16
    cols = min(4, len(out)); rowsn = (len(out) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw + (cols + 1) * gap, rowsn * thh + (rowsn + 1) * gap), (238, 234, 228))
    for i, o in enumerate(out):
        im = Image.open(o["file"]).resize((tw, thh), Image.LANCZOS)
        sheet.paste(im, (gap + (i % cols) * (tw + gap), gap + (i // cols) * (thh + gap)))
    sheet.save(os.path.join(spec["out_dir"], spec["sheet"]))
