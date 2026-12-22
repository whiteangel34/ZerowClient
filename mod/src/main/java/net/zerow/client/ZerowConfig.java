package net.zerow.client;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import net.zerow.client.link.Bridge;
import net.fabricmc.loader.api.FabricLoader;

import java.io.Reader;
import java.io.Writer;
import java.nio.file.Files;
import java.nio.file.Path;

/** Zerow settings. Saved in config/zerow.json; the launcher can push changes live through the bridge. */
public final class ZerowConfig {
    public boolean occlusionCulling = true;
    public boolean fastRoute = true;
    public boolean framePacing = true;   // even frame times when FPS is capped
    public boolean smoothMenus = true;   // menus at the monitor's refresh rate instead of 60
    public boolean smoothScroll = true;  // lists glide instead of jumping   // connect through the server address that answers fastest
    public int entityDistance = 64;
    public int blockEntityDistance = 48;
    public int particleLimit = 2000;
    public int unfocusedFps = 30;
    public boolean musicWidget = true;
    public boolean clockWidget = true;
    public boolean profileWidget = true;
    public boolean clock24h = true;
    public boolean titleBackground = true;
    public boolean fxGlass = true;     // frosted glass panels over a GPU blur of the scene
    public boolean fxBlur = true;      // Zerow's blur instead of Minecraft's menu blur (all menus)
    public boolean fxBloom = true;     // glow on bright UI in Zerow screens
    public boolean fxHolo = true;      // holographic 3D heads
    public boolean vanillaSkin = true; // Zerow look for Minecraft's own menus
    public boolean guardPacks = true;      // ask before a resource pack from another website
    public boolean guardTransfers = true;  // ask before a server moves you to a server on another site
    public boolean guardLinks = true;      // red warning on chat links to IP loggers and shorteners
    public boolean ipGuard = true;         // old all-in-one switch, only read to carry an "off" over
    public java.util.List<String> trustedHosts = new java.util.ArrayList<>();   // "server-site>other-site" the player allowed

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve("zerow.json");
    public static ZerowConfig INSTANCE = load();

    public static ZerowConfig load() {
        try (Reader r = Files.newBufferedReader(FILE)) {
            ZerowConfig c = GSON.fromJson(r, ZerowConfig.class);
            if (c != null) return c.clamp();
        } catch (Exception ignored) {
        }
        return new ZerowConfig();
    }

    /** Saves a change made in game and tells the launcher, so its copy does not undo it on the next start. */
    public void save() {
        write();
        JsonObject m = new JsonObject();
        m.addProperty("type", "settings");
        m.add("settings", GSON.toJsonTree(this));
        Bridge.send(m);
    }

    private void write() {
        try {
            Files.createDirectories(FILE.getParent());
            try (Writer w = Files.newBufferedWriter(FILE)) { GSON.toJson(this, w); }
        } catch (Exception e) {
            ZerowMod.LOG.warn("Could not save zerow.json: {}", e.toString());
        }
    }

    /** Applies the keys the launcher sent (unknown keys are ignored). */
    public void apply(JsonObject s) {
        if (s.has("occlusionCulling")) occlusionCulling = s.get("occlusionCulling").getAsBoolean();
        if (s.has("fastRoute")) fastRoute = s.get("fastRoute").getAsBoolean();
        if (s.has("framePacing")) framePacing = s.get("framePacing").getAsBoolean();
        if (s.has("smoothMenus")) smoothMenus = s.get("smoothMenus").getAsBoolean();
        if (s.has("smoothScroll")) smoothScroll = s.get("smoothScroll").getAsBoolean();
        if (s.has("entityDistance")) entityDistance = s.get("entityDistance").getAsInt();
        if (s.has("blockEntityDistance")) blockEntityDistance = s.get("blockEntityDistance").getAsInt();
        if (s.has("particleLimit")) particleLimit = s.get("particleLimit").getAsInt();
        if (s.has("unfocusedFps")) unfocusedFps = s.get("unfocusedFps").getAsInt();
        if (s.has("musicWidget")) musicWidget = s.get("musicWidget").getAsBoolean();
        if (s.has("clockWidget")) clockWidget = s.get("clockWidget").getAsBoolean();
        if (s.has("profileWidget")) profileWidget = s.get("profileWidget").getAsBoolean();
        if (s.has("clock24h")) clock24h = s.get("clock24h").getAsBoolean();
        if (s.has("titleBackground")) titleBackground = s.get("titleBackground").getAsBoolean();
        if (s.has("fxGlass")) fxGlass = s.get("fxGlass").getAsBoolean();
        if (s.has("fxBlur")) fxBlur = s.get("fxBlur").getAsBoolean();
        if (s.has("fxBloom")) fxBloom = s.get("fxBloom").getAsBoolean();
        if (s.has("fxHolo")) fxHolo = s.get("fxHolo").getAsBoolean();
        if (s.has("vanillaSkin")) vanillaSkin = s.get("vanillaSkin").getAsBoolean();
        if (s.has("guardPacks")) guardPacks = s.get("guardPacks").getAsBoolean();
        if (s.has("guardTransfers")) guardTransfers = s.get("guardTransfers").getAsBoolean();
        if (s.has("guardLinks")) guardLinks = s.get("guardLinks").getAsBoolean();
        clamp();
        write(); // from the launcher: no echo back
    }

    private ZerowConfig clamp() {
        trustedHosts.removeIf(h -> h == null || !(h.startsWith("pack:") || h.startsWith("move:")));   // old shared list
        if (!ipGuard) { guardPacks = guardTransfers = guardLinks = false; ipGuard = true; }
        entityDistance = Math.max(16, Math.min(512, entityDistance));
        blockEntityDistance = Math.max(16, Math.min(512, blockEntityDistance));
        particleLimit = Math.max(200, Math.min(100000, particleLimit));
        unfocusedFps = Math.max(0, Math.min(240, unfocusedFps));
        return this;
    }
}
