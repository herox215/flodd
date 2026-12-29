// What stands around an effect of an app, as in effect.frag. The text from the core is in the words of GLSL, which mean the same here.
#include <metal_stdlib>
using namespace metal;
#define vec2 float2
#define vec3 float3
#define vec4 float4
template <typename T> static T mod(T x, T y) { return x - y * floor(x / y); }
template <typename T> static T atan(T y, T x) { return atan2(y, x); }
#define EFFECT static vec4 effect(vec2 at, vec2 size, constant vec4 *u_in)
EFFECT;
vertex float4 effect_vertex(uint i [[vertex_id]]) {
  return float4(i == 1 ? 3.0 : -1.0, i == 2 ? 3.0 : -1.0, 0.0, 1.0);
}
fragment float4 effect_fragment(float4 p [[position]], constant vec4 &size [[buffer(0)]], constant vec4 *u_in [[buffer(1)]]) {
  return effect(p.xy * size.xy, size.zw, u_in);
}
