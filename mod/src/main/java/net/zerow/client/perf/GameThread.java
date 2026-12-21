package net.zerow.client.perf;

import net.zerow.client.ZerowMod;
import org.lwjgl.system.APIUtil;
import org.lwjgl.system.JNI;
import org.lwjgl.system.MemoryStack;
import org.lwjgl.system.SharedLibrary;

import java.nio.IntBuffer;
import java.util.Locale;

import static org.lwjgl.system.MemoryUtil.memAddress;

/**
 * GPU focus, in-game half (Windows only).
 *
 * Registers the render thread with the Multimedia Class Scheduler Service as a
 * "Games" task, the same thing DirectX games do: Windows then schedules it ahead
 * of normal threads (with a built-in share kept for the rest of the system) and
 * raises the GPU priority of what it submits. The launcher handles the
 * process-wide part (GPU scheduling class, no power throttling).
 *
 * Turned off with -Dzerow.gpuFocus=false (the "GPU focus" toggle in the launcher).
 */
public final class GameThread {
    private static final int AVRT_PRIORITY_HIGH = 1;
    private static SharedLibrary avrt; // kept loaded for the lifetime of the game
    private static boolean done;

    private GameThread() {
    }

    /** Call on the render thread. Safe to call more than once. */
    public static void focus() {
        if (done) return;
        done = true;
        if (!System.getProperty("os.name", "").toLowerCase(Locale.ROOT).startsWith("windows")) return;
        if ("false".equals(System.getProperty("zerow.gpuFocus"))) return;
        try {
            avrt = APIUtil.apiCreateLibrary("avrt");
            long setTask = APIUtil.apiGetFunctionAddressOptional(avrt, "AvSetMmThreadCharacteristicsW");
            long setPrio = APIUtil.apiGetFunctionAddressOptional(avrt, "AvSetMmThreadPriority");
            if (setTask == 0) return;
            try (MemoryStack stack = MemoryStack.stackPush()) {
                IntBuffer taskIndex = stack.mallocInt(1);
                taskIndex.put(0, 0);
                long handle = JNI.invokePPP(memAddress(stack.UTF16("Games")), memAddress(taskIndex), setTask);
                if (handle == 0) {
                    ZerowMod.LOG.info("GPU focus: Windows did not accept the render thread as a game thread");
                    return;
                }
                boolean high = setPrio != 0 && JNI.invokePI(handle, AVRT_PRIORITY_HIGH, setPrio) != 0;
                ZerowMod.LOG.info("GPU focus: '{}' scheduled as a Games thread ({} priority)",
                        Thread.currentThread().getName(), high ? "high" : "normal");
            }
        } catch (Throwable t) {
            ZerowMod.LOG.warn("GPU focus unavailable: {}", t.toString());
        }
    }
}
