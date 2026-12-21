package net.zerow.client.link;

import net.minecraft.util.Util;

/** Now-playing state pushed by the launcher (Windows media session: Spotify, browser, ...). */
public final class Media {
    private Media() {}

    public static volatile String title = "";
    public static volatile String artist = "";
    public static volatile String source = "";   // SoundCloud, Spotify, YouTube, Chrome... (may be empty)
    public static volatile boolean playing;
    public static volatile long durMs;
    private static volatile long posMs;
    private static volatile long at;

    public static void update(String t, String a, String src, boolean p, long pos, long dur) {
        source = src == null ? "" : src;
        title = t == null ? "" : t;
        artist = a == null ? "" : a;
        playing = p;
        posMs = pos;
        durMs = dur;
        at = Util.getMeasuringTimeMs();
    }

    public static boolean has() { return !title.isEmpty(); }

    /** Position, extrapolated while playing. */
    public static long position() {
        long p = playing ? posMs + (Util.getMeasuringTimeMs() - at) : posMs;
        return durMs > 0 ? Math.min(p, durMs) : p;
    }
}
