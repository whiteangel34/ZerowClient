#version 330

uniform sampler2D InSampler;

// Parameters ride in the dynamic transform block: ColorModulator = (spread, threshold, knee or amount, seed)
layout(std140) uniform DynamicTransforms {
    mat4 ModelViewMat;
    vec4 ColorModulator;
    vec3 ModelOffset;
    mat4 TextureMat;
};

in vec2 texCoord;
out vec4 fragColor;

// Soft-knee bright pass for bloom (threshold 0 = off).
vec3 brightPass(vec3 c, float threshold, float knee) {
    float br = max(c.r, max(c.g, c.b));
    float rq = clamp(br - threshold + knee, 0.0, 2.0 * knee);
    rq = rq * rq / (4.0 * knee + 1e-5);
    return c * max(rq, br - threshold) / max(br, 1e-4);
}

// Dual-Kawase downsample: centre plus four diagonal bilinear taps.
void main() {
    vec2 h = ColorModulator.x * ModelOffset.xy;   // ModelOffset.xy = one source texel (textureSize is unreliable under VulkanMod)
    vec3 s = texture(InSampler, texCoord).rgb * 4.0;
    s += texture(InSampler, texCoord - h).rgb;
    s += texture(InSampler, texCoord + h).rgb;
    s += texture(InSampler, texCoord + vec2(h.x, -h.y)).rgb;
    s += texture(InSampler, texCoord - vec2(h.x, -h.y)).rgb;
    s *= 0.125;
    if (ColorModulator.y > 0.0) s = brightPass(s, ColorModulator.y, ColorModulator.z);
    fragColor = vec4(s, 1.0);
}
