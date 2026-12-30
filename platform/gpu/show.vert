#version 300 es
// Lays the texture of a space without round corners on the page: the same as box.vert and box.frag would, but in a fifth of the work, which counts for a
// whole window in each picture.
layout(location = 0) in vec4 a_quad;
layout(location = 1) in vec4 a_box;
layout(location = 2) in vec4 a_fill;
uniform vec2 u_view;
out highp vec2 v_spot;
flat out mediump float v_alpha;

void main() {
    vec2 at = mix(a_quad.xy, a_quad.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
    v_spot = (at - a_box.xy) / (a_box.zw - a_box.xy);
    v_alpha = a_fill.a;
    gl_Position = vec4(at.x / u_view.x * 2.0 - 1.0, 1.0 - at.y / u_view.y * 2.0, 0.0, 1.0);
}
