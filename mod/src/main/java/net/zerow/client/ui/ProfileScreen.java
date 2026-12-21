package net.zerow.client.ui;

import com.google.gson.JsonObject;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;
import net.zerow.client.ZerowMod;
import net.zerow.client.link.Bridge;
import net.zerow.client.perf.Stats;
import net.zerow.client.render.Sdf;

import java.lang.management.ManagementFactory;
import java.util.UUID;

/** Profile page: big 3D head that follows the cursor, account details and play stats. */
public class ProfileScreen extends Screen {
    private final Screen parent;
    private int px, py, pw, ph;
    private long openedAt;

    public ProfileScreen(Screen parent) {
        super(Text.literal("Profile"));
        this.parent = parent;
    }

    @Override
    protected void init() {
        openedAt = Gfx.now();
        pw = Math.min(320, width - 20);
        ph = Math.min(190, height - 20);
        px = (width - pw) / 2;
        py = (height - ph) / 2;
        int bw = (pw - 130) / 2 - 3;
        int by = py + ph - 28;
        if (Bridge.connected()) {
            Motion.enter(addDrawableChild(new ZButton(px + 128, by, bw - 4, 18, Text.literal("Open launcher"), ZButton.Style.GOLD, b -> {
                JsonObject m = new JsonObject();
                m.addProperty("type", "openLauncher");
                m.addProperty("page", "settings");
                Bridge.send(m);
            })), openedAt, 520, 420, 0, 10, 0.9f);
        }
        Motion.enter(addDrawableChild(new ZButton(px + pw - 10 - bw, by, bw, 18, Text.literal("Back"), ZButton.Style.GHOST, b -> close())), openedAt, 580, 420, 0, 10, 0.9f);
    }

    /** Outside a world: the animated ZerowClient background (fading in), like the title screen. */
    @Override
    public void renderBackground(DrawContext c, int mouseX, int mouseY, float delta) {
        if (client != null && client.world != null) {
            super.renderBackground(c, mouseX, mouseY, delta);
            net.zerow.client.render.Fx.backdrop(c, 0);
            net.zerow.client.render.Fx.bloom(0.26f);
            return;
        }
        Sdf.rect(c, 0, 0, width, height, 0, 0xFF000000, 0xFF000000);
        if (net.zerow.client.ZerowConfig.INSTANCE.titleBackground) Sdf.background(c, width, height, 1f);
        Sdf.rect(c, 0, 0, width, height, 0, Theme.alpha(0x66000000, Motion.outCubic(Motion.p(openedAt, 0, 400))), Theme.alpha(0x99000000, Motion.outCubic(Motion.p(openedAt, 0, 400))));
        net.zerow.client.render.Fx.backdrop(c, 0);
        net.zerow.client.render.Fx.bloom(0.26f);
    }

    @Override
    public void close() {
        if (client != null) client.setScreen(parent);
    }

    @Override
    public void render(DrawContext c, int mouseX, int mouseY, float delta) {
        long t = Gfx.now();
        float op = Motion.p(openedAt, 0, 480), a = Motion.outCubic(op * 1.5f);
        float zoom = Motion.lerp(0.9f, 1f, Motion.outBack(op));
        Motion.pushScale(c, px + pw / 2f, py + ph / 2f, zoom, zoom);
        Sdf.glow(c, px, py, pw, ph, 10, 14, Theme.alpha(0x18F2F2F2, a));
        Gfx.glass(c, px, py, pw, ph, 10, a, Theme.GLASS);
        Gfx.brackets(c, px, py, pw, ph, 8, Theme.alpha(Theme.GOLD, a));

        // head column: the hexagon spins in, rings open out, then a scan line passes over the head now and then
        float hx = px + 62, hy = py + ph / 2f - 4 + (float) Math.sin(t / 1300.0) * 1.2f;
        float hp = Motion.p(openedAt, 100, 700), he = Motion.outBack(hp), ha = a * Motion.outCubic(hp * 1.4f);
        var m = c.getMatrices();
        m.pushMatrix();
        m.translate(hx, hy);
        m.rotate((1 - he) * -1.4f);
        m.scale(Math.max(0.01f, he), Math.max(0.01f, he));
        Sdf.hexGlow(c, 0, 0, 54, 12, Theme.alpha(0x30F2F2F2, ha * (0.75f + 0.25f * Gfx.pulse(3000))));
        Sdf.hex(c, 0, 0, 54, Theme.alpha(0x40F2F2F2, ha), Theme.alpha(0x10F2F2F2, ha));
        Sdf.hexStroke(c, 0, 0, 54, 1.1f, Theme.alpha(0xEEFFFFFF, ha), Theme.alpha(0x66F2F2F2, ha));
        m.popMatrix();
        float rp = Motion.outBack(Motion.p(openedAt, 250, 650));
        Gfx.ring(c, hx, hy, 47 * rp, 48, 0.5f, (t % 9000) / 9000f * 6.2832f, 1.0f, Theme.alpha(0xAAF2F2F2, ha));
        Gfx.ring(c, hx, hy, 42 * rp, 3, 0.2f, -(t % 4000) / 4000f * 6.2832f - (1 - rp) * 5, 1.8f, Theme.alpha(0xCCFFFFFF, ha));
        float yaw = (float) Math.max(-1.1, Math.min(1.1, (mouseX - hx) / 90.0));
        float pitch = (float) Math.max(-0.45, Math.min(0.75, 0.2 + (mouseY - hy) / 160.0));   // up when the cursor is above
        float[] look = Head3D.follow(this, yaw, pitch);
        float headIn = Motion.outBack(Motion.p(openedAt, 300, 600));
        Head3D.draw(c, Textures.skin(), Textures.skinHeight(), hx, hy, 46 * headIn, look[0] + (1 - headIn) * 2.5f, look[1], ha);
        float sc = ((t - openedAt) % 4500) / 1100f;
        if (sc <= 1 && t - openedAt > 900) {
            float sy = hy - 40 + 80 * Motion.inOutCubic(sc), sa = a * (float) Math.sin(sc * Math.PI);
            Sdf.glow(c, hx - 36, sy - 0.4f, 72, 0.8f, 0.4f, 4, Theme.alpha(0x55FFFFFF, sa));
            Sdf.rect4(c, hx - 36, sy - 0.4f, 36, 0.8f, 0.4f, Theme.alpha(0x00FFFFFF, sa), Theme.alpha(0xDDFFFFFF, sa), Theme.alpha(0xDDFFFFFF, sa), Theme.alpha(0x00FFFFFF, sa));
            Sdf.rect4(c, hx, sy - 0.4f, 36, 0.8f, 0.4f, Theme.alpha(0xDDFFFFFF, sa), Theme.alpha(0x00FFFFFF, sa), Theme.alpha(0x00FFFFFF, sa), Theme.alpha(0xDDFFFFFF, sa));
        }

        // logo, top right: fades in, light sweeps over it
        float lp = Motion.p(openedAt, 200, 500);
        Textures.drawLogo(c, px + pw - 30, py + 14 + 4 * (1 - Motion.outCubic(lp)), 40, Theme.alpha(0xCCFFFFFF, a * lp));
        float sw = ((t - openedAt) % 5000) / 1200f;
        if (sw <= 1 && lp >= 1) Textures.drawLogo(c, px + pw - 30, py + 14, 40, Theme.alpha(0xFFFFFFFF, a), -0.4f + sw * 1.8f);

        // details column: name types in, lines cascade in from the right
        int tx = px + 128, ty = py + 14;
        String name = client.getSession().getUsername();
        UUID uuid = client.getSession().getUuidOrNull();
        String acc = System.getProperty("zerow.account", "");
        float d0 = Motion.outCubic(Motion.p(openedAt, 180, 380));
        Gfx.textScaled(c, "PLAYER PROFILE", tx + 10 * (1 - d0), ty, 0.7f, Theme.alpha(Theme.GOLD, a * d0), false);
        float np = Motion.p(openedAt, 240, 520);
        String typed = name.substring(0, Math.round(name.length() * np));
        Gfx.textScaled(c, typed, tx, ty + 9, 2f, Theme.alpha(Theme.TEXT, a), true);
        if (np > 0 && np < 1) {
            float cw = Gfx.font().getWidth(typed) * 2f;
            Sdf.rect(c, tx + cw + 1, ty + 9, 1.5f, 15, 0.4f, Theme.alpha(0xEEFFFFFF, a), Theme.alpha(0xEEFFFFFF, a));
        }
        float d1 = Motion.outCubic(Motion.p(openedAt, 420, 380));
        Gfx.textScaled(c, "msa".equals(acc) ? "Microsoft account" : "offline".equals(acc) ? "Offline account" : "Account", tx + 10 * (1 - d1), ty + 30, 1f, Theme.alpha(Theme.MUTED, a * d1), false);
        float d2 = Motion.outCubic(Motion.p(openedAt, 470, 380));
        if (uuid != null) Gfx.textScaled(c, uuid.toString(), tx + 10 * (1 - d2), ty + 42, 0.65f, Theme.alpha(Theme.DIM, a * d2), false);

        int ry = ty + 56;
        row(c, tx, ry, "Total playtime", fmt(Long.getLong("zerow.playtime", 0L) + session()), 0, a);
        row(c, tx, ry + 13, "This session", fmt(session()), 1, a);
        row(c, tx, ry + 26, "FPS now", Stats.lastFps + " · 1% low " + Stats.lastLow1, 2, a);
        row(c, tx, ry + 39, "Client", "ZerowClient " + ZerowMod.VERSION, 3, a);
        Motion.pop(c);

        super.render(c, mouseX, mouseY, delta);
    }

    private void row(DrawContext c, int x, int y, String k, String v, int i, float a) {
        float rp = Motion.outCubic(Motion.p(openedAt, 500 + i * 60, 420));
        if (rp <= 0) return;
        float off = 12 * (1 - rp), ra = a * rp;
        row(c, x, y, k, v, off, ra, rp);
    }

    private void row(DrawContext c, int x, int y, String k, String v, float off, float a, float line) {
        int w = pw - (x - px) - 12;
        Gfx.textScaled(c, k, x + off, y, 1f, Theme.alpha(Theme.MUTED, a), false);
        Gfx.textScaled(c, v, x + w - Gfx.font().getWidth(v) + off, y, 1f, Theme.alpha(Theme.GREEN, a), false);
        Sdf.rect4(c, x, y + 10, w * line, 0.7f, 0.35f, Theme.alpha(0x26FFFFFF, a), Theme.alpha(0x08FFFFFF, a), Theme.alpha(0x08FFFFFF, a), Theme.alpha(0x26FFFFFF, a));
    }

    private static long session() {
        return ManagementFactory.getRuntimeMXBean().getUptime();
    }

    private static String fmt(long ms) {
        long m = ms / 60000;
        return m >= 60 ? (m / 60) + " h " + (m % 60) + " min" : m + " min";
    }
}
