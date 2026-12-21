package net.zerow.client.ui;

import net.minecraft.client.gl.RenderPipelines;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.util.Identifier;
import org.joml.Matrix3x2f;
import org.joml.Matrix3x2fStack;

/**
 * A real 3D player head (orthographic) drawn with the GUI's 2D pipeline: every visible
 * cube face is an affine image of its 8x8 skin region, so it needs no entity renderer and
 * works on the title screen before any world exists.
 */
public final class Head3D {
    private Head3D() {}

    // face: skin u, v, origin corner (x,y,z), U edge, V edge, normal, shade
    private static final float[][] FACES = {
            // u   v    ox  oy  oz   ux uy uz   vx vy vz   nx ny nz  shade
            { 8,  8,  -1,  1,  1,   2, 0, 0,   0,-2, 0,   0, 0, 1,  1.00f}, // front
            {24,  8,   1,  1, -1,  -2, 0, 0,   0,-2, 0,   0, 0,-1,  0.70f}, // back
            { 0,  8,  -1,  1, -1,   0, 0, 2,   0,-2, 0,  -1, 0, 0,  0.80f}, // right side of the head (viewer's left)
            {16,  8,   1,  1,  1,   0, 0,-2,   0,-2, 0,   1, 0, 0,  0.80f}, // left side
            { 8,  0,  -1,  1, -1,   2, 0, 0,   0, 0, 2,   0, 1, 0,  1.10f}, // top
            {16,  0,  -1, -1,  1,   2, 0, 0,   0, 0,-2,   0,-1, 0,  0.55f}, // bottom
    };

    /**
     * @param size  edge length of the cube in GUI pixels
     * @param yaw   rotation around the vertical axis (radians)
     * @param pitch tilt towards the viewer (radians, positive shows the top)
     */
    private static final java.util.Map<Object, double[]> LOOK = new java.util.WeakHashMap<>();

    /** Eases a head's yaw/pitch towards where it should look, so it turns smoothly instead of snapping. */
    public static float[] follow(Object owner, float yaw, float pitch) {
        long now = net.minecraft.util.Util.getMeasuringTimeMs();
        double[] s = LOOK.computeIfAbsent(owner, k -> new double[]{yaw, pitch, now});
        double dt = Math.min(0.1, Math.max(0, (now - s[2]) / 1000.0));
        double k = 1 - Math.exp(-dt * 12);
        s[0] += (yaw - s[0]) * k;
        s[1] += (pitch - s[1]) * k;
        s[2] = now;
        return new float[]{(float) s[0], (float) s[1]};
    }

    public static void draw(DrawContext c, Identifier skin, int skinH, float cx, float cy, float size, float yaw, float pitch, float alpha) {
        // big heads become full holograms, small ones only get a hint of it
        float holo = net.zerow.client.ZerowConfig.INSTANCE.fxHolo ? Math.max(0.15f, Math.min(1f, (size - 8f) / 34f)) : -1f;
        drawLayer(c, skin, skinH, cx, cy, size / 2f, yaw, pitch, 0, alpha, holo);
        drawLayer(c, skin, skinH, cx, cy, size / 2f * 1.125f, yaw, pitch, 32, alpha, holo); // hat layer
    }

    private static void drawLayer(DrawContext c, Identifier skin, int skinH, float cx, float cy, float half, float yaw, float pitch, int uOff, float alpha, float holo) {
        float cyw = (float) Math.cos(yaw), syw = (float) Math.sin(yaw);
        float cp = (float) Math.cos(pitch), sp = (float) Math.sin(pitch);
        Matrix3x2fStack m = c.getMatrices();
        for (float[] f : FACES) {
            // visibility: rotate the normal, keep faces pointing at the viewer (+z)
            float[] n = rot(f[11], f[12], f[13], cyw, syw, cp, sp);
            if (n[2] <= 0.01f) continue;
            float[] o = rot(f[2] * half, f[3] * half, f[4] * half, cyw, syw, cp, sp);
            float[] u = rot(f[5] * half, f[6] * half, f[7] * half, cyw, syw, cp, sp);
            float[] v = rot(f[8] * half, f[9] * half, f[10] * half, cyw, syw, cp, sp);
            // screen = (cx + x, cy - y); texture square is 8x8 units
            Matrix3x2f aff = new Matrix3x2f(u[0] / 8f, -u[1] / 8f, v[0] / 8f, -v[1] / 8f, cx + o[0], cy - o[1]);
            float shade = Math.min(1f, f[14] * (0.75f + 0.25f * n[2]));
            int g = Math.round(255 * shade);
            int color = (Math.round(255 * alpha) << 24) | (g << 16) | (g << 8) | g;
            if (holo >= 0) {
                net.zerow.client.render.Sdf.face(c, skin, skinH, new Matrix3x2f(m).mul(aff), (int) f[0] + uOff, (int) f[1], 1f - 0.62f * holo, holo, color);
                continue;
            }
            m.pushMatrix();
            m.mul(aff);
            c.drawTexture(RenderPipelines.GUI_TEXTURED, skin, 0, 0, f[0] + uOff, f[1], 8, 8, 8, 8, 64, skinH, color);
            m.popMatrix();
        }
    }

    /** Yaw around Y, then pitch around X. */
    private static float[] rot(float x, float y, float z, float cyw, float syw, float cp, float sp) {
        float x1 = x * cyw + z * syw;
        float z1 = -x * syw + z * cyw;
        float y2 = y * cp - z1 * sp;
        float z2 = y * sp + z1 * cp;
        return new float[]{x1, y2, z2};
    }
}
