#version 330

layout(std140) uniform DynamicTransforms {
    mat4 ModelViewMat;
    vec4 ColorModulator;
    vec3 ModelOffset;
    mat4 TextureMat;
};

in vec4 vColor;
in vec2 vLocal;
flat in vec2 vHalf;
flat in ivec2 vMode;
flat in vec3 vParam;

out vec4 fragColor;

const int RRECT = 0, RRECT_STROKE = 1, RRECT_GLOW = 2;
const int HEX = 3, HEX_STROKE = 4, HEX_GLOW = 5;
const int RING = 6, DISC = 7, DISC_GLOW = 8, DISC_STROKE = 9, TRIANGLE = 10, TRIANGLE_GLOW = 11, BACKGROUND = 12;

float sdRoundRect(vec2 p, vec2 b, float r) {
    r = min(r, min(b.x, b.y));
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

// pointy-top hexagon, circumradius r
float sdHexagon(vec2 p, float r) {
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    float ap = r * 0.866025404;
    p = abs(p.yx);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * ap, k.z * ap), ap);
    return length(p) * sign(p.y);
}

// triangle pointing right that fills the box (iq's exact triangle distance)
float sdTriangle(vec2 p, vec2 h) {
    vec2 p0 = vec2(-h.x, -h.y), p1 = vec2(h.x, 0.0), p2 = vec2(-h.x, h.y);
    vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
    vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
    vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
    vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
    vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
    float s = sign(e0.x * e2.y - e0.y * e2.x);
    vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                     vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
                     vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
    return -sqrt(d.x) * sign(d.y);
}

// ---------------------------------------------------------------- title background
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
    return v;
}
// grid line intensity, anti-aliased with screen-space derivatives
float gridLine(float x, float width) {
    float d = abs(fract(x - 0.5) - 0.5);
    float w = fwidth(x) * width;
    return 1.0 - smoothstep(0.0, w, d);
}

// hexagonal lattice: x = distance to the nearest cell edge, yz = cell id
vec3 hexCell(vec2 p) {
    const vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(p, r) - h;
    vec2 b = mod(p - h, r) - h;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    vec2 id = p - g;
    vec2 q = abs(g);
    float edge = 0.5 - max(dot(q, normalize(vec2(1.0, 1.7320508))), q.x);
    return vec3(edge, id);
}

// The Zerow scene, black and white: volumetric light falling from behind the logo through drifting fog,
// a tech lattice in the sky, a reflective perspective floor whose grid carries light pulses towards the
// viewer, three depths of floating dust, horizon glow, grain and vignette.
vec3 background(vec2 uv, float t) {
    float horizon = 0.18;
    vec2 light = vec2(0.0, -0.42);

    // fog: domain-warped fbm, slowly drifting
    float fog = fbm(uv * 1.4 + vec2(t * 0.018, -t * 0.011));
    fog = fbm(uv * 1.1 + fog * 1.6 + vec2(-t * 0.01, t * 0.007));

    float base = 0.014 + 0.075 * fog * fog;
    base += 0.07 * exp(-dot(uv - light, uv - light) * 1.6);

    // god rays: angular noise around the light, lit where the fog is thin
    vec2 dl = uv - light;
    float ang = atan(dl.x, dl.y);
    float rl = length(dl);
    float rays = fbm(vec2(ang * 5.5, t * 0.05)) * 0.6 + fbm(vec2(ang * 13.0 - t * 0.03, 3.7)) * 0.4;
    rays = smoothstep(0.42, 0.85, rays);
    float down = smoothstep(-0.2, 0.6, dl.y / max(rl, 1e-3));          // mostly falling downwards
    base += 0.16 * rays * down * exp(-rl * 1.25) * (0.55 + 0.45 * (1.0 - fog)) * step(uv.y, horizon + 0.02);

    // sky lattice: faint hex cells, a few of them lighting up and fading
    if (uv.y < horizon) {
        vec2 hp = uv * 7.0 + vec2(t * 0.02, 0.0);
        vec3 hc = hexCell(hp);
        float lineH = 1.0 - smoothstep(0.0, 0.035 + fwidth(hp.x) * 1.2, hc.x);
        float rnd = hash12(hc.yz);
        float blink = pow(max(0.0, sin(t * (0.35 + rnd * 0.5) + rnd * 60.0)), 18.0);
        float fadeSky = smoothstep(horizon, horizon - 0.55, uv.y) * smoothstep(-1.1, -0.35, uv.y);
        base += (lineH * 0.035 + blink * 0.07 * smoothstep(0.5, 0.0, hc.x)) * fadeSky * exp(-abs(uv.x) * 0.6);
    }

    // floor: perspective grid, pulses running along it, reflection of the light
    if (uv.y > horizon) {
        float py = uv.y - horizon;
        float z = 0.42 / py;
        vec2 g = vec2(uv.x * z * 1.6, z + t * 0.55);
        float lines = max(gridLine(g.x, 1.3), gridLine(g.y, 1.3));
        float fade = clamp(py * 3.2, 0.0, 1.0) * exp(-z * 0.08);
        base += lines * 0.15 * fade;
        // pulses: a bright packet on some lengthwise lines, running towards the viewer
        float laneId = floor(g.x + 0.5);
        float lr = hash12(vec2(laneId, 7.3));
        if (lr > 0.6) {
            float head = fract(t * (0.12 + lr * 0.1) + lr * 9.0);
            float zz = mix(18.0, 1.0, head);
            float pulse = exp(-abs(z - zz) * 1.6) * gridLine(g.x, 2.2);
            base += pulse * 0.55 * fade;
        }
        // glossy floor: the light and horizon mirrored, broken up by the fog
        float refl = exp(-abs(uv.x) * 3.2) * exp(-py * 2.2) * (0.6 + 0.4 * fog);
        base += 0.09 * refl;
        base += 0.03 * fade * (1.0 - fog);
    }

    // horizon line and its halo
    float hd = abs(uv.y - horizon);
    base += 0.24 * exp(-hd * 75.0) * (0.78 + 0.22 * sin(t * 0.8)) * exp(-abs(uv.x) * 0.55);
    base += 0.055 * exp(-hd * 9.0);

    // floating dust at three depths (nearer = bigger, faster, brighter, a little blurred)
    for (int l = 0; l < 3; l++) {
        float dens = l == 0 ? 6.0 : (l == 1 ? 11.0 : 19.0);
        float speed = l == 0 ? 0.05 : (l == 1 ? 0.034 : 0.022);
        vec2 q = uv * dens + vec2(sin(t * 0.07 + float(l)) * 0.3, t * speed * dens);
        vec2 cell = floor(q);
        vec2 f = fract(q) - 0.5;
        float h = hash12(cell + float(l) * 31.7);
        if (h > 0.74) {
            vec2 off = vec2(hash12(cell + 3.1), hash12(cell + 7.7)) - 0.5;
            float d = length(f - off * 0.7);
            float size = l == 0 ? 0.11 : (l == 1 ? 0.07 : 0.05);
            float tw = 0.55 + 0.45 * sin(t * (1.0 + h * 2.0) + h * 40.0);
            float bright = l == 0 ? 0.42 : (l == 1 ? 0.5 : 0.3);
            base += bright * tw * smoothstep(size, 0.0, d) * (1.0 - clamp(uv.y * 0.6, 0.0, 0.6));
        }
    }

    // vignette, faint scan lines, animated grain
    base *= smoothstep(1.9, 0.3, length(uv * vec2(0.72, 1.0)));
    base *= 0.965 + 0.035 * sin(gl_FragCoord.y * 1.4);
    base += (hash12(gl_FragCoord.xy + fract(t * 7.3) * 100.0) - 0.5) * 0.018;
    return vec3(max(base * 0.82, 0.0));
}

// anti-aliased coverage from a signed distance, one screen pixel wide at any GUI scale
float cover(float d) {
    float w = max(fwidth(d), 1e-4);
    return clamp(0.5 - d / w, 0.0, 1.0);
}

float stroke(float d, float t) { return cover(abs(d + t * 0.5) - t * 0.5); }

float glow(float d, float soft) {
    float s = max(soft, 0.5);
    return d <= 0.0 ? 1.0 : exp(-2.0 * (d * d) / (s * s));
}

void main() {
    int mode = vMode.x;
    vec2 p = vLocal;
    float radius = vParam.x * 64.0;
    float width = max(vParam.y * 16.0, 0.0);
    float extra = vParam.z;
    float a = 0.0;

    if (mode == RRECT) a = cover(sdRoundRect(p, vHalf, radius));
    else if (mode == RRECT_STROKE) a = stroke(sdRoundRect(p, vHalf, radius), width);
    else if (mode == RRECT_GLOW) a = glow(sdRoundRect(p, vHalf, radius), extra * 32.0);
    else if (mode == HEX) a = cover(sdHexagon(p, vHalf.y));
    else if (mode == HEX_STROKE) a = stroke(sdHexagon(p, vHalf.y), width);
    else if (mode == HEX_GLOW) a = glow(sdHexagon(p, vHalf.y), extra * 32.0);
    else if (mode == RING) {
        float L = length(p);
        float R = vHalf.x - width * 0.5;
        float d = abs(L - R) - width * 0.5;
        int n = vMode.y;
        if (n > 0) {
            float per = 6.28318531 / float(n);
            float ang = atan(p.y, p.x);
            float loc = mod(ang + per * 0.5, per) - per * 0.5;
            float halfArc = per * clamp(extra, 0.0, 1.0) * 0.5;
            d = max(d, (abs(loc) - halfArc) * L);
        }
        a = cover(d);
    }
    else if (mode == DISC) a = cover(length(p) - vHalf.x);
    else if (mode == DISC_GLOW) a = glow(length(p) - vHalf.x, extra * 32.0);
    else if (mode == DISC_STROKE) a = stroke(length(p) - vHalf.x, width);
    else if (mode == TRIANGLE) a = cover(sdTriangle(p, vHalf) - radius);
    else if (mode == TRIANGLE_GLOW) a = glow(sdTriangle(p, vHalf), extra * 32.0);

    if (mode == BACKGROUND) {
        // time in ms is packed into the vertex colour (24 bits)
        vec3 tb = floor(vColor.rgb * 255.0 + 0.5);
        float t = (tb.r * 65536.0 + tb.g * 256.0 + tb.b) / 1000.0;
        vec2 uv = vLocal / vHalf.y;
        fragColor = vec4(background(uv, t), vColor.a) * ColorModulator;
        return;
    }

    vec4 c = vec4(vColor.rgb, vColor.a * a);
    if (c.a <= 0.002) {
        discard;
    }
    fragColor = c * ColorModulator;
}
