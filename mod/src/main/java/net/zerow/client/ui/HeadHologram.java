package net.zerow.client.ui;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.zerow.client.perf.Culling;
import net.zerow.client.perf.Stats;
import net.zerow.client.render.Sdf;
import org.joml.Matrix3x2fStack;

import java.util.Locale;

/**
 * The centre of the pause screen: a large 3D head floating over a holographic pedestal,
 * inside spinning reactor rings, with a scan line and live telemetry. Click it to open the profile.
 */
public class HeadHologram extends ZButton {
    private final float size;      // cube edge in GUI pixels
    private final float ringR;
    private float hot;

    public HeadHologram(int cx, int cy, float size, float ringR, Screen parent) {
        super(Math.round(cx - ringR), Math.round(cy - ringR), Math.round(ringR * 2), Math.round(ringR * 2),
                net.minecraft.text.Text.literal("Profile"), Style.GHOST,
                b -> MinecraftClient.getInstance().setScreen(new ProfileScreen(parent)));
        this.size = size;
        this.ringR = ringR;
    }

    @Override
    protected void drawIcon(DrawContext c, int mouseX, int mouseY, float delta) {
        boolean over = isHovered() || isFocused();
        hot += ((over ? 1f : 0f) - hot) * 0.2f;
        float cx = getX() + getWidth() / 2f, cy = getY() + getHeight() / 2f;
        long t = Gfx.now();
        float bob = (float) Math.sin(t / 1100.0) * 1.6f;
        float spin = (t % 12000) / 12000f * 6.2832f * (1 + hot);

        // holographic pedestal: flattened rings and a light cone under the head
        float py = cy + ringR * 0.78f;
        Matrix3x2fStack m = c.getMatrices();
        m.pushMatrix();
        m.translate(cx, py);
        m.scale(1f, 0.26f);
        Sdf.discGlow(c, 0, 0, ringR * 0.55f, 10, 0x40F2F2F2);
        Sdf.ring(c, 0, 0, ringR * 0.92f, 1.6f, 48, 0.55f, spin * 0.5f, 0x88F2F2F2);
        Sdf.ring(c, 0, 0, ringR * 0.70f, 2.4f, 0, 1f, 0, 0x55F2F2F2);
        Sdf.ring(c, 0, 0, ringR * 0.45f, 1.2f, 6, 0.7f, -spin, 0xAAFFFFFF);
        m.popMatrix();
        Sdf.rect4(c, cx - ringR * 0.42f, cy - size * 0.2f, ringR * 0.84f, py - (cy - size * 0.2f), ringR * 0.3f,
                0x00F2F2F2, 0x00F2F2F2, 0x26F2F2F2, 0x26F2F2F2);

        // reactor rings around the head
        Sdf.discGlow(c, cx, cy, size * 0.62f, 12 + 6 * hot, Theme.alpha(0x28F2F2F2, 1));
        Gfx.ring(c, cx, cy, ringR * 0.98f, 72, 0.45f, spin * 0.35f, 0.9f, 0x66F2F2F2);
        Gfx.ring(c, cx, cy, ringR * 0.88f, 3, 0.22f, -spin * 0.8f, 2.2f, Theme.mix(0xCCF2F2F2, 0xFFFFFFFF, hot));
        Sdf.arc(c, cx, cy, ringR * 0.80f, 1.0f, spin * 1.3f, 4.4f, 0x99FFFFFF);
        Gfx.ring(c, cx, cy, ringR * 0.72f, 24, 0.5f, spin, 1.0f, 0x55F2F2F2);

        // the head itself
        // looks at the cursor: up when it is above, down when below (positive pitch shows the top of the head)
        float yaw = (float) Math.max(-1.0, Math.min(1.0, (mouseX - cx) / (ringR * 3.0))) * 0.9f + (float) Math.sin(t / 3000.0) * 0.12f;
        float pitch = (float) Math.max(-0.45, Math.min(0.7, 0.18 + (mouseY - cy) / (ringR * 4.0)));
        float[] look = Head3D.follow(this, yaw, pitch);
        Head3D.draw(c, Textures.skin(), Textures.skinHeight(), cx, cy + bob, size, look[0], look[1], 1f);

        // scan line sweeping over the head
        float phase = (t % 3200) / 3200f;
        if (phase < 0.75f) {
            float sy = cy - size * 0.75f + phase / 0.75f * size * 1.5f + bob;
            float half = size * 0.72f;
            Sdf.glow(c, cx - half, sy - 0.3f, half * 2, 0.6f, 0.3f, 3, 0x40FFFFFF);
            Sdf.rect4(c, cx - half, sy - 0.3f, half * 2, 0.6f, 0.3f, 0x00FFFFFF, 0xCCFFFFFF, 0xCCFFFFFF, 0x00FFFFFF);
        }

        // tick marks at 4 compass points
        for (int i = 0; i < 4; i++) {
            float a = (float) (Math.PI / 2 * i);
            float r0 = ringR * 1.02f, r1 = ringR * 1.10f;
            Sdf.line(c, cx + (float) Math.cos(a) * r0, cy + (float) Math.sin(a) * r0, cx + (float) Math.cos(a) * r1, cy + (float) Math.sin(a) * r1, 0.9f, Theme.GOLD);
        }
    }

    /** Name plate and telemetry under the hologram (drawn by the pause menu, outside the button). */
    public static void plate(DrawContext c, float cx, float top, float maxW) {
        MinecraftClient mc = MinecraftClient.getInstance();
        String name = mc.getSession().getUsername();
        float scale = Gfx.font().getWidth(name) * 1.5f <= maxW ? 1.5f : 1f;
        float nw = Gfx.font().getWidth(name) * scale;
        Gfx.textScaled(c, name, cx - nw / 2f, top, scale, Theme.TEXT, true);
        String acc = System.getProperty("zerow.account", "");
        String kind = "msa".equals(acc) ? "MICROSOFT" : "offline".equals(acc) ? "OFFLINE" : "PLAYER";
        String where = mc.getServer() != null && mc.getServer().isRemote() ? "HOSTING FOR FRIENDS"
                : mc.isInSingleplayer() ? "SINGLEPLAYER"
                : net.zerow.client.link.Friends.joinedHost() != null ? ("IN " + net.zerow.client.link.Friends.joinedHost() + "'S WORLD").toUpperCase(Locale.ROOT)
                : mc.getCurrentServerEntry() != null ? mc.getCurrentServerEntry().address.toUpperCase(Locale.ROOT) : "";
        String sub = kind + (where.isEmpty() ? "" : "  ·  " + where);
        sub = Gfx.fit(sub, Math.round(maxW / 0.7f));
        float sw = Gfx.font().getWidth(sub) * 0.7f;
        Gfx.textScaled(c, sub, cx - sw / 2f, top + 9 * scale + 2, 0.7f, Theme.GOLD, false);

        // telemetry chips
        Runtime rt = Runtime.getRuntime();
        int ping = -1;   // on a real server the ping replaces the culling counter
        if (mc.getNetworkHandler() != null && mc.player != null && !mc.isIntegratedServerRunning()) {
            var entry = mc.getNetworkHandler().getPlayerListEntry(mc.player.getUuid());
            if (entry != null) ping = entry.getLatency();
        }
        String[][] chips = {
                {"FPS", String.valueOf(mc.getCurrentFps())},
                {"1% LOW", String.valueOf(Stats.lastLow1)},
                {"RAM", String.format(Locale.ROOT, "%.1fG", (rt.totalMemory() - rt.freeMemory()) / 1073741824.0)},
                ping >= 0 ? new String[]{"PING", ping + "ms"} : new String[]{"CULLED", String.valueOf(Culling.culledLastSecond())},
        };
        float chipH = 16, gap = 4;
        float[] widths = new float[chips.length];
        float total = 0;
        for (int i = 0; i < chips.length; i++) {
            widths[i] = Math.max(Gfx.font().getWidth(chips[i][1]), Gfx.font().getWidth(chips[i][0]) * 0.6f) + 10;
            total += widths[i] + (i > 0 ? gap : 0);
        }
        if (total > maxW) return;
        float x = cx - total / 2f, y = top + 9 * scale + 13;
        for (int i = 0; i < chips.length; i++) {
            Sdf.rect(c, x, y, widths[i], chipH + 4, 4, 0x66333333, 0x88191919);
            Sdf.rim(c, x, y, widths[i], chipH + 4, 4, 0.7f, 0x66FFFFFF, 0x22FFFFFF, 0x22F2F2F2, 0x22FFFFFF);
            Gfx.textScaled(c, chips[i][0], x + 5, y + 3, 0.6f, Theme.DIM, false);
            Gfx.text(c, chips[i][1], Math.round(x + 5), Math.round(y + 9), Theme.GREEN, false);
            x += widths[i] + gap;
        }
    }
}
