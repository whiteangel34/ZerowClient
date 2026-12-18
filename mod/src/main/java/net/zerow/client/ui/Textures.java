package net.zerow.client.ui;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.texture.NativeImage;
import net.minecraft.client.texture.NativeImageBackedTexture;
import net.minecraft.client.util.DefaultSkinHelper;
import net.minecraft.util.Identifier;
import net.zerow.client.ZerowMod;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.UUID;

/** Player skin (from the launcher) and the music cover, as GPU textures. Render thread only. */
public final class Textures {
    private Textures() {}

    public static final Identifier SKIN = Identifier.of("zerow", "dynamic/skin");
    public static final Identifier COVER = Identifier.of("zerow", "dynamic/cover");

    private static boolean skinLoaded;
    private static boolean skinTried;
    private static boolean coverLoaded;
    private static int skinH = 64;

    /** The skin to draw: the account's real skin if the launcher passed one, else the vanilla default for the UUID. */
    public static Identifier skin() {
        if (!skinTried) {
            skinTried = true;
            String file = System.getProperty("zerow.skin", "");
            if (!file.isEmpty()) {
                try {
                    byte[] bytes = Files.readAllBytes(Path.of(file));
                    NativeImage img = NativeImage.read(bytes);
                    if (img.getWidth() == 64 && (img.getHeight() == 64 || img.getHeight() == 32)) {
                        MinecraftClient.getInstance().getTextureManager().registerTexture(SKIN, new NativeImageBackedTexture(() -> "zerow skin", img));
                        skinH = img.getHeight();
                        skinLoaded = true;
                    } else {
                        img.close();
                    }
                } catch (Exception e) {
                    ZerowMod.LOG.warn("Could not load skin {}: {}", file, e.toString());
                }
            }
        }
        if (skinLoaded) return SKIN;
        UUID id = MinecraftClient.getInstance().getSession().getUuidOrNull();
        return DefaultSkinHelper.getSkinTextures(id != null ? id : new UUID(0, 0)).body().texturePath();
    }

    /** Texture height of the current skin: 64, or 32 for legacy skins (the head and hat sit in the same place on both). */
    public static int skinHeight() {
        return skinLoaded ? skinH : 64;
    }

    // ------------------------------------------------------------------ logo
    private static final int[] LOGO_SIZES = {64, 128, 256, 512};
    private static final java.util.Map<Integer, Identifier> LOGOS = new java.util.HashMap<>();
    private static final java.util.Map<Integer, int[]> LOGO_DIMS = new java.util.HashMap<>();

    /**
     * Draws the ZerowClient logo (winged padlock), w GUI pixels wide, centred on (cx, cy).
     * The texture size is picked from the real pixel width, so it stays sharp at every GUI scale.
     */
    public static void drawLogo(net.minecraft.client.gui.DrawContext c, float cx, float cy, float w, int color) {
        drawLogo(c, cx, cy, w, color, Float.NaN);
    }

    /** With a band (-0.4..1.4): only a diagonal band of light sweeping over the logo is drawn. */
    public static void drawLogo(net.minecraft.client.gui.DrawContext c, float cx, float cy, float w, int color, float band) {
        MinecraftClient mc = MinecraftClient.getInstance();
        float px = w * (float) mc.getWindow().getScaleFactor();
        int pick = LOGO_SIZES[LOGO_SIZES.length - 1];
        for (int sz : LOGO_SIZES) if (sz >= px * 0.9f) { pick = sz; break; }
        Identifier id = logo(pick);
        if (id == null) return;
        int[] d = LOGO_DIMS.get(pick);
        float h = w * d[1] / (float) d[0];
        // linear-filtered through Zerow's textured pipeline: smooth at any size
        if (Float.isNaN(band)) net.zerow.client.render.Sdf.texRect(c, id, cx - w / 2f, cy - h / 2f, w, h, 0, 1f, color);
        else net.zerow.client.render.Sdf.texShine(c, id, cx - w / 2f, cy - h / 2f, w, h, band, color);
    }

    private static Identifier logo(int size) {
        if (LOGOS.containsKey(size)) return LOGOS.get(size);
        Identifier id = null;
        try (java.io.InputStream in = Textures.class.getResourceAsStream("/assets/zerow/textures/logo_" + size + ".png")) {
            if (in != null) {
                NativeImage img = NativeImage.read(in);
                LOGO_DIMS.put(size, new int[]{img.getWidth(), img.getHeight()});
                id = Identifier.of("zerow", "dynamic/logo_" + size);
                MinecraftClient.getInstance().getTextureManager().registerTexture(id, new NativeImageBackedTexture(() -> "zerow logo", img));
            }
        } catch (Exception e) {
            ZerowMod.LOG.warn("Logo texture {}: {}", size, e.toString());
        }
        LOGOS.put(size, id);
        return id;
    }

    /** Sets the music cover from base64 PNG; empty clears it. */
    // ---------------------------------------------------------------- friends' skins
    private static final java.util.Map<String, Identifier> FRIEND_SKINS = new java.util.HashMap<>();
    private static final java.util.Map<String, Integer> FRIEND_SKIN_H = new java.util.HashMap<>();

    /** A friend's real skin (sent by the launcher), registered once. */
    public static void setFriendSkin(String uuid, String base64) {
        try {
            NativeImage img = NativeImage.read(Base64.getDecoder().decode(base64));
            if (img.getWidth() != 64 || (img.getHeight() != 64 && img.getHeight() != 32)) { img.close(); return; }
            Identifier id = Identifier.of("zerow", "dynamic/friend/" + uuid.toLowerCase(java.util.Locale.ROOT).replaceAll("[^0-9a-f]", ""));
            MinecraftClient.getInstance().getTextureManager().registerTexture(id, new NativeImageBackedTexture(() -> "zerow friend skin", img));
            FRIEND_SKIN_H.put(uuid, img.getHeight());
            FRIEND_SKINS.put(uuid, id);
        } catch (Exception e) {
            ZerowMod.LOG.debug("friend skin {}: {}", uuid, e.toString());
        }
    }

    public static Identifier friendSkin(String uuid) {
        Identifier id = FRIEND_SKINS.get(uuid);
        if (id != null) return id;
        UUID u;
        try { u = UUID.fromString(uuid.replaceFirst("(\\w{8})(\\w{4})(\\w{4})(\\w{4})(\\w{12})", "$1-$2-$3-$4-$5")); } catch (Exception e) { u = new UUID(0, 0); }
        return DefaultSkinHelper.getSkinTextures(u).body().texturePath();
    }

    public static int friendSkinHeight(String uuid) { return FRIEND_SKIN_H.getOrDefault(uuid, 64); }

    public static void setCover(String base64) {
        MinecraftClient mc = MinecraftClient.getInstance();
        if (coverLoaded) {
            mc.getTextureManager().destroyTexture(COVER);
            coverLoaded = false;
        }
        if (base64 == null || base64.isEmpty()) return;
        try {
            NativeImage img = NativeImage.read(Base64.getDecoder().decode(base64));
            mc.getTextureManager().registerTexture(COVER, new NativeImageBackedTexture(() -> "zerow cover", img));
            coverLoaded = true;
        } catch (Exception e) {
            ZerowMod.LOG.warn("Bad cover image: {}", e.toString());
        }
    }

    public static boolean hasCover() { return coverLoaded; }
}
