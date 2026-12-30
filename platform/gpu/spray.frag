#version 300 es
// Densest in its middle.
precision highp float;
in highp vec2 v_spot;
flat in highp vec4 v_ink;
in highp float v_low;
out vec4 o_color;

void main() {
    float there = max(1.0 - dot(v_spot, v_spot), 0.0);
    o_color = v_ink * (there * there * clamp(v_low, 0.0, 1.0));
}
