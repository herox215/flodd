#version 300 es
// One corner of a solid between two steps of a simulation. The same formula as SwarmView.crowded in packages/flodd/extras/space/crowd.blood; solid.vert draws it.
layout(location = 3) in vec3 a_size;
layout(location = 4) in vec3 a_from;
layout(location = 5) in vec4 a_turned;
layout(location = 6) in vec3 a_to;
layout(location = 7) in vec4 a_ink;
layout(location = 8) in vec2 a_look;
layout(location = 9) in vec4 a_turn;
uniform mat4x3 u_frame;
uniform highp float u_time; // 0 for the first step to 1 for the second one

void main() {
    vec4 q = normalize(mix(a_turned, a_turn, u_time));
    vec3 d = q.xyz * q.xyz, m = q.xyz * q.yzx, r = q.xyz * q.w; // squares; xy, yz and zx; and what turns the other way round with w
    mat3 turn = mat3(u_frame) * mat3((1.0 - 2.0 * (d.y + d.z)) * a_size.x, 2.0 * (m.x + r.z) * a_size.x, 2.0 * (m.z - r.y) * a_size.x,
        2.0 * (m.x - r.z) * a_size.y, (1.0 - 2.0 * (d.x + d.z)) * a_size.y, 2.0 * (m.y + r.x) * a_size.y,
        2.0 * (m.z + r.y) * a_size.z, 2.0 * (m.y - r.x) * a_size.z, (1.0 - 2.0 * (d.x + d.y)) * a_size.z);
    put(a_at, a_across, turn, u_frame * vec4(mix(a_from, a_to, u_time), 1.0), a_ink, a_look);
}
