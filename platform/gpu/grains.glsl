// Grains that the chip moves on its own: how one of them is packed, what the app says about them, and the numbers of a step. All programs of grains.h begin with this.
// `Grains` in packages/flodd/extras/space/grains.blood says what an app writes. Its text comes right after this one.
precision highp float;
precision highp int;

uniform float u_in[16]; // what the app hands in
uniform vec4 u_kind; // the radius of an average grain, how many times as large the smallest and the largest one are, and how much speed two of them keep
uniform vec4 u_grid; // the cells side by side, how many of them are one long, the seconds of a step, and how far everything goes on until the picture

// A place is 20 bits each across and 18 up, from -16 and -8 on; the lowest 6 say how large the grain is.
// A speed is 20 bits each across and 16 up, up to 16 and 8 a second; the last 8 are its heat.
struct Grain { vec3 at; float size; vec3 way; float heat; };

vec3 place_of(uvec2 p) { return vec3(ivec3(p.x >> 12, (p.x & 4095u) << 8 | p.y >> 24, p.y >> 6 & 262143u) - ivec3(524288, 524288, 131072)).xzy * (1.0 / 32768.0) * vec3(1.0, 2.0, 1.0); }
float size_of(uvec2 p) { return u_kind.x * mix(u_kind.y, u_kind.z, float(p.y & 63u) / 63.0); }
vec3 way_of(uvec2 v) { return vec3(ivec3(v.x >> 12, (v.x & 4095u) << 8 | v.y >> 24, v.y >> 8 & 65535u) - ivec3(524288, 524288, 32768)).xzy * vec3(1.0 / 32768.0, 1.0 / 4096.0, 1.0 / 32768.0); }
float heat_of(uvec2 v) { return float(v.y & 255u) / 255.0; }

uvec2 pack_place(vec3 at, uint size) {
    uvec3 p = uvec3(clamp(at.xzy * vec3(32768.0, 32768.0, 16384.0) + vec3(524288.5, 524288.5, 131072.5), vec3(0.0), vec3(1048575.0, 1048575.0, 262143.0)));
    return uvec2(p.x << 12 | p.y >> 8, p.y << 24 | p.z << 6 | size);
}

// Speeds up and down change so little in a step that they would stay as they are, so chance decides how the last bit is rounded.
uvec2 pack_way(vec3 way, float heat, float chance) {
    uvec3 v = uvec3(clamp(way.xzy * vec3(32768.0, 32768.0, 4096.0) + vec3(524288.5, 524288.5, 32768.0 + chance), vec3(0.0), vec3(1048575.0, 1048575.0, 65535.0)));
    return uvec2(v.x << 12 | v.y >> 8, v.y << 24 | v.z << 8 | uint(clamp(heat, 0.0, 1.0) * 255.0 + 0.5));
}

// From 0 to 1, by chance.
float roll(inout uint dice) {
    dice = dice * 747796405u + 2891336453u;
    uint x = ((dice >> ((dice >> 28u) + 4u)) ^ dice) * 277803737u;
    return float(((x >> 22u) ^ x) >> 8u) / 16777216.0;
}
