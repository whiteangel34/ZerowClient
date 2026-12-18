#version 330

// ZerowClient SDF shapes for the GUI. Uniform blocks are copied in (no moj_import),
// like vanilla's gui.vsh, because the source is served directly from the mod jar.
layout(std140) uniform DynamicTransforms {
    mat4 ModelViewMat;
    vec4 ColorModulator;
    vec3 ModelOffset;
    mat4 TextureMat;
};
layout(std140) uniform Projection {
    mat4 ProjMat;
};

in vec3 Position;
in vec4 Color;
in vec2 UV0;     // position relative to the shape centre, in GUI pixels
in ivec2 UV1;    // shape size * 8
in ivec2 UV2;    // x = mode, y = integer parameter (ring segments)
in vec3 Normal;  // x = corner radius / 64, y = stroke width / 16, z = extra (glow softness / 32, ring fill)

out vec4 vColor;
out vec2 vLocal;
flat out vec2 vHalf;
flat out ivec2 vMode;
flat out vec3 vParam;

void main() {
    gl_Position = ProjMat * ModelViewMat * vec4(Position, 1.0);
    vColor = Color;
    vLocal = UV0;
    vHalf = vec2(UV1) / 16.0;
    vMode = UV2;
    vParam = Normal;
}
