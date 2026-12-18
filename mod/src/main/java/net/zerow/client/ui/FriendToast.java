package net.zerow.client.ui;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.toast.Toast;
import net.minecraft.client.toast.ToastManager;
import net.zerow.client.render.Sdf;

/** Friends notifications (invites, messages, requests) as Zerow-style toasts with the friend's head. */
public class FriendToast implements Toast {
    private static final int W = 176, H = 34;
    private final String kind, uuid, title, line1, line2;
    private final long life;
    private long start = -1, now;
    private Visibility vis = Visibility.SHOW;

    private FriendToast(String kind, String uuid, String title, String text) {
        this.kind = kind;
        this.uuid = uuid == null ? "" : uuid;
        this.title = title;
        String[] parts = text.split("\n", 2);
        this.line1 = parts[0];
        this.line2 = parts.length > 1 ? parts[1] : "";
        this.life = "invite".equals(kind) || "join-request".equals(kind) ? 12000 : "info".equals(kind) ? 3500 : 6000;
    }

    public static void show(String kind, String uuid, String title, String text) {
        MinecraftClient mc = MinecraftClient.getInstance();
        mc.execute(() -> mc.getToastManager().add(new FriendToast(kind, uuid, title, text)));
    }

    @Override public int getWidth() { return W; }
    @Override public int getHeight() { return H; }
    @Override public Visibility getVisibility() { return vis; }

    @Override
    public void update(ToastManager manager, long time) {
        if (start < 0) start = time;
        now = time;
        vis = time - start < life ? Visibility.SHOW : Visibility.HIDE;
    }

    @Override
    public void draw(DrawContext c, TextRenderer tr, long time) {
        float a = 1f;
        boolean hot = "invite".equals(kind) || "join-request".equals(kind);
        Gfx.glass(c, 0, 0, W, H, 8, a, Theme.GLASS_HOVER);
        if (hot) Sdf.glow(c, 0, 0, W, H, 8, 4, Theme.alpha(0x40FFFFFF, 0.6f + 0.4f * Gfx.pulse(1200)));
        // head (or icon) in a small hexagon
        float hx = 17, hy = H / 2f;
        Sdf.hex(c, hx, hy, 12, Theme.alpha(0xFF262626, a), Theme.alpha(0xFF0A0A0A, a));
        Sdf.hexStroke(c, hx, hy, 12, 0.8f, Theme.alpha(0xFFFFFFFF, a), Theme.alpha(0x66FFFFFF, a));
        if (!uuid.isEmpty()) {
            Head3D.draw(c, Textures.friendSkin(uuid), Textures.friendSkinHeight(uuid), hx, hy + 0.3f, 9.5f, (float) Math.sin(time / 900.0) * 0.35f, 0.25f, a);
        } else {
            Icons.FRIENDS.draw(c, hx, hy, 11, Theme.alpha(0xFFFFFFFF, a));
        }
        int tx = 34, tw = W - tx - 8;
        if (!title.isEmpty()) {
            Gfx.textScaled(c, title.toUpperCase(java.util.Locale.ROOT), tx, 5, 0.62f, Theme.alpha(hot ? 0xFFFFFFFF : Theme.MUTED, a), false);
            Gfx.text(c, Gfx.fit(line1, tw), tx, 13, Theme.alpha(Theme.TEXT, a), true);
            if (!line2.isEmpty()) Gfx.textScaled(c, Gfx.fit(line2, Math.round(tw / 0.62f)), tx, 24, 0.62f, Theme.alpha(Theme.DIM, a), false);
        } else {
            Gfx.text(c, Gfx.fit(line1, tw), tx, H / 2 - 4, Theme.alpha(Theme.TEXT, a), true);
        }
        // time left
        float left = 1f - Motion.clamp01((now - Math.max(0, start)) / (float) life);
        Sdf.rect(c, 8, H - 2.2f, (W - 16) * left, 1, 0.5f, Theme.alpha(0x66FFFFFF, a), Theme.alpha(0x66FFFFFF, a));
    }
}
