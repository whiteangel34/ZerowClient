package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;


import net.zerow.client.render.Sdf;

import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** Label on the left, animated gold switch on the right. */
public class ZToggle extends ZButton {
    private final BooleanSupplier get;
    private float knob, hov;
    private boolean last;
    private long flippedAt;
    private final String hint;

    public ZToggle(int x, int y, int w, String label, String hint, BooleanSupplier get, Consumer<Boolean> set) {
        super(x, y, w, 16, net.minecraft.text.Text.literal(label), Style.GHOST, b -> set.accept(!get.getAsBoolean()));
        this.get = get;
        this.hint = hint == null ? "" : hint;
        this.knob = get.getAsBoolean() ? 1 : 0;
    }

    @Override
    protected void drawIcon(DrawContext c, int mouseX, int mouseY, float delta) {
        float a = this.alpha;
        boolean on = get.getAsBoolean();
        if (on != last) { last = on; flippedAt = Gfx.now(); }
        float prevKnob = knob;
        knob += ((on ? 1f : 0f) - knob) * 0.25f;
        float speed = Math.abs(knob - prevKnob);
        int x = getX(), y = getY(), w = getWidth(), h = getHeight();
        boolean hot = isHovered() || isFocused();
        hov += ((hot ? 1f : 0f) - hov) * 0.25f;
        if (hov > 0.02f) Sdf.rect(c, x - 3, y, w + 6, h, 4, Theme.alpha(Theme.alpha(0x12FFFFFF, hov), a), Theme.alpha(Theme.alpha(0x08FFFFFF, hov), a));
        Gfx.text(c, Gfx.fit(getMessage().getString(), w - 40), Math.round(x + hov), y + 4, Theme.alpha(Theme.mix(Theme.TEXT, Theme.GOLD_HI, hov), a), true);
        float sw = 22, sh = 11, sx = x + w - sw, sy = y + (h - sh) / 2f;
        if (knob > 0.05f) Sdf.glow(c, sx, sy, sw, sh, sh / 2f, 5, Theme.alpha(Theme.alpha(Theme.GOLD, 0.14f * knob), a));
        Sdf.rect(c, sx, sy, sw, sh, sh / 2f, Theme.alpha(Theme.mix(0x40FFFFFF, 0xFFDADADA, knob), a), Theme.alpha(Theme.mix(0x26FFFFFF, 0xFFC4C4C4, knob), a));
        Sdf.rim(c, sx, sy, sw, sh, sh / 2f, 0.7f, Theme.alpha(Theme.mix(0x44FFFFFF, 0x77FFFFFF, knob), a), Theme.alpha(0x22FFFFFF, a), Theme.alpha(0x22000000, a), Theme.alpha(0x22FFFFFF, a));
        float kx = sx + sh / 2f + (sw - sh) * knob, ky = sy + sh / 2f;
        // flip flash: a ring bursts from the knob
        float fp = Motion.clamp01((Gfx.now() - flippedAt) / 400f);
        if (fp < 1 && flippedAt != 0) Sdf.discStroke(c, kx, ky, 4 + 7 * Motion.outCubic(fp), 0.6f, Theme.alpha(0xAAFFFFFF, a * (1 - fp)));
        // the knob stretches while it travels (squash and stretch)
        float kr = sh / 2f - 1.3f, stretch = Math.min(4f, speed * 40f);
        Sdf.glow(c, kx - kr - stretch / 2f, ky - kr + 0.6f, 2 * kr + stretch, 2 * kr, kr, 2.5f, Theme.alpha(0x66000000, a));
        Sdf.rect(c, kx - kr - stretch / 2f, ky - kr, 2 * kr + stretch, 2 * kr, kr, Theme.alpha(Theme.mix(0xFFD0D0D0, 0xFFFFFFFF, knob), a), Theme.alpha(Theme.mix(0xFFC0C0C0, 0xFFF0F0F0, knob), a));
    }

    public String hint() { return hint; }
}
