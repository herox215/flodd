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

struct Varying {
    float4 position [[position]];
    float3 at, across;
    float4 ink [[flat]];
    float2 look [[flat]];
};

vertex Varying space_vertex(uint corner [[vertex_id]], uint index [[instance_id]], device const Corner *corners [[buffer(0)]],
                            device const Body *bodies [[buffer(1)]], constant Air &air [[buffer(2)]], constant float &wide [[buffer(3)]]) {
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
    v.position = float4(v.at.x * air.focus / wide, v.at.y * air.focus, -v.at.z - 0.05, -v.at.z);
    return v;
}

fragment float4 space_fragment(Varying v [[stage_in]], constant Air &air [[buffer(0)]]) {
    float3 sun = float3(air.sun), n = normalize(v.across), h = normalize(sun - normalize(v.at));
    float k = mix(mix(air.sky, 1.0, max(dot(n, sun), 0.0)), 1.0, v.look.y);
    float shine = pow(max(dot(n, h), 0.0), 32.0) * v.look.x * 0.5;
    float there = v.ink.a * (air.mist > 0 ? clamp(1 + v.at.z / air.mist, 0.0, 1.0) : 1.0);
    return float4(sqrt(min(v.ink.rgb * k + shine, 1.0)) * there, there);
}
