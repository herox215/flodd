#version 300 es
// One instance is one box, glyph or picture; packages/flodd/core/paint/gpu.blood describes the fields.
layout(location = 0) in vec4 a_quad;
layout(location = 1) in vec4 a_box;
layout(location = 2) in vec4 a_fill;
layout(location = 3) in vec4 a_edge;
layout(location = 4) in float a_radius;
layout(location = 5) in vec2 a_kind;
uniform vec2 u_view;
out highp vec2 v_at;
flat out highp vec4 v_box;
flat out mediump vec4 v_fill;
flat out mediump vec4 v_edge;
flat out highp vec3 v_shape;
out highp vec2 v_fade;

void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 at = mix(a_quad.xy, a_quad.zw, corner);
    // For a glyph this is the place in the atlas, for a box the place in the window. A pixel of a
    // coloured glyph (kind 6) is four bytes wide.
    v_at = a_kind.y == 1.0 || a_kind.y > 7.0 ? at - a_quad.xy + a_box.xy : a_kind.y == 6.0 ? (at - a_quad.xy) * vec2(4.0, 1.0) + a_box.xy : at;
    float far = 0.0;
    if (a_kind.y == 7.0) {
        // Pixels of the leaf's texture from its middle; gpu.blood describes the numbers.
        vec2 d = at - a_box.xy * 0.5;
        vec4 e = a_edge * 255.0;
        v_at = vec2(dot(d, a_box.zw), dot(d, e.xz * 256.0 + e.yw - 32768.0)) / 4096.0;
        // How far away it is there, by which the fragment divides.
        far = 1.0 + d.x * (dot(floor(a_fill.rgb * 255.0 + 0.5), vec3(65536.0, 256.0, 1.0)) - 8388608.0) / 1073741824.0 + d.y * a_radius;
    }
    // How far a fade is; of a round one, the way from its middle.
    v_fade = a_kind.y == 8.0 ? vec2(a_radius + dot(corner, a_box.zw) * a_kind.x / 32767.0, 0.0) : (at - a_quad.xy - a_box.zw * 0.5) * a_radius;
    if (a_kind.y == 7.0) v_fade.x = far;
    v_box = a_box;
    v_fill = a_fill;
    v_edge = a_edge;
    v_shape = vec3(a_radius, a_kind);
#ifdef SPRITES
    if (a_kind.y == 10.0) {
        // A part of a picture, turned about its middle; sprites.blood describes the numbers.
        vec4 place = a_box + a_edge * (255.0 / 256.0);
        vec2 d = (corner - 0.5) * place.zw, by = vec2(cos(a_radius), sin(a_radius));
        at = place.xy + vec2(d.x * by.x - d.y * by.y, d.x * by.y + d.y * by.x);
        vec4 part = a_quad * 0.125;
        v_at = mix(part.xy, part.zw, corner);
        // Never as near to its edges as to mix with what lies beside it on the sheet.
        v_box = vec4(min(part.xy, part.zw) + 0.5, max(part.xy, part.zw) - 0.5);
    }
#endif
    gl_Position = vec4(at.x / u_view.x * 2.0 - 1.0, 1.0 - at.y / u_view.y * 2.0, 0.0, 1.0);
}
