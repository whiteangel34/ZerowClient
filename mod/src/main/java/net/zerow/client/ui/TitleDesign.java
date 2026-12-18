package net.zerow.client.ui;

import net.minecraft.SharedConstants;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ClickableWidget;
import net.minecraft.client.gui.widget.TextIconButtonWidget;
import net.minecraft.text.Text;
import net.minecraft.text.TranslatableTextContent;
import net.zerow.client.ZerowMod;
import net.zerow.client.render.Sdf;

import java.util.List;
import java.util.Map;

/**
 * The ZerowClient title screen design: winged-padlock logo with bloom and reactor rings,
 * a light horizon under it, Zerow glass buttons with icons, and a clean footer.
 * The buttons themselves stay vanilla (same actions); this only draws their new look.
 */
public final class TitleDesign {
    private TitleDesign() {}

    private static final float LOGO_ASPECT = 380f / 905f;

    /** Intro timeline: start time and speed (first launch plays it in full, later quicker). */
    private static long intro;
    private static float speed = 1f;
    private static boolean playedOnce;
    private static final Map<ClickableWidget, Long> sheenAt = new java.util.IdentityHashMap<>();

    public static void startIntro(long now) {
        intro = now;
        speed = playedOnce ? 1.7f : 1f;
        playedOnce = true;
    }

    /** Progress 0..1 of an intro step (times in ms at full speed). */
    public static float ip(float delay, float dur) {
        if (intro == 0) return 0f;
        return Motion.p(intro, delay / speed, dur / speed);
    }

    public static long introStart() { return intro; }
    public static float introSpeed() { return speed; }

    /** Background opacity during the intro. */
    public static float backgroundAlpha() { return intro == 0 ? 0f : Motion.outCubic(ip(0, 900)); }

    public static void draw(DrawContext c, int width, int height, List<ClickableWidget> buttons, Map<ClickableWidget, Float> hovers, float a) {
        if (a <= 0.01f || intro == 0) return;
        long t = Gfx.now();

        // ---- boot scan: a line of light sweeps down the screen once
        float scan = ip(0, 1000);
        if (scan > 0 && scan < 1) {
            float sy = Motion.inOutCubic(scan) * height;
            float sa = a * (float) Math.sin(scan * Math.PI);
            Sdf.glow(c, 0, sy - 0.5f, width, 1f, 0.5f, 10, Theme.alpha(0x55FFFFFF, sa));
            Sdf.rect4(c, 0, sy - 0.4f, width / 2f, 0.8f, 0.4f, Theme.alpha(0x00FFFFFF, sa), Theme.alpha(0xEEFFFFFF, sa), Theme.alpha(0xEEFFFFFF, sa), Theme.alpha(0x00FFFFFF, sa));
            Sdf.rect4(c, width / 2f, sy - 0.4f, width / 2f, 0.8f, 0.4f, Theme.alpha(0xEEFFFFFF, sa), Theme.alpha(0x00FFFFFF, sa), Theme.alpha(0x00FFFFFF, sa), Theme.alpha(0xEEFFFFFF, sa));
        }

        // ---- logo block, sized to the space above the first button
        int buttonsTop = height;
        for (ClickableWidget b : buttons) if (b.visible) buttonsTop = Math.min(buttonsTop, b.getY());
        float top = 33;
        float maxH = Math.max(24, buttonsTop - 14 - top);
        float logoW = Math.min(width * 0.56f, maxH / LOGO_ASPECT);
        float logoH = logoW * LOGO_ASPECT;
        float cx = width / 2f, cy = top + logoH / 2f;

        float lp = ip(200, 900);                                   // logo arrives
        float la = a * Motion.outCubic(lp * 1.4f);
        float bob = (float) Math.sin(t / 1100.0) * 1.1f * Motion.outCubic(ip(1100, 800));
        float rcy = cy + logoH * 0.1f + bob;
        float spin = (t % 40000) / 40000f * 6.2832f;
        float pulse = Gfx.pulse(5200);

        // rings and light expand out of the padlock
        float rp = Motion.outBack(ip(400, 900)), ra = a * Motion.outCubic(ip(400, 600));
        Sdf.discGlow(c, cx, rcy, logoH * 0.22f * rp, logoH * 0.35f, Theme.alpha(0x22FFFFFF, ra * (0.7f + 0.3f * pulse)));
        Sdf.ring(c, cx, rcy, logoH * 0.62f * rp, 0.8f, 96, 0.4f, spin, Theme.alpha(0x30FFFFFF, ra));
        Sdf.ring(c, cx, rcy, logoH * 0.52f * rp, 1.4f, 3, 0.18f, -spin * 2.5f - (1 - rp) * 4, Theme.alpha(0x55FFFFFF, ra));
        // points of light orbiting on the outer ring
        for (int i = 0; i < 3; i++) {
            double ang = t / (2600.0 + i * 900) * (i % 2 == 0 ? 1 : -1) + i * 2.1;
            float or = logoH * 0.62f * rp;
            float ox = cx + (float) Math.cos(ang) * or, oy = rcy + (float) Math.sin(ang) * or;
            Sdf.discGlow(c, ox, oy, 0.7f, 3, Theme.alpha(0x99FFFFFF, ra));
            Sdf.disc(c, ox, oy, 0.6f, Theme.alpha(0xFFFFFFFF, ra));
        }

        // the wings unfold: wide-from-narrow with a little overshoot, dropping into place
        float sx = Motion.lerp(0.35f, 1f, Motion.outBack(lp)), sy = Motion.lerp(0.9f, 1f, Motion.outCubic(lp));
        float ly0 = cy + bob - 8 * (1 - Motion.outCubic(lp));
        Motion.pushScale(c, cx, ly0, sx, sy);
        float flash = ip(950, 700);
        float bloom = (0.6f + 0.4f * pulse) + (flash > 0 && flash < 1 ? 2.2f * (1 - flash) : 0);
        Textures.drawLogo(c, cx, ly0, logoW * (1.035f + 0.03f * (1 - Motion.outCubic(flash))), Theme.alpha(0x30FFFFFF, la * Math.min(1f, bloom)));
        if (flash > 0 && flash < 1) Textures.drawLogo(c, cx, ly0, logoW * 1.08f, Theme.alpha(0x40FFFFFF, la * (1 - flash)));
        Textures.drawLogo(c, cx, ly0, logoW, Theme.alpha(0xFFE2E2E2, la));
        // a light sweeps across the logo every 7 s (and once when it lands)
        float sweep = ((t - intro - 1000 / speed) % 7000) / 1500f;
        if (t - intro > 1000 / speed && sweep <= 1f) {
            float band = -0.4f + sweep * 1.8f;
            Textures.drawLogo(c, cx, ly0, logoW * 1.06f, Theme.alpha(0x55FFFFFF, la), band);
            Textures.drawLogo(c, cx, ly0, logoW, Theme.alpha(0xFFFFFFFF, la), band);
        }
        Motion.pop(c);

        // light horizon under the logo: draws outward from the centre
        float ly = cy + logoH / 2f + 4;
        float lw = Math.min(width * 0.7f, logoW * 1.25f) * Motion.outCubic(ip(800, 600));
        float lia = a * Motion.outCubic(ip(800, 300));
        if (lw > 1) {
            Sdf.glow(c, cx - lw / 2f, ly, lw, 0.8f, 0.4f, 4, Theme.alpha(0x30FFFFFF, lia));
            Sdf.rect4(c, cx - lw / 2f, ly, lw / 2f, 0.8f, 0.4f, Theme.alpha(0x00FFFFFF, lia), Theme.alpha(0xDDFFFFFF, lia), Theme.alpha(0xDDFFFFFF, lia), Theme.alpha(0x00FFFFFF, lia));
            Sdf.rect4(c, cx, ly, lw / 2f, 0.8f, 0.4f, Theme.alpha(0xDDFFFFFF, lia), Theme.alpha(0x00FFFFFF, lia), Theme.alpha(0x00FFFFFF, lia), Theme.alpha(0xDDFFFFFF, lia));
            // two sparks running out from the centre
            float run = (t % 4200) / 4200f;
            float sa = lia * (float) Math.sin(run * Math.PI);
            Sdf.discGlow(c, cx + lw / 2f * run, ly + 0.4f, 0.8f, 4, Theme.alpha(0x99FFFFFF, sa));
            Sdf.discGlow(c, cx - lw / 2f * run, ly + 0.4f, 0.8f, 4, Theme.alpha(0x99FFFFFF, sa));
        }

        // tagline types itself in
        String tag = "PERFORMANCE CLIENT  ·  MINECRAFT " + SharedConstants.getGameVersion().name();
        float tw = Gfx.font().getWidth(tag) * 0.62f;
        float tp = ip(1100, 650);
        if (buttonsTop - ly >= 12 && tp > 0) {
            int n = Math.round(tag.length() * tp);
            Gfx.textScaled(c, tag.substring(0, n), cx - tw / 2f, ly + 4, 0.62f, Theme.alpha(Theme.MUTED, a), false);
            if (tp < 1) {
                float cw = Gfx.font().getWidth(tag.substring(0, n)) * 0.62f;
                Sdf.rect(c, cx - tw / 2f + cw + 0.5f, ly + 4, 2.5f, 5, 0.3f, Theme.alpha(0xCCFFFFFF, a), Theme.alpha(0xCCFFFFFF, a));
            }
        }

        // ---- buttons cascade in, top to bottom, left to right
        List<ClickableWidget> order = new java.util.ArrayList<>(buttons);
        order.removeIf(b -> !b.visible);
        order.sort((p1, p2) -> p1.getY() != p2.getY() ? Integer.compare(p1.getY(), p2.getY()) : Integer.compare(p1.getX(), p2.getX()));
        for (int i = 0; i < order.size(); i++) {
            ClickableWidget b = order.get(i);
            float bp = ip(900 + i * 70, 480);
            if (bp <= 0) continue;
            float ba = a * Motion.outCubic(bp * 1.2f);
            boolean hot = b.active && (b.isHovered() || b.isFocused());
            float hv = hovers.getOrDefault(b, 0f);
            if (hot && hv < 0.05f) sheenAt.put(b, t);               // hover starts: one sheen sweep
            hv += ((hot ? 1f : 0f) - hv) * 0.25f;
            hovers.put(b, hv);
            String key = key(b.getMessage());
            ZButton.Style st = key.equals("menu.singleplayer") ? ZButton.Style.GOLD : key.equals("menu.quit") ? ZButton.Style.DANGER : ZButton.Style.GHOST;
            boolean iconOnly = b instanceof TextIconButtonWidget || b.getWidth() <= 24;
            String label = iconOnly ? "" : b.getMessage().getString();
            int x = b.getX(), y = b.getY(), w = b.getWidth(), h = b.getHeight();
            float rise = 12 * (1 - Motion.outCubic(bp));
            Motion.pushScale(c, x + w / 2f, y + h / 2f, Motion.lerp(0.94f, 1f, Motion.outBack(bp)), 1f);
            c.getMatrices().translate(0, rise - hv);              // big buttons lift a little on hover
            ZButton.paint(c, st, x, y, w, h, label, Icons.forVanilla(b.getMessage()), hv, b.active, false, ba);
            // sheen: on hover, and every 6 s across the main button
            Long hs = sheenAt.get(b);
            float sp = hs != null ? (t - hs) / 650f : 2f;
            if (sp > 1 && st == ZButton.Style.GOLD && bp >= 1) sp = ((t - intro) % 6000) / 900f;
            if (sp >= 0 && sp <= 1) Gfx.sheen(c, x, y, w, h, sp, st == ZButton.Style.GOLD ? 0x99FFFFFF : 0x40FFFFFF, ba);
            if (!iconOnly && w >= 150) {
                // chevron on the right of the wide buttons, slides in on hover and nudges forward
                float nudge = hv * (2 + (float) Math.sin(t / 180.0) * 0.8f);
                int col = Theme.alpha(st == ZButton.Style.GOLD ? 0xFF1B1B1B : Theme.TEXT, ba * (0.35f + 0.65f * hv));
                Icons.NEXT.draw(c, x + w - 10 + nudge, y + h / 2f, 8, col);
            }
            Motion.pop(c);
        }

        // ---- footer: rule draws out, then the text types in
        float fp = ip(1300, 600);
        float free = width - Gfx.font().getWidth("Copyright Mojang AB. Do not distribute!") - 2 - 4 - 8;
        String mc = SharedConstants.getGameVersion().name();
        String left = "MINECRAFT " + mc + "  ·  FABRIC  ·  ZEROWCLIENT " + ZerowMod.VERSION;
        if (Gfx.font().getWidth(left) * 0.72f > free) left = "ZEROWCLIENT " + ZerowMod.VERSION + "  ·  " + mc;
        if (Gfx.font().getWidth(left) * 0.72f > free) left = "ZEROW " + ZerowMod.VERSION;
        if (fp > 0) {
            Gfx.textScaled(c, left.substring(0, Math.round(left.length() * fp)), 4, height - 9, 0.72f, Theme.alpha(Theme.MUTED, a), false);
            Sdf.rect4(c, 4, height - 12.5f, Math.min(width * 0.3f, 160) * Motion.outCubic(fp), 0.6f, 0.3f, Theme.alpha(0x66FFFFFF, a), Theme.alpha(0x00FFFFFF, a), Theme.alpha(0x00FFFFFF, a), Theme.alpha(0x66FFFFFF, a));
        }
    }

    /** Darkens the vanilla panorama when the animated background is turned off. */
    public static void darkenPanorama(DrawContext c, int width, int height) {
        Sdf.rect(c, 0, 0, width, height, 0, 0x88000000, 0xC0000000);
    }

    private static String key(Text t) {
        return t.getContent() instanceof TranslatableTextContent tc ? tc.getKey() : "";
    }

    static MinecraftClient mc() { return MinecraftClient.getInstance(); }
}
