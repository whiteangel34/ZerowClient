package net.zerow.client.ui;

import com.google.gson.JsonObject;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.zerow.client.ZerowConfig;
import net.zerow.client.link.Bridge;
import net.zerow.client.link.Media;
import net.zerow.client.render.Sdf;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/**
 * Title screen instruments (top bar):
 *  music   (top left)  - the album cover in full colour, its record sliding out and spinning while playing, live equalizer,
 *                         scrolling title, progress; hover shows previous / play-pause / next
 *  clock   (top centre)- digital time with seconds, date underneath
 *  profile (top right) - 3D head in a hexagon core with reactor rings and a status pulse
 */
public final class TitleHud {
    private TitleHud() {}

    private static final DateTimeFormatter T24 = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT);
    private static final DateTimeFormatter T12 = DateTimeFormatter.ofPattern("h:mm", Locale.ROOT);
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH);
    static final float PI = (float) Math.PI;

    /** Non-interactive parts, drawn after the widgets (the clock). */
    public static void render(DrawContext c, int width, float a) {
        if (a <= 0.02f) return;
        if (ZerowConfig.INSTANCE.clockWidget) clock(c, width / 2f, 3, a, width);
    }

    // ================================================================== clock
    /** Characters that roll like a flip counter when they change: old one up and out, new one up from below. */
    static final class Roller {
        private String shown = "";
        private char[] old = new char[0];
        private long[] at = new long[0];
        private final float stagger;

        Roller(float stagger) { this.stagger = stagger; }

        void update(String s, long now, long firstAt) {
            if (s.equals(shown)) return;
            boolean reset = s.length() != shown.length();
            char[] o = new char[s.length()];
            long[] t = new long[s.length()];
            for (int i = 0; i < s.length(); i++) {
                char prev = reset ? ' ' : shown.charAt(i);
                if (!reset && prev == s.charAt(i)) { o[i] = old[i]; t[i] = at[i]; continue; }
                o[i] = prev;
                t[i] = (shown.isEmpty() ? firstAt : now) + Math.round(i * stagger);
            }
            shown = s; old = o; at = t;
        }

        /** Draws the string at (x, y) scaled, each changed character rolling over 380 ms. */
        void draw(DrawContext c, float x, float y, float scale, int color, boolean shadow) {
            long now = Gfx.now();
            float lh = 9 * scale;
            c.enableScissor((int) Math.floor(x - 2), (int) Math.floor(y - 1), (int) Math.ceil(x + Gfx.font().getWidth(shown) * scale + 3), (int) Math.ceil(y + lh));
            float cx = x;
            for (int i = 0; i < shown.length(); i++) {
                String ch = String.valueOf(shown.charAt(i));
                float k = Motion.clamp01((now - at[i]) / 380f);
                if (now < at[i]) k = 0;
                if (k >= 1) {
                    Gfx.textScaled(c, ch, cx, y, scale, color, shadow);
                } else {
                    float e = Motion.outBack(k);
                    if (old[i] != ' ') Gfx.textScaled(c, String.valueOf(old[i]), cx, y - lh * Motion.outCubic(k), scale, Theme.alpha(color, 1 - k), shadow);
                    if (k > 0) Gfx.textScaled(c, ch, cx, y + lh * (1 - e), scale, Theme.alpha(color, Math.min(1, k * 2)), shadow);
                }
                cx += Gfx.font().getWidth(ch) * scale;
            }
            c.disableScissor();
        }
    }

    private static final Roller TIME = new Roller(55), SECS = new Roller(40), DAY = new Roller(18);

    private static void clock(DrawContext c, float cx, float y, float a, int screenW) {
        LocalDateTime now = LocalDateTime.now();
        boolean h24 = ZerowConfig.INSTANCE.clock24h;
        String time = now.format(h24 ? T24 : T12);
        String secs = String.format(":%02d", now.getSecond());
        String date = now.format(DATE).toUpperCase(Locale.ENGLISH) + (h24 ? "" : now.getHour() < 12 ? "  AM" : "  PM");

        float ts = 1.5f;
        float tw = Gfx.font().getWidth(time) * ts, sw = Gfx.font().getWidth(secs) * 0.75f;
        float dw = Gfx.font().getWidth(date) * 0.6f;
        float h = 27;
        float left = (ZerowConfig.INSTANCE.musicWidget ? 4 + 154 : 0) + 6;
        float right = screenW - (ZerowConfig.INSTANCE.profileWidget ? 124 + 6 + 31 : 31);
        float room = 2 * Math.min(cx - left, right - cx);
        boolean showSecs = true;
        float w = 14 + Math.max(tw + sw + 1, dw) + 14;
        if (w > room) { showSecs = false; w = 14 + Math.max(tw, dw) + 14; }
        if (w > room) return;

        // intro: the pill drops in and opens out, then the digits roll in, then the rails draw out
        long t = Gfx.now();
        long first = TitleDesign.introStart() + Math.round(1000 / TitleDesign.introSpeed());
        TIME.update(time, t, first);
        SECS.update(secs, t, first + 180);
        DAY.update(date, t, first + 120);
        float dp = TitleDesign.ip(700, 650);
        if (dp <= 0) return;
        float ca = a * Motion.outCubic(dp * 1.5f);
        float drop = -16 * (1 - Motion.outBack(dp));
        float open = Motion.lerp(0.45f, 1f, Motion.outBack(TitleDesign.ip(780, 600)));
        float x = cx - w / 2f;

        Motion.push(c, 0, drop);
        Motion.pushScale(c, cx, y + h / 2f, open, 1f);
        Gfx.glass(c, x, y, w, h, h / 2f, ca, Theme.GLASS);
        // a light runs along the rim every 5 s
        float rimRun = ((t - TitleDesign.introStart()) % 5000) / 1100f;
        if (rimRun <= 1) Gfx.sheen(c, x, y, w, h, rimRun, 0x30FFFFFF, ca);
        Motion.pop(c);

        // side rails: draw outwards, a pulse of light travels along them, diamonds turn
        float rail = Math.min(30, (room - w) / 2f - 6) * Motion.outCubic(TitleDesign.ip(1150, 500));
        float pulseRun = ((t % 3000) / 3000f);
        for (int s = -1; s <= 1 && rail >= 4; s += 2) {
            float len = rail;
            float x0 = s < 0 ? x - 4 : x + w + 4;
            float lx = s < 0 ? x0 - len : x0;
            int inner = Theme.alpha(0x99FFFFFF, ca), outer = Theme.alpha(0x00FFFFFF, ca);
            Sdf.rect4(c, lx, y + h / 2f - 0.35f, len, 0.7f, 0.35f, s < 0 ? outer : inner, s < 0 ? inner : outer, s < 0 ? inner : outer, s < 0 ? outer : inner);
            float px = x0 + s * len * pulseRun;
            Sdf.discGlow(c, px, y + h / 2f, 0.6f, 3, Theme.alpha(0xAAFFFFFF, ca * (float) Math.sin(pulseRun * Math.PI)));
            float dx = x0 + s * len * 0.55f;
            var m = c.getMatrices();
            m.pushMatrix();
            m.translate(dx, y + h / 2f);
            m.rotate(PI / 4 + (t % 6000) / 6000f * PI * s);
            float ds = 1.3f + 0.25f * Gfx.pulse(1600);
            Sdf.rect(c, -ds, -ds, 2 * ds, 2 * ds, 0.4f, Theme.alpha(0xCCFFFFFF, ca), Theme.alpha(0xCCFFFFFF, ca));
            m.popMatrix();
        }

        // digits centred in the pill: time + seconds on top, date underneath (each digit rolls when it changes)
        float lineW = tw + (showSecs ? sw + 1 : 0);
        float tx = cx - lineW / 2f;
        TIME.draw(c, tx, y + 4, ts, Theme.alpha(0xFFFFFFFF, ca), true);
        if (showSecs) SECS.draw(c, tx + tw + 1, y + 4 + 8 * ts - 8 * 0.75f, 0.75f, Theme.alpha(0xCCFFFFFF, ca * (0.75f + 0.25f * Gfx.pulse(1000))), false);
        DAY.draw(c, cx - dw / 2f, y + h - 8, 0.6f, Theme.alpha(Theme.MUTED, ca), false);
        Motion.pop(c);
    }

    // ================================================================== music
    /** The music player card (clickable: previous / play-pause / next while hovered). */
    public static class MusicButton extends ZButton {
        private float hot, spin, arm, marquee, eq;
        private int lastMouseX;
        private long lastFrame, trackAt, clickAt;
        private String track;
        private String clickAction = "";

        public MusicButton() {
            super(4, 3, 154, 27, net.minecraft.text.Text.literal("Music"), Style.GHOST, b -> ((MusicButton) b).click());
        }

        private void click() {
            if (!Media.has() || !Bridge.connected()) return;
            float cx = controlsX();
            String action = lastMouseX < cx - 7 ? "prev" : lastMouseX > cx + 7 ? "next" : "toggle";
            clickAction = action;
            clickAt = Gfx.now();
            JsonObject m = new JsonObject();
            m.addProperty("type", "mediaControl");
            m.addProperty("action", action);
            Bridge.send(m);
        }

        private float controlsX() { return getX() + 36 + (getWidth() - 36 - 8) / 2f; }

        @Override
        protected void drawIcon(DrawContext c, int mouseX, int mouseY, float delta) {
            if (!ZerowConfig.INSTANCE.musicWidget) return;
            float a = this.alpha;
            if (a <= 0.02f) return;
            lastMouseX = mouseX;
            long now = Gfx.now();
            float dt = lastFrame == 0 ? 0 : Math.min(0.1f, (now - lastFrame) / 1000f);
            lastFrame = now;
            boolean over = isHovered() || (isFocused() && MinecraftClient.getInstance().getNavigationType().isKeyboard());
            hot += ((over ? 1f : 0f) - hot) * 0.2f;
            boolean has = Media.has(), playing = has && Media.playing;
            spin += dt * (playing ? 3.49f : 0f);              // 33⅓ rpm
            arm += ((playing ? 1f : 0f) - arm) * 0.1f;
            eq += ((playing ? 1f : 0f) - eq) * 0.12f;
            // a new song (or the card appearing): cover flips in, title slides in, artist follows
            String key = has ? Media.title + "\u0000" + Media.artist : "";
            if (!key.equals(track)) {
                trackAt = track == null ? TitleDesign.introStart() + Math.round(1000 / TitleDesign.introSpeed()) : now;
                track = key;
                marquee = 0;
            }
            float flip = Motion.clamp01((now - trackAt) / 520f), textIn = Motion.clamp01((now - trackAt - 120) / 450f);

            int x = getX(), y = getY(), w = getWidth(), h = getHeight();
            Gfx.glass(c, x, y, w, h, 7, a, over ? Theme.GLASS_HOVER : Theme.GLASS);
            if (hot > 0.02f) Sdf.glow(c, x, y, w, h, 7, 5, Theme.alpha(Theme.alpha(0x40FFFFFF, hot), a));

            // ---- album cover, with the record sliding out of its sleeve while playing
            float cs = 21, cx0 = x + 3, cy0 = y + 3;
            float vr = 9.8f, vx = cx0 + cs / 2f + 2 + 7 * arm, vy = y + h / 2f;
            if (has) {
                Sdf.discGlow(c, vx, vy + 0.6f, vr, 2.5f, Theme.alpha(0x99000000, a));
                Sdf.disc(c, vx, vy, vr, Theme.alpha(0xFF080808, a));
                for (float gr = 4.5f; gr < vr - 0.6f; gr += 1.2f) Sdf.discStroke(c, vx, vy, gr, 0.3f, Theme.alpha(0x1EFFFFFF, a));
                Sdf.discStroke(c, vx, vy, vr, 0.6f, Theme.alpha(0x4DFFFFFF, a));
                Sdf.ring(c, vx, vy, vr * 0.68f, 1.4f, 2, 0.16f, spin, Theme.alpha(0x40FFFFFF, a));   // turning sheen
            }
            Sdf.glow(c, cx0, cy0 + 1, cs, cs, 4, 3, Theme.alpha(0xAA000000, a));
            // the cover flips around its vertical axis to the new song
            Motion.pushScale(c, cx0 + cs / 2f, cy0 + cs / 2f, Math.max(0.02f, Motion.outBack(flip)), 1f);
            if (has && Textures.hasCover()) {
                Sdf.texRect(c, Textures.COVER, cx0, cy0, cs, cs, 4, 1f, Theme.alpha(0xFFFFFFFF, a));
            } else {
                Sdf.rect(c, cx0, cy0, cs, cs, 4, Theme.alpha(0xFF2C2C2C, a), Theme.alpha(0xFF121212, a));
                // waiting: the note bobs and a soft ring breathes around it
                float bobN = has ? 0 : (float) Math.sin(now / 520.0) * 1.2f;
                if (!has) Sdf.discStroke(c, cx0 + cs / 2f, cy0 + cs / 2f, 5 + 2.5f * Gfx.pulse(2200), 0.5f, Theme.alpha(0x40FFFFFF, a * (1 - Gfx.pulse(2200))));
                Icons.MUSIC.draw(c, cx0 + cs / 2f, cy0 + cs / 2f + bobN, 9, Theme.alpha(has ? 0xCCFFFFFF : 0x77FFFFFF, a));
            }
            // glass edge: light from the top left
            Sdf.rim(c, cx0, cy0, cs, cs, 4, 0.6f, Theme.alpha(0x88FFFFFF, a), Theme.alpha(0x33FFFFFF, a), Theme.alpha(0x14FFFFFF, a), Theme.alpha(0x33FFFFFF, a));
            Sdf.rect4(c, cx0 + 0.6f, cy0 + 0.6f, cs - 1.2f, cs * 0.45f, 3.4f, Theme.alpha(0x1AFFFFFF, a), Theme.alpha(0x08FFFFFF, a), Theme.alpha(0x00FFFFFF, a), Theme.alpha(0x00FFFFFF, a));
            // light glints across the cover as it lands, and on hover
            if (flip < 1) Gfx.sheen(c, cx0, cy0, cs, cs, flip, 0x70FFFFFF, a);
            Motion.pop(c);

            // ---- text column
            int tx = x + 36, tw = w - 36 - 8;
            float slide = 10 * (1 - Motion.outCubic(textIn));
            if (!has) {
                Gfx.text(c, "Nothing playing", Math.round(tx + slide), y + 5, Theme.alpha(Theme.TEXT, a * textIn), true);
                // waiting dots ripple after the subtitle
                String sub = "Spotify · SoundCloud · YouTube · any player";
                Gfx.textScaled(c, sub, tx + slide * 1.5f, y + 16, 0.62f, Theme.alpha(Theme.DIM, a * Motion.clamp01(textIn * 1.5f - 0.3f)), false);
                return;
            }
            // equalizer (top right)
            int bars = 4;
            for (int i = 0; i < bars; i++) {
                float live = 0.25f + 0.75f * Math.abs((float) Math.sin(now / (170.0 + i * 37) + i * 1.7));
                float lvl = Motion.lerp(0.18f, live, eq);
                float bh = 6.5f * lvl, bx = x + w - 15 + i * 2.6f;
                Sdf.rect(c, bx, y + 11 - bh, 1.6f, bh, 0.6f, Theme.alpha(0xFFFFFFFF, a), Theme.alpha(0x88FFFFFF, a));
            }
            // title: scrolls when it is too long
            int titleW = tw - 14;
            int fw = Gfx.font().getWidth(Media.title);
            c.enableScissor(tx, y + 2, tx + titleW, y + 14);
            int ta = Theme.alpha(0xFFFFFFFF, a * textIn);
            if (textIn < 1) {
                Gfx.text(c, Media.title, Math.round(tx + slide), y + 4, ta, true);
            } else if (fw <= titleW) {
                Gfx.text(c, Media.title, tx, y + 4, ta, true);
            } else {
                marquee += dt * 18f;
                float cycle = fw + 30, hold = 36;          // 2 s pause on the start
                float off = Math.max(0, marquee % (cycle + hold) - hold);
                Gfx.text(c, Media.title, Math.round(tx - off), y + 4, Theme.alpha(0xFFFFFFFF, a), true);
                Gfx.text(c, Media.title, Math.round(tx - off + cycle), y + 4, Theme.alpha(0xFFFFFFFF, a), true);
            }
            c.disableScissor();

            // second row: artist + times, or the controls while hovered
            long pos = Media.position(), dur = Media.durMs;
            float rowA = (1f - hot) * Motion.clamp01(textIn * 1.4f - 0.3f);
            if (rowA > 0.02f) {
                String times = Gfx.time(pos) + (dur > 0 ? " / " + Gfx.time(dur) : "");
                float timesW = Gfx.font().getWidth(times) * 0.6f;
                // artist, then where it plays from (the source always stays visible; the artist is shortened first)
                int room = Math.round((tw - timesW - 4) / 0.66f);
                String src = Media.source.isEmpty() ? "" : (Media.artist.isEmpty() ? "" : " · ") + Media.source;
                String by = Gfx.fit(Media.artist, Math.max(0, room - Gfx.font().getWidth(src))) + src;
                Gfx.textScaled(c, Gfx.fit(by, room), tx, y + 14.5f, 0.66f, Theme.alpha(Theme.MUTED, a * rowA), false);
                Gfx.textScaled(c, times, tx + tw - timesW, y + 14.8f, 0.6f, Theme.alpha(0xDDFFFFFF, a * rowA), false);
            }
            if (hot > 0.02f) {
                float ccx = controlsX(), ccy = y + 17 + 3 * (1 - hot);
                boolean live = Bridge.connected();
                int col = Theme.alpha(live ? 0xFFFFFFFF : 0x66FFFFFF, a * hot);
                Sdf.disc(c, ccx, ccy, 4.6f, Theme.alpha(Theme.alpha(0x30FFFFFF, hot), a));
                if (playing) {
                    Sdf.rect(c, ccx - 2.1f, ccy - 2.4f, 1.4f, 4.8f, 0.5f, col, col);
                    Sdf.rect(c, ccx + 0.7f, ccy - 2.4f, 1.4f, 4.8f, 0.5f, col, col);
                } else {
                    Sdf.tri(c, ccx + 0.5f, ccy, 4f, 4.8f, 0, 0.3f, col);
                }
                // click feedback: a ring bursts out of the pressed control, which kicks in its direction
                float kp = Motion.clamp01((now - clickAt) / 420f);
                if (kp < 1) {
                    float rx = ccx + ("prev".equals(clickAction) ? -14 : "next".equals(clickAction) ? 14 : 0);
                    Sdf.discStroke(c, rx, ccy, 3 + 7 * Motion.outCubic(kp), 0.7f, Theme.alpha(0xCCFFFFFF, a * (1 - kp)));
                    Sdf.discGlow(c, rx, ccy, 3, 4, Theme.alpha(0x55FFFFFF, a * (1 - kp)));
                }
                for (int s = -1; s <= 1; s += 2) {
                    boolean kicked = kp < 1 && clickAction.equals(s < 0 ? "prev" : "next");
                    float bx = ccx + s * 14 + (kicked ? s * 2.2f * (float) Math.sin(kp * Math.PI) : 0);
                    Sdf.tri(c, bx + s * 0.6f, ccy, 3.2f, 4f, s < 0 ? PI : 0, 0.2f, col);
                    Sdf.rect(c, bx + s * 2.5f - 0.5f, ccy - 2f, 1f, 4f, 0.4f, col, col);
                }
            }
            // progress
            float by = y + h - 4.5f;
            float prog = dur > 0 ? (float) (pos / (double) dur) : 0f;
            float barIn = Motion.outCubic(Motion.clamp01((now - trackAt - 200) / 600f));
            Gfx.bar(c, tx, by, tw, 1.3f, prog * barIn, playing ? 0xFFFFFFFF : 0xFF8A8A8A, a);
            if (playing) Sdf.discGlow(c, tx + tw * prog * barIn, by + 0.65f, 1.2f, 2 + 2.5f * Gfx.pulse(1200), Theme.alpha(0x88FFFFFF, a));
        }
    }

    // ================================================================== profile
    /** The clickable profile: name and account, 3D head inside a hexagon core with reactor rings. */
    public static class ProfileButton extends ZButton {
        private float hot;

        public ProfileButton(int screenWidth) {
            super(screenWidth - 124, 3, 120, 27, net.minecraft.text.Text.literal("Profile"), Style.GHOST,
                    b -> MinecraftClient.getInstance().setScreen(new ProfileScreen(MinecraftClient.getInstance().currentScreen)));
        }

        @Override
        protected void drawIcon(DrawContext c, int mouseX, int mouseY, float delta) {
            if (!ZerowConfig.INSTANCE.profileWidget) return;
            float a = this.alpha;
            if (a <= 0.02f) return;
            boolean over = isHovered() || (isFocused() && MinecraftClient.getInstance().getNavigationType().isKeyboard());
            hot += ((over ? 1f : 0f) - hot) * 0.2f;
            int x = getX(), y = getY(), w = getWidth(), h = getHeight();
            Gfx.glass(c, x, y, w, h, h / 2f, a, over ? Theme.GLASS_HOVER : Theme.GLASS);
            if (hot > 0.02f) Sdf.glow(c, x, y, w, h, h / 2f, 5, Theme.alpha(Theme.alpha(0x40FFFFFF, hot), a));

            MinecraftClient mc = MinecraftClient.getInstance();
            long t = Gfx.now();
            float hx = x + w - 15, hy = y + h / 2f;
            // hexagon core with the head
            Sdf.hexGlow(c, hx, hy, 11.5f, 4 + 3 * hot, Theme.alpha(Theme.alpha(0x55FFFFFF, 0.5f + 0.5f * hot), a));
            Sdf.hex(c, hx, hy, 11.5f, Theme.alpha(0xFF262626, a), Theme.alpha(0xFF0A0A0A, a));
            Sdf.hexStroke(c, hx, hy, 11.5f, 0.8f, Theme.alpha(0xFFFFFFFF, a), Theme.alpha(0x66FFFFFF, a));
            float spin = (t % (over ? 2600 : 9000)) / (over ? 2600f : 9000f) * 2 * PI;
            Sdf.ring(c, hx, hy, 14.2f, 1f, 3, 0.2f, spin, Theme.alpha(0xCCFFFFFF, a));
            Sdf.ring(c, hx, hy, 15.8f, 0.5f, 36, 0.45f, -spin * 0.5f, Theme.alpha(0x44FFFFFF, a));
            float yaw = (float) Math.sin(t / 2400.0) * 0.5f + (over ? (mouseX - hx) / 120f : 0f);
            Head3D.draw(c, Textures.skin(), Textures.skinHeight(), hx, hy + 0.4f, 9.2f, yaw, 0.3f, a);
            // hologram scan line over the head every 4 s (faster on hover)
            float sc = ((t + 700) % (over ? 1400 : 4000)) / 900f;
            if (sc <= 1) {
                float r = 11.5f, sy = hy - r + 2 * r * Motion.inOutCubic(sc);
                float dy = Math.abs(sy - hy);
                float half = (dy < r / 2 ? 1f : Math.max(0, (r - dy) / (r / 2))) * r * 0.866f;
                float sa = a * (float) Math.sin(sc * Math.PI);
                Sdf.glow(c, hx - half, sy - 0.3f, half * 2, 0.6f, 0.3f, 2.5f, Theme.alpha(0x66FFFFFF, sa));
                Sdf.rect(c, hx - half, sy - 0.3f, half * 2, 0.6f, 0.3f, Theme.alpha(0xDDFFFFFF, sa), Theme.alpha(0xDDFFFFFF, sa));
            }
            // status light: pulsing when signed in to Microsoft, steady and dim offline
            boolean msa = "msa".equals(System.getProperty("zerow.account", ""));
            float pulse = msa ? Gfx.pulse(1800) : 0f;
            Sdf.discGlow(c, hx + 8.5f, hy + 7.5f, 1.6f, 2 + 2 * pulse, Theme.alpha(Theme.alpha(0xFFFFFFFF, 0.4f + 0.4f * pulse), a));
            Sdf.disc(c, hx + 8.5f, hy + 7.5f, 1.7f, Theme.alpha(0xFF101010, a));
            Sdf.disc(c, hx + 8.5f, hy + 7.5f, 1.1f, Theme.alpha(msa ? 0xFFFFFFFF : 0xFF8A8A8A, a));

            // text
            String acc = System.getProperty("zerow.account", "");
            String kind = "msa".equals(acc) ? "MICROSOFT  ·  ONLINE" : "offline".equals(acc) ? "OFFLINE ACCOUNT" : "PLAYER";
            int tx = x + 9, tw = w - 40;
            // status label slides up and out, "View profile" slides up in; its arrow keeps nudging forward
            c.enableScissor(tx - 1, y + 3, tx + tw, y + 11);
            Gfx.textScaled(c, kind, tx, y + 5 - 5 * hot, 0.58f, Theme.alpha(Theme.MUTED, a * (1 - hot)), false);
            Gfx.textScaled(c, "VIEW PROFILE", tx, y + 5 + 5 * (1 - hot), 0.58f, Theme.alpha(0xFFFFFFFF, a * hot), false);
            float nudge = (float) Math.sin(t / 170.0) * 1.2f * hot;
            Gfx.textScaled(c, "›", tx + Gfx.font().getWidth("VIEW PROFILE  ") * 0.58f + nudge, y + 5 + 5 * (1 - hot), 0.58f, Theme.alpha(0xFFFFFFFF, a * hot), false);
            c.disableScissor();
            Gfx.text(c, Gfx.fit(mc.getSession().getUsername(), tw), tx, y + 14, Theme.alpha(0xFFFFFFFF, a), true);
        }
    }

    // ================================================================== friends
    /** Friends button left of the profile: icon, online count, badge for invites / messages / requests. */
    public static class FriendsButton extends ZButton {
        private float hot;
        private int lastBadge;
        private long badgeAt;

        public FriendsButton(int screenWidth, boolean profileShown) {
            super(screenWidth - (profileShown ? 124 : 0) - 31, 3, 27, 27, net.minecraft.text.Text.literal("Friends"), Style.GHOST,
                    b -> MinecraftClient.getInstance().setScreen(new FriendsScreen(MinecraftClient.getInstance().currentScreen)));
        }

        @Override
        protected void drawIcon(DrawContext c, int mouseX, int mouseY, float delta) {
            float a = this.alpha;
            if (a <= 0.02f) return;
            boolean over = isHovered() || (isFocused() && MinecraftClient.getInstance().getNavigationType().isKeyboard());
            hot += ((over ? 1f : 0f) - hot) * 0.2f;
            int x = getX(), y = getY(), w = getWidth(), h = getHeight();
            float cx = x + w / 2f, cy = y + h / 2f;
            Gfx.glass(c, x, y, w, h, h / 2f, a, over ? Theme.GLASS_HOVER : Theme.GLASS);
            if (hot > 0.02f) Sdf.glow(c, x, y, w, h, h / 2f, 5, Theme.alpha(Theme.alpha(0x40FFFFFF, hot), a));
            boolean on = net.zerow.client.link.Friends.enabled && net.zerow.client.link.Friends.ready;
            float spin = (Gfx.now() % 6000) / 6000f * 2 * PI;
            Sdf.ring(c, cx, cy, 10.5f, 0.6f, 3, 0.18f, spin * (over ? 2.5f : 1f), Theme.alpha(on ? 0x88FFFFFF : 0x33FFFFFF, a));
            Icons.FRIENDS.draw(c, cx, cy + 0.5f, 12 + hot, Theme.alpha(on ? 0xFFFFFFFF : 0x99FFFFFF, a));
            int online = net.zerow.client.link.Friends.online;
            if (on && online > 0) {
                String n = String.valueOf(online);
                Gfx.textScaled(c, n, cx - Gfx.font().getWidth(n) * 0.28f, y + h - 7.5f, 0.55f, Theme.alpha(0xCCFFFFFF, a), false);
            }
            int badge = net.zerow.client.link.Friends.badge();
            if (badge != lastBadge) { if (badge > lastBadge) badgeAt = Gfx.now(); lastBadge = badge; }
            if (badge > 0) {
                float pop = Motion.clamp01((Gfx.now() - badgeAt) / 400f);
                float br = 4.6f * (pop < 1 ? Motion.outBack(pop) : 1f) + 0.3f * Gfx.pulse(1400);
                float bx = x + w - 3, by = y + 4;
                Sdf.discGlow(c, bx, by, br, 4, Theme.alpha(0x88FFFFFF, a));
                Sdf.disc(c, bx, by, br, Theme.alpha(0xFFFFFFFF, a));
                String b = badge > 9 ? "9+" : String.valueOf(badge);
                Gfx.textScaled(c, b, bx - Gfx.font().getWidth(b) * 0.3f, by - 2.6f, 0.6f, Theme.alpha(0xFF0C0C0C, a), false);
            }
        }
    }

    static float cos(float v) { return (float) Math.cos(v); }
    static float sin(float v) { return (float) Math.sin(v); }
}
