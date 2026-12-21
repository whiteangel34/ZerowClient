"""Installer artwork for ZerowClient (sidebar, header, splash).

Writes 24-bit BMPs into launcher/build/installer. Background colour matches
the installer's MUI_BGCOLOR (0A0A0C) at the edges so the art blends into the
dark pages.  Run:  python3 brand/make_installer_art.py [fontdir]
"""
import math, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "launcher", "build", "installer")
FONTS = sys.argv[1] if len(sys.argv) > 1 else "/tmp/fonts"
BG = (10, 10, 12)
S = 4  # supersampling


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size * S)


RAJ7 = lambda s: font("rajdhani-latin-700-normal.ttf", s)
RAJ6 = lambda s: font("rajdhani-latin-600-normal.ttf", s)
JBM = lambda s: font("jetbrains-mono-latin-400-normal.ttf", s)

LOGO = Image.open(os.path.join(ROOT, "brand", "logo-white.png")).convert("RGBA")


def canvas(w, h):
    return Image.new("RGBA", (w * S, h * S), BG + (255,))


def vgrad(img, top, mid, bot):
    w, h = img.size
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / (h - 1)
        a, b, u = (top, mid, t * 2) if t < 0.5 else (mid, bot, t * 2 - 1)
        c = tuple(int(a[i] + (b[i] - a[i]) * u) for i in range(3))
        d.line([(0, y), (w, y)], fill=c + (255,))


def glow(img, cx, cy, r, alpha, squash=1.0):
    w, h = img.size
    layer = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(layer)
    d.ellipse([cx - r, cy - r * squash, cx + r, cy + r * squash], fill=int(255 * alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(r * 0.45))
    white = Image.new("RGBA", (w, h), (255, 255, 255, 255))
    img.paste(white, (0, 0), layer)


def lattice(img, step, alpha, x0=0, y0=0, fade=None):
    """Faint hex lattice like the in-game background."""
    w, h = img.size
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    r = step
    hx = math.sqrt(3) * r
    row = 0
    y = y0 - r
    while y < h + r:
        off = (hx / 2) if row % 2 else 0
        x = x0 - hx + off
        while x < w + hx:
            pts = [(x + r * math.cos(math.radians(60 * k + 30)), y + r * math.sin(math.radians(60 * k + 30))) for k in range(7)]
            d.line(pts, fill=(255, 255, 255, int(255 * alpha)), width=S)
            x += hx
        y += r * 1.5
        row += 1
    if fade is not None:
        layer.putalpha(Image.composite(layer.getchannel("A"), Image.new("L", (w, h), 0), fade))
    img.alpha_composite(layer)


def radial_mask(w, h, cx, cy, r):
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    return m.filter(ImageFilter.GaussianBlur(r * 0.35))


def paste_logo(img, cx, cy, width, alpha=1.0):
    lw = int(width)
    lh = int(LOGO.height * lw / LOGO.width)
    lg = LOGO.resize((lw, lh), Image.LANCZOS)
    if alpha < 1:
        lg.putalpha(lg.getchannel("A").point(lambda v: int(v * alpha)))
    # soft bloom under the mark
    bloom = lg.getchannel("A").filter(ImageFilter.GaussianBlur(lw * 0.06))
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    layer.paste(Image.new("RGBA", lg.size, (255, 255, 255, 255)), (int(cx - lw / 2), int(cy - lh / 2)), bloom.point(lambda v: int(v * 0.35)))
    img.alpha_composite(layer)
    img.alpha_composite(lg, (int(cx - lw / 2), int(cy - lh / 2)))
    return lh


def text(img, xy, s, f, fill, spacing=0, anchor="mm"):
    """Letter-spaced text centred on xy (anchor mm) or left (lm)."""
    d = ImageDraw.Draw(img)
    if spacing == 0:
        d.text(xy, s, font=f, fill=fill, anchor=anchor)
        return
    widths = [d.textlength(c, font=f) for c in s]
    total = sum(widths) + spacing * S * (len(s) - 1)
    x = xy[0] - total / 2 if anchor == "mm" else xy[0]
    for c, cw in zip(s, widths):
        d.text((x, xy[1]), c, font=f, fill=fill, anchor="lm")
        x += cw + spacing * S


def brackets(img, x0, y0, x1, y1, ln, a):
    d = ImageDraw.Draw(img)
    c = (255, 255, 255, int(255 * a))
    w = S
    for (x, y, dx, dy) in [(x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)]:
        d.line([(x, y), (x + dx * ln, y)], fill=c, width=w)
        d.line([(x, y), (x, y + dy * ln)], fill=c, width=w)


def finish(img, w, h, name):
    out = img.resize((w, h), Image.LANCZOS).convert("RGB")
    out.save(os.path.join(OUT, name))
    return out


def sidebar():
    w, h = 164, 314
    img = canvas(w, h)
    W, H = w * S, h * S
    vgrad(img, (13, 13, 16), (17, 17, 21), (9, 9, 11))
    lattice(img, 14 * S, 0.045, fade=radial_mask(W, H, W * 0.5, H * 0.36, W * 0.95))
    glow(img, W * 0.5, H * 0.33, W * 0.55, 0.16, squash=1.1)
    # floor line + reflection pulse, like the title screen
    d = ImageDraw.Draw(img)
    d.line([(W * 0.12, H * 0.70), (W * 0.88, H * 0.70)], fill=(255, 255, 255, 34), width=S)
    glow(img, W * 0.5, H * 0.70, W * 0.32, 0.07, squash=0.12)
    paste_logo(img, W * 0.5, H * 0.31, W * 0.80)
    text(img, (W * 0.5, H * 0.495), "ZEROW", RAJ7(30), (255, 255, 255, 255), spacing=3)
    text(img, (W * 0.5, H * 0.565), "CLIENT", RAJ6(11), (150, 150, 156, 255), spacing=6)
    d.line([(W * 0.5 - 14 * S, H * 0.615), (W * 0.5 + 14 * S, H * 0.615)], fill=(255, 255, 255, 150), width=S)
    text(img, (W * 0.5, H * 0.77), "PERFORMANCE  ·  FABRIC 1.21", JBM(6), (110, 110, 118, 255))
    text(img, (W * 0.5, H * 0.93), "SETUP  v1.0.0", JBM(7), (96, 96, 104, 255), spacing=1)
    brackets(img, 8 * S, 8 * S, W - 9 * S, H - 9 * S, 10 * S, 0.30)
    # hairline on the right edge separates art from the page text
    d.line([(W - S, 0), (W - S, H)], fill=(34, 34, 40, 255), width=S)
    return finish(img, w, h, "sidebar.bmp")


def header():
    w, h = 150, 57
    img = canvas(w, h)
    W, H = w * S, h * S
    # fades from page colour on the left into a lit panel on the right
    glow(img, W * 0.70, H * 0.50, W * 0.42, 0.10, squash=0.6)
    lattice(img, 9 * S, 0.05, fade=radial_mask(W, H, W * 0.72, H * 0.5, W * 0.5))
    paste_logo(img, W * 0.70, H * 0.50, W * 0.56)
    # fade the left side into the page colour so there is no visible edge
    base = Image.new("RGBA", img.size, BG + (255,))
    ramp = Image.linear_gradient("L").rotate(90, expand=True).resize(img.size)
    ramp = ramp.point(lambda v: min(255, int(v * 2.2)))
    img = Image.composite(img, base, ramp)
    return finish(img, w, h, "header.bmp")


def splash():
    w, h = 460, 260
    img = canvas(w, h)
    W, H = w * S, h * S
    vgrad(img, (14, 14, 17), (18, 18, 22), (8, 8, 10))
    lattice(img, 18 * S, 0.05, fade=radial_mask(W, H, W * 0.5, H * 0.42, W * 0.55))
    glow(img, W * 0.5, H * 0.38, W * 0.30, 0.18, squash=0.8)
    paste_logo(img, W * 0.5, H * 0.36, W * 0.42)
    text(img, (W * 0.5, H * 0.66), "ZEROW CLIENT", RAJ7(24), (255, 255, 255, 255), spacing=5)
    d = ImageDraw.Draw(img)
    # loading rail
    y = H * 0.80
    d.line([(W * 0.30, y), (W * 0.70, y)], fill=(255, 255, 255, 40), width=S * 2)
    d.line([(W * 0.30, y), (W * 0.50, y)], fill=(255, 255, 255, 230), width=S * 2)
    text(img, (W * 0.5, H * 0.88), "PREPARING SETUP", JBM(8), (120, 120, 128, 255), spacing=2)
    brackets(img, 10 * S, 10 * S, W - 11 * S, H - 11 * S, 16 * S, 0.35)
    d.rectangle([0, 0, W - 1, H - 1], outline=(40, 40, 46, 255), width=S)
    return finish(img, w, h, "splash.bmp")


if __name__ == "__main__":
    sidebar(); header(); splash()
    print("ok", OUT)
