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

// Dual-Kawase upsample: eight taps on a tent.
void main() {
    vec2 h = ColorModulator.x * ModelOffset.xy;   // ModelOffset.xy = one source texel (textureSize is unreliable under VulkanMod)
    vec3 s = texture(InSampler, texCoord + vec2(-h.x * 2.0, 0.0)).rgb;
    s += texture(InSampler, texCoord + vec2(-h.x, h.y)).rgb * 2.0;
    s += texture(InSampler, texCoord + vec2(0.0, h.y * 2.0)).rgb;
    s += texture(InSampler, texCoord + vec2(h.x, h.y)).rgb * 2.0;
    s += texture(InSampler, texCoord + vec2(h.x * 2.0, 0.0)).rgb;
    s += texture(InSampler, texCoord + vec2(h.x, -h.y)).rgb * 2.0;
    s += texture(InSampler, texCoord + vec2(0.0, -h.y * 2.0)).rgb;
    s += texture(InSampler, texCoord + vec2(-h.x, -h.y)).rgb * 2.0;
    fragColor = vec4(s / 12.0, 1.0);
}
