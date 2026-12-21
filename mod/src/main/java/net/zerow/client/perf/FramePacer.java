package net.zerow.client.perf;

import net.zerow.client.ZerowConfig;
import org.lwjgl.glfw.GLFW;

/**
 * Even frame times when the frame rate is capped. Minecraft's limiter waits with one coarse timer call
 * and then restarts its schedule from wherever it woke up, so frames land early or late by up to the
 * OS timer's granularity and the average falls below the cap. This one keeps a fixed schedule
 * (deadline = previous deadline + one frame), waits coarsely (still handling window events) until just
 * before the deadline, then spins the last fraction of a millisecond. How early it stops waiting adapts
 * to how much this PC's timer overshoots, so the spin stays as short as possible.
 */
public final class FramePacer {
    private FramePacer() {}

    private static double deadline;          // GLFW seconds
    private static int lastFps;
    private static double margin = 0.0015;   // seconds before the deadline where the coarse wait stops
    private static double overshoot = 0.0005;

    /** Returns false to let Minecraft's own limiter run (setting off). */
    public static boolean limit(int fps) {
        if (!ZerowConfig.INSTANCE.framePacing || fps <= 0) return false;
        double period = 1.0 / fps;
        double now = GLFW.glfwGetTime();
        if (fps != lastFps || deadline == 0 || now - deadline > period) deadline = now;   // new cap or fell behind: restart
        lastFps = fps;
        deadline += period;

        // coarse wait, waking for window events like Minecraft does
        while (true) {
            now = GLFW.glfwGetTime();
            double left = deadline - now - margin;
            if (left <= 0) break;
            double intended = now + left;
            GLFW.glfwWaitEventsTimeout(left);
            double late = GLFW.glfwGetTime() - intended;
            if (late > 0) overshoot = overshoot * 0.9 + late * 0.1;   // learn this PC's timer
        }
        margin = Math.max(0.0003, Math.min(0.004, overshoot * 1.5 + 0.0002));

        // fine wait: a short spin to the exact deadline
        while (GLFW.glfwGetTime() < deadline) Thread.onSpinWait();
        return true;
    }
}
