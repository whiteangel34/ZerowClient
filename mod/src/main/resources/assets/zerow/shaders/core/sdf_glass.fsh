#version 330

// ZerowClient frosted glass: a rounded panel that shows the blurred frame behind it,
// bent at its bevel (with a little dispersion), tinted, lit from the top-left and grained.
layout(std140) uniform DynamicTransforms {
    mat4 ModelViewMat;
    vec4 ColorModulator;
    vec3 ModelOffset;
    mat4 TextureMat;
};

layout(std140) uniform Globals {
    ivec3 CameraBlockPos;
    vec3 CameraOffset;
    vec2 ScreenSize;
    float GlintAlpha;
    float GameTime;
    int MenuBlurRadius;
    int UseRgss;
};

uniform sampler2D Sampler0;   // blurred backdrop (half resolution)

in vec4 vColor;               // tint colour; alpha = panel opacity
in vec2 vLocal;
flat in vec2 vHalf;
flat in ivec2 vMode;          // y = 1 when the backdrop is stored upside down (VulkanMod)
flat in vec3 vParam;          // x = corner radius / 64, y = refraction / 16, z = tint amount

out vec4 fragColor;

float sdRoundRect(vec2 p, vec2 b, float r) {
    r = min(r, min(b.x, b.y));
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void main() {
    float r = vParam.x * 64.0;
    vec2 p = vLocal;
    float d = sdRoundRect(p, vHalf, r);
    float aa = max(fwidth(d), 1e-4);
    float cov = clamp(0.5 - d / aa, 0.0, 1.0);
    if (cov <= 0.0) discard;

    // surface normal of the bevel from the distance field
    const float e = 0.35;
    vec2 g = vec2(sdRoundRect(p + vec2(e, 0.0), vHalf, r) - sdRoundRect(p - vec2(e, 0.0), vHalf, r),
                  sdRoundRect(p + vec2(0.0, e), vHalf, r) - sdRoundRect(p - vec2(0.0, e), vHalf, r));
    vec2 n = dot(g, g) > 1e-8 ? normalize(g) : vec2(0.0);
    float bevelW = min(6.0, min(vHalf.x, vHalf.y) * 0.6 + 0.5);
    float bevel = clamp(1.0 + d / bevelW, 0.0, 1.0);
    bevel *= bevel;

    // refraction: GUI pixels to framebuffer pixels (GUI y points down, framebuffer y up)
    float pxPerGui = 1.0 / max(fwidth(p.x), 1e-4);
    float refr = vParam.y * 16.0;
    vec2 screen = ScreenSize;
    vec2 uv = gl_FragCoord.xy / screen;
    vec2 off = vec2(-n.x, n.y) * bevel * refr * pxPerGui / screen;
    if (vMode.y == 1) { uv.y = 1.0 - uv.y; off.y = -off.y; }
    vec3 c;
    c.r = texture(Sampler0, uv + off).r;
    c.g = texture(Sampler0, uv + off * 1.18).g;
    c.b = texture(Sampler0, uv + off * 1.36).b;

    // black-and-white suit glass: mostly desaturated, then tinted
    float grey = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(grey), c, 0.42);
    c = mix(c, vColor.rgb, clamp(vParam.z, 0.0, 1.0));

    // light from the top-left: bright upper bevel, shaded lower bevel, faint body gradient
    vec2 L = normalize(vec2(-0.55, -0.85));
    float lit = dot(n, L);
    c += pow(max(lit, 0.0), 3.0) * bevel * 0.14;
    c *= 1.0 - max(-lit, 0.0) * bevel * 0.32;
    float ty = clamp((p.y + vHalf.y) / (2.0 * vHalf.y), 0.0, 1.0);
    c += (1.0 - ty) * 0.018;
    // inner fresnel glow along the whole edge
    c += 0.05 * exp(d * pxPerGui * 0.22);
    // frost grain
    c += (hash12(gl_FragCoord.xy) - 0.5) * 0.022;

    fragColor = vec4(c, vColor.a * cov) * ColorModulator;
}
