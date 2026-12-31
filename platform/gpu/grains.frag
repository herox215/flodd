#version 300 es
// A grain that is a point.
precision mediump float;
flat in highp vec4 v_ink;
flat in highp float v_edge;
out vec4 o_color;

void main() { o_color = v_edge > 0.0 ? v_ink * clamp((1.0 - length(gl_PointCoord * 2.0 - 1.0)) * v_edge * 0.5, 0.0, 1.0) : v_ink; }
