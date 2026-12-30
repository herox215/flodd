#version 300 es
// One corner of a solid that moves on its own. The same formula as Body.shape in packages/flodd/swarm.blood; space.frag goes with it.
layout(location = 0) in vec3 a_corner;
layout(location = 1) in vec3 a_across;
layout(location = 2) in vec4 a_dye;
layout(location = 3) in vec4 a_at;
layout(location = 4) in vec4 a_size;
layout(location = 5) in vec4 a_turn;
layout(location = 6) in vec3 a_spin;
layout(location = 7) in vec4 a_ink;
layout(location = 8) in mat3x4 a_wave;
layout(location = 11) in vec4 a_phase;
uniform vec3 u_lens; // how much wide and high count, and the nearest distance
uniform mat4x3 u_frame;
uniform highp float u_time;
out highp vec3 v_at;
out highp vec3 v_across;
flat out highp vec4 v_ink;
flat out highp vec2 v_look;

void main() {
    vec3 swing = sin(radians(a_phase.xyz + vec3(a_wave[0].w, a_wave[1].w, a_wave[2].w) * u_time));
    vec3 way = a_wave[0].xyz * swing.x + a_wave[1].xyz * swing.y + a_wave[2].xyz * swing.z;
    vec3 at = a_at.xyz + way * (1.0 - 0.5 * a_phase.w), size = a_size.xyz + way * a_phase.w;
    float around = radians(a_at.w * u_time), rs = sin(around), rc = cos(around);
    at = vec3(at.x * rc + at.z * rs, at.y, at.z * rc - at.x * rs);
    vec3 angle = radians(a_turn.xyz + a_spin * u_time), s = sin(angle), c = cos(angle);
    mat3 turn = mat3(c.y * c.z, c.y * s.z, -s.y,
        s.x * s.y * c.z - c.x * s.z, s.x * s.y * s.z + c.x * c.z, s.x * c.y,
        c.x * s.y * c.z + s.x * s.z, c.x * s.y * s.z - s.x * c.z, c.x * c.y);
    turn = mat3(u_frame) * mat3(turn[0] * size.x, turn[1] * size.y, turn[2] * size.z);
    v_at = turn * a_corner + u_frame * vec4(at, 1.0);
    // A normal of something stretched leans the other way.
    v_across = normalize(turn * (a_across / vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]))));
    // Linear light is about the square of a colour.
    v_ink = a_ink * a_dye;
    v_ink.rgb *= v_ink.rgb;
    v_look = vec2(a_size.w, a_turn.w);
    gl_Position = vec4(v_at.x * u_lens.x, -v_at.y * u_lens.y, -v_at.z - 2.0 * u_lens.z, -v_at.z);
}
