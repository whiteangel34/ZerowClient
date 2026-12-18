package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.zerow.client.render.Sdf;

import java.util.function.BooleanSupplier;

/** Glass/gold button drawn with Zerow's SDF renderer. Input, focus and narration stay vanilla. */
public class ZButton extends ButtonWidget {
    public enum Style { GHOST, GOLD, DANGER, TAB, ROW }

    protected final Style style;
    private Icons icon;
    private BooleanSupplier selected = () -> false;
    private float hover;
    private long sheenAt;

    public ZButton(int x, int y, int w, int h, net.minecraft.text.Text text, Style style, PressAction onPress) {
        super(x, y, w, h, text, onPress, DEFAULT_NARRATION_SUPPLIER);
        this.style = style;
    }

    public ZButton icon(Icons icon) { this.icon = icon; return this; }
    public ZButton selected(BooleanSupplier s) { this.selected = s; return this; }

    @Override
    protected void drawIcon(DrawContext c, int mouseX, int mouseY, float delta) {
        boolean hot = this.active && (this.isHovered() || this.isFocused());
        if (hot && hover < 0.05f) sheenAt = Gfx.now();
        hover += ((hot ? 1f : 0f) - hover) * 0.3f;
        // buttons lift a touch on hover and a light sweeps across them once
        float lift = (style == Style.GOLD || style == Style.GHOST || style == Style.DANGER) && getWidth() > 30 ? hover * 0.8f : 0f;
        Motion.push(c, 0, -lift);
        paint(c, style, getX(), getY(), getWidth(), getHeight(), getMessage().getString(), icon, hover, this.active, selected.getAsBoolean(), this.alpha);
        float sp = (Gfx.now() - sheenAt) / 600f;
        if (sheenAt != 0 && sp <= 1 && style != Style.TAB) Gfx.sheen(c, getX(), getY(), getWidth(), getHeight(), sp, style == Style.GOLD ? 0x30FFFFFF : 0x18FFFFFF, this.alpha);
        Motion.pop(c);
    }

    /** Shared painter, also used to re-skin the vanilla pause-menu buttons. */
    public static void paint(DrawContext c, Style style, int x, int y, int w, int h, String label, Icons icon, float hover, boolean active, boolean sel, float a) {
        float r = Math.min(4.5f, h / 2f);
        switch (style) {
            case GOLD -> {
                Sdf.glow(c, x, y, w, h, r, 4 + 2 * hover, Theme.alpha(Theme.alpha(Theme.GOLD, 0.10f + 0.14f * hover), a));
                Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.mix(0xFFE4E4E4, 0xFFEEEEEE, hover), a), Theme.alpha(Theme.mix(0xFFCDCDCD, 0xFFD8D8D8, hover), a));
                Sdf.rect4(c, x, y, w, h * 0.55f, r, Theme.alpha(0x14FFFFFF, a), Theme.alpha(0x08FFFFFF, a), 0, 0);
                Sdf.rim(c, x, y, w, h, r, 0.8f, Theme.alpha(0x66FFFFFF, a), Theme.alpha(0x40FFFFFF, a), Theme.alpha(0x50808080, a), Theme.alpha(0x40FFFFFF, a));
                labelWithIcon(c, label, icon, x, y, w, h, Theme.alpha(0xFF1C1C1C, a), false);
            }
            case DANGER -> {
                if (hover > 0.02f) Sdf.glow(c, x, y, w, h, r, 6, Theme.alpha(Theme.alpha(Theme.RED, 0.35f * hover), a));
                Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.mix(0x66383838, 0xCC6A6A6A, hover), a), Theme.alpha(Theme.mix(0x55202020, 0xCC404040, hover), a));
                Sdf.rim(c, x, y, w, h, r, 0.9f, Theme.alpha(Theme.mix(0xAAFFFFFF, 0xFFFFFFFF, hover), a), Theme.alpha(0x88FFFFFF, a), Theme.alpha(0x55FFFFFF, a), Theme.alpha(0x88FFFFFF, a));
                labelWithIcon(c, label, icon, x, y, w, h, Theme.alpha(Theme.mix(Theme.RED, 0xFFFFFFFF, hover), a), true);
            }
            case TAB -> {
                if (sel) {
                    Sdf.glow(c, x, y, w, h, r, 6, Theme.alpha(0x30F2F2F2, a));
                    Sdf.rect4(c, x, y, w, h, r, Theme.alpha(0x66F2F2F2, a), Theme.alpha(0x14F2F2F2, a), Theme.alpha(0x08F2F2F2, a), Theme.alpha(0x40F2F2F2, a));
                    Sdf.rim(c, x, y, w, h, r, 0.9f, Theme.alpha(0xCCFFFFFF, a), Theme.alpha(0x40F2F2F2, a), Theme.alpha(0x20F2F2F2, a), Theme.alpha(0x80F2F2F2, a));
                    Sdf.glow(c, x - 4.5f, y + 4, 1.6f, h - 8, 0.8f, 3, Theme.alpha(Theme.GOLD, a));
                    Sdf.rect(c, x - 4.5f, y + 4, 1.6f, h - 8, 0.8f, Theme.alpha(Theme.GOLD_HI, a), Theme.alpha(Theme.GOLD, a));
                } else if (hover > 0.02f) {
                    Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.alpha(0x1CFFFFFF, hover), a), Theme.alpha(Theme.alpha(0x0AFFFFFF, hover), a));
                }
                boolean iconOnly = w < 40;
                float iconX = iconOnly ? x + w / 2f : x + 10.5f;
                Gfx.socket(c, iconX, y + h / 2f, iconOnly ? Math.min(w, h) * 0.42f : 6f, sel, a);
                if (icon != null) icon.draw(c, iconX, y + h / 2f, iconOnly ? Math.min(w, h) * 0.46f : 7.5f,
                        Theme.alpha(sel ? 0xFFFFFFFF : Theme.mix(Theme.GOLD, Theme.GOLD_HI, hover), a));
                if (!iconOnly) Gfx.text(c, label, x + 22, y + (h - 8) / 2, Theme.alpha(sel ? Theme.GOLD_HI : Theme.mix(Theme.MUTED, Theme.TEXT, hover), a), true);
            }
            case ROW -> {
                Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.mix(0x14FFFFFF, 0x26FFFFFF, hover), a), Theme.alpha(Theme.mix(0x0AFFFFFF, 0x16FFFFFF, hover), a));
                if (sel) {
                    Sdf.glow(c, x, y, w, h, r, 5, Theme.alpha(0x30F2F2F2, a));
                    Sdf.rim(c, x, y, w, h, r, 0.9f, Theme.alpha(Theme.GOLD_HI, a), Theme.alpha(0x99F2F2F2, a), Theme.alpha(0x55F2F2F2, a), Theme.alpha(0x99F2F2F2, a));
                }
                Gfx.text(c, Gfx.fit(label, w - 10), x + 6, y + (h - 8) / 2, Theme.alpha(sel ? Theme.GOLD_HI : Theme.TEXT, a), true);
            }
            default -> {
                if (hover > 0.02f) Sdf.glow(c, x, y, w, h, r, 5, Theme.alpha(Theme.alpha(0x40F2F2F2, hover), a));
                Sdf.rect(c, x, y, w, h, r, Theme.alpha(Theme.mix(0x992B2B2B, 0xDD404040, hover), a), Theme.alpha(Theme.mix(0x88202020, 0xDD2B2B2B, hover), a));
                Sdf.rim(c, x, y, w, h, r, 0.8f, Theme.alpha(Theme.mix(0x55FFFFFF, 0xEEFFFFFF, hover), a), Theme.alpha(Theme.mix(0x18FFFFFF, 0x66F2F2F2, hover), a),
                        Theme.alpha(Theme.mix(0x10FFFFFF, 0x44F2F2F2, hover), a), Theme.alpha(Theme.mix(0x22FFFFFF, 0x66F2F2F2, hover), a));
                int col = active ? Theme.mix(Theme.TEXT, Theme.GOLD_HI, hover) : Theme.DIM;
                labelWithIcon(c, label, icon, x, y, w, h, Theme.alpha(col, a), true);
            }
        }
    }

    /** Icon + label, centred together; icon only when there is no label. */
    static void labelWithIcon(DrawContext c, String label, Icons icon, int x, int y, int w, int h, int color, boolean shadow) {
        if (icon == null) { centered(c, Gfx.fit(label, w - 6), x, y, w, h, color, shadow); return; }
        float is = Math.min(9f, h * 0.55f);
        if (label.isEmpty()) { icon.draw(c, x + w / 2f, y + h / 2f, is, color); return; }
        String l = Gfx.fit(label, w - 18);
        int tw = Gfx.font().getWidth(l);
        float total = is + 4 + tw;
        float sx = x + (w - total) / 2f;
        icon.draw(c, sx + is / 2f, y + h / 2f, is, color);
        Gfx.text(c, l, Math.round(sx + is + 4), y + (h - 8) / 2, color, shadow);
    }

    static void outline(DrawContext c, int x, int y, int w, int h, int color) {
        Sdf.rim(c, x, y, w, h, Math.min(4.5f, h / 2f), 0.9f, color, color, color, color);
    }

    static void centered(DrawContext c, String s, int x, int y, int w, int h, int color, boolean shadow) {
        Gfx.text(c, s, x + (w - Gfx.font().getWidth(s)) / 2, y + (h - 8) / 2, color, shadow);
    }
}
