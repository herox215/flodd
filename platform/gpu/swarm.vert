#version 300 es
// One corner of a solid that moves on its own. The same formula as Body.shape in packages/flodd/extras/space/swarm.blood, whose Body.words says what the numbers are.
// With FULL it has more of them. solid.vert draws it.
layout(location = 3) in uvec4 a_a;
layout(location = 4) in uvec4 a_b;
layout(location = 5) in uvec4 a_c;
layout(location = 6) in uvec4 a_d;
layout(location = 7) in uvec4 a_e; // the last two only with FULL
layout(location = 8) in uvec3 a_f; // only with FULL
uniform mat4x3 u_frame;
uniform highp float u_time;

float swing(uint speed, float phase) { return sin(radians(phase * 180.0 + uintBitsToFloat(speed) * u_time)); }

void main() {
    vec2 look = unpackHalf2x16(a_b.w), half_way = unpackHalf2x16(a_c.y), start = unpackSnorm2x16(a_e.x), rest = unpackSnorm2x16(a_e.y);
    vec3 way = vec3(unpackHalf2x16(a_c.x), half_way.x) * swing(a_d.y, start.x), turn = vec3(0.0, 0.0, rest.y), at = uintBitsToFloat(a_a.xyz), size = uintBitsToFloat(a_b.xyz);
    vec4 spin = vec4(0.0);
    bool spins = FULL;
    if (look.y < 0.0) { // it turns and has only this wave
        look.y = -1.0 - look.y;
        spins = true;
        turn.xy = vec2(start.y, rest.x);
        spin = uintBitsToFloat(uvec4(a_c.zw, a_d.xz));
        at += way;
    } else {
        vec2 last = unpackHalf2x16(a_d.x);
        way += vec3(half_way.y, unpackHalf2x16(a_c.z)) * swing(a_d.z, start.y) + vec3(unpackHalf2x16(a_c.w), last.x) * swing(a_d.w, rest.x);
        at += way * (1.0 - 0.5 * last.y);
        size += way * last.y;
        if (FULL) { turn.xy = unpackSnorm2x16(a_f.z); spin = uintBitsToFloat(uvec4(a_e.zw, a_f.xy)); }
    }
    mat3 to = mat3(u_frame);
    if (spins) {
        float around = radians(spin.w * u_time), rs = sin(around), rc = cos(around);
        at = vec3(at.x * rc + at.z * rs, at.y, at.z * rc - at.x * rs);
        to *= turned(turn * 180.0 + spin.xyz * u_time);
    }
    put(a_at, a_across, mat3(to[0] * size.x, to[1] * size.y, to[2] * size.z), u_frame * vec4(at, 1.0), bytes(a_a.w), look);
}
