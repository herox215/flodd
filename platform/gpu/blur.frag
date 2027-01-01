#version 300 es
// Spreads what glows, first to the sides and then up and down, and lays it over the space. The same as in packages/flodd/extras/space/space_effects.blood.
precision highp float;
in highp vec2 v_spot;
uniform sampler2D u_from;
uniform vec2 u_step; // to the next pixel, or 0 to lay it over the space
uniform float u_much;
out vec4 o_color;

void main() {
    vec3 at = texture(u_from, v_spot).rgb;
    if (u_step == vec2(0.0)) { at = min(at * u_much, 1.0); o_color = vec4(at, max(at.r, max(at.g, at.b))); return; }
    vec3 sum = at * at * 0.5;
    float all = 0.5;
    // Between two pixels, which reads both for the price of one.
    for (float k = 1.5; k < 16.0; k += 2.0) {
        float share = exp(-k * k / 40.0);
        vec3 a = texture(u_from, v_spot + u_step * k).rgb, b = texture(u_from, v_spot - u_step * k).rgb;
        sum += (a * a + b * b) * share;
        all += share * 2.0;
    }
    o_color = vec4(sqrt(sum / all), 1.0);
}
