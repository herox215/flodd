#version 300 es
// The light on a solid. The same formula as in packages/flodd/space_paint.blood.
precision highp float;
in highp vec3 v_at;
in highp vec3 v_across;
flat in highp vec4 v_ink;
flat in highp vec2 v_look;
uniform vec3 u_sun;
uniform vec2 u_air;
out vec4 o_color;

void main() {
    vec3 n = normalize(v_across), h = normalize(u_sun - normalize(v_at));
    float k = mix(mix(u_air.x, 1.0, max(dot(n, u_sun), 0.0)), 1.0, v_look.y);
    float shine = pow(max(dot(n, h), 0.0), 32.0) * v_look.x * 0.5;
    float there = v_ink.a * (u_air.y > 0.0 ? clamp(1.0 + v_at.z / u_air.y, 0.0, 1.0) : 1.0);
    o_color = vec4(sqrt(min(v_ink.rgb * k + shine, 1.0)) * there, there);
}
