package net.zerow.client.ui;

/** ZerowClient colours (ARGB): black and white suit display. Black glass, silver and white light. */
public final class Theme {
    private Theme() {}

    public static final int GOLD = 0xFFF2F2F2;
    public static final int GOLD_HI = 0xFFFFFFFF;
    public static final int GOLD_DIM = 0xFF8A8A8A;
    public static final int GOLD_GLOW = 0x40F2F2F2;
    public static final int GOLD_SOFT = 0x22F2F2F2;

    public static final int GLASS = 0xD01B1B1B;
    public static final int GLASS_2 = 0xE0262626;
    public static final int GLASS_HOVER = 0xE0333333;
    public static final int RIM = 0x1FFFFFFF;
    public static final int RIM_HI = 0x70FFFFFF;
    public static final int SHADE = 0x66000000;

    public static final int TEXT = 0xFFE2E2E2;
    public static final int MUTED = 0xFFACACAC;
    public static final int DIM = 0xFF787878;
    public static final int GREEN = 0xFFE3E3E3;
    public static final int RED = 0xFFFFFFFF;
    public static final int RED_DIM = 0x40FFFFFF;
    public static final int CYAN = 0xFFFFFFFF;

    /** Multiplies the alpha of an ARGB colour (for fade-ins). */
    public static int alpha(int argb, float a) {
        int al = Math.round(((argb >>> 24) & 0xFF) * Math.max(0f, Math.min(1f, a)));
        return (al << 24) | (argb & 0x00FFFFFF);
    }

    /** Linear mix of two ARGB colours. */
    public static int mix(int a, int b, float t) {
        t = Math.max(0f, Math.min(1f, t));
        int aa = (a >>> 24) & 0xFF, ar = (a >> 16) & 0xFF, ag = (a >> 8) & 0xFF, ab = a & 0xFF;
        int ba = (b >>> 24) & 0xFF, br = (b >> 16) & 0xFF, bg = (b >> 8) & 0xFF, bb = b & 0xFF;
        return (Math.round(aa + (ba - aa) * t) << 24) | (Math.round(ar + (br - ar) * t) << 16)
                | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
    }
}
