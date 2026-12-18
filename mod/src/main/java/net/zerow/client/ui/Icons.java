package net.zerow.client.ui;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.text.Text;
import net.minecraft.text.TranslatableTextContent;
import net.zerow.client.render.Sdf;
import org.joml.Matrix3x2fStack;

/**
 * Zerow's own icon set, drawn as vector shapes by the SDF shader (no font glyphs).
 * Style: thin strokes, open arcs and small "power cell" dots, like a suit display.
 * Every icon fits a box of size s centred on (cx, cy).
 */
public enum Icons {
    PLAY, GAUGE, LAYERS, SUN, CUBE, ZEROW, GEAR, TROPHY, STATS, FEEDBACK, BUG, LAN, SHIELD, POWER, LINK,
    MUSIC, RELOAD, FOLDER, PREV, NEXT, PROFILE, CHECK, TUNE, GLOBE, ACCESS, WORLD,
    FRIENDS, CHAT, JOIN, INVITE, SEND, ADDFRIEND, CLOSE;

    private static final float PI = (float) Math.PI;

    public void draw(DrawContext c, float cx, float cy, float s, int color) {
        float w = Math.max(0.7f, s * 0.11f);   // stroke width
        int dim = Theme.alpha(color, 0.45f);
        switch (this) {
            case PLAY -> {
                Sdf.arc(c, cx, cy, s * 0.42f, w, -PI * 0.15f, PI * 1.55f, dim);
                Sdf.tri(c, cx + s * 0.04f, cy, s * 0.36f, s * 0.42f, 0, s * 0.03f, color);
            }
            case GAUGE -> {
                Sdf.arc(c, cx, cy + s * 0.06f, s * 0.40f, w, PI * 0.75f, PI * 1.5f, color);
                for (int i = 0; i < 5; i++) {
                    float a = PI * 0.75f + PI * 1.5f * i / 4f;
                    float r0 = s * 0.24f, r1 = s * 0.30f;
                    Sdf.line(c, cx + cos(a) * r0, cy + s * 0.06f + sin(a) * r0, cx + cos(a) * r1, cy + s * 0.06f + sin(a) * r1, w * 0.6f, dim);
                }
                float na = -PI * 0.28f;
                Sdf.line(c, cx, cy + s * 0.06f, cx + cos(na) * s * 0.30f, cy + s * 0.06f + sin(na) * s * 0.30f, w, color);
                Sdf.disc(c, cx, cy + s * 0.06f, w * 1.1f, color);
            }
            case LAYERS -> {
                for (int i = 2; i >= 0; i--) {
                    float y = cy - s * 0.16f + i * s * 0.16f;
                    Matrix3x2fStack m = c.getMatrices();
                    m.pushMatrix();
                    m.translate(cx, y);
                    m.scale(1f, 0.5f);
                    m.rotate(PI / 4);
                    float h = s * 0.46f;
                    if (i == 0) Sdf.rect(c, -h / 2, -h / 2, h, h, s * 0.04f, color, color);
                    else Sdf.rim(c, -h / 2, -h / 2, h, h, s * 0.04f, w * 1.4f, i == 1 ? color : dim, i == 1 ? color : dim, i == 1 ? color : dim, i == 1 ? color : dim);
                    m.popMatrix();
                }
            }
            case SUN -> {
                Sdf.disc(c, cx, cy, s * 0.16f, color);
                for (int i = 0; i < 8; i++) {
                    float a = PI / 4 * i + PI / 8;
                    float r0 = s * 0.27f, r1 = i % 2 == 0 ? s * 0.44f : s * 0.37f;
                    Sdf.line(c, cx + cos(a) * r0, cy + sin(a) * r0, cx + cos(a) * r1, cy + sin(a) * r1, w, i % 2 == 0 ? color : dim);
                }
            }
            case CUBE -> {
                float r = s * 0.44f;
                Sdf.hexStroke(c, cx, cy, r, w, color, color);
                Sdf.line(c, cx, cy, cx, cy - r, w * 0.9f, dim);
                Sdf.line(c, cx, cy, cx - r * 0.866f, cy + r * 0.5f, w * 0.9f, dim);
                Sdf.line(c, cx, cy, cx + r * 0.866f, cy + r * 0.5f, w * 0.9f, dim);
                Sdf.disc(c, cx, cy, w * 1.2f, color);
            }
            case ZEROW -> {
                // the padlock from the ZerowClient logo, with small wing strokes
                Sdf.arc(c, cx, cy - s * 0.10f, s * 0.15f, w, (float) Math.PI, (float) Math.PI, color);
                Sdf.line(c, cx - s * 0.15f, cy - s * 0.10f, cx - s * 0.15f, cy + s * 0.02f, w, color);
                Sdf.line(c, cx + s * 0.15f, cy - s * 0.10f, cx + s * 0.15f, cy + s * 0.02f, w, color);
                Sdf.rim(c, cx - s * 0.26f, cy + s * 0.02f, s * 0.52f, s * 0.40f, s * 0.12f, w, color, color, color, color);
                Sdf.disc(c, cx, cy + s * 0.17f, s * 0.055f, color);
                Sdf.tri(c, cx, cy + s * 0.26f, s * 0.12f, s * 0.08f, (float) Math.PI / 2, 0, color);
                Sdf.line(c, cx - s * 0.46f, cy - s * 0.12f, cx - s * 0.30f, cy + s * 0.02f, w * 0.8f, dim);
                Sdf.line(c, cx + s * 0.46f, cy - s * 0.12f, cx + s * 0.30f, cy + s * 0.02f, w * 0.8f, dim);
            }
            case GEAR -> {
                Sdf.ring(c, cx, cy, s * 0.44f, s * 0.12f, 8, 0.45f, PI / 8, color);
                Sdf.discStroke(c, cx, cy, s * 0.30f, w * 1.3f, color);
                Sdf.disc(c, cx, cy, s * 0.09f, dim);
            }
            case TROPHY -> {
                for (int i = 0; i < 2; i++) {
                    float y = cy + s * 0.12f - i * s * 0.26f;
                    int col = i == 1 ? color : dim;
                    Sdf.line(c, cx - s * 0.32f, y + s * 0.14f, cx, y - s * 0.08f, w * 1.1f, col);
                    Sdf.line(c, cx, y - s * 0.08f, cx + s * 0.32f, y + s * 0.14f, w * 1.1f, col);
                }
                Sdf.disc(c, cx, cy - s * 0.38f, w, color);
            }
            case STATS -> {
                float bw = s * 0.15f, base = cy + s * 0.36f;
                float[] hs = {0.30f, 0.52f, 0.72f};
                for (int i = 0; i < 3; i++) {
                    float x = cx - s * 0.30f + i * s * 0.22f;
                    Sdf.rect(c, x, base - s * hs[i], bw, s * hs[i], bw * 0.3f, color, i == 2 ? color : dim);
                }
                Sdf.line(c, cx - s * 0.40f, base + w, cx + s * 0.40f, base + w, w * 0.7f, dim);
            }
            case FEEDBACK -> {
                Sdf.rim(c, cx - s * 0.40f, cy - s * 0.34f, s * 0.80f, s * 0.54f, s * 0.14f, w, color, color, color, color);
                Sdf.tri(c, cx - s * 0.14f, cy + s * 0.27f, s * 0.16f, s * 0.18f, PI / 2, 0, color);
                for (int i = -1; i <= 1; i++) Sdf.disc(c, cx + i * s * 0.17f, cy - s * 0.07f, w * 0.85f, dim);
            }
            case BUG -> {
                Sdf.rim(c, cx - s * 0.18f, cy - s * 0.24f, s * 0.36f, s * 0.56f, s * 0.18f, w, color, color, color, color);
                Sdf.line(c, cx, cy - s * 0.12f, cx, cy + s * 0.28f, w * 0.6f, dim);
                for (int i = -1; i <= 1; i++) {
                    float y = cy + i * s * 0.14f + s * 0.04f;
                    Sdf.line(c, cx - s * 0.20f, y, cx - s * 0.40f, y + i * s * 0.08f, w * 0.8f, dim);
                    Sdf.line(c, cx + s * 0.20f, y, cx + s * 0.40f, y + i * s * 0.08f, w * 0.8f, dim);
                }
                Sdf.line(c, cx - s * 0.08f, cy - s * 0.24f, cx - s * 0.18f, cy - s * 0.42f, w * 0.8f, color);
                Sdf.line(c, cx + s * 0.08f, cy - s * 0.24f, cx + s * 0.18f, cy - s * 0.42f, w * 0.8f, color);
            }
            case LAN -> {
                float by = cy + s * 0.30f;
                for (int i = 1; i <= 3; i++) Sdf.arc(c, cx, by, s * 0.18f * i, w, -PI * 0.75f, PI * 0.5f, i == 3 ? dim : color);
                Sdf.disc(c, cx, by, w * 1.3f, color);
            }
            case SHIELD -> {
                Sdf.rect(c, cx - s * 0.32f, cy - s * 0.40f, s * 0.64f, s * 0.40f, s * 0.08f, color, color);
                Sdf.tri(c, cx, cy + s * 0.14f, s * 0.36f, s * 0.64f, PI / 2, s * 0.02f, color);
                Sdf.line(c, cx, cy - s * 0.28f, cx, cy + s * 0.12f, w, 0xFF191919);
            }
            case POWER -> {
                Sdf.arc(c, cx, cy + s * 0.03f, s * 0.36f, w * 1.1f, -PI * 0.5f + 0.75f, PI * 2 - 1.5f, color);
                Sdf.line(c, cx, cy - s * 0.44f, cx, cy - s * 0.02f, w * 1.1f, color);
            }
            case LINK -> {
                Matrix3x2fStack m = c.getMatrices();
                m.pushMatrix();
                m.translate(cx, cy);
                m.rotate(-PI / 4);
                Sdf.rim(c, -s * 0.46f, -s * 0.13f, s * 0.48f, s * 0.26f, s * 0.13f, w, color, color, color, color);
                Sdf.rim(c, -s * 0.02f, -s * 0.13f, s * 0.48f, s * 0.26f, s * 0.13f, w, dim, dim, dim, dim);
                m.popMatrix();
            }
            case MUSIC -> {
                Sdf.disc(c, cx - s * 0.14f, cy + s * 0.24f, s * 0.13f, color);
                Sdf.line(c, cx - s * 0.03f, cy + s * 0.24f, cx - s * 0.03f, cy - s * 0.34f, w, color);
                Sdf.line(c, cx - s * 0.03f, cy - s * 0.34f, cx + s * 0.26f, cy - s * 0.20f, w * 1.2f, color);
                Sdf.line(c, cx - s * 0.03f, cy - s * 0.18f, cx + s * 0.26f, cy - s * 0.04f, w * 0.8f, dim);
            }
            case RELOAD -> {
                Sdf.arc(c, cx, cy, s * 0.32f, w * 1.1f, -PI * 0.35f, PI * 1.55f, color);
                Sdf.tri(c, cx + s * 0.27f, cy - s * 0.25f, s * 0.22f, s * 0.24f, -PI * 0.1f, 0, color);
            }
            case FOLDER -> {
                Sdf.rect(c, cx - s * 0.40f, cy - s * 0.30f, s * 0.34f, s * 0.16f, s * 0.05f, dim, dim);
                Sdf.rim(c, cx - s * 0.40f, cy - s * 0.20f, s * 0.80f, s * 0.52f, s * 0.07f, w, color, color, color, color);
            }
            case PREV -> {
                Sdf.line(c, cx + s * 0.12f, cy - s * 0.26f, cx - s * 0.12f, cy, w * 1.3f, color);
                Sdf.line(c, cx - s * 0.12f, cy, cx + s * 0.12f, cy + s * 0.26f, w * 1.3f, color);
            }
            case NEXT -> {
                Sdf.line(c, cx - s * 0.12f, cy - s * 0.26f, cx + s * 0.12f, cy, w * 1.3f, color);
                Sdf.line(c, cx + s * 0.12f, cy, cx - s * 0.12f, cy + s * 0.26f, w * 1.3f, color);
            }
            case CLOSE -> {
                Sdf.line(c, cx - s * 0.24f, cy - s * 0.24f, cx + s * 0.24f, cy + s * 0.24f, w * 1.2f, color);
                Sdf.line(c, cx + s * 0.24f, cy - s * 0.24f, cx - s * 0.24f, cy + s * 0.24f, w * 1.2f, color);
            }
            case FRIENDS -> {
                Sdf.discStroke(c, cx - s * 0.12f, cy - s * 0.16f, s * 0.14f, w, color);
                Sdf.arc(c, cx - s * 0.12f, cy + s * 0.36f, s * 0.26f, w, -PI * 0.92f, PI * 0.84f, color);
                Sdf.arc(c, cx + s * 0.16f, cy - s * 0.16f, s * 0.14f, w * 0.9f, -PI * 0.5f, PI, dim);
                Sdf.arc(c, cx + s * 0.2f, cy + s * 0.38f, s * 0.24f, w * 0.9f, -PI * 0.75f, PI * 0.5f, dim);
            }
            case CHAT -> {
                Sdf.rect(c, cx - s * 0.36f, cy - s * 0.3f, s * 0.72f, s * 0.48f, s * 0.12f, Theme.alpha(color, 0.0f), Theme.alpha(color, 0.0f));
                Sdf.rim(c, cx - s * 0.36f, cy - s * 0.3f, s * 0.72f, s * 0.48f, s * 0.12f, w, color, color, color, color);
                Sdf.line(c, cx - s * 0.18f, cy + s * 0.18f, cx - s * 0.26f, cy + s * 0.36f, w, color);
                for (int i = -1; i <= 1; i++) Sdf.disc(c, cx + i * s * 0.17f, cy - s * 0.06f, w * 0.9f, color);
            }
            case JOIN -> {
                Sdf.arc(c, cx + s * 0.05f, cy, s * 0.34f, w, -PI * 0.55f, PI * 1.1f, dim);
                Sdf.line(c, cx - s * 0.38f, cy, cx + s * 0.12f, cy, w * 1.2f, color);
                Sdf.line(c, cx - s * 0.02f, cy - s * 0.14f, cx + s * 0.13f, cy, w * 1.2f, color);
                Sdf.line(c, cx + s * 0.13f, cy, cx - s * 0.02f, cy + s * 0.14f, w * 1.2f, color);
            }
            case INVITE, SEND -> {
                Sdf.line(c, cx - s * 0.36f, cy + s * 0.04f, cx + s * 0.36f, cy - s * 0.3f, w, color);
                Sdf.line(c, cx + s * 0.36f, cy - s * 0.3f, cx + s * 0.12f, cy + s * 0.36f, w, color);
                Sdf.line(c, cx + s * 0.12f, cy + s * 0.36f, cx - s * 0.02f, cy + s * 0.1f, w, color);
                Sdf.line(c, cx - s * 0.36f, cy + s * 0.04f, cx - s * 0.02f, cy + s * 0.1f, w, color);
                Sdf.line(c, cx - s * 0.02f, cy + s * 0.1f, cx + s * 0.14f, cy - s * 0.06f, w * 0.8f, dim);
            }
            case ADDFRIEND -> {
                Sdf.discStroke(c, cx - s * 0.08f, cy - s * 0.16f, s * 0.15f, w, color);
                Sdf.arc(c, cx - s * 0.08f, cy + s * 0.38f, s * 0.27f, w, -PI * 0.92f, PI * 0.84f, dim);
                Sdf.line(c, cx + s * 0.3f, cy + s * 0.04f, cx + s * 0.3f, cy + s * 0.36f, w, color);
                Sdf.line(c, cx + s * 0.14f, cy + s * 0.2f, cx + s * 0.46f, cy + s * 0.2f, w, color);
            }
            case PROFILE -> {
                Sdf.discStroke(c, cx, cy - s * 0.14f, s * 0.17f, w, color);
                Sdf.arc(c, cx, cy + s * 0.42f, s * 0.32f, w, -PI * 0.92f, PI * 0.84f, color);
            }
            case TUNE -> {
                float[] knobs = {0.22f, -0.18f, 0.06f};
                for (int i = 0; i < 3; i++) {
                    float y = cy - s * 0.28f + i * s * 0.28f;
                    Sdf.line(c, cx - s * 0.38f, y, cx + s * 0.38f, y, w * 0.8f, dim);
                    float kx = cx + knobs[i] * s;
                    Sdf.line(c, cx - s * 0.38f, y, kx, y, w * 0.8f, color);
                    Sdf.disc(c, kx, y, w * 1.6f, color);
                }
            }
            case GLOBE -> {
                Sdf.discStroke(c, cx, cy, s * 0.40f, w, color);
                Matrix3x2fStack m = c.getMatrices();
                m.pushMatrix();
                m.translate(cx, cy);
                m.scale(0.45f, 1f);
                Sdf.discStroke(c, 0, 0, s * 0.40f, w * 1.6f, dim);
                m.popMatrix();
                Sdf.line(c, cx - s * 0.38f, cy, cx + s * 0.38f, cy, w * 0.8f, dim);
                Sdf.line(c, cx - s * 0.32f, cy - s * 0.2f, cx + s * 0.32f, cy - s * 0.2f, w * 0.6f, dim);
                Sdf.line(c, cx - s * 0.32f, cy + s * 0.2f, cx + s * 0.32f, cy + s * 0.2f, w * 0.6f, dim);
            }
            case ACCESS -> {
                Sdf.discStroke(c, cx, cy, s * 0.42f, w * 0.9f, dim);
                Sdf.disc(c, cx, cy - s * 0.20f, s * 0.07f, color);
                Sdf.line(c, cx - s * 0.22f, cy - s * 0.07f, cx + s * 0.22f, cy - s * 0.07f, w, color);
                Sdf.line(c, cx, cy - s * 0.07f, cx, cy + s * 0.08f, w, color);
                Sdf.line(c, cx, cy + s * 0.08f, cx - s * 0.12f, cy + s * 0.28f, w, color);
                Sdf.line(c, cx, cy + s * 0.08f, cx + s * 0.12f, cy + s * 0.28f, w, color);
            }
            case WORLD -> {
                // a small isometric grass block
                float r = s * 0.40f;
                Sdf.hexStroke(c, cx, cy, r, w, color, color);
                Sdf.line(c, cx - r * 0.866f, cy - r * 0.5f, cx, cy, w * 0.9f, color);
                Sdf.line(c, cx + r * 0.866f, cy - r * 0.5f, cx, cy, w * 0.9f, color);
                Sdf.line(c, cx, cy, cx, cy + r, w * 0.9f, dim);
                Sdf.line(c, cx - r * 0.866f, cy - r * 0.1f, cx, cy + r * 0.4f, w * 0.6f, dim);
                Sdf.line(c, cx + r * 0.866f, cy - r * 0.1f, cx, cy + r * 0.4f, w * 0.6f, dim);
            }
            case CHECK -> {
                Sdf.line(c, cx - s * 0.30f, cy, cx - s * 0.08f, cy + s * 0.22f, w * 1.3f, color);
                Sdf.line(c, cx - s * 0.08f, cy + s * 0.22f, cx + s * 0.32f, cy - s * 0.24f, w * 1.3f, color);
            }
        }
    }

    /** Icon for a vanilla pause-menu button, by its translation key. */
    public static Icons forVanilla(Text message) {
        String key = message.getContent() instanceof TranslatableTextContent t ? t.getKey() : "";
        return switch (key) {
            case "menu.returnToGame" -> PLAY;
            case "gui.advancements" -> TROPHY;
            case "gui.stats" -> STATS;
            case "menu.sendFeedback", "menu.feedback" -> FEEDBACK;
            case "menu.reportBugs" -> BUG;
            case "menu.options" -> GEAR;
            case "menu.shareToLan" -> LAN;
            case "menu.playerReporting" -> SHIELD;
            case "menu.returnToMenu", "menu.disconnect" -> POWER;
            case "menu.server_links" -> LINK;
            case "menu.singleplayer" -> WORLD;
            case "menu.multiplayer" -> LAN;
            case "menu.online" -> LINK;
            case "menu.quit" -> POWER;
            case "options.language", "options.language.title" -> GLOBE;
            case "options.accessibility", "options.accessibility.title" -> ACCESS;
            default -> CUBE;
        };
    }

    private static float cos(float a) { return (float) Math.cos(a); }
    private static float sin(float a) { return (float) Math.sin(a); }
}
