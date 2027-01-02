// The same drawing as box.vert and box.frag. packages/flodd/core/paint/gpu.blood describes the fields.
#include <metal_stdlib>
using namespace metal;

struct Box {
    ushort4 quad;
    short4 box;
    uchar4 fill, edge;
    float radius;
    ushort2 kind;
};

struct Varying {
    float4 position [[position]];
    float2 at;
    float4 box [[flat]];
    half4 fill [[flat]];
    half4 edge [[flat]];
    float3 shape [[flat]];
    float2 fade;
};

vertex Varying box_vertex(uint corner [[vertex_id]], uint index [[instance_id]],
                          device const Box *boxes [[buffer(0)]], constant float2 &view [[buffer(1)]]) {
    device const Box &b = boxes[index];
    float4 quad = float4(b.quad);
    float2 side = float2(corner & 1, corner >> 1);
    float2 at = mix(quad.xy, quad.zw, side);
    Varying v;
    v.position = float4(at.x / view.x * 2 - 1, 1 - at.y / view.y * 2, 0, 1);
    // A pixel of a coloured glyph (kind 6) is four bytes wide.
    v.at = b.kind.y == 1 || b.kind.y > 7 ? at - quad.xy + float2(b.box.xy) : b.kind.y == 6 ? (at - quad.xy) * float2(4, 1) + float2(b.box.xy) : at;
    float far = 0;
    if (b.kind.y == 7) {
        // Pixels of the leaf's texture from its middle; gpu.blood describes the numbers.
        float2 d = at - float2(b.box.xy) * 0.5;
        float4 e = float4(b.edge);
        v.at = float2(dot(d, float2(b.box.zw)), dot(d, e.xz * 256 + e.yw - 32768)) / 4096;
        // How far away it is there, by which the fragment divides.
        far = 1 + d.x * (dot(float3(b.fill.rgb), float3(65536, 256, 1)) - 8388608) / 1073741824 + d.y * b.radius;
    }
    // How far a fade is; of a round one, the way from its middle.
    float2 along = float2(b.box.zw);
    v.fade = b.kind.y == 8 ? float2(b.radius + dot(side, along) * b.kind.x / 32767, 0) : (at - quad.xy - along * 0.5) * b.radius;
    if (b.kind.y == 7) v.fade.x = far;
    v.box = float4(b.box);
    v.fill = half4(b.fill) / 255.0h;
    v.edge = half4(b.edge) / 255.0h;
    v.shape = float3(b.radius, float2(b.kind));
#ifdef SPRITES
    if (b.kind.y == 10) {
        // A part of a picture, turned about its middle; sprites.blood describes the numbers.
        float4 place = float4(b.box) + float4(b.edge) / 256;
        float2 d = (side - 0.5) * place.zw, by = float2(cos(b.radius), sin(b.radius));
        at = place.xy + float2(d.x * by.x - d.y * by.y, d.x * by.y + d.y * by.x);
        v.position = float4(at.x / view.x * 2 - 1, 1 - at.y / view.y * 2, 0, 1);
        float4 part = quad * 0.125;
        v.at = mix(part.xy, part.zw, side);
        v.box = float4(min(part.xy, part.zw) + 0.5, max(part.xy, part.zw) - 0.5);
    }
#endif
    return v;
}

static float inside(float2 at, float4 box, float r) {
    float2 d = max(float2(0), max(box.xy + r - at, at - box.zw + r));
    return d.x == 0 || d.y == 0 ? 1 : clamp(r + 0.5 - length(d), 0.0, 1.0);
}

static half4 premultiplied(half4 color, half cover) {
    half a = color.a * cover;
    return half4(color.rgb * a, a);
}

// The picture is centred on its box; kind 2 covers it and kind 3 is stretched to it.
static half4 picture(Varying v, texture2d<half> source) {
    constexpr sampler smooth(filter::linear, address::clamp_to_edge);
    float2 size = float2(source.get_width(), source.get_height());
    float2 k = (v.box.zw - v.box.xy) / size;
    if (v.shape.z == 2) k = float2(max(k.x, k.y));
    return source.sample(smooth, (v.at - (v.box.xy + v.box.zw) * 0.5) / (k * size) + 0.5, level(0));
}

// Whether an ordered dither lights this pixel; the same formula as in grain.blood.
static bool lit(Varying v) {
    int cell = int(v.shape.y);
    int2 at = int2(v.at - v.box.xy) / cell;
    int rows = (int(v.box.w - v.box.y) + cell - 1) / cell;
    int d = at.x ^ at.y, y = at.y;
    int rank = (d & 1) << 3 | (y & 1) << 2 | (d & 2) | (y & 2) >> 1;
    int level = v.shape.z == 5 ? 6 * (2 * y + 1) / rows + 4 : 12 * (2 * y + 1) / rows - 10;
    return rank < level;
}

fragment half4 box_fragment(Varying v [[stage_in]], texture2d<half> atlas [[texture(0)]],
                            texture2d<half> source [[texture(1)]]) {
#ifdef SPRITES
    if (v.shape.z == 10) {
        constexpr sampler smooth(filter::linear, address::clamp_to_edge);
        float2 at = clamp(v.at, v.box.xy, v.box.zw);
        if (v.shape.y >= 256) at = floor(at) + 0.5;
        half4 color = source.sample(smooth, at / float2(source.get_width(), source.get_height()), level(0)) * half4(v.fill.rgb * v.fill.a, v.fill.a);
        // What glows hides less of what is behind it.
        return half4(color.rgb, color.a * (1 - half(fmod(v.shape.y, 256.0)) / 255));
    }
#endif
    if (v.shape.z > 7) {
        // Mixed with their opacity, as in fade.blood, so a clear end has no colour of its own.
        float t = v.shape.z == 8 ? v.fade.x : length(v.fade);
        return mix(premultiplied(v.fill, 1), premultiplied(v.edge, 1), half(clamp(t, 0.0, 1.0))) * atlas.read(uint2(v.at)).r;
    }
    if (v.shape.z == 6) {
        // As in box.frag, half a byte more keeps rounding from choosing the wrong side.
        uint2 at = uint2(v.at + float2(0.5, 0)) - uint2(2, 0);
        half4 color;
        for (uint i = 0; i < 4; i++) color[i] = atlas.read(at + uint2(i, 0)).r;
        return color * v.fill.a;
    }
    if (v.shape.z == 7) {
        // A turned part of the page with soft edges; the same formula as in leaf.blood.
        constexpr sampler smooth(filter::linear, address::clamp_to_edge);
        float2 size = float2(source.get_width(), source.get_height());
        float2 at = v.at / max(v.fade.x, 1e-6f);
        float2 near = clamp(size * 0.5 - abs(at) + 0.5, 0.0, 1.0);
        return source.sample(smooth, at / size + 0.5, level(0)) * (v.fill.a * half(near.x * near.y));
    }
    if (v.shape.z >= 4) return lit(v) ? premultiplied(v.fill, half(inside(v.at, v.box, v.shape.x))) : half4(0);
    if (v.shape.z > 1) return picture(v, source) * (v.fill.a * half(inside(v.at, v.box, v.shape.x)));
    if (v.shape.z == 1) return premultiplied(v.fill, atlas.read(uint2(v.at)).r);
    float r = v.shape.x, border = v.shape.y;
    float outer = inside(v.at, v.box, r);
    half4 color = premultiplied(v.fill, half(outer));
    if (border > 0) {
        float4 hole = v.box + float4(border, border, -border, -border);
        bool open = all(v.at > hole.xy) && all(v.at < hole.zw);
        half4 ring = premultiplied(v.edge, half(outer - (open ? inside(v.at, hole, max(0.0, r - border)) : 0.0)));
        color = ring + color * (1.0h - ring.a);
    }
    return color;
}
