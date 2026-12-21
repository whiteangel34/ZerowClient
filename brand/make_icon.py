"""ZerowClient app icon: a black glass tile with the winged padlock, plus hand-tuned small sizes."""
import math
import sys

import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image

LOGO = sys.argv[1]          # brand/logo-white.png
OUT = sys.argv[2]           # output folder


def surface(n):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, n, n)
    return s, cairo.Context(s)


def to_pil(s):
    n = s.get_width()
    buf = np.frombuffer(s.get_data(), np.uint8).reshape(n, n, 4).copy()
    # cairo is premultiplied BGRA
    a = buf[:, :, 3:4].astype(np.float32)
    rgb = np.where(a > 0, buf[:, :, :3].astype(np.float32) * 255.0 / np.maximum(a, 1), 0)
    out = np.dstack([rgb[:, :, 2], rgb[:, :, 1], rgb[:, :, 0], a[:, :, 0]]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def rounded(ctx, x, y, w, h, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    ctx.close_path()


def tile(ctx, n, margin, radius_frac):
    m = n * margin
    w = n - 2 * m
    r = w * radius_frac
    # drop shadow
    for i in range(10, 0, -1):
        rounded(ctx, m - i * n / 1024, m + (i * 0.6 + 2) * n / 1024, w + 2 * i * n / 1024, w + 2 * i * n / 1024, r + i * n / 1024)
        ctx.set_source_rgba(0, 0, 0, 0.035)
        ctx.fill()
    # body: deep vertical gradient
    rounded(ctx, m, m, w, w, r)
    g = cairo.LinearGradient(0, m, 0, m + w)
    g.add_color_stop_rgb(0, 0.125, 0.125, 0.13)
    g.add_color_stop_rgb(0.45, 0.055, 0.055, 0.06)
    g.add_color_stop_rgb(1, 0.02, 0.02, 0.022)
    ctx.set_source(g)
    ctx.fill_preserve()
    # soft top sheen
    rg = cairo.RadialGradient(n / 2, m - w * 0.15, 0, n / 2, m - w * 0.15, w * 0.85)
    rg.add_color_stop_rgba(0, 1, 1, 1, 0.13)
    rg.add_color_stop_rgba(1, 1, 1, 1, 0)
    ctx.set_source(rg)
    ctx.fill()
    return m, w, r


def rim(ctx, m, w, r, n):
    lw = max(1.0, n / 512)
    rounded(ctx, m + lw / 2, m + lw / 2, w - lw, w - lw, r - lw / 2)
    g = cairo.LinearGradient(0, m, 0, m + w)
    g.add_color_stop_rgba(0, 1, 1, 1, 0.45)
    g.add_color_stop_rgba(0.5, 1, 1, 1, 0.10)
    g.add_color_stop_rgba(1, 1, 1, 1, 0.22)
    ctx.set_source(g)
    ctx.set_line_width(lw)
    ctx.stroke()


def logo_layer(n, box_w, cy, thicken):
    """White logo scaled to box_w, optionally thickened so lines survive downscaling."""
    src = cv2.imread(LOGO, cv2.IMREAD_UNCHANGED)
    alpha = src[:, :, 3]
    if thicken > 0:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (thicken * 2 + 1, thicken * 2 + 1))
        alpha = cv2.dilate(alpha, k)
    h0, w0 = alpha.shape
    scale = box_w / w0
    w1, h1 = int(round(w0 * scale)), int(round(h0 * scale))
    a = cv2.resize(alpha, (w1, h1), interpolation=cv2.INTER_AREA)
    layer = np.zeros((n, n), np.uint8)
    x0 = (n - w1) // 2
    y0 = int(round(cy - h1 / 2))
    layer[y0:y0 + h1, x0:x0 + w1] = a
    return layer


def compose(n, logo_frac, thicken, glow=True, ring=True):
    s, ctx = surface(n)
    m, w, r = tile(ctx, n, margin=0.055, radius_frac=0.225)
    cx, cy = n / 2, n * 0.5
    if ring:
        # arc-reactor style ring and glow behind the padlock
        rg = cairo.RadialGradient(cx, cy + w * 0.03, 0, cx, cy + w * 0.03, w * 0.42)
        rg.add_color_stop_rgba(0, 1, 1, 1, 0.16)
        rg.add_color_stop_rgba(1, 1, 1, 1, 0)
        ctx.set_source(rg)
        rounded(ctx, m, m, w, w, r)
        ctx.fill()
        ctx.set_line_width(max(1.0, n / 340))
        ctx.set_source_rgba(1, 1, 1, 0.10)
        ctx.arc(cx, cy + w * 0.03, w * 0.30, 0, 2 * math.pi)
        ctx.stroke()
        ctx.set_line_width(max(1.0, n / 700))
        ctx.set_source_rgba(1, 1, 1, 0.06)
        ctx.arc(cx, cy + w * 0.03, w * 0.36, 0, 2 * math.pi)
        ctx.stroke()
    rim(ctx, m, w, r, n)
    s.flush()
    base = to_pil(s)

    a = logo_layer(n, w * logo_frac, cy, thicken)
    img = np.array(base).astype(np.float32)
    # glow under the logo
    if glow:
        g = cv2.GaussianBlur(a.astype(np.float32), (0, 0), n / 90)
        ga = (g / 255.0) * 0.55
        img[:, :, :3] = img[:, :, :3] * (1 - ga[:, :, None]) + 255 * ga[:, :, None]
    # logo: white fading to soft silver towards the bottom
    la = a.astype(np.float32) / 255.0
    ys = np.linspace(0, 1, n)[:, None]
    shade = 255 - 38 * ys
    for ch in range(3):
        img[:, :, ch] = img[:, :, ch] * (1 - la) + shade * la
    img[:, :, 3] = np.maximum(img[:, :, 3], a)
    return Image.fromarray(img.clip(0, 255).astype(np.uint8), 'RGBA')


def small(n):
    """16-32 px: a simplified mark drawn as vectors so it stays crisp."""
    s, ctx = surface(n)
    m, w, r = tile(ctx, n, margin=0.03, radius_frac=0.22)
    rim(ctx, m, w, r, n)
    u = n / 32.0
    ctx.set_source_rgb(1, 1, 1)
    # padlock body + shackle
    bw, bh = 9.0 * u, 8.0 * u
    bx, by = n / 2 - bw / 2, 14.5 * u
    ctx.set_line_width(1.6 * u)
    ctx.arc(n / 2, by, 3.0 * u, math.pi, 2 * math.pi)
    ctx.stroke()
    rounded(ctx, bx, by, bw, bh, 2.0 * u)
    ctx.fill()
    ctx.set_source_rgb(0.06, 0.06, 0.06)
    ctx.arc(n / 2, by + 3.2 * u, 1.1 * u, 0, 2 * math.pi)
    ctx.fill()
    ctx.rectangle(n / 2 - 0.55 * u, by + 3.6 * u, 1.1 * u, 2.4 * u)
    ctx.fill()
    # wings: a solid swept wing each side with three feather tips along its lower edge
    ctx.set_source_rgb(1, 1, 1)
    for side in (-1, 1):
        def P(x, y):
            return n / 2 + side * x * u, y * u
        ctx.move_to(*P(5.2, 15.2))
        ctx.curve_to(*P(8.5, 11.0), *P(12.5, 9.0), *P(15.6, 8.4))     # leading edge up to the tip
        ctx.curve_to(*P(14.8, 10.2), *P(14.0, 11.0), *P(13.2, 11.6))   # tip feather
        ctx.line_to(*P(14.4, 12.6))
        ctx.curve_to(*P(12.6, 13.6), *P(11.6, 14.2), *P(10.6, 14.6))   # second feather
        ctx.line_to(*P(11.6, 15.8))
        ctx.curve_to(*P(9.8, 16.8), *P(8.6, 17.4), *P(7.4, 17.8))      # third feather
        ctx.line_to(*P(8.0, 19.2))
        ctx.curve_to(*P(7.0, 19.6), *P(6.0, 19.8), *P(5.2, 19.8))
        ctx.close_path()
        ctx.fill()
    s.flush()
    return to_pil(s)


if __name__ == '__main__':
    import os
    os.makedirs(OUT, exist_ok=True)
    master = compose(1024, logo_frac=0.90, thicken=0)
    master.save(f'{OUT}/icon-1024.png')
    sizes = {}
    for sz, frac, thick in [(512, 0.90, 0), (256, 0.92, 2), (128, 0.94, 3), (64, 0.96, 4), (48, 0.97, 5)]:
        big = compose(1024, logo_frac=frac, thicken=thick, ring=sz >= 128)
        sizes[sz] = big.resize((sz, sz), Image.LANCZOS)
    # small sizes keep the original logo: thicker lines, no glow or rings, a touch of sharpening
    from PIL import ImageFilter
    for sz in (40, 32, 24, 20, 16):
        big = compose(1024, logo_frac=0.98, thicken=7 if sz >= 32 else 10, glow=False, ring=False)
        sizes[sz] = big.resize((sz, sz), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=2))
    for sz, im in sizes.items():
        im.save(f'{OUT}/icon-{sz}.png')
    order = [256, 128, 64, 48, 40, 32, 24, 20, 16]
    sizes[256].save(f'{OUT}/icon.ico', format='ICO', sizes=[(s, s) for s in order],
                    append_images=[sizes[s] for s in order[1:]])
    print('done')
