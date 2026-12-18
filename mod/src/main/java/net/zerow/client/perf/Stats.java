package net.zerow.client.perf;

import com.google.gson.JsonObject;
import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.MinecraftClient;
import net.zerow.client.link.Bridge;

import java.util.Arrays;

/** Frame-time statistics (average, 1% low) sent to the launcher once per second for the AI Doctor. */
public final class Stats {
    private Stats() {}

    private static final long[] frames = new long[4096];
    private static int count;
    private static long lastFrame;
    private static long lastSend;
    private static String gpu;

    public static volatile int lastFps, lastLow1;
    public static volatile float lastFrameMs;

    /** Called at the start of every frame (render thread). */
    public static void frame() {
        long t = System.nanoTime();
        if (lastFrame != 0 && count < frames.length) frames[count++] = t - lastFrame;
        lastFrame = t;
        if (t - lastSend >= 1_000_000_000L) {
            lastSend = t;
            publish();
        }
    }

    private static void publish() {
        MinecraftClient mc = MinecraftClient.getInstance();
        if (gpu == null) {
            try { gpu = RenderSystem.getDevice().getRenderer(); } catch (Throwable e) { gpu = "unknown"; }
        }
        int n = count;
        count = 0;
        if (n == 0) return;
        long[] f = Arrays.copyOf(frames, n);
        Arrays.sort(f);
        long sum = 0;
        for (long v : f) sum += v;
        double avgMs = sum / (double) n / 1e6;
        // 1% low = average FPS of the slowest 1% of frames
        int k = Math.max(1, n / 100);
        long slow = 0;
        for (int i = n - k; i < n; i++) slow += f[i];
        double lowFps = 1e9 / (slow / (double) k);
        lastFps = mc.getCurrentFps();
        lastLow1 = (int) Math.round(lowFps);
        lastFrameMs = (float) avgMs;

        if (!Bridge.connected()) return;
        Runtime rt = Runtime.getRuntime();
        JsonObject m = new JsonObject();
        m.addProperty("type", "stats");
        m.addProperty("fps", lastFps);
        m.addProperty("low1", lastLow1);
        m.addProperty("frameMs", Math.round(avgMs * 100) / 100.0);
        m.addProperty("mem", (rt.totalMemory() - rt.freeMemory()) / 1048576);
        m.addProperty("memMax", rt.maxMemory() / 1048576);
        m.addProperty("gpu", gpu);
        m.addProperty("focused", mc.isWindowFocused());
        m.addProperty("inWorld", mc.world != null);
        m.addProperty("entities", mc.world != null ? mc.world.getRegularEntityCount() : 0);
        m.addProperty("culled", Culling.culledLastSecond());
        Bridge.send(m);
    }
}
