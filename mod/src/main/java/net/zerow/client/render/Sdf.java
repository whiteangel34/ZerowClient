package net.zerow.client.render;

import com.mojang.blaze3d.pipeline.BlendFunction;
import com.mojang.blaze3d.pipeline.RenderPipeline;
import com.mojang.blaze3d.platform.DepthTestFunction;
import com.mojang.blaze3d.shaders.ShaderType;
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.gl.UniformType;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.ScreenRect;
import net.minecraft.client.gui.render.state.SimpleGuiElementRenderState;
import net.minecraft.client.render.VertexConsumer;
import net.minecraft.client.render.VertexFormats;
import net.minecraft.client.texture.TextureSetup;
import net.minecraft.util.Identifier;
import net.zerow.client.ZerowMod;
import net.zerow.client.mixin.DrawContextAccessor;
import org.jetbrains.annotations.Nullable;
import org.joml.Matrix3x2f;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Zerow's own GUI renderer: signed-distance-field shapes drawn by a custom shader pipeline.
 * Rounded glass, rims, soft glows, hexagons and reactor rings are computed per screen pixel,
 * so they stay smooth and anti-aliased at every GUI scale (no pixel-block rectangles).
 *
 * Without Fabric API the game does not load mod assets, so the shader source is served
 * straight from this jar (see ShaderLoaderMixin). Shader files use // comments only: VulkanMod's GLSL
 * converter misreads words like "in" inside block comments as declarations.
 */
public final class Sdf {
    private Sdf() {}

    public static final Identifier SHADER = Identifier.of("zerow", "core/sdf");

    public static final RenderPipeline PIPELINE = RenderPipeline.builder()
            .withLocation(Identifier.of("zerow", "pipeline/sdf"))
            .withUniform("DynamicTransforms", UniformType.UNIFORM_BUFFER)
            .withUniform("Projection", UniformType.UNIFORM_BUFFER)
            .withVertexShader(SHADER)
            .withFragmentShader(SHADER)
            .withBlend(BlendFunction.TRANSLUCENT)
            .withDepthTestFunction(DepthTestFunction.NO_DEPTH_TEST)
            .withCull(false)
            .withVertexFormat(VertexFormats.POSITION_COLOR_TEXTURE_OVERLAY_LIGHT_NORMAL, VertexFormat.DrawMode.QUADS)
            .build();

    public static final Identifier SHADER_TEX = Identifier.of("zerow", "core/sdf_tex");

    /** Same shapes, but filled with a texture (album covers, logo): linear filtering, optional black and white. */
    public static final RenderPipeline PIPELINE_TEX = RenderPipeline.builder()
            .withLocation(Identifier.of("zerow", "pipeline/sdf_tex"))
            .withUniform("DynamicTransforms", UniformType.UNIFORM_BUFFER)
            .withUniform("Projection", UniformType.UNIFORM_BUFFER)
            .withVertexShader(SHADER)
            .withFragmentShader(SHADER_TEX)
            .withSampler("Sampler0")
            .withBlend(BlendFunction.TRANSLUCENT)
            .withDepthTestFunction(DepthTestFunction.NO_DEPTH_TEST)
            .withCull(false)
            .withVertexFormat(VertexFormats.POSITION_COLOR_TEXTURE_OVERLAY_LIGHT_NORMAL, VertexFormat.DrawMode.QUADS)
            .build();

    static final int TEX_RRECT = 20, TEX_DISC = 21, TEX_FACE = 22;

    public static final Identifier SHADER_GLASS = Identifier.of("zerow", "core/sdf_glass");

    /** Frosted glass: samples the blurred backdrop from {@link Fx} at the panel's screen position. */
    public static final RenderPipeline PIPELINE_GLASS = RenderPipeline.builder()
            .withLocation(Identifier.of("zerow", "pipeline/sdf_glass"))
            .withUniform("DynamicTransforms", UniformType.UNIFORM_BUFFER)
            .withUniform("Projection", UniformType.UNIFORM_BUFFER)
            .withUniform("Globals", UniformType.UNIFORM_BUFFER)
            .withVertexShader(SHADER)
            .withFragmentShader(SHADER_GLASS)
            .withSampler("Sampler0")
            .withBlend(BlendFunction.TRANSLUCENT)
            .withDepthTestFunction(DepthTestFunction.NO_DEPTH_TEST)
            .withCull(false)
            .withVertexFormat(VertexFormats.POSITION_COLOR_TEXTURE_OVERLAY_LIGHT_NORMAL, VertexFormat.DrawMode.QUADS)
            .build();

    static final int GLASS = 30;

    // modes, must match sdf.fsh
    static final int RRECT = 0, RRECT_STROKE = 1, RRECT_GLOW = 2, HEX = 3, HEX_STROKE = 4, HEX_GLOW = 5, RING = 6, DISC = 7, DISC_GLOW = 8, DISC_STROKE = 9, TRIANGLE = 10, TRIANGLE_GLOW = 11, BACKGROUND = 12;

    private static final Map<String, String> SOURCES = new HashMap<>();

    /** Shader source for zerow:* ids, read from this jar. */
    public static @Nullable String source(Identifier id, ShaderType type) {
        String path = "/assets/" + id.getNamespace() + "/shaders/" + id.getPath() + (type == ShaderType.VERTEX ? ".vsh" : ".fsh");
        return SOURCES.computeIfAbsent(path, p -> {
            try (InputStream in = Sdf.class.getResourceAsStream(p)) {
                if (in == null) {
                    ZerowMod.LOG.error("Missing shader {}", p);
                    return null;
                }
                return new String(in.readAllBytes(), StandardCharsets.UTF_8);
            } catch (Exception e) {
                ZerowMod.LOG.error("Could not read shader {}: {}", p, e.toString());
                return null;
            }
        });
    }

    // ------------------------------------------------------------------ public drawing API (GUI pixels, floats)

    /** Rounded rectangle; colours: top and bottom (vertical gradient). */
    public static void rect(DrawContext c, float x, float y, float w, float h, float radius, int top, int bottom) {
        add(c, x, y, w, h, 1, RRECT, 0, radius, 0, 0, top, top, bottom, bottom);
    }

    /** Rounded rectangle with four corner colours (top-left, top-right, bottom-right, bottom-left). */
    public static void rect4(DrawContext c, float x, float y, float w, float h, float radius, int tl, int tr, int br, int bl) {
        add(c, x, y, w, h, 1, RRECT, 0, radius, 0, 0, tl, tr, br, bl);
    }

    /** Rim along the inside of a rounded rectangle, colours per corner (light from the top-left). */
    public static void rim(DrawContext c, float x, float y, float w, float h, float radius, float width, int tl, int tr, int br, int bl) {
        add(c, x, y, w, h, 1, RRECT_STROKE, 0, radius, width, 0, tl, tr, br, bl);
    }

    /** Soft glow or shadow around a rounded rectangle. */
    public static void glow(DrawContext c, float x, float y, float w, float h, float radius, float softness, int color) {
        add(c, x, y, w, h, softness * 2.2f + 1, RRECT_GLOW, 0, radius, 0, softness / 32f, color, color, color, color);
    }

    /** Pointy-top hexagon, centre + circumradius. */
    public static void hex(DrawContext c, float cx, float cy, float r, int top, int bottom) {
        add(c, cx - r, cy - r, 2 * r, 2 * r, 1, HEX, 0, 0, 0, 0, top, top, bottom, bottom);
    }

    public static void hexStroke(DrawContext c, float cx, float cy, float r, float width, int tl, int br) {
        add(c, cx - r, cy - r, 2 * r, 2 * r, 1, HEX_STROKE, 0, 0, width, 0, tl, Theme0.mid(tl, br), br, Theme0.mid(tl, br));
    }

    public static void hexGlow(DrawContext c, float cx, float cy, float r, float softness, int color) {
        add(c, cx - r, cy - r, 2 * r, 2 * r, softness * 2.2f + 1, HEX_GLOW, 0, 0, 0, softness / 32f, color, color, color, color);
    }

    /** Segmented reactor ring. fill = share of each segment that is lit (0..1); rotation in radians. */
    public static void ring(DrawContext c, float cx, float cy, float r, float width, int segments, float fill, float rotation, int color) {
        Matrix3x2f pose = new Matrix3x2f(c.getMatrices()).translate(cx, cy).rotate(rotation);
        addPose(c, pose, -r, -r, 2 * r, 2 * r, 1, RING, segments, 0, width, fill, color, color, color, color);
    }

    public static void disc(DrawContext c, float cx, float cy, float r, int color) {
        add(c, cx - r, cy - r, 2 * r, 2 * r, 1, DISC, 0, 0, 0, 0, color, color, color, color);
    }

    public static void discGlow(DrawContext c, float cx, float cy, float r, float softness, int color) {
        add(c, cx - r, cy - r, 2 * r, 2 * r, softness * 2.2f + 1, DISC_GLOW, 0, 0, 0, softness / 32f, color, color, color, color);
    }

    public static void discStroke(DrawContext c, float cx, float cy, float r, float width, int color) {
        add(c, cx - r, cy - r, 2 * r, 2 * r, 1, DISC_STROKE, 0, 0, width, 0, color, color, color, color);
    }

    /** Capsule line from (x1,y1) to (x2,y2). */
    public static void line(DrawContext c, float x1, float y1, float x2, float y2, float width, int color) {
        float dx = x2 - x1, dy = y2 - y1, len = (float) Math.sqrt(dx * dx + dy * dy);
        Matrix3x2f pose = new Matrix3x2f(c.getMatrices()).translate((x1 + x2) / 2f, (y1 + y2) / 2f).rotate((float) Math.atan2(dy, dx));
        addPose(c, pose, -len / 2f - width / 2f, -width / 2f, len + width, width, 1, RRECT, 0, width / 2f, 0, 0, color, color, color, color);
    }

    /** Arc of a circle: centre, radius (to the middle of the stroke), start angle and sweep in radians (0 = right, clockwise). */
    public static void arc(DrawContext c, float cx, float cy, float r, float width, float start, float sweep, int color) {
        float outer = r + width / 2f;
        float fill = Math.max(0f, Math.min(1f, Math.abs(sweep) / (float) (Math.PI * 2)));
        Matrix3x2f pose = new Matrix3x2f(c.getMatrices()).translate(cx, cy).rotate(start + sweep / 2f);
        addPose(c, pose, -outer, -outer, 2 * outer, 2 * outer, 1, RING, 1, 0, width, fill, color, color, color, color);
    }

    /** Triangle pointing in direction 'angle' (0 = right), centred at (cx, cy), w along the direction, h across. roundness softens corners. */
    public static void tri(DrawContext c, float cx, float cy, float w, float h, float angle, float roundness, int color) {
        Matrix3x2f pose = new Matrix3x2f(c.getMatrices()).translate(cx, cy).rotate(angle);
        addPose(c, pose, -w / 2f, -h / 2f, w, h, 1 + roundness, TRIANGLE, 0, roundness, 0, 0, color, color, color, color);
    }

    /** Texture in a rounded rectangle. saturation 0 = black and white, 1 = original colours. */
    public static void texRect(DrawContext c, Identifier texture, float x, float y, float w, float h, float radius, float saturation, int color) {
        TextureSetup ts = textureSetup(texture);
        if (ts == null) return;
        addFull(c, PIPELINE_TEX, ts, new Matrix3x2f(c.getMatrices()), x, y, w, h, 1, TEX_RRECT, 0, radius, -16, saturation, color, color, color, color);
    }

    /** Only a diagonal band of the texture, at {@code band} (-0.4 .. 1.4 across): a light sweeping over a logo. */
    public static void texShine(DrawContext c, Identifier texture, float x, float y, float w, float h, float band, int color) {
        TextureSetup ts = textureSetup(texture);
        if (ts == null || band < -0.45f || band > 1.45f) return;
        addFull(c, PIPELINE_TEX, ts, new Matrix3x2f(c.getMatrices()), x, y, w, h, 1, TEX_RRECT, 0, 0, band / 2f * 16f, 1f, color, color, color, color);
    }

    /** Texture in a circle, rotated around its centre (vinyl label). */
    public static void texDisc(DrawContext c, Identifier texture, float cx, float cy, float r, float rotation, float saturation, int color) {
        TextureSetup ts = textureSetup(texture);
        if (ts == null) return;
        Matrix3x2f pose = new Matrix3x2f(c.getMatrices()).translate(cx, cy).rotate(rotation);
        addFull(c, PIPELINE_TEX, ts, pose, -r, -r, 2 * r, 2 * r, 1, TEX_DISC, 0, 0, -16, saturation, color, color, color, color);
    }

    /**
     * Frosted glass panel (needs {@link Fx#glassReady()}): the blurred scene behind it, refracted at the
     * bevel by {@code refraction} GUI pixels, tinted with {@code tintTop/tintBottom} by {@code tint} (0..1).
     * The tint colours' alpha is the panel opacity.
     */
    public static void glass(DrawContext c, float x, float y, float w, float h, float radius, float refraction, float tint, int tintTop, int tintBottom) {
        TextureSetup ts = Fx.backdropTexture();
        if (ts == null) return;
        addFull(c, PIPELINE_GLASS, ts, new Matrix3x2f(c.getMatrices()), x, y, w, h, 1, GLASS, Fx.flippedTargets() ? 1 : 0, radius, refraction, tint, tintTop, tintTop, tintBottom, tintBottom);
    }

    /**
     * One 8x8 face of a holographic skin cube. {@code pose} maps the face square (0..8, 0..8) to the screen.
     * strength 0 = plain skin, 1 = full hologram (scan lines, lit edges, flicker, glitches).
     */
    public static void face(DrawContext c, Identifier skin, int skinH, Matrix3x2f pose, int u, int v, float saturation, float strength, int color) {
        TextureSetup ts = textureSetup(skin, false);
        if (ts == null || (color >>> 24) == 0) return;
        int packed = (u & 127) | ((v & 127) << 7) | (skinH == 32 ? 16384 : 0);
        int time = (int) (net.minecraft.util.Util.getMeasuringTimeMs() % 30_000L);
        ((DrawContextAccessor) c).zerow$getState().addSimpleElement(
                new Quad(PIPELINE_TEX, ts, ((ZerowScissor) c).zerow$scissor(), pose, 0, 0, 8, 8, 4, 4,
                        time, 64, TEX_FACE, packed, 0, clamp1(strength), clamp1(saturation), color, color, color, color));
    }

    private static @Nullable TextureSetup textureSetup(Identifier id) {
        return textureSetup(id, true);
    }

    private static @Nullable TextureSetup textureSetup(Identifier id, boolean smooth) {
        try {
            net.minecraft.client.texture.AbstractTexture t = net.minecraft.client.MinecraftClient.getInstance().getTextureManager().getTexture(id);
            return TextureSetup.of(t.getGlTextureView(), com.mojang.blaze3d.systems.RenderSystem.getSamplerCache().get(
                    smooth ? com.mojang.blaze3d.textures.FilterMode.LINEAR : com.mojang.blaze3d.textures.FilterMode.NEAREST));
        } catch (Exception e) {
            return null;
        }
    }

    /** Full-screen animated black and white background (title screen). */
    public static void background(DrawContext c, int width, int height, float alpha) {
        long ms = net.minecraft.util.Util.getMeasuringTimeMs() % 16_777_000L;
        int a = Math.round(Math.max(0f, Math.min(1f, alpha)) * 255);
        int col = (a << 24) | (int) ms;   // time rides in the RGB bytes, opacity in alpha
        add(c, 0, 0, width, height, 0, BACKGROUND, 0, 0, 0, 0, col, col, col, col);
    }

    // ------------------------------------------------------------------ element plumbing

    private static void add(DrawContext c, float x, float y, float w, float h, float pad, int mode, int param,
                            float radius, float width, float extra, int tl, int tr, int br, int bl) {
        addPose(c, new Matrix3x2f(c.getMatrices()), x, y, w, h, pad, mode, param, radius, width, extra, tl, tr, br, bl);
    }

    private static void addPose(DrawContext c, Matrix3x2f pose, float x, float y, float w, float h, float pad, int mode, int param,
                                float radius, float width, float extra, int tl, int tr, int br, int bl) {
        addFull(c, PIPELINE, TextureSetup.empty(), pose, x, y, w, h, pad, mode, param, radius, width, extra, tl, tr, br, bl);
    }

    private static void addFull(DrawContext c, RenderPipeline pipe, TextureSetup tex, Matrix3x2f pose, float x, float y, float w, float h, float pad, int mode, int param,
                                float radius, float width, float extra, int tl, int tr, int br, int bl) {
        if (w <= 0 || h <= 0) return;
        if (((tl | tr | br | bl) >>> 24) == 0) return; // fully transparent
        ((DrawContextAccessor) c).zerow$getState().addSimpleElement(
                new Quad(pipe, tex, ((ZerowScissor) c).zerow$scissor(), pose, x - pad, y - pad, x + w + pad, y + h + pad, x + w / 2f, y + h / 2f,
                        Math.min(32760, Math.round(w * 8)), Math.min(32760, Math.round(h * 8)), mode, param,
                        clamp1(radius / 64f), clamp1(width / 16f), clamp1(extra), tl, tr, br, bl));
    }

    private static float clamp1(float v) { return Math.max(-1f, Math.min(1f, v)); }

    /** One SDF quad. Bounds tell the GUI renderer which layer it belongs to (draw order). */
    record Quad(RenderPipeline pipe, TextureSetup tex, @Nullable ScreenRect clip, Matrix3x2f pose, float x0, float y0, float x1, float y1, float cx, float cy, int sw, int sh, int mode, int param,
                float nx, float ny, float nz, int tl, int tr, int br, int bl) implements SimpleGuiElementRenderState {

        @Override
        public void setupVertices(VertexConsumer v) {
            vertex(v, x0, y0, tl);
            vertex(v, x0, y1, bl);
            vertex(v, x1, y1, br);
            vertex(v, x1, y0, tr);
        }

        private void vertex(VertexConsumer v, float x, float y, int color) {
            v.vertex(pose, x, y).color(color).texture(x - cx, y - cy).overlay(sw, sh).light(mode, param).normal(nx, ny, nz);
        }

        @Override public RenderPipeline pipeline() { return pipe; }
        @Override public TextureSetup textureSetup() { return tex; }
        @Override public @Nullable ScreenRect scissorArea() { return clip; }

        @Override
        public @Nullable ScreenRect bounds() {
            int ix = (int) Math.floor(x0), iy = (int) Math.floor(y0);
            ScreenRect b = new ScreenRect(ix, iy, (int) Math.ceil(x1) - ix, (int) Math.ceil(y1) - iy).transformEachVertex(pose);
            return clip != null ? clip.intersection(b) : b;
        }
    }

    /** Small colour helper kept local to avoid a dependency on the UI package. */
    static final class Theme0 {
        static int mid(int a, int b) {
            int r = 0;
            for (int s = 0; s < 32; s += 8) r |= ((((a >>> s) & 0xFF) + ((b >>> s) & 0xFF)) / 2) << s;
            return r;
        }
    }
}
