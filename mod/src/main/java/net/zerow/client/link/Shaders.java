package net.zerow.client.link;

import net.fabricmc.loader.api.FabricLoader;
import net.zerow.client.ZerowMod;

import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;

/**
 * Shader packs through Iris, without a compile-time dependency (Iris is only present when the
 * player turned on Shader support). Uses Iris' own config + reload, same as its R key.
 */
public final class Shaders {
    private Shaders() {}

    public static boolean available() { return FabricLoader.getInstance().isModLoaded("iris"); }

    private static Class<?> iris() throws ClassNotFoundException { return Class.forName("net.irisshaders.iris.Iris"); }

    private static Object config() throws Exception { return iris().getMethod("getIrisConfig").invoke(null); }

    public static Path folder() { return FabricLoader.getInstance().getGameDir().resolve("shaderpacks"); }

    public static List<String> packs() {
        List<String> out = new ArrayList<>();
        try (Stream<Path> s = Files.list(folder())) {
            s.forEach(p -> {
                String n = p.getFileName().toString();
                if (Files.isDirectory(p) || n.toLowerCase().endsWith(".zip")) out.add(n);
            });
        } catch (Exception ignored) {
        }
        out.sort(String.CASE_INSENSITIVE_ORDER);
        return out;
    }

    /** Current pack name, or null when shaders are off / Iris missing. */
    public static String current() {
        if (!available()) return null;
        try {
            Object cfg = config();
            if (!(boolean) cfg.getClass().getMethod("areShadersEnabled").invoke(cfg)) return null;
            @SuppressWarnings("unchecked")
            Optional<String> name = (Optional<String>) cfg.getClass().getMethod("getShaderPackName").invoke(cfg);
            return name.orElse(null);
        } catch (Throwable t) {
            return null;
        }
    }

    /**
     * Switches to a pack (file name) and reloads. null keeps the current pack and only reloads
     * (picks up an updated file). "" turns shaders off.
     */
    public static boolean apply(String pack) {
        if (!available()) return false;
        try {
            Object cfg = config();
            Class<?> cc = cfg.getClass();
            if (pack != null) {
                if (pack.isEmpty()) {
                    cc.getMethod("setShadersEnabled", boolean.class).invoke(cfg, false);
                } else {
                    cc.getMethod("setShaderPackName", String.class).invoke(cfg, pack);
                    cc.getMethod("setShadersEnabled", boolean.class).invoke(cfg, true);
                }
                cc.getMethod("save").invoke(cfg);
            }
            Method reload = iris().getMethod("reload");
            reload.invoke(null);
            return true;
        } catch (Throwable t) {
            ZerowMod.LOG.warn("Shader reload failed: {}", t.toString());
            return false;
        }
    }
}
