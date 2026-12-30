#version 300 es
// One face that covers the whole picture.
out highp vec2 v_spot;

void main() {
    v_spot = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
    gl_Position = vec4(v_spot * 2.0 - 1.0, 0.0, 1.0);
}
