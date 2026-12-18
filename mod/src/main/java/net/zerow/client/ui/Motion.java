package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ClickableWidget;
import org.joml.Matrix3x2fStack;

import java.util.Map;
import java.util.WeakHashMap;

/**
 * ZerowClient's motion system.
 *  - easing curves and a timeline helper ({@link #p})
 *  - entrance animations for any widget: register it with {@link #enter} and the widget
 *    slides / fades / scales in when it draws (hooked into ClickableWidget.render).
 *    Only the picture moves: clicks and keyboard focus always use the real position.
 */
public final class Motion {
    private Motion() {}

    // ------------------------------------------------------------------ easing
    public static float clamp01(float v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
    public static float outCubic(float t) { t = clamp01(t); float u = 1 - t; return 1 - u * u * u; }
    public static float outQuint(float t) { t = clamp01(t); float u = 1 - t; return 1 - u * u * u * u * u; }
    public static float inOutCubic(float t) { t = clamp01(t); return t < 0.5f ? 4 * t * t * t : 1 - (float) Math.pow(-2 * t + 2, 3) / 2; }
    /** Overshoots a little, then settles. */
    public static float outBack(float t) {
        t = clamp01(t);
        float c1 = 1.70158f, c3 = c1 + 1, u = t - 1;
        return 1 + c3 * u * u * u + c1 * u * u;
    }
    public static float lerp(float a, float b, float t) { return a + (b - a) * t; }

    /** Linear progress 0..1 of a step that starts {@code delay} ms after {@code start} and lasts {@code dur} ms. */
    public static float p(long start, float delay, float dur) {
        return clamp01((Gfx.now() - start - delay) / Math.max(1f, dur));
    }

    /** Frame-rate independent approach of {@code current} to {@code target} (speed ~ 1/seconds). */
    public static float approach(float current, float target, float speed, float dtSeconds) {
        return current + (target - current) * (1 - (float) Math.exp(-speed * dtSeconds));
    }

    // ------------------------------------------------------------------ widget entrances
    private record Entry(long start, float delay, float dur, float dx, float dy, float scale) {}

    private static final Map<ClickableWidget, Entry> ENTRIES = new WeakHashMap<>();

    /** The widget slides in from (dx, dy), fades in and (if scale != 1) grows from that scale. */
    public static void enter(ClickableWidget w, long start, float delayMs, float durMs, float dx, float dy, float scale) {
        ENTRIES.put(w, new Entry(start, delayMs, durMs, dx, dy, scale));
    }

    public static void enter(ClickableWidget w, long start, float delayMs, float dx, float dy) {
        enter(w, start, delayMs, 420, dx, dy, 1f);
    }

    /** Called before a widget draws. Returns the alpha it had, or NaN when nothing was changed. */
    public static float begin(ClickableWidget w, DrawContext c, float alpha) {
        Entry e = ENTRIES.get(w);
        if (e == null) return Float.NaN;
        float t = p(e.start, e.delay, e.dur);
        if (t >= 1f) { ENTRIES.remove(w); return Float.NaN; }
        float k = outCubic(t), s = e.scale == 1f ? 1f : lerp(e.scale, 1f, outBack(t));
        Matrix3x2fStack m = c.getMatrices();
        m.pushMatrix();
        float cx = w.getX() + w.getWidth() / 2f, cy = w.getY() + w.getHeight() / 2f;
        m.translate(e.dx * (1 - k) + cx, e.dy * (1 - k) + cy);
        m.scale(s, s);
        m.translate(-cx, -cy);
        w.setAlpha(alpha * outCubic(t * 1.3f));
        return alpha;
    }

    public static void end(ClickableWidget w, DrawContext c, float saved) {
        if (Float.isNaN(saved)) return;
        c.getMatrices().popMatrix();
        w.setAlpha(saved);
    }

    // ------------------------------------------------------------------ helpers for hand-drawn parts
    /** Push a translate + fade for a hand-drawn block. Pop with {@code c.getMatrices().popMatrix()}. */
    public static float push(DrawContext c, float dx, float dy) {
        c.getMatrices().pushMatrix();
        c.getMatrices().translate(dx, dy);
        return 1f;
    }

    /** Push a scale around (cx, cy). */
    public static void pushScale(DrawContext c, float cx, float cy, float sx, float sy) {
        Matrix3x2fStack m = c.getMatrices();
        m.pushMatrix();
        m.translate(cx, cy);
        m.scale(sx, sy);
        m.translate(-cx, -cy);
    }

    public static void pop(DrawContext c) { c.getMatrices().popMatrix(); }
}
