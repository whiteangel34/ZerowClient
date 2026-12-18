#version 330

// ZerowClient: a texture masked by an anti-aliased SDF shape (rounded rect or disc),
// with adjustable saturation (0 = black and white, 1 = original colours).
layout(std140) uniform DynamicTransforms {
    mat4 ModelViewMat;
    vec4 ColorModulator;
    vec3 ModelOffset;
    mat4 TextureMat;
};

uniform sampler2D Sampler0;

in vec4 vColor;
in vec2 vLocal;
flat in vec2 vHalf;
flat in ivec2 vMode;
flat in vec3 vParam;

out vec4 fragColor;

const int TEX_RRECT = 20, TEX_DISC = 21, TEX_FACE = 22;

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

// One face of a holographic head: an 8x8 skin region (origin packed in vMode.y, texture height
// flag in bit 14), time in ms (mod 30 s) in vHalf.x * 16, saturation in vParam.z, effect strength in vParam.y.
vec4 holoFace() {
    vec2 f = clamp(vLocal / 8.0 + 0.5, 0.0, 1.0);
    int pk = vMode.y;
    vec2 origin = vec2(float(pk & 127), float((pk >> 7) & 127));
    float texH = (pk & 16384) != 0 ? 32.0 : 64.0;
    float t = vHalf.x * 16.0;
    float k = clamp(vParam.y, 0.0, 1.0);

    // glitch: now and then a band of the face slides sideways
    float slot = floor(t / 70.0);
    float band = floor(f.y * 6.0);
    if (hash12(vec2(slot, 3.0)) > 0.965 && hash12(vec2(slot, band)) > 0.6) f.x = fract(f.x + (hash12(vec2(band, slot)) - 0.5) * 0.25 * k);

    vec4 tex = texture(Sampler0, (origin + f * 8.0) / vec2(64.0, texH));
    if (tex.a < 0.1) return vec4(0.0);
    float grey = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    vec3 rgb = mix(vec3(grey), tex.rgb, clamp(vParam.z, 0.0, 1.0)) * vColor.rgb;

    // projector light: cool white lift, scan lines, flicker
    rgb = mix(rgb, rgb * 0.75 + vec3(0.22), 0.35 * k);
    rgb *= 1.0 - k * 0.16 * (0.5 + 0.5 * sin(gl_FragCoord.y * 1.9 - t * 0.012));
    rgb *= 1.0 - k * 0.05 * (0.5 + 0.5 * sin(t * 0.047) * sin(t * 0.0131));
    // light edges along the cube and a faint pixel grid
    vec2 edge = min(f, 1.0 - f);
    float ed = min(edge.x, edge.y);
    rgb += k * 0.55 * exp(-ed * 38.0);
    vec2 px = abs(fract(f * 8.0) - 0.5);
    rgb += k * 0.05 * smoothstep(0.42, 0.5, max(px.x, px.y));
    return vec4(rgb, tex.a * vColor.a * (1.0 - k * 0.08));
}

float sdRoundRect(vec2 p, vec2 b, float r) {
    r = min(r, min(b.x, b.y));
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float cover(float d) {
    float w = max(fwidth(d), 1e-4);
    return clamp(0.5 - d / w, 0.0, 1.0);
}

void main() {
    int mode = vMode.x;
    if (mode == TEX_FACE) {
        vec4 h = holoFace();
        if (h.a <= 0.002) discard;
        fragColor = h * ColorModulator;
        return;
    }
    float radius = vParam.x * 64.0;
    float saturation = clamp(vParam.z, 0.0, 1.0);
    vec2 uv = vLocal / (2.0 * vHalf) + 0.5;
    vec4 tex = texture(Sampler0, uv);
    float grey = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    vec3 rgb = mix(vec3(grey), tex.rgb, saturation);
    float a = mode == TEX_DISC ? cover(length(vLocal) - vHalf.x) : cover(sdRoundRect(vLocal, vHalf, radius));
    // light sweep: vParam.y > -0.95 turns this draw into a moving diagonal band of light
    if (vParam.y > -0.95) {
        float d = uv.x * 0.78 + uv.y * 0.22 - vParam.y * 2.0;
        a *= exp(-d * d * 90.0);
    }
    vec4 c = vec4(rgb, tex.a * a) * vColor;
    if (c.a <= 0.002) {
        discard;
    }
    fragColor = c * ColorModulator;
}
