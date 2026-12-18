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

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

// Blurred frame laid over the sharp one (alpha = amount), dithered so 8-bit gradients do not band.
void main() {
    vec3 c = texture(InSampler, texCoord).rgb * (1.0 - ColorModulator.y);   // y = darkening
    c += (hash12(gl_FragCoord.xy + ColorModulator.w) - 0.5) / 255.0;
    fragColor = vec4(c, ColorModulator.z);
}
