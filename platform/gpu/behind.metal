// The same as behind.vert and behind.frag, but the first row is always the highest.
#include <metal_stdlib>
using namespace metal;

struct Way { int2 next; float sigma; };

vertex float4 behind_vertex(uint corner [[vertex_id]]) { return float4(corner == 1 ? 3 : -1, corner == 2 ? 3 : -1, 0, 1); }

static float4 pixel(texture2d<float> from, int2 at) { return from.read(uint2(clamp(at, int2(0), int2(from.get_width(), from.get_height()) - 1))); }

fragment float4 behind_fragment(float4 place [[position]], texture2d<float> from [[texture(0)]], constant Way &way [[buffer(0)]]) {
    int2 at = int2(place.xy);
    if (all(way.next == 0)) {
        at *= 2;
        return (pixel(from, at) + pixel(from, at + int2(1, 0)) + pixel(from, at + int2(0, 1)) + pixel(from, at + 1)) * 0.25;
    }
    float4 sum = pixel(from, at);
    float whole = 1;
    for (int i = 1; i < 7; i++) {
        float share = exp(-0.5 * float(i * i) / (way.sigma * way.sigma));
        sum += (pixel(from, at + way.next * i) + pixel(from, at - way.next * i)) * share;
        whole += 2 * share;
    }
    return sum / whole;
}
