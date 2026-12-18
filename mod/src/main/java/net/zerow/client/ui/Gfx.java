package net.zerow.client.ui;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.util.Util;
import net.zerow.client.render.Sdf;
import org.joml.Matrix3x2fStack;

/** Drawing helpers for the suit-display look: glass sheets, light rims, brackets, hexagons, reactor rings. */
public final class Gfx {
    private Gfx() {}

    public static long now() { return Util.getMeasuringTimeMs(); }

    public static TextRenderer font() { return MinecraftClient.getInstance().textRenderer; }

    /** A floating glass sheet: soft shadow, rounded body, diagonal sheen and a rim lit from the top-left. */
    public static void glass(DrawContext c, int x, int y, int w, int h, float a) {
        glass(c, x, y, w, h, a, Theme.GLASS);
    }

    public static void glass(DrawContext c, int x, int y, int w, int h, float a, int fill) {
        glass(c, x, y, w, h, Math.min(7f, h / 2f), a, fill);
    }

    public static void glass(DrawContext c, float x, float y, float w, float h, float r, float a, int fill) {
        Sdf.glow(c, x, y + 2, w, h, r, 9, Theme.alpha(0x88000000, a));
        if ((fill >>> 24) >= 0xC0 && net.zerow.client.render.Fx.glassReady()) {
            // frosted: the blurred scene behind, bent at the bevel and tinted with the panel colour
            float tint = ((fill >>> 24) / 255f) * 0.84f;
            Sdf.glass(c, x, y, w, h, r, 4.5f, tint, Theme.alpha(Theme.mix(fill, 0xFF484848, 0.18f) | 0xFF000000, a), Theme.alpha(fill | 0xFF000000, a));
        } else {
            Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.mix(fill, 0xFF484848, 0.18f), a), Theme.alpha(fill, a));
        }
        Sdf.rect4(c, x, y, w, h, r, Theme.alpha(0x1CFFFFFF, a), Theme.alpha(0x08FFFFFF, a), 0, Theme.alpha(0x06FFFFFF, a));
        Sdf.rim(c, x, y, w, h, r, 1f, Theme.alpha(Theme.RIM_HI, a), Theme.alpha(Theme.RIM, a),
                Theme.alpha(0x30F2F2F2, a), Theme.alpha(Theme.RIM, a));
    }

    /** HUD corner brackets: thin gold strokes with a faint glow. */
    public static void brackets(DrawContext c, int x, int y, int w, int h, int len, int color) {
        float t = 0.9f, x0 = x - 1.5f, y0 = y - 1.5f, x1 = x + w + 1.5f, y1 = y + h + 1.5f;
        int glow = Theme.alpha(color, 0.25f);
        for (float[] r : new float[][]{
                {x0, y0, len, t}, {x0, y0, t, len}, {x1 - len, y0, len, t}, {x1 - t, y0, t, len},
                {x0, y1 - t, len, t}, {x0, y1 - len, t, len}, {x1 - len, y1 - t, len, t}, {x1 - t, y1 - len, t, len}}) {
            Sdf.glow(c, r[0], r[1], r[2], r[3], 0.4f, 2.5f, glow);
            Sdf.rect(c, r[0], r[1], r[2], r[3], 0.4f, color, color);
        }
    }

    /** Thin rectangle rotated around (cx, cy). */
    public static void rotRect(DrawContext c, float cx, float cy, float angle, float x0, float y0, float x1, float y1, int color) {
        Matrix3x2fStack m = c.getMatrices();
        m.pushMatrix();
        m.translate(cx, cy);
        m.rotate(angle);
        Sdf.rect(c, x0, y0, x1 - x0, y1 - y0, 0.3f, color, color);
        m.popMatrix();
    }

    /** Filled pointy-top hexagon. */
    public static void hexFill(DrawContext c, float cx, float cy, float r, int color) {
        Sdf.hex(c, cx, cy, r, color, color);
    }

    /** Hexagon outline. */
    public static void hexLine(DrawContext c, float cx, float cy, float r, float thick, int color) {
        Sdf.hexStroke(c, cx, cy, r, thick, color, Theme.alpha(color, 0.55f));
    }

    /** A hexagon "socket": glow when lit, dark glass core, gold edge lit from the top. */
    public static void socket(DrawContext c, float cx, float cy, float r, boolean lit, float a) {
        if (lit) Sdf.hexGlow(c, cx, cy, r, 4, Theme.alpha(0x88F2F2F2, a));
        Sdf.hex(c, cx, cy, r, Theme.alpha(lit ? 0xFF4A4A4A : 0xFF333333, a), Theme.alpha(lit ? 0xFF232323 : 0xFF191919, a));
        Sdf.hexStroke(c, cx, cy, r, 0.9f, Theme.alpha(lit ? Theme.GOLD_HI : Theme.GOLD, a), Theme.alpha(lit ? Theme.GOLD : Theme.GOLD_DIM, a));
    }

    /** Segmented reactor ring that spins, with a soft glow under it. */
    public static void ring(DrawContext c, float cx, float cy, float r, int segments, float fill, float spin, float thick, int color) {
        Sdf.ring(c, cx, cy, r + thick, thick * 3f, segments, fill, spin, Theme.alpha(color, 0.18f));
        Sdf.ring(c, cx, cy, r + thick / 2f, thick, segments, fill, spin, color);
    }

    /** Rounded progress rail with a glowing fill. */
    public static void bar(DrawContext c, float x, float y, float w, float h, float progress, int fill, float a) {
        Sdf.rect(c, x, y, w, h, h / 2f, Theme.alpha(0x30FFFFFF, a), Theme.alpha(0x22FFFFFF, a));
        float fw = Math.max(0, Math.min(1, progress)) * w;
        if (fw > 0.5f) {
            Sdf.glow(c, x, y, fw, h, h / 2f, 3, Theme.alpha(Theme.alpha(fill, 0.45f), a));
            Sdf.rect4(c, x, y, fw, h, h / 2f, Theme.alpha(Theme.mix(fill, 0xFF8A8A8A, 0.4f), a), Theme.alpha(fill, a), Theme.alpha(fill, a), Theme.alpha(Theme.mix(fill, 0xFF8A8A8A, 0.4f), a));
            Sdf.disc(c, x + fw, y + h / 2f, h * 0.9f, Theme.alpha(Theme.GOLD_HI, a));
        }
    }

    /** A slanted band of light sweeping across a rectangle; phase 0..1. */
    public static void sheen(DrawContext c, float x, float y, float w, float h, float phase, int color, float a) {
        if (phase < 0 || phase > 1 || a <= 0.02f) return;
        float bw = Math.max(10, h * 0.9f);
        float bx = x - bw - h + (w + bw + 2 * h) * Motion.inOutCubic(phase);
        float fade = (float) Math.sin(phase * Math.PI);
        c.enableScissor((int) Math.floor(x) + 1, (int) Math.floor(y), (int) Math.ceil(x + w) - 1, (int) Math.ceil(y + h));
        Matrix3x2fStack m = c.getMatrices();
        m.pushMatrix();
        m.translate(bx + bw / 2f, y + h / 2f);
        m.mul(new org.joml.Matrix3x2f(1, 0, -0.6f, 1, 0, 0));   // slant
        int col = Theme.alpha(color, a * fade), clear = Theme.alpha(color & 0x00FFFFFF, 0f);
        Sdf.rect4(c, -bw / 2f, -h, bw / 2f, h * 2, 0, clear, col, col, clear);
        Sdf.rect4(c, 0, -h, bw / 2f, h * 2, 0, col, clear, clear, col);
        m.popMatrix();
        c.disableScissor();
    }

    public static void text(DrawContext c, String s, int x, int y, int color, boolean shadow) {
        if (((color >>> 24) & 0xFF) < 5) return;
        c.drawText(font(), s, x, y, color, shadow);
    }

    public static void textCentered(DrawContext c, String s, int cx, int y, int color) {
        text(c, s, cx - font().getWidth(s) / 2, y, color, true);
    }

    public static void textCenteredPlain(DrawContext c, String s, int cx, int y, int color) {
        text(c, s, cx - font().getWidth(s) / 2, y, color, false);
    }

    /** Scaled text (for headings). */
    public static void textScaled(DrawContext c, String s, float x, float y, float scale, int color, boolean shadow) {
        Matrix3x2fStack m = c.getMatrices();
        m.pushMatrix();
        m.translate(x, y);
        m.scale(scale, scale);
        text(c, s, 0, 0, color, shadow);
        m.popMatrix();
    }

    /** Trims text to a pixel width with an ellipsis. */
    public static String fit(String s, int maxWidth) {
        TextRenderer f = font();
        if (s == null) return "";
        if (f.getWidth(s) <= maxWidth) return s;
        String dots = "…";
        int dw = f.getWidth(dots);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            if (f.getWidth(sb.toString() + s.charAt(i)) + dw > maxWidth) break;
            sb.append(s.charAt(i));
        }
        return sb + dots;
    }

    public static String time(long ms) {
        long s = Math.max(0, ms / 1000);
        return (s / 60) + ":" + String.format("%02d", s % 60);
    }

    /** 0..1 pulse for breathing glows. */
    public static float pulse(long periodMs) {
        return (float) (0.5 + 0.5 * Math.sin(now() % periodMs / (double) periodMs * Math.PI * 2));
    }
}
