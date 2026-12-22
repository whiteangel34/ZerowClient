package net.zerow.client;

import com.google.gson.JsonObject;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ServerInfo;
import net.minecraft.util.WorldSavePath;
import net.zerow.client.link.Bridge;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.file.Path;
import java.util.Objects;

public final class ZerowMod implements ClientModInitializer {
    public static final Logger LOG = LoggerFactory.getLogger("ZerowClient");
    public static final String VERSION = FabricLoader.getInstance().getModContainer("zerow")
            .map(c -> c.getMetadata().getVersion().getFriendlyString()).orElse("dev");

    private static String lastTarget = "";
    private static int ticks;

    @Override
    public void onInitializeClient() {
        LOG.info("ZerowClient {} ready (bridge: {})", VERSION, System.getProperty("zerow.bridge") != null ? "launcher" : "standalone");
        Bridge.start();
        net.zerow.client.perf.GameThread.focus();
        net.zerow.client.net.PrivateConnection.init();
    }

    /** Client tick (20/s). */
    public static void tick() {
        net.zerow.client.link.Friends.tick();
        if (++ticks % 20 != 0) return;
        String target = currentTarget();
        if (!Objects.equals(target, lastTarget)) {
            lastTarget = target;
            JsonObject m = new JsonObject();
            m.addProperty("type", "session");
            if (target.startsWith("server:")) m.addProperty("server", target.substring(7));
            if (target.startsWith("world:")) m.addProperty("world", target.substring(6));
            Bridge.send(m);
        }
    }

    /** "server:host:port", "world:<folder>" or "" (menus). */
    private static String currentTarget() {
        MinecraftClient mc = MinecraftClient.getInstance();
        if (mc.world == null) return "";
        ServerInfo info = mc.getCurrentServerEntry();
        if (info != null && !mc.isInSingleplayer()) return "server:" + info.address;
        if (mc.getServer() != null) {
            try {
                Path root = mc.getServer().getSavePath(WorldSavePath.ROOT).toAbsolutePath().normalize();
                return "world:" + root.getFileName();
            } catch (Exception ignored) {
            }
        }
        return "";
    }

    /**
     * Saves and closes the game so the launcher can start it again with the new mods and join
     * the same server/world. askLauncher = the request comes from the in-game button.
     */
    public static void quitForRelaunch(boolean askLauncher) {
        if (askLauncher) Bridge.send("requestRelaunch");
        // stop() disconnects (saving a singleplayer world) before the window closes
        MinecraftClient.getInstance().scheduleStop();
    }
}
