// The same drawing as look.vert and look.frag. packages/flodd/extras/look/look_gpu.blood describes the numbers.
#include <metal_stdlib>
using namespace metal;

struct Layer {
    ushort4 quad;
    short4 box;
    uchar4 color;
    ushort2 ramp;
    ushort stops;
    uchar2 kind;
    ushort dash;
    ushort mode; // over its lowest bit
    packed_float4 round, wide;
    packed_float3 u, v;
    packed_float2 period;
};

struct Varying {
    float4 position [[position]];
    float2 at;
    float2 to;
    float4 box [[flat]];
    float4 round [[flat]];
    float4 wide [[flat]];
    half4 color [[flat]];
    float3 dash [[flat]];
    int3 stops [[flat]];
    int2 kind [[flat]];
#ifdef BEHIND
    int mode [[flat]];
    float4 spot [[flat]];
#endif
};

vertex Varying look_vertex(uint corner [[vertex_id]], uint index [[instance_id]],
                           device const Layer *layers [[buffer(0)]], constant float2 &view [[buffer(1)]]
#ifdef BEHIND
                           , constant float4 &spot [[buffer(2)]]
#endif
                           ) {
    device const Layer &l = layers[index];
    float4 quad = float4(l.quad);
    float2 at = mix(quad.xy, quad.zw, float2(corner & 1, corner >> 1));
    Varying v;
    v.position = float4(at.x / view.x * 2 - 1, 1 - at.y / view.y * 2, 0, 1);
    v.at = at;
    v.to = float2(dot(float3(l.u), float3(at, 1)), dot(float3(l.v), float3(at, 1)));
    v.box = float4(l.box);
    v.round = float4(l.round);
    v.wide = float4(l.wide);
    v.color = half4(l.color) / 255.0h;
    v.color.rgb *= v.color.a;
    v.dash = float3(l.dash / 65535.0, float2(l.period));
    v.stops = int3(int2(l.ramp), l.stops);
    v.kind = int2(l.kind);
#ifdef BEHIND
    v.mode = l.mode >> 1;
    v.spot = spot;
#endif
    return v;
}

static float corner(float2 q, float2 r) {
    if (min(q.x, q.y) <= 0) return 1;
    q /= r;
    float k = length(q), slope = length(q / r);
    return slope <= 0 ? 1 : clamp(0.5 - k * (k - 1) / slope, 0.0, 1.0);
}

static float inside(float2 at, float4 box, float4 rx, float4 ry) {
    float2 a = at - box.xy, b = box.zw - at;
    if (min(min(a.x, a.y), min(b.x, b.y)) <= 0) return 0;
    return min(min(corner(float2(rx.x, ry.x) - a, float2(rx.x, ry.x)), corner(float2(rx.y, ry.y) - float2(b.x, a.y), float2(rx.y, ry.y))),
               min(corner(float2(rx.z, ry.z) - b, float2(rx.z, ry.z)), corner(float2(rx.w, ry.w) - float2(a.x, b.y), float2(rx.w, ry.w))));
}

static float back_from(float r, float d) { return d >= r ? 0 : r - sqrt(max(0.0, r * r - (r - d) * (r - d))); }

static float2 bell(float2 v) {
    float2 a = abs(v), d = 1 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
    d *= d;
    return sign(v) * (1 - 1 / (d * d));
}

static float soft(float2 p, float4 box, float4 r, float sigma) {
    float from = max(box.y, p.y - 3 * sigma), to = min(box.w, p.y + 3 * sigma), sum = 0;
    if (to <= from || box.z <= box.x) return 0;
    float size = (to - from) / 8;
    for (int i = 0; i < 8; i++) {
        float at = from + (i + 0.5) * size, d = (at - p.y) / sigma;
        float2 ends = float2(box.x + max(back_from(r.x, at - box.y), back_from(r.w, box.w - at)), box.z - max(back_from(r.y, at - box.y), back_from(r.z, box.w - at)));
        float2 b = bell((p.x - ends) * (0.70710678 / sigma));
        sum += exp(-0.5 * d * d) * 0.5 * (b.x - b.y);
    }
    return clamp(sum * size / (sigma * 2.5066283), 0.0, 1.0);
}

static float around(Varying v, float4 s) {
    float2 size = v.box.zw - v.box.xy;
    float4 r = v.round, m = max(float4(0), r - v.wide.x * 0.5);
    float quarter = M_PI_F * 0.5, near = min(min(s.x, s.y), min(s.z, s.w));
    if (s.x < r.x && s.y < r.x && s.x + s.y < s.z + s.w) return 2 * (size.x + size.y - r.x - r.y - r.z - r.w) + quarter * (m.y + m.z + m.w) + atan2(r.x - s.y, r.x - s.x) * m.x;
    float at = size.x - r.x - r.y;
    if (s.z < r.y && s.y < r.y && s.z + s.y < s.x + s.w) return at + atan2(r.y - s.z, r.y - s.y) * m.y;
    if (s.y == near) return s.x - r.x;
    at += quarter * m.y;
    if (s.z < r.z && s.w < r.z) return at + size.y - r.y - r.z + atan2(r.z - s.w, r.z - s.z) * m.z;
    if (s.z == near) return at + s.y - r.y;
    at += size.y - r.y - r.z + quarter * m.z;
    if (s.x < r.w && s.w < r.w) return at + size.x - r.z - r.w + atan2(r.w - s.x, r.w - s.w) * m.w;
    if (s.w == near) return at + s.z - r.z;
    return at + size.x - r.z - r.w + quarter * m.w + s.w - r.w;
}

static float dashed(Varying v) {
    float4 s = float4(v.at - v.box.xy, v.box.zw - v.at);
    float at, period = v.dash.y;
    if (v.dash.z <= 0) at = around(v, s);
    else if (s.y < v.wide.y || s.w < v.wide.w || v.wide.x + v.wide.z == 0) at = s.x;
    else { at = s.y; period = v.dash.z; }
    float on = v.dash.x * period, m = at - floor(at / period) * period;
    return clamp(min(m, on - m) + 0.5, 0.0, 1.0) + clamp(m - period + 0.5, 0.0, 1.0);
}

static float byte_at(Varying v, texture2d<float> atlas, int stop, int i) { return atlas.read(uint2(v.stops.xy + int2(stop * 6 + i, 0))).r; }

static float4 stop_color(Varying v, texture2d<float> atlas, int stop) {
    return float4(byte_at(v, atlas, stop, 2), byte_at(v, atlas, stop, 3), byte_at(v, atlas, stop, 4), byte_at(v, atlas, stop, 5));
}

static float4 gradient(Varying v, texture2d<float> atlas, float t) {
    float before = 0;
    for (int i = 0; i < v.stops.z; i++) {
        float at = (byte_at(v, atlas, i, 0) * 65280 + byte_at(v, atlas, i, 1) * 255) / 65535;
        if (t < at) return i == 0 ? stop_color(v, atlas, 0) : mix(stop_color(v, atlas, i - 1), stop_color(v, atlas, i), (t - before) / (at - before));
        before = at;
    }
    return stop_color(v, atlas, v.stops.z - 1);
}

#ifdef BEHIND
static float4 seen_behind(Varying v, texture2d<float> behind) {
    constexpr sampler smooth(filter::linear, address::clamp_to_edge);
    return behind.sample(smooth, v.at * v.spot.xy + v.spot.zw, level(0));
}

static float light(float3 c) { return dot(c, float3(0.3, 0.59, 0.11)); }
static float least(float3 c) { return min(c.r, min(c.g, c.b)); }
static float range(float3 c) { return max(c.r, max(c.g, c.b)) - least(c); }

static float3 with_light(float3 c, float l) {
    c += l - light(c);
    float low = least(c), high = low + range(c);
    if (low < 0) c = l + (c - l) * l / (l - low);
    if (high > 1) c = l + (c - l) * (1 - l) / (high - l);
    return c;
}

static float3 with_range(float3 c, float s) { return range(c) <= 0 ? float3(0) : (c - least(c)) * s / range(c); }

static float one_mixed(int how, float b, float s) {
    if (how == 3) { float t = b; b = s; s = t; }
    if (how == 1) return b * s;
    if (how == 2) return b + s - b * s;
    if (how == 4) return min(b, s);
    if (how == 5) return max(b, s);
    if (how == 6) return b <= 0 ? 0 : s >= 1 ? 1 : min(1.0, b / (1 - s));
    if (how == 7) return b >= 1 ? 1 : s <= 0 ? 0 : 1 - min(1.0, (1 - b) / s);
    if (how == 3 || how == 8) return s <= 0.5 ? b * 2 * s : b + (2 * s - 1) * (1 - b);
    if (how == 9) return s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : sqrt(b)) - b);
    if (how == 10) return abs(b - s);
    if (how == 11) return b + s - 2 * b * s;
    return b + s;
}

// packages/flodd/extras/look/behind.blood has the same.
static float4 mingled(int mode, float3 b, float4 ink) {
    if (ink.a <= 0) return ink;
    float3 s = min(ink.rgb / ink.a, 1.0), c;
    if (mode == 12) c = with_light(with_range(s, range(b)), light(b));
    else if (mode == 13) c = with_light(with_range(b, range(s)), light(b));
    else if (mode == 14) c = with_light(s, light(b));
    else if (mode == 15) c = with_light(b, light(s));
    else c = float3(one_mixed(mode, b.r, s.r), one_mixed(mode, b.g, s.g), one_mixed(mode, b.b, s.b));
    return float4(clamp(c, 0.0, 1.0) * ink.a, ink.a);
}
#endif

static float4 color(Varying v, texture2d<float> atlas, texture2d<float> source) {
    constexpr sampler smooth(filter::linear, address::clamp_to_edge);
    if (v.kind.y == 0) return float4(v.color);
    if (v.kind.y == 5) return source.sample(smooth, v.to, level(0)) * v.color.a;
    float t = v.kind.y == 1 ? v.to.x : v.kind.y == 2 ? length(v.to) : v.kind.y == 4 ? abs(v.to.x) + abs(v.to.y) : fract(atan2(v.to.y, v.to.x) / (2 * M_PI_F));
    return gradient(v, atlas, t) * v.color.a;
}

fragment float4 look_fragment(Varying v [[stage_in]], texture2d<float> atlas [[texture(0)]], texture2d<float> source [[texture(1)]]
#ifdef BEHIND
                              , texture2d<float> behind [[texture(2)]]
#endif
                              ) {
    float cover = inside(v.at, v.box, v.round, v.round);
    if (v.kind.x == 2) {
        float4 w = v.wide;
        cover -= inside(v.at, v.box + float4(w.xy, -w.zw), v.round - w.xzzx, v.round - w.yyww);
        if (v.dash.x > 0) cover *= dashed(v);
    } else if (v.kind.x > 2) {
        bool within = v.kind.x == 4;
        float by = within ? -v.wide.w : v.wide.w;
        float4 box = v.box + v.wide.xyxy + float4(-by, -by, by, by), r = select(float4(0), max(float4(0), v.round + by), v.round > 0);
        float open = within ? cover : 1 - inside(v.at, v.box + float4(1, 1, -1, -1), v.round - 1, v.round - 1);
        float dark = open <= 0 ? 0 : v.wide.z > 0 ? soft(v.at, box, r, v.wide.z) : inside(v.at, box, r, r);
        cover = open * (within ? 1 - dark : dark);
    }
    cover = max(0.0, cover);
#ifdef BEHIND
    if (v.kind.y == 6) return seen_behind(v, behind) * v.color.a * cover;
    if (v.mode > 0) return mingled(v.mode, seen_behind(v, behind).rgb, color(v, atlas, source) * cover);
#endif
    return color(v, atlas, source) * cover;
}
