package net.zerow.client.render;

import com.mojang.blaze3d.buffers.GpuBufferSlice;
import com.mojang.blaze3d.pipeline.BlendFunction;
import com.mojang.blaze3d.pipeline.RenderPipeline;
import com.mojang.blaze3d.platform.DepthTestFunction;
import com.mojang.blaze3d.systems.GpuDevice;
import com.mojang.blaze3d.systems.RenderPass;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.textures.FilterMode;
import com.mojang.blaze3d.textures.GpuTexture;
import com.mojang.blaze3d.textures.GpuTextureView;
import com.mojang.blaze3d.textures.TextureFormat;
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gl.Framebuffer;
import net.minecraft.client.gl.GpuSampler;
import net.minecraft.client.gl.UniformType;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.VertexFormats;
import net.minecraft.client.texture.TextureSetup;
import net.minecraft.util.Identifier;
import net.minecraft.util.Util;
import net.zerow.client.ZerowConfig;
import net.zerow.client.ZerowMod;
import org.jetbrains.annotations.Nullable;
import org.joml.Matrix4f;
import org.joml.Vector3f;
import org.joml.Vector4f;

import java.util.OptionalInt;

/**
 * ZerowClient's GPU post-processing for the GUI, built on Minecraft's own render-pass API
 * (so it runs on OpenGL and on VulkanMod alike):
 *
 * <ul>
 *   <li><b>Backdrop</b>: where Minecraft would run its menu blur, the frame is instead blurred by a
 *       dual-Kawase chain (1/2 to 1/16 resolution and back). The result is kept as a texture that
 *       frosted-glass panels sample, refract and tint. How much of it replaces the frame itself
 *       follows the player's "Menu Background Blur" option, with an eased focus pull.</li>
 *   <li><b>Bloom</b>: after the GUI is drawn on Zerow screens, bright pixels are extracted with a
 *       soft knee, blurred through the same chain and added back, so lights, rings and text glow.</li>
 * </ul>
 *
 * If anything here fails (an unusual driver or render backend) it turns itself off and the game
 * falls back to Minecraft's normal blur; the UI keeps working with its plain glass.
 */
public final class Fx {
    private Fx() {}

    // ------------------------------------------------------------------ pipelines

    private static final Identifier QUAD = Identifier.of("zerow", "core/fx_quad");

    private static RenderPipeline fxPipeline(String name, @Nullable BlendFunction blend) {
        RenderPipeline.Builder b = RenderPipeline.builder()
                .withLocation(Identifier.of("zerow", "pipeline/fx_" + name))
                .withVertexShader(QUAD)
                .withFragmentShader(Identifier.of("zerow", "core/fx_" + name))
                .withUniform("DynamicTransforms", UniformType.UNIFORM_BUFFER)
                .withSampler("InSampler")
                .withDepthTestFunction(DepthTestFunction.NO_DEPTH_TEST)
                .withDepthWrite(false)
                .withCull(false)
                .withVertexFormat(VertexFormats.EMPTY, VertexFormat.DrawMode.TRIANGLES);
        if (blend != null) b.withBlend(blend); else b.withoutBlend();
        return b.build();
    }

    private static final RenderPipeline DOWN = fxPipeline("down", null);
    private static final RenderPipeline UP = fxPipeline("up", null);
    private static final RenderPipeline MIX = fxPipeline("mix", BlendFunction.TRANSLUCENT);
    private static final RenderPipeline ADD = fxPipeline("add", BlendFunction.ADDITIVE);

    // ------------------------------------------------------------------ state

    private static final float DARKEN = 0.30f;               // the blurred scene behind menus is dimmed by this much
    private static final int LEVELS = 4;                    // 1/2, 1/4, 1/8, 1/16
    private static final GpuTexture[] TEX = new GpuTexture[LEVELS];
    private static final GpuTextureView[] VIEW = new GpuTextureView[LEVELS];
    private static int texW = -1, texH = -1;

    private static boolean ok = true;                       // false after a failure: plain vanilla path
    private static boolean blurThisFrame;                   // a blur layer was requested during this frame's GUI extraction
    private static boolean blurLastFrame;
    private static boolean backdropReady;                   // the backdrop texture holds this frame's blur
    private static float writeback = -1;                    // -1: follow the menu-blur option
    private static float bloom;                             // bloom strength requested for this frame
    private static long focusSince;

    /** Frame start (before GUI extraction): size the targets, reset requests. */
    public static void beginFrame() {
        blurLastFrame = blurThisFrame;
        blurThisFrame = false;
        backdropReady = false;
        writeback = -1;
        bloom = 0;
        if (!ok) return;
        try {
            Framebuffer fb = MinecraftClient.getInstance().getFramebuffer();
            ensureTargets(fb.textureWidth, fb.textureHeight);
        } catch (Throwable t) {
            fail("allocating effect targets", t);
        }
    }

    /** Called when anything asks for a blur layer this frame (vanilla screens or ours). */
    public static void onBlurRequested() {
        if (!blurThisFrame && !blurLastFrame) focusSince = Util.getMeasuringTimeMs();
        blurThisFrame = true;
    }

    /**
     * A Zerow screen wants frosted glass: makes sure this frame gets a blur layer (exactly once)
     * and says how much of the blur replaces the frame (0 = keep the background sharp).
     */
    public static void backdrop(DrawContext c, float frameBlur) {
        if (!ok || !ZerowConfig.INSTANCE.fxGlass) return;
        if (!blurThisFrame) {
            c.applyBlur();
            writeback = frameBlur;
        }
    }

    /** Requests the bloom pass after this frame's GUI. */
    public static void bloom(float strength) {
        if (ok && ZerowConfig.INSTANCE.fxBloom) bloom = Math.max(bloom, strength);
    }

    /**
     * True while frosted glass can sample this frame's backdrop (asked during GUI extraction).
     * Not under VulkanMod: there a GUI draw sees a stale copy of a texture rendered this frame
     * (Minecraft's own post passes do not), so glass falls back to the classic tinted panels;
     * the blur, bloom and holograms still run.
     */
    public static boolean glassReady() {
        return ok && ZerowConfig.INSTANCE.fxGlass && blurThisFrame && VIEW[0] != null && !flippedTargets();
    }

    public static @Nullable TextureSetup backdropTexture() {
        if (VIEW[0] == null) return null;
        return TextureSetup.of(VIEW[0], linear());
    }

    // ------------------------------------------------------------------ passes

    /**
     * Replaces Minecraft's menu blur (called from the GUI renderer between the layers below and above the blur).
     * Returns false when the vanilla blur should run instead.
     */
    public static boolean blur() {
        if (!ok || VIEW[0] == null) return false;
        boolean ours = writeback >= 0 || ZerowConfig.INSTANCE.fxBlur;
        boolean glass = ZerowConfig.INSTANCE.fxGlass && !flippedTargets();
        if (!ours && !glass) return false;
        if (writeback == 0 && !glass) return true;    // a Zerow screen asked only for glass, which is off here
        try {
            Framebuffer fb = MinecraftClient.getInstance().getFramebuffer();
            chain(fb.getColorAttachmentView(), 1.0f, 0f, 0f, LEVELS);
            readable(VIEW[0]);                        // the GUI samples it next (frosted glass)
            backdropReady = true;
            if (!ours) return false;              // glass gets its backdrop, the frame gets Minecraft's own blur
            float amount;
            if (writeback >= 0) amount = writeback;
            else {
                float opt = MinecraftClient.getInstance().options.getMenuBackgroundBlurrinessValue();
                amount = opt < 1 ? 0 : Math.min(1f, 0.45f + opt * 0.11f);
            }
            float pull = Math.min(1f, (Util.getMeasuringTimeMs() - focusSince) / 260f);
            amount *= 1 - (1 - pull) * (1 - pull) * (1 - pull);
            if (amount > 0.004f) pass(MIX, VIEW[0], fb.getColorAttachmentView(), 0, DARKEN, amount, noiseSeed());
            return true;
        } catch (Throwable t) {
            fail("blurring the menu background", t);
            return false;
        }
    }

    /** After the GUI: bloom, if a Zerow screen asked for it this frame. */
    public static void afterGui() {
        if (!ok || bloom <= 0 || VIEW[0] == null) return;
        try {
            Framebuffer fb = MinecraftClient.getInstance().getFramebuffer();
            chain(fb.getColorAttachmentView(), 1.0f, 0.80f, 0.18f, 3);   // tighter: down to 1/8 only
            pass(ADD, VIEW[0], fb.getColorAttachmentView(), 0, 0, bloom, noiseSeed());
        } catch (Throwable t) {
            fail("bloom", t);
        }
    }

    /** Dual-Kawase: down to 1/16 and back up to 1/2 (result in level 0). threshold > 0 = bright-pass first. */
    private static void chain(GpuTextureView src, float spread, float threshold, float knee, int levels) {
        pass(DOWN, src, VIEW[0], spread, threshold, knee, 0);
        for (int i = 1; i < levels; i++) pass(DOWN, VIEW[i - 1], VIEW[i], spread, 0, 0, 0);
        for (int i = levels - 1; i > 0; i--) pass(UP, VIEW[i], VIEW[i - 1], spread, 0, 0, 0);
    }

    private static void pass(RenderPipeline pipe, GpuTextureView src, GpuTextureView dst, float a, float b, float c, float d) {
        readable(src);
        Vector3f texel = new Vector3f(1f / src.getWidth(0), 1f / src.getHeight(0), 0f);
        GpuBufferSlice u = RenderSystem.getDynamicUniforms().write(new Matrix4f(), new Vector4f(a, b, c, d), texel, new Matrix4f());
        try (RenderPass p = RenderSystem.getDevice().createCommandEncoder().createRenderPass(() -> "Zerow fx", dst, OptionalInt.empty())) {
            p.setPipeline(pipe);
            RenderSystem.bindDefaultUniforms(p);
            p.setUniform("DynamicTransforms", u);
            p.bindTexture("InSampler", src, linear());
            p.draw(0, 3);
        }
    }

    private static float noiseSeed() { return (Util.getMeasuringTimeMs() % 100_000L) / 1000f; }

    private static GpuSampler linear() { return RenderSystem.getSamplerCache().get(FilterMode.LINEAR); }

    private static void ensureTargets(int w, int h) {
        if (w == texW && h == texH && VIEW[0] != null) return;
        release();
        GpuDevice dev = RenderSystem.getDevice();
        int usage = GpuTexture.USAGE_RENDER_ATTACHMENT | GpuTexture.USAGE_TEXTURE_BINDING | GpuTexture.USAGE_COPY_DST;
        for (int i = 0; i < LEVELS; i++) {
            int lw = Math.max(1, w >> (i + 1)), lh = Math.max(1, h >> (i + 1));
            final int level = i;
            TEX[i] = dev.createTexture(() -> "Zerow fx " + level, usage, TextureFormat.RGBA8, lw, lh, 1, 1);
            VIEW[i] = dev.createTextureView(TEX[i]);
        }
        texW = w;
        texH = h;
    }

    private static void release() {
        for (int i = 0; i < LEVELS; i++) {
            if (VIEW[i] != null) VIEW[i].close();
            if (TEX[i] != null) TEX[i].close();
            VIEW[i] = null;
            TEX[i] = null;
        }
        texW = texH = -1;
    }

    private static void fail(String what, Throwable t) {
        ok = false;
        // the targets stay allocated: GUI elements extracted this frame may still point at them
        ZerowMod.LOG.error("ZerowClient effects turned off after an error while {}: {}", what, t.toString(), t);
    }

    public static boolean working() { return ok; }

    // ------------------------------------------------------------------ VulkanMod

    private static java.lang.reflect.Method vkRenderer, vkEndPass, vkNeedsClear, vkGetFbo, vkFboBind, vkImage, vkReadOnly;

    /**
     * Under VulkanMod a texture must leave the render pass and be put in a shader-readable layout before
     * it is sampled; VulkanMod does exactly this for Minecraft's own post passes. Called reflectively so
     * the mod does not depend on VulkanMod.
     */
    private static void readable(GpuTextureView view) {
        if (!flippedTargets()) return;
        try {
            if (vkRenderer == null) {
                ClassLoader cl = RenderSystem.getDevice().getClass().getClassLoader();
                Class<?> renderer = Class.forName("net.vulkanmod.vulkan.Renderer", false, cl);
                Class<?> tex = Class.forName("net.vulkanmod.render.engine.VkGpuTexture", false, cl);
                vkRenderer = renderer.getMethod("getInstance");
                vkEndPass = renderer.getMethod("endRenderPass");
                vkNeedsClear = tex.getMethod("needsClear");
                vkGetFbo = tex.getMethod("getFbo", GpuTexture.class);
                vkFboBind = vkGetFbo.getReturnType().getMethod("bind");
                vkImage = tex.getMethod("getVulkanImage");
                vkReadOnly = vkImage.getReturnType().getMethod("readOnlyLayout");
            }
            vkEndPass.invoke(vkRenderer.invoke(null));
            GpuTexture t = view.texture();
            if ((boolean) vkNeedsClear.invoke(t)) vkFboBind.invoke(vkGetFbo.invoke(t, (Object) null));
            vkReadOnly.invoke(vkImage.invoke(t));
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("VulkanMod layout transition unavailable", e);
        }
    }

    private static int flipped = -1;

    /**
     * VulkanMod keeps OpenGL's picture orientation by flipping the viewport, so each full-screen pass
     * turns its target upside down; after the (odd) blur chain the backdrop is stored the other way up.
     */
    public static boolean flippedTargets() {
        if (flipped < 0) {
            String dev = RenderSystem.getDevice().getClass().getName().toLowerCase(java.util.Locale.ROOT);
            flipped = dev.contains("vulkan") ? 1 : 0;
        }
        return flipped == 1;
    }
}
