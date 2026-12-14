#!/usr/bin/env python3
"""Generate a 1200x630 title-card cover (ModelScope requires a cover > 400x220).

usage: make_cover.py <out.png> <title> [category] [site]
"""
import sys
from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
FONTS = [
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
]


def font(size):
    for f in FONTS:
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            continue
    return ImageFont.load_default()


def wrap(draw, text, fnt, width):
    lines, cur = [], ""
    for ch in text:
        if draw.textlength(cur + ch, font=fnt) > width:
            lines.append(cur)
            cur = ch.lstrip()
        else:
            cur += ch
    if cur:
        lines.append(cur)
    return lines


def main():
    out, title = sys.argv[1], sys.argv[2]
    category = sys.argv[3] if len(sys.argv) > 3 else ""
    site = sys.argv[4] if len(sys.argv) > 4 else ""

    img = Image.new("RGB", (W, H))
    px = img.load()
    a, b = (17, 24, 39), (49, 46, 129)  # slate-900 → indigo-900
    for y in range(H):
        for x in range(W):
            t = (x / W) * 0.6 + (y / H) * 0.4
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

    d = ImageDraw.Draw(img)
    d.rectangle([80, 110, 88, 520], fill=(129, 140, 248))
    if category:
        d.text((120, 110), category, font=font(34), fill=(165, 180, 252))

    # main title: split at the em-dash subtitle if present
    main, _, sub = title.partition("——")
    size = 64
    fnt = font(size)
    lines = wrap(d, main.strip(), fnt, W - 220)
    while len(lines) > 3 and size > 40:
        size -= 6
        fnt = font(size)
        lines = wrap(d, main.strip(), fnt, W - 220)
    y = 180
    for ln in lines[:4]:
        d.text((120, y), ln, font=fnt, fill=(255, 255, 255))
        y += int(size * 1.35)
    if sub.strip():
        sf = font(30)
        for ln in wrap(d, sub.strip(), sf, W - 220)[:2]:
            d.text((120, y + 10), ln, font=sf, fill=(199, 210, 254))
            y += 44
    if site:
        d.text((120, H - 80), site, font=font(26), fill=(148, 163, 184))
    img.save(out)
    print(f"cover → {out}")


if __name__ == "__main__":
    main()
