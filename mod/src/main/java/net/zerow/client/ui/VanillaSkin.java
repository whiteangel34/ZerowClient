package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;
import net.zerow.client.ZerowConfig;
import net.zerow.client.render.Sdf;

import java.util.Map;
import java.util.WeakHashMap;

/**
 * ZerowClient's look for Minecraft's own menus (Options, Video Settings, Controls, world and server lists,
 * Create World, confirm dialogs...): dark glass buttons, slim sliders, glass text fields and checkboxes,
 * see-through lists with fading separators, slim scrollbars and glass tooltips, all in the black-and-white
 * suit style. Only the pictures change: sizes, positions, text and behaviour stay exactly as Minecraft's.
 */
public final class VanillaSkin {
    private VanillaSkin() {}

    public static boolean on() {
        return ZerowConfig.INSTANCE.vanillaSkin;
    }

    // per-widget hover easing, forgotten with the widget
    private static final Map<Object, float[]> HOVER = new WeakHashMap<>();

    static float ease(Object widget, boolean hot) {
        float[] h = HOVER.computeIfAbsent(widget, k -> new float[1]);
        h[0] += ((hot ? 1f : 0f) - h[0]) * 0.3f;
        if (Math.abs(h[0] - (hot ? 1f : 0f)) < 0.01f) h[0] = hot ? 1f : 0f;
        return h[0];
    }

    /** Button face (Minecraft still draws the label on top). */
    public static void button(DrawContext c, Object widget, int x, int y, int w, int h, boolean active, boolean hot, float a) {
        float hv = active ? ease(widget, hot) : 0f;
        float r = Math.min(4f, h / 2f);
        if (!active) {
            Sdf.rect(c, x, y, w, h, r, Theme.alpha(0x66181818, a), Theme.alpha(0x55101010, a));
            Sdf.rim(c, x, y, w, h, r, 0.7f, Theme.alpha(0x26FFFFFF, a), Theme.alpha(0x14FFFFFF, a), Theme.alpha(0x0CFFFFFF, a), Theme.alpha(0x14FFFFFF, a));
            return;
        }
        if (hv > 0.02f) Sdf.glow(c, x, y, w, h, r, 4, Theme.alpha(Theme.alpha(0x30F2F2F2, hv), a));
        Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.mix(0xB0262626, 0xDD3C3C3C, hv), a), Theme.alpha(Theme.mix(0xA01A1A1A, 0xDD262626, hv), a));
        Sdf.rim(c, x, y, w, h, r, 0.8f, Theme.alpha(Theme.mix(0x55FFFFFF, 0xDDFFFFFF, hv), a), Theme.alpha(Theme.mix(0x1CFFFFFF, 0x66F2F2F2, hv), a),
                Theme.alpha(Theme.mix(0x12FFFFFF, 0x44F2F2F2, hv), a), Theme.alpha(Theme.mix(0x24FFFFFF, 0x66F2F2F2, hv), a));
    }

    /** Slider body: a dark glass bar with a thin filled rail along its bottom. */
    public static void sliderTrack(DrawContext c, Object widget, int x, int y, int w, int h, double value, boolean active, boolean hot, float a) {
        float hv = active ? ease(widget, hot) : 0f;
        float r = Math.min(4f, h / 2f);
        Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.mix(0xA0202020, 0xCC2C2C2C, hv), a), Theme.alpha(Theme.mix(0x90161616, 0xCC202020, hv), a));
        Sdf.rim(c, x, y, w, h, r, 0.8f, Theme.alpha(Theme.mix(0x40FFFFFF, 0x99FFFFFF, hv), a), Theme.alpha(0x1CFFFFFF, a), Theme.alpha(0x12FFFFFF, a), Theme.alpha(0x1CFFFFFF, a));
        float rx = x + 4, rw = w - 8, ry = y + h - 4f;
        Sdf.rect(c, rx, ry, rw, 1.4f, 0.7f, Theme.alpha(0x30FFFFFF, a), Theme.alpha(0x30FFFFFF, a));
        Sdf.rect(c, rx, ry, (float) (rw * value), 1.4f, 0.7f, Theme.alpha(active ? 0xDDFFFFFF : 0x66FFFFFF, a), Theme.alpha(active ? 0xDDFFFFFF : 0x66FFFFFF, a));
    }

    /** Slider handle: a white dot riding the rail, kept clear of the label. */
    public static void sliderKnob(DrawContext c, Object widget, int x, int y, int w, int h, boolean active, float a) {
        float hv = HOVER.containsKey(widget) ? HOVER.get(widget)[0] : 0f;
        float cx = x + w / 2f, cy = y + h - 3.3f, r = 2.6f + hv * 0.7f;
        Sdf.discGlow(c, cx, cy, r, 3 + 2 * hv, Theme.alpha(0x55FFFFFF, a));
        Sdf.disc(c, cx, cy, r, Theme.alpha(active ? 0xFFFFFFFF : 0x88FFFFFF, a));
        Sdf.disc(c, cx, cy, r * 0.4f, Theme.alpha(0xFF1A1A1A, a));
    }

    /** Text field background. */
    public static void field(DrawContext c, Object widget, int x, int y, int w, int h, boolean editable, boolean focused, float a) {
        float fv = ease(widget, focused);
        float r = Math.min(3.5f, h / 2f);
        Sdf.rect(c, x, y, w, h, r, Theme.alpha(0xCC0C0C0C, a), Theme.alpha(0xCC141414, a));
        int edge = editable ? Theme.mix(0x40FFFFFF, 0xEEFFFFFF, fv) : 0x20FFFFFF;
        Sdf.rim(c, x, y, w, h, r, 0.8f, Theme.alpha(edge, a), Theme.alpha(edge, a), Theme.alpha(edge, a), Theme.alpha(edge, a));
        if (fv > 0.02f) Sdf.glow(c, x, y, w, h, r, 4, Theme.alpha(Theme.alpha(0x22FFFFFF, fv), a));
    }

    /** Checkbox: a glass square, filled white with a dark tick when checked. */
    public static void checkbox(DrawContext c, Object widget, int x, int y, int size, boolean checked, boolean hot, float a) {
        float hv = ease(widget, hot);
        float r = 3f;
        if (checked) {
            Sdf.glow(c, x, y, size, size, r, 3 + 2 * hv, Theme.alpha(0x40FFFFFF, a));
            Sdf.rect(c, x, y, size, size, r, Theme.alpha(0xFFF2F2F2, a), Theme.alpha(0xFFCFCFCF, a));
            Icons.CHECK.draw(c, x + size / 2f, y + size / 2f, size * 0.62f, Theme.alpha(0xFF141414, a));
        } else {
            Sdf.rect(c, x, y, size, size, r, Theme.alpha(Theme.mix(0xA0202020, 0xDD363636, hv), a), Theme.alpha(Theme.mix(0x90161616, 0xDD262626, hv), a));
            int edge = Theme.mix(0x55FFFFFF, 0xDDFFFFFF, hv);
            Sdf.rim(c, x, y, size, size, r, 0.8f, Theme.alpha(edge, a), Theme.alpha(edge, a), Theme.alpha(edge, a), Theme.alpha(edge, a));
        }
    }

    /** Tab of a tab bar (Create World, etc.). */
    public static void tab(DrawContext c, Object widget, int x, int y, int w, int h, boolean current, boolean hot, float a) {
        float hv = ease(widget, hot);
        float r = 4f;
        if (current) {
            Sdf.rect4(c, x, y, w, h, r, Theme.alpha(0x40FFFFFF, a), Theme.alpha(0x40FFFFFF, a), Theme.alpha(0x0AFFFFFF, a), Theme.alpha(0x0AFFFFFF, a));
            Sdf.rim(c, x, y, w, h + 4, r, 0.8f, Theme.alpha(0xAAFFFFFF, a), Theme.alpha(0x44FFFFFF, a), 0, Theme.alpha(0x44FFFFFF, a));
        } else {
            Sdf.rect(c, x + 1, y + 2, w - 2, h - 2, r, Theme.alpha(Theme.mix(0x50181818, 0x90303030, hv), a), Theme.alpha(Theme.mix(0x30101010, 0x60202020, hv), a));
        }
    }

    /** List body: a faint glass plate instead of Minecraft's dirt-like dark texture. */
    public static void listBackground(DrawContext c, int x, int y, int w, int h) {
        Sdf.rect(c, x, y, w, h, 0, 0x55000000, 0x66000000);
    }

    /** Header and footer lines of a list, fading out at both ends. */
    public static void separators(DrawContext c, int x, int top, int w, int bottom) {
        line(c, x, top - 1, w);
        line(c, x, bottom, w);
    }

    private static void line(DrawContext c, int x, int y, int w) {
        float half = w / 2f;
        Sdf.rect4(c, x, y, half, 1, 0, 0x00FFFFFF, 0x55FFFFFF, 0x55FFFFFF, 0x00FFFFFF);
        Sdf.rect4(c, x + half, y, half, 1, 0, 0x55FFFFFF, 0x00FFFFFF, 0x00FFFFFF, 0x55FFFFFF);
    }

    /** Selected or focused list row. */
    public static void selection(DrawContext c, int x, int y, int w, int h, boolean focused) {
        Sdf.rect(c, x, y, w, h, 4, 0x26FFFFFF, 0x14FFFFFF);
        int edge = focused ? 0xCCFFFFFF : 0x66FFFFFF;
        Sdf.rim(c, x, y, w, h, 4, 0.9f, edge, edge, edge, edge);
    }

    /** Slim scrollbar. */
    public static void scrollbar(DrawContext c, int x, int y, int h, int thumbY, int thumbH, boolean hot) {
        float cx = x + 3;
        Sdf.rect(c, cx - 1f, y + 2, 2f, h - 4, 1f, 0x1EFFFFFF, 0x1EFFFFFF);
        float tw = hot ? 3.2f : 2.4f;
        Sdf.rect(c, cx - tw / 2f, thumbY + 1, tw, thumbH - 2, tw / 2f, hot ? 0xEEFFFFFF : 0x99FFFFFF, hot ? 0xCCDADADA : 0x77DADADA);
    }

    /** Darkening behind a menu: a soft vertical gradient instead of the menu background texture. */
    public static void darkening(DrawContext c, int x, int y, int w, int h, boolean inWorld) {
        if (inWorld) Sdf.rect(c, x, y, w, h, 0, 0x55000000, 0x88000000);
        else Sdf.rect(c, x, y, w, h, 0, 0x66000000, 0x99000000);
    }

    /** Tooltip: dark glass with a light rim. */
    public static void tooltip(DrawContext c, int x, int y, int w, int h) {
        float bx = x - 4, by = y - 4, bw = w + 8, bh = h + 8;
        Sdf.glow(c, bx, by + 2, bw, bh, 4, 8, 0x99000000);
        Sdf.rect(c, bx, by, bw, bh, 4, 0xF2181818, 0xF20E0E0E);
        Sdf.rim(c, bx, by, bw, bh, 4, 0.8f, 0x88FFFFFF, 0x44FFFFFF, 0x22FFFFFF, 0x44FFFFFF);
    }
}
