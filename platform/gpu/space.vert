#version 300 es
// One corner of a solid; packages/flodd/space_gpu.blood describes the numbers. The first row of the picture is its upper edge.
layout(location = 0) in vec3 a_at;
layout(location = 1) in vec3 a_across;
layout(location = 2) in vec4 a_dye;
layout(location = 3) in mat4x3 a_body;
layout(location = 7) in vec4 a_ink;
layout(location = 8) in vec2 a_look;
uniform vec3 u_lens; // how much wide and high count, and the nearest distance
out highp vec3 v_at;
out highp vec3 v_across;
flat out highp vec4 v_ink;
flat out highp vec2 v_look;

void main() {
    v_at = a_body * vec4(a_at, 1.0);
    mat3 turn = mat3(a_body);
    // A normal of something stretched leans the other way.
    v_across = normalize(turn * (a_across / vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]))));
    // Linear light is about the square of a colour.
    v_ink = a_ink * a_dye;
    v_ink.rgb *= v_ink.rgb;
    v_look = a_look;
    gl_Position = vec4(v_at.x * u_lens.x, -v_at.y * u_lens.y, -v_at.z - 2.0 * u_lens.z, -v_at.z);
}
