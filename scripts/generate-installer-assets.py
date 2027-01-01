#!/usr/bin/env python3
"""Generate the branded Windows installer assets for MenuVex Printer Agent.

Outputs (into src-tauri/packaging/windows/installer/):
  * icon.ico     — multi-size installer icon (16..256, PNG-compressed). The detailed
                   app icon (icon.png) is unreadable at 16-32px, so the installer uses
                   the simplified MenuVex "M" mark on the brand-green rounded square,
                   mirroring assets/icon.svg.
  * header.bmp   — 150x57 MUI header image (inner wizard pages).
  * sidebar.bmp  — 164x314 MUI welcome/finish sidebar image.

Requires Pillow (`pip install pillow`). Re-run after any brand change:
    python3 scripts/generate-installer-assets.py
The same files are referenced by the Tauri NSIS config (modern installer) and by
legacy-windows/installer/setup.nsi (Windows 7 legacy installer).
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SS = 4  # supersampling factor for antialiased edges

GREEN_TOP = (23, 140, 108)     # #178C6C (brand green highlight)
GREEN_MID = (20, 118, 97)      # #147661 (assets/icon.svg brand green)
GREEN_BOT = (11, 87, 70)       # #0B5746
DEEP_TOP = (9, 54, 44)
INK = (18, 46, 38)


def font(size, bold=False):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "C:\\Windows\\Fonts\\arialbd.ttf" if bold else "C:\\Windows\\Fonts\\arial.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def vertical_gradient(size, top, bottom):
    w, h = size
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        t = y / max(h - 1, 1)
        c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return img


def rounded_mask(size, radius):
    mask = Image.new("L", size, 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius=radius, fill=255)
    return mask


# The MenuVex "M" glyph from assets/icon.svg (512 viewBox coordinates).
M_POINTS = [
    (112, 354), (112, 158), (170, 158), (256, 264), (342, 158),
    (400, 158), (400, 354), (338, 354), (338, 252), (256, 352),
    (174, 252), (174, 354),
]


def draw_m(draw, box, fill=(255, 255, 255)):
    """Draw the M glyph inside box=(x0, y0, x1, y1) preserving the SVG aspect."""
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    scale = min(bw / 288.0, bh / 196.0)
    ox = x0 + (bw - 288 * scale) / 2 - 112 * scale
    oy = y0 + (bh - 196 * scale) / 2 - 158 * scale
    pts = [(ox + x * scale, oy + y * scale) for x, y in M_POINTS]
    draw.polygon(pts, fill=fill)


def make_icon_canvas(px=512):
    s = px * SS
    canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    grad = vertical_gradient((s, s), GREEN_TOP, GREEN_BOT).convert("RGBA")
    # subtle diagonal sheen
    sheen = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.polygon([(0, 0), (s * 0.62, 0), (s * 0.30, s), (0, s)], fill=(255, 255, 255, 14))
    grad.alpha_composite(sheen)
    mask = rounded_mask((s, s), int(s * 0.225))
    canvas.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(canvas)
    # soft shadow under the M, then the glyph itself
    shadow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw_m(ImageDraw.Draw(shadow), (s * 0.20, s * 0.24, s * 0.80, s * 0.74), fill=(0, 0, 0, 90))
    shadow = shadow.filter(ImageFilter.GaussianBlur(s * 0.012))
    canvas.alpha_composite(shadow)
    draw_m(d, (s * 0.20, s * 0.24, s * 0.80, s * 0.74))
    return canvas.resize((px, px), Image.LANCZOS)


def make_header():
    w, h = 150 * SS, 57 * SS
    img = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(img)
    # badge
    bx0, by0, bx1, by1 = 10 * SS, 8 * SS, 50 * SS, 49 * SS
    badge = vertical_gradient((bx1 - bx0, by1 - by0), GREEN_TOP, GREEN_BOT)
    img.paste(badge, (bx0, by0), rounded_mask(badge.size, int(bx1 - bx0) * 0.24))
    draw_m(d, (bx0 + 8 * SS, by0 + 10 * SS, bx1 - 8 * SS, by1 - 10 * SS))
    # wordmark (sized to fit the 150px canvas: 19px DejaVu Bold overflows the edge)
    d.text((57 * SS, 13 * SS), "MenuVex", font=font(15 * SS, bold=True), fill=INK)
    d.text((57 * SS, 32 * SS), "PRINTER AGENT", font=font(8 * SS), fill=GREEN_MID)
    # brand rule along the bottom edge
    d.rectangle([0, h - 3 * SS, w, h], fill=GREEN_MID)
    return img.resize((150, 57), Image.LANCZOS)


def make_sidebar():
    w, h = 164 * SS, 314 * SS
    img = vertical_gradient((w, h), DEEP_TOP, GREEN_BOT)
    d = ImageDraw.Draw(img)
    # big icon badge, centred near the top
    s = 88 * SS
    x0 = (w - s) // 2
    y0 = 26 * SS
    badge = vertical_gradient((s, s), GREEN_TOP, GREEN_BOT)
    img.paste(badge, (x0, y0), rounded_mask((s, s), int(s * 0.225)))
    draw_m(d, (x0 + s * 0.20, y0 + s * 0.24, x0 + s * 0.80, y0 + s * 0.74))
    # wordmark
    word = "MenuVex"
    f = font(24 * SS, bold=True)
    tw = d.textlength(word, font=f)
    d.text(((w - tw) / 2, 132 * SS), word, font=f, fill=(255, 255, 255))
    sub = "P R I N T E R   A G E N T"
    f2 = font(9 * SS)
    tw2 = d.textlength(sub, font=f2)
    d.text(((w - tw2) / 2, 164 * SS), sub, font=f2, fill=(150, 220, 196))
    # divider
    d.rectangle([52 * SS, 190 * SS, 112 * SS, 192 * SS], fill=(120, 200, 174))
    # minimal printer glyph
    cx = w // 2
    paper_w, paper_h = 34 * SS, 30 * SS
    d.rectangle([cx - paper_w // 2, 206 * SS, cx + paper_w // 2, 206 * SS + paper_h],
                fill=(255, 255, 255))
    body_w, body_h = 74 * SS, 30 * SS
    by = 228 * SS
    d.rounded_rectangle([cx - body_w // 2, by, cx + body_w // 2, by + body_h],
                        radius=6 * SS, fill=(235, 245, 241))
    d.ellipse([cx + body_w // 2 - 13 * SS, by + 7 * SS, cx + body_w // 2 - 6 * SS, by + 14 * SS],
              fill=(38, 198, 218))
    out_w = 44 * SS
    d.rectangle([cx - out_w // 2, by + body_h - 4 * SS, cx + out_w // 2, by + body_h + 26 * SS],
                fill=(255, 255, 255))
    for i, lw in enumerate((26, 30, 18)):
        ly = by + body_h + 5 * SS + i * 7 * SS
        d.rectangle([cx - lw * SS // 2, ly, cx + lw * SS // 2, ly + 2 * SS], fill=(170, 180, 174))
    d.text(((w) / 2 - d.textlength("USB · LAN · BLUETOOTH", font=font(7 * SS)) / 2, 292 * SS),
           "USB · LAN · BLUETOOTH", font=font(7 * SS), fill=(140, 205, 182))
    return img.resize((164, 314), Image.LANCZOS)


def main():
    out_dir = os.path.join(os.path.dirname(__file__), "..", "src-tauri",
                           "packaging", "windows", "installer")
    os.makedirs(out_dir, exist_ok=True)

    icon = make_icon_canvas(512)
    icon.save(os.path.join(out_dir, "icon.ico"), format="ICO",
              sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40),
                     (48, 48), (64, 64), (128, 128), (256, 256)])
    make_header().save(os.path.join(out_dir, "header.bmp"))
    make_sidebar().save(os.path.join(out_dir, "sidebar.bmp"))
    # Preview sheet (not shipped) for visual review.
    preview_path = os.environ.get("INSTALLER_PREVIEW")
    if preview_path:
        sheet = Image.new("RGB", (760, 360), (240, 240, 240))
        x = 16
        for size in (128, 64, 48, 32, 24, 16):
            small = icon.resize((size, size), Image.LANCZOS)
            sheet.paste(small, (x, 150 - size), small)
            x += size + 14
        sheet.paste(make_sidebar(), (560, 16))
        sheet.paste(make_header().resize((300, 114), Image.LANCZOS), (16, 180))
        sheet.save(preview_path)
    print(f"wrote installer assets to {os.path.normpath(out_dir)}")


if __name__ == "__main__":
    sys.exit(main())
