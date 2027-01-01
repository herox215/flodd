#version 300 es
// Halves a copy of the picture, or blurs it along its rows or its columns. The same as in packages/flodd/extras/look/behind.blood.
precision highp float;
precision highp int;
uniform highp sampler2D u_from;
uniform highp ivec3 u_how; // where the next pixel is, or 0 and 0 to halve; and 1 when the first row is the lowest
uniform highp float u_sigma;
out highp vec4 o_color;

vec4 pixel(ivec2 at) {
    ivec2 last = textureSize(u_from, 0) - 1;
    at = clamp(at, ivec2(0), last);
    if (u_how.z == 1) at.y = last.y - at.y;
    return texelFetch(u_from, at, 0);
}

void main() {
    ivec2 at = ivec2(gl_FragCoord.xy), next = u_how.xy;
    if (next == ivec2(0)) {
        at *= 2;
        o_color = (pixel(at) + pixel(at + ivec2(1, 0)) + pixel(at + ivec2(0, 1)) + pixel(at + 1)) * 0.25;
        return;
    }
    vec4 sum = pixel(at);
    float all = 1.0;
    for (int i = 1; i < 7; i++) {
        float share = exp(-0.5 * float(i * i) / (u_sigma * u_sigma));
        sum += (pixel(at + next * i) + pixel(at - next * i)) * share;
        all += 2.0 * share;
    }
    o_color = sum / all;
}
