#version 300 es
// One corner of a solid; packages/flodd/extras/space/space_gpu.blood describes the numbers, and solid.vert draws it.
layout(location = 3) in vec4 a_a;
layout(location = 4) in vec4 a_b;
layout(location = 5) in vec4 a_c;
layout(location = 6) in uvec4 a_d;
uniform mat4x3 u_frame;
#ifdef FIGURES
layout(location = 13) in uvec4 a_bones;
layout(location = 14) in vec4 a_shares;
uniform highp sampler2D u_bones;

mat3x4 bone(uint k) {
    ivec2 at = ivec2(int((a_d.w + k) % 64u) * 3, int((a_d.w + k) / 64u));
    return mat3x4(texelFetch(u_bones, at, 0), texelFetch(u_bones, at + ivec2(1, 0), 0), texelFetch(u_bones, at + ivec2(2, 0), 0));
}
#endif

void main() {
    vec3 at = a_at, across = a_across;
#ifdef FIGURES
    if (HELD) {
        // The rows of a bone are the columns here.
        mat3x4 to = bone(a_bones.x) * a_shares.x;
        // Most corners hang on one bone.
        if (a_shares.x < 1.0) to += bone(a_bones.y) * a_shares.y + bone(a_bones.z) * a_shares.z + bone(a_bones.w) * a_shares.w;
        at = vec4(at, 1.0) * to;
        across = vec4(across, 0.0) * to;
    }
#endif
    mat3 turn = mat3(a_a, a_b, a_c.x);
    vec2 look = uintBitsToFloat(a_d.yz);
    if (TURNED && look.y < 0.0) { // so far it has only its size and its angles
        turn = turned(vec3(a_a.w, a_b.xy));
        turn = mat3(u_frame) * mat3(turn[0] * a_a.x, turn[1] * a_a.y, turn[2] * a_a.z);
        look.y = -1.0 - look.y;
    }
    put(at, across, turn, a_c.yzw, bytes(a_d.x), look);
}
