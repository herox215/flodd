// The same solids as in space.vert and space.frag. packages/flodd/space_gpu.blood describes the numbers.
#include <metal_stdlib>
using namespace metal;

struct Corner {
    packed_float3 at, across;
    uchar4 dye;
};

struct Body {
    packed_float3 a, b, c, at;
    uchar4 ink;
    float gloss, glow, none;
};

struct Air {
    float focus;
    packed_float3 sun;
    float sky, mist;
};

struct Lens {
    float wide, near; // the width for a height of 1, and the nearest distance
};

struct Varying {
    float4 position [[position]];
    float3 at, across;
    float4 ink [[flat]];
    float2 look [[flat]];
};

vertex Varying space_vertex(uint corner [[vertex_id]], uint index [[instance_id]], device const Corner *corners [[buffer(0)]],
                            device const Body *bodies [[buffer(1)]], constant Air &air [[buffer(2)]], constant Lens &lens [[buffer(3)]]) {
    device const Corner &c = corners[corner];
    device const Body &b = bodies[index];
    float3x3 turn = float3x3(float3(b.a), float3(b.b), float3(b.c));
    Varying v;
    v.at = turn * float3(c.at) + float3(b.at);
    // A normal of something stretched leans the other way.
    v.across = normalize(turn * (float3(c.across) / float3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]))));
    // Linear light is about the square of a colour.
    v.ink = float4(b.ink) * float4(c.dye) / 65025;
    v.ink.rgb *= v.ink.rgb;
    v.look = float2(b.gloss, b.glow);
    v.position = float4(v.at.x * air.focus / lens.wide, v.at.y * air.focus, -v.at.z - lens.near, -v.at.z);
    return v;
}

struct Drifter {
    packed_float3 at;
    float orbit;
    packed_float3 size;
    float gloss;
    packed_float3 turn;
    float glow;
    packed_float3 spin;
    uchar4 ink;
    float4 waves[3], phase;
};

struct Swarm {
    packed_float3 a, b, c, at;
    float time;
};

// One corner of a solid that moves on its own. The same formula as Body.shape in packages/flodd/swarm.blood.
vertex Varying swarm_vertex(uint corner [[vertex_id]], uint index [[instance_id]], device const Corner *corners [[buffer(0)]],
                            device const Drifter *bodies [[buffer(1)]], constant Air &air [[buffer(2)]], constant Lens &lens [[buffer(3)]],
                            constant Swarm &swarm [[buffer(4)]]) {
    const float degree = 0.017453292;
    device const Corner &c = corners[corner];
    device const Drifter &b = bodies[index];
    float3 swing = sin((b.phase.xyz + float3(b.waves[0].w, b.waves[1].w, b.waves[2].w) * swarm.time) * degree);
    float3 way = b.waves[0].xyz * swing.x + b.waves[1].xyz * swing.y + b.waves[2].xyz * swing.z;
    float3 at = float3(b.at) + way * (1 - 0.5 * b.phase.w), size = float3(b.size) + way * b.phase.w;
    float around = b.orbit * swarm.time * degree, rs = sin(around), rc = cos(around);
    at = float3(at.x * rc + at.z * rs, at.y, at.z * rc - at.x * rs);
    float3 angle = (float3(b.turn) + float3(b.spin) * swarm.time) * degree, s = sin(angle), o = cos(angle);
    float3x3 frame = float3x3(float3(swarm.a), float3(swarm.b), float3(swarm.c));
    float3x3 turn = float3x3(frame * float3(o.y * o.z, o.y * s.z, -s.y) * size.x,
        frame * float3(s.x * s.y * o.z - o.x * s.z, s.x * s.y * s.z + o.x * o.z, s.x * o.y) * size.y,
        frame * float3(o.x * s.y * o.z + s.x * s.z, o.x * s.y * s.z - s.x * o.z, o.x * o.y) * size.z);
    Varying v;
    v.at = turn * float3(c.at) + frame * at + float3(swarm.at);
    v.across = normalize(turn * (float3(c.across) / float3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]))));
    v.ink = float4(b.ink) * float4(c.dye) / 65025;
    v.ink.rgb *= v.ink.rgb;
    v.look = float2(b.gloss, b.glow);
    v.position = float4(v.at.x * air.focus / lens.wide, v.at.y * air.focus, -v.at.z - lens.near, -v.at.z);
    return v;
}

fragment float4 space_fragment(Varying v [[stage_in]], constant Air &air [[buffer(0)]]) {
    float3 sun = float3(air.sun), n = normalize(v.across), h = normalize(sun - normalize(v.at));
    float k = mix(mix(air.sky, 1.0, max(dot(n, sun), 0.0)), 1.0, v.look.y);
    float shine = pow(max(dot(n, h), 0.0), 32.0) * v.look.x * 0.5;
    float there = v.ink.a * (air.mist > 0 ? clamp(1 + v.at.z / air.mist, 0.0, 1.0) : 1.0);
    return float4(sqrt(min(v.ink.rgb * k + shine, 1.0)) * there, there);
}
