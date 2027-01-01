#version 300 es
// One instance is a layer of a look; packages/flodd/extras/look/look_gpu.blood describes the numbers.
layout(location = 0) in highp uvec4 a_place;
layout(location = 1) in highp uvec4 a_ink;
layout(location = 2) in vec4 a_round;
layout(location = 3) in vec4 a_wide;
layout(location = 4) in vec4 a_map;
layout(location = 5) in vec4 a_more;
uniform vec2 u_view;
out highp vec2 v_at;
out highp vec2 v_to;
flat out highp vec4 v_box;
flat out highp vec4 v_round;
flat out highp vec4 v_wide;
flat out mediump vec4 v_color;
flat out highp vec3 v_dash;
flat out highp ivec4 v_stops;
flat out highp ivec2 v_kind;
#ifdef BEHIND
flat out highp int v_mode;
#endif

vec2 pair(uint v) { return vec2(v & 65535u, v >> 16); }
vec2 place(uint v) { return vec2(int(v << 16) >> 16, int(v) >> 16); }

void main() {
    vec2 at = mix(pair(a_place.x), pair(a_place.y), vec2(gl_VertexID & 1, gl_VertexID >> 1));
    v_at = at;
    v_to = vec2(dot(a_map.xyz, vec3(at, 1.0)), dot(vec3(a_map.w, a_more.xy), vec3(at, 1.0)));
    v_box = vec4(place(a_place.z), place(a_place.w));
    v_round = a_round;
    v_wide = a_wide;
    v_color = vec4(a_ink.x & 255u, a_ink.x >> 8 & 255u, a_ink.x >> 16 & 255u, a_ink.x >> 24) / 255.0;
    v_color.rgb *= v_color.a;
    v_dash = vec3(float(a_ink.w & 65535u) / 65535.0, a_more.zw);
    v_stops = ivec4(a_ink.y & 65535u, a_ink.y >> 16, a_ink.z & 65535u, 0);
    v_kind = ivec2(a_ink.z >> 16 & 255u, a_ink.z >> 24);
#ifdef BEHIND
    v_mode = int(a_ink.w >> 17);
#endif
    gl_Position = vec4(at.x / u_view.x * 2.0 - 1.0, 1.0 - at.y / u_view.y * 2.0, 0.0, 1.0);
}
