"""Generate Planora PWA icons (standard + maskable) with PIL. Deterministic."""
from PIL import Image, ImageDraw
import math, pathlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "web" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

BG_TOP = (12, 26, 42)
BG_BOTTOM = (10, 40, 32)
ACCENT = (154, 241, 213)


def gradient(size):
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        t = y / max(1, size - 1)
        r = int(BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * t)
        g = int(BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * t)
        b = int(BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * t)
        for x in range(size):
            px[x, y] = (r, g, b)
    return img


def draw_mark(img, size, inset):
    """Three ascending arcs = the routine that adapts. Drawn in the accent."""
    d = ImageDraw.Draw(img, "RGBA")
    w = size - inset * 2
    cx = size / 2
    base = inset + w * 0.78
    for i, (radius_f, width_f, alpha) in enumerate([(0.42, 0.052, 235), (0.28, 0.052, 255), (0.15, 0.052, 235)]):
        r = w * radius_f
        box = [cx - r, base - r, cx + r, base + r]
        d.arc(box, start=180, end=360, fill=ACCENT + (alpha,), width=max(3, int(w * width_f)))
    # horizon line
    d.line([(inset + w * 0.12, base), (inset + w * 0.88, base)], fill=ACCENT + (180,), width=max(3, int(w * 0.035)))
    return img


def save(size, name, maskable=False):
    img = gradient(size)
    inset = int(size * (0.26 if maskable else 0.12))
    draw_mark(img, size, inset)
    if not maskable:
        # rounded corners for the standard icon
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(img, (0, 0), mask)
        out.save(OUT / name)
    else:
        img.convert("RGBA").save(OUT / name)
    print("wrote", OUT / name)


save(192, "icon-192.png")
save(512, "icon-512.png")
save(512, "maskable-512.png", maskable=True)
