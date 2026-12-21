package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.SliderWidget;
import net.minecraft.text.Text;
import net.zerow.client.render.Sdf;

import java.util.function.IntConsumer;
import java.util.function.IntFunction;

/** Clean slider: label + green value above, thin gold-filled rail with a glowing knob below. */
public class ZSlider extends SliderWidget {
    private final String label;
    private final int min, max, step;
    private final IntConsumer onChange;
    private final IntFunction<String> format;
    private int current;
    private float shown = Float.NaN, grow;
    private long bumpAt;
    private java.util.function.IntConsumer onCommit;   // settings that are costly to apply (GUI scale) wait for the release
    private int committed;

    public ZSlider(int x, int y, int w, String label, int min, int max, int step, int value, IntFunction<String> format, IntConsumer onChange) {
        super(x, y, w, 22, Text.literal(label), (Math.max(min, Math.min(max, value)) - min) / (double) (max - min));
        this.label = label;
        this.min = min;
        this.max = max;
        this.step = Math.max(1, step);
        this.format = format;
        this.onChange = onChange;
        this.current = snap();
        this.committed = current;
        updateMessage();
    }

    /** Applies the value only when the mouse lets go (or after a key press), like Minecraft's own GUI scale slider. */
    public ZSlider commitOnRelease(java.util.function.IntConsumer commit) {
        this.onCommit = commit;
        return this;
    }

    private void commit() {
        if (onCommit != null && current != committed) {
            committed = current;
            onCommit.accept(current);
        }
    }

    @Override
    public void onRelease(net.minecraft.client.gui.Click click) {
        super.onRelease(click);
        commit();
    }

    @Override
    public boolean keyPressed(net.minecraft.client.input.KeyInput input) {
        boolean handled = super.keyPressed(input);
        if (handled) commit();
        return handled;
    }

    private int snap() {
        int v = min + (int) Math.round(this.value * (max - min) / step) * step;
        return Math.max(min, Math.min(max, v));
    }

    @Override
    protected void updateMessage() {
        setMessage(Text.literal(label + ": " + format.apply(snap())));
    }

    @Override
    protected void applyValue() {
        int v = snap();
        if (v != current) {
            current = v;
            bumpAt = Gfx.now();
            onChange.accept(v);
        }
    }

    @Override
    public void renderWidget(DrawContext c, int mouseX, int mouseY, float delta) {
        float a = this.alpha;
        int x = getX(), y = getY(), w = getWidth();
        boolean hot = isHovered() || isFocused();
        grow += ((hot ? 1f : 0f) - grow) * 0.25f;
        Gfx.text(c, label, x, y + 1, Theme.alpha(Theme.mix(Theme.TEXT, Theme.GOLD_HI, grow), a), true);
        // the value pops when it changes
        String val = format.apply(snap());
        float bump = Motion.clamp01((Gfx.now() - bumpAt) / 260f);
        float vs = 1f + 0.22f * (float) Math.sin(bump * Math.PI) * (bump < 1 ? 1 : 0);
        float vw = Gfx.font().getWidth(val);
        Motion.pushScale(c, x + w - vw / 2f, y + 5, vs, vs);
        Gfx.text(c, val, x + w - Math.round(vw), y + 1, Theme.alpha(Theme.GREEN, a), true);
        Motion.pop(c);
        float ry = y + 14.5f, rh = 2.2f;
        for (int i = 1; i < 10; i++) Sdf.disc(c, x + w * i / 10f, ry + 5.2f, 0.55f, Theme.alpha(0x40FFFFFF, a));
        // the rail eases to the value instead of jumping (keyboard steps, resets)
        float target = (float) this.value;
        shown = Float.isNaN(shown) ? target : shown + (target - shown) * 0.35f;
        float p = shown;
        Gfx.bar(c, x, ry, w, rh, p, Theme.GOLD, a);
        float kx = x + p * w, ky = ry + rh / 2f, kr = 3.6f + 0.8f * grow + 0.6f * (float) Math.sin(bump * Math.PI) * (bump < 1 ? 1 : 0);
        Sdf.discGlow(c, kx, ky, kr, 5 + 2 * grow, Theme.alpha(0x66F2F2F2, a));
        if (grow > 0.05f) Sdf.discStroke(c, kx, ky, kr + 2 + Gfx.pulse(1200), 0.5f, Theme.alpha(Theme.alpha(0x66FFFFFF, grow), a));
        Sdf.disc(c, kx, ky, kr, Theme.alpha(0xFFFFFFFF, a));
        Sdf.discStroke(c, kx, ky, kr, 1.2f, Theme.alpha(Theme.GOLD, a));
        Sdf.disc(c, kx, ky, kr * 0.35f, Theme.alpha(Theme.GOLD, a));
    }
}
