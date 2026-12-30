#version 300 es
precision mediump float;
uniform mediump sampler2D u_picture;
in highp vec2 v_spot;
flat in mediump float v_alpha;
out mediump vec4 o_color;

void main() { o_color = texture(u_picture, v_spot) * v_alpha; }
