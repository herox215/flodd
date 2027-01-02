// The same solids as in solid.vert, space.vert, swarm.vert, crowd.vert and space.frag. packages/flodd/extras/space/space_gpu.blood describes the numbers.
#include <metal_stdlib>
using namespace metal;

// With CAST it draws the picture of the light, and with HELD bones move the corners.
constant bool CAST [[function_constant(0)]];
constant bool HELD [[function_constant(1)]];
// `Mesh.seen`, see packages/flodd/extras/space/space_mesh.blood.
constant int SEEN [[function_constant(2)]];
constant bool FLAT = SEEN == 1 || SEEN == 4;
constant bool ROUND = !FLAT;
constant bool BUILT_SHAPE = SEEN == 3;
constant bool FILE_SHAPE = SEEN != 3;

struct Corner {
    packed_float3 at, across;
    uchar4 dye;
};

// One with all its numbers, also of a shape that the app built, which packs them into four words: see `Mesh.build` in packages/flodd/extras/space/built.blood.
struct Point {
    float3 at, across;
    float4 dye;
};

static Point point(device const Corner *corners, uint i) {
#ifdef BUILT
    if (SEEN == 3) {
        device const uint *w = (device const uint *)corners + i * 4;
        const short2 low = as_type<short2>(w[0]), high = as_type<short2>(w[1]);
        const int n = as_type<int>(w[2]);
        return {float3(low.x, low.y, high.x) / 32767, float3(n << 22 >> 22, n << 12 >> 22, n << 2 >> 22) / 511, float4(as_type<uchar4>(w[3]))};
    }
#endif
    device const Corner &c = corners[i];
    return {float3(c.at), float3(c.across), float4(c.dye)};
}

struct Body {
    packed_float3 a, b, c, at;
    uchar4 ink;
    float gloss, glow;
    uint bone; // the first one of its figure
};

struct Air {
    float focus;
    packed_float3 sun;
    float sky, mist;
};

struct Lens {
    float wide, near; // the width for a height of 1, and the nearest distance
};

// See LightMap in packages/flodd/extras/space/space_shade.blood.
struct Light {
    packed_float3 a, b, c, at;
    float dark, step, fade, slack;
    float3 see(float3 p) const constant { return float3(a) * p.x + float3(b) * p.y + float3(c) * p.z + float3(at); }
};

// What the effects need. LIT is there for an app with any of them.
struct More {
    float4 all[30]; // see packages/flodd/extras/space/space_effects.blood
    packed_float3 eye; // 0 but for the mirror, where it is behind it
    int pass; // 0 for the space, 1 for what its mirror shows, 2 for what glows
};

struct Grip {
    uchar4 bones, shares;
};

struct Varying {
    float4 position [[position]];
    float3 at;
    float3 across [[function_constant(ROUND)]];
    float3 side [[flat, function_constant(FLAT)]]; // its normal, the same on the whole face
    float4 ink [[flat, function_constant(FILE_SHAPE)]];
    float4 flow [[function_constant(BUILT_SHAPE)]]; // the same, between the corners
    float4 look [[flat]]; // the light in the shade, what the sun adds, how strong its highlight is, and `glow`
    float2 face [[flat]]; // of a flat side: how far it turns to the sun, and how far its plane is from the eye
#ifdef SURFACES
    float2 spot;
#endif
#ifdef LAMPS
    uint lamps [[flat]]; // a bit for each of a few lamps that can reach this face
#endif
};

#ifdef LAMPS
constant float EDGES[] = {1e9, 0.25, 0.354, 0.5, 0.7072, 1, 1.4143, 2}; // see `Mesh.longest_edge`
#endif

// The same as in solid.vert.
static Varying put(float3 at, float3 across, float3x3 turn, float3 mid, float4 ink, float4 dye, float2 look, float2 spot, constant Air &air, constant Lens &lens, constant Light &light,
                   constant More &more, uint extras) {
    float far = 1;
    if (SEEN == 1 || SEEN == 2) {
        float3 to = CAST ? SEEN == 1 ? float3(air.sun) : -float3(air.sun) : -mid;
#ifdef MIRRORS
        if (!CAST) to += float3(more.eye);
#endif
        float3 side = float3(dot(to, cross(turn[1], turn[2])), dot(to, cross(turn[2], turn[0])), dot(to, cross(turn[0], turn[1])));
        if (SEEN == 1) {
            float3 way = select(float3(1), float3(-1), side < 0);
            if (way.x * way.y * way.z < 0) { at = at.yxz; across = across.yxz; }
            at *= way;
            across *= way;
        } else {
            float size = max(length(side), 1e-20), cosine = CAST ? 0 : min(0.5 * abs(dot(turn[0], cross(turn[1], turn[2]))) / size, 1.0), sine = sqrt(1 - cosine * cosine);
            float3 e = side / size;
            float s = e.z < 0 ? -1 : 1, a = -1 / (s + e.z), b = e.x * e.y * a, up = sqrt(max(1 - dot(across.xy, across.xy) * sine * sine, 0.0));
            float3 u = float3(1 + s * e.x * e.x * a, s * b, -s * e.x) * sine, v = float3(b, s + e.y * e.y * a, -e.y) * sine;
            far = across.z;
            at = 0.5 * (u * at.x + v * at.y + e * up);
            across = u * across.x + v * across.y + e * up;
        }
    }
    Varying v;
    v.at = turn * at + mid;
    // A normal of something stretched leans the other way.
    if (SEEN != 1) across /= float3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]));
    across = normalize(turn * across) * far;
    if (FLAT) v.side = across; else v.across = across;
    // What this corner glows and gleams on its own, see `Corner` in space_mesh.blood.
    const uint own = 255 - uint(dye.a + 0.5);
    look = max(look, float2(own & 15, own >> 4) / 15);
    // Linear light is about the square of a colour.
    ink *= float4(dye.rgb, 255) / 65025;
    ink.rgb *= ink.rgb;
    if (SEEN == 3) v.flow = ink; else v.ink = ink;
    v.look = float4(mix(air.sky, 1.0, look.y), (1 - air.sky) * (1 - look.y), look.x * 0.5, look.y);
    v.face = float2(dot(across, float3(air.sun)), dot(across, v.at));
    v.position = float4(v.at.x * air.focus / lens.wide, v.at.y * air.focus, -v.at.z - lens.near, -v.at.z);
#ifdef MIRRORS
    // The matrix is for OpenGL, where the first row is at the bottom and depth begins at -1.
    if (more.pass == 1) {
        float4 q = float4x4(more.all[8], more.all[9], more.all[10], more.all[11]) * float4(v.at, 1);
        v.position = float4(q.x, -q.y, (q.z + q.w) * 0.5, q.w);
    }
#endif
#ifdef LAMPS
    v.lamps = 0;
    if (!CAST && more.pass != 2 && more.all[2].w > 0) {
        float edge = EDGES[extras >> 5 & 7] * sqrt(max3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2])));
        for (int i = 0; i < int(more.all[2].w); i++) {
            float4 lamp = more.all[14 + i * 2];
            float3 to = lamp.xyz - v.at;
            float reach = lamp.w + edge;
            // What is behind a flat side gives it no light.
            if (dot(to, to) < reach * reach && (!FLAT || dot(to, across) > 0)) v.lamps |= 1u << i;
        }
    }
#endif
#ifdef SURFACES
    v.spot = spot;
#endif
#ifdef SHADE
    if (CAST) { float3 q = light.see(v.at); v.position = float4(q.x * 2 - 1, 1 - q.y * 2, max(q.z + light.slack, 0.0), 1); }
#endif
    return v;
}

struct Swarm {
    packed_float3 a, b, c, at;
    float time;
};

// The directions of something that is turned by so many radians about x, then about y, then about z, before the eye.
static float3x3 turned(float3 angle, float3 size, constant Swarm &swarm) {
    float3 s = sin(angle), o = cos(angle);
    float3x3 frame = float3x3(float3(swarm.a), float3(swarm.b), float3(swarm.c));
    return float3x3(frame * float3(o.y * o.z, o.y * s.z, -s.y) * size.x,
        frame * float3(s.x * s.y * o.z - o.x * s.z, s.x * s.y * s.z + o.x * o.z, s.x * o.y) * size.y,
        frame * float3(o.x * s.y * o.z + s.x * s.z, o.x * s.y * s.z - s.x * o.z, o.x * o.y) * size.z);
}

vertex Varying space_vertex(uint corner [[vertex_id]], uint index [[instance_id]], device const Corner *corners [[buffer(0)]],
                            device const Body *bodies [[buffer(1)]], constant Air &air [[buffer(2)]], constant Lens &lens [[buffer(3)]], constant Swarm &swarm [[buffer(4)]],
                            constant uint &extras [[buffer(5)]], device const float2 *spots [[buffer(6)]], constant Light &light [[buffer(7)]], constant More &more [[buffer(12)]],
                            device const Grip *grips [[buffer(8), function_constant(HELD)]], device const float4 *bones [[buffer(9), function_constant(HELD)]]) {
    const Point c = point(corners, corner);
    device const Body &b = bodies[index];
    float3x3 turn = float3x3(float3(b.a), float3(b.b), float3(b.c));
    float glow = b.glow;
    if (glow < 0) { // so far it has only its size and its angles, see space_gpu.blood
        turn = turned(float3(b.b) * 0.017453292, float3(b.a), swarm);
        glow = -1 - glow;
    }
    float3 at = c.at, across = c.across;
#ifdef FIGURES
    if (HELD) {
        float4 x = 0, y = 0, z = 0;
        // The first bone does the most, and the ones after it may do nothing.
        for (int k = 0; k < 4 && grips[corner].shares[k] > 0; k++) {
            device const float4 *rows = bones + (b.bone + grips[corner].bones[k]) * 3;
            float share = float(grips[corner].shares[k]) / 255;
            x += rows[0] * share;
            y += rows[1] * share;
            z += rows[2] * share;
        }
        at = float3(dot(x, float4(at, 1)), dot(y, float4(at, 1)), dot(z, float4(at, 1)));
        across = float3(dot(x.xyz, across), dot(y.xyz, across), dot(z.xyz, across));
    }
#endif
    return put(at, across, turn, float3(b.at), float4(b.ink), c.dye, float2(b.gloss, glow), extras & 1 ? spots[corner] : float2(0), air, lens, light, more, extras);
}

static float2 halves(uint v) { return float2(as_type<half2>(v)); }

static float2 parts(uint v) { return float2(as_type<short2>(v)) / 32767; }

// One corner of a solid that moves on its own, of which each has `size` words. The same as in swarm.vert.
vertex Varying swarm_vertex(uint corner [[vertex_id]], uint index [[instance_id]], device const Corner *corners [[buffer(0)]],
                            device const uint *bodies [[buffer(1)]], constant Air &air [[buffer(2)]], constant Lens &lens [[buffer(3)]],
                            constant Swarm &swarm [[buffer(4)]], constant uint &words [[buffer(13)]],
                            constant uint &extras [[buffer(5)]], device const float2 *spots [[buffer(6)]], constant Light &light [[buffer(7)]], constant More &more [[buffer(12)]]) {
    const float degree = 0.017453292;
    const Point c = point(corners, corner);
    device const uint *b = bodies + index * words;
    float2 look = halves(b[7]), half_way = halves(b[9]), last = halves(b[12]), start = parts(b[16]), rest = parts(b[17]);
    float3 swing = sin((float3(start, rest.x) * 180 + as_type<float3>(uint3(b[13], b[14], b[15])) * swarm.time) * degree);
    float3 way = float3(halves(b[8]), half_way.x), at = as_type<float3>(uint3(b[0], b[1], b[2])), size = as_type<float3>(uint3(b[4], b[5], b[6])), angle = float3(0, 0, rest.y);
    float4 spin = 0;
    if (look.y < 0) { // it turns and has only this wave
        look.y = -1 - look.y;
        angle.xy = float2(start.y, rest.x);
        spin = as_type<float4>(uint4(b[10], b[11], b[12], b[14]));
        at += way * swing.x;
    } else {
        way = way * swing.x + float3(half_way.y, halves(b[10])) * swing.y + float3(halves(b[11]), last.x) * swing.z;
        at += way * (1 - 0.5 * last.y);
        size += way * last.y;
        if (words > 18) {
            angle.xy = parts(b[22]);
            spin = as_type<float4>(uint4(b[18], b[19], b[20], b[21]));
        }
    }
    float around = spin.w * swarm.time * degree, rs = sin(around), rc = cos(around);
    at = float3(at.x * rc + at.z * rs, at.y, at.z * rc - at.x * rs);
    float3x3 frame = float3x3(float3(swarm.a), float3(swarm.b), float3(swarm.c)), turn = turned((angle * 180 + spin.xyz * swarm.time) * degree, size, swarm);
    return put(c.at, c.across, turn, frame * at + float3(swarm.at), float4(as_type<uchar4>(b[3])), c.dye, look, extras & 1 ? spots[corner] : float2(0), air, lens, light, more, extras);
}

#ifdef CROWDS
struct Look {
    packed_float3 size;
    uchar4 ink, look;
};

struct Pose {
    packed_float3 at;
    packed_short4 turn;
};

// One corner of a solid between two steps of a simulation, as in crowd.vert.
vertex Varying crowd_vertex(uint corner [[vertex_id]], uint index [[instance_id]], device const Corner *corners [[buffer(0)]],
                            device const Look *looks [[buffer(1)]], constant Air &air [[buffer(2)]], constant Lens &lens [[buffer(3)]],
                            constant Swarm &swarm [[buffer(4)]],
                            constant uint &extras [[buffer(5)]], device const float2 *spots [[buffer(6)]], constant Light &light [[buffer(7)]], constant More &more [[buffer(12)]],
                            device const Pose *before [[buffer(10)]], device const Pose *after [[buffer(11)]]) {
    const Point c = point(corners, corner);
    device const Look &b = looks[index];
    float4 q = normalize(mix(max(float4(short4(before[index].turn)), -32767.0), max(float4(short4(after[index].turn)), -32767.0), swarm.time));
    float3 d = q.xyz * q.xyz, m = q.xyz * q.yzx, r = q.xyz * q.w, at = mix(float3(before[index].at), float3(after[index].at), swarm.time);
    float3x3 frame = float3x3(float3(swarm.a), float3(swarm.b), float3(swarm.c));
    float3x3 turn = float3x3(frame * float3(1 - 2 * (d.y + d.z), 2 * (m.x + r.z), 2 * (m.z - r.y)) * b.size[0],
        frame * float3(2 * (m.x - r.z), 1 - 2 * (d.x + d.z), 2 * (m.y + r.x)) * b.size[1],
        frame * float3(2 * (m.z + r.y), 2 * (m.y - r.x), 1 - 2 * (d.x + d.y)) * b.size[2]);
    return put(c.at, c.across, turn, frame * at + float3(swarm.at), float4(b.ink), c.dye, float2(b.look.xy) / 255, extras & 1 ? spots[corner] : float2(0), air, lens, light, more, extras);
}
#endif

#ifdef LAMPS
// Adds what a lamp gives to the light and the shine of the place `at`, which looks to `n`. The eye looks there along `look`, and `along` is how much of that is along `n`.
static void shine_on(float4 lamp, float4 tint, float3 at, float3 n, float3 look, float along, float gloss, thread float3 &more, thread float3 &gleam) {
    float3 to = lamp.xyz - at;
    float far = dot(to, to), close = 1 - far * tint.w;
    if (close <= 0) return;
    close *= close;
    to *= rsqrt(far);
    float facing = dot(n, to);
    half spot = half(max((facing - along) * rsqrt(max(2 - 2 * dot(to, look), 1e-6)), 0.0));
    spot *= spot; spot *= spot; spot *= spot; spot *= spot; spot *= spot;
    more += tint.rgb * (close * max(facing, 0.0));
    gleam += tint.rgb * (close * float(spot) * gloss);
}
#endif

fragment float4 space_fragment(Varying v [[stage_in]], constant Air &air [[buffer(0)]],
#ifdef SURFACES
                               constant float4 &cover [[buffer(1)]], texture2d<float> picture [[texture(0)]],
#endif
#ifdef SHADE
                               depth2d<float> depths [[texture(1)]],
#endif
#ifdef MIRRORS
                               texture2d<float> mirror [[texture(2)]],
#endif
#ifdef LIT
                               constant More &fx [[buffer(3)]],
#endif
#ifdef LAMPS
                               device const float4 *rows [[buffer(4)]], // the bones, and the grid of many lamps behind them
#endif
                               constant Light &light [[buffer(2)]]) {
    float3 sun = float3(air.sun), n = FLAT ? v.side : normalize(v.across), ray = v.at;
    // A flat side knows how far it turns to the sun, and how far its plane is from the eye.
    float toward = FLAT ? v.face.x : dot(n, sun), plane = FLAT ? v.face.y : dot(n, v.at), deep = v.at.z;
#ifdef MIRRORS
    ray = v.at - float3(fx.eye);
    // What is flat, faces up and lies there, mirrors. Waves lean its normal.
    float above = dot(v.at, fx.all[4].xyz) + fx.all[4].w;
    bool mirrors = fx.pass == 0 && fx.all[5].x > 0 && dot(n, fx.all[4].xyz) > 0.999 && abs(above) < v.at.z * -0.002;
    if (mirrors && fx.all[5].y != 0) {
        float x = dot(v.at, fx.all[6].xyz) + fx.all[6].w, z = dot(v.at, fx.all[7].xyz) + fx.all[7].w, t = fx.all[3].w;
        float2 push = sin(float2(0.43 * z - 0.19 * x + 0.5 * t, 0.37 * x + 0.23 * z - 0.4 * t)) * 1.7;
        x += push.x;
        z += push.y;
        float3 w = cos(float3(x + 0.6 * z + 1.5 * t, 1.9 * z - 1.3 * x + 2.1 * t, 3.1 * x + 1.7 * z - 2.7 * t)) * float3(0.5, 0.3, 0.2);
        n = normalize(n - fx.all[5].y * (fx.all[6].xyz * dot(w, float3(1, -1.3, 3.1)) + fx.all[7].xyz * dot(w, float3(0.6, 1.9, 1.7))));
    }
    toward = dot(n, sun);
    plane = dot(n, ray);
    if (fx.pass == 1) deep -= 2 * above * fx.all[4].z;
#endif
    const float4 own_ink = SEEN == 3 ? v.flow : v.ink;
    // At an edge the middle of the pixel can lie far beyond the corners between whose colours this is.
    half3 ink = half3(clamp(own_ink.rgb, 0.0, 1.0));
#ifdef SURFACES
    constexpr sampler again(filter::linear, mip_filter::linear, address::repeat);
    half3 on = half3(cover.a > 0 ? picture.sample(again, v.spot).rgb : cover.rgb);
    ink *= on * on;
#endif
    float there = own_ink.a * (air.mist > 0 ? clamp(1 + deep / air.mist, 0.0, 1.0) : 1.0);
#ifdef BLOOM
    // What glows needs no light.
    if (fx.pass == 2) return float4(sqrt(min(float3(ink) * v.look.w, 1.0)) * there, there);
#endif
    float near = rsqrt(dot(ray, ray));
    half facing = half(max(toward, 0.0)), open = 1;
#ifdef SHADE
    const float shade = light.dark * clamp(5 + v.at.z * light.fade, 0.0, 1.0);
    if (shade > 0 && facing > 0) {
        constexpr sampler nearer(filter::linear, address::clamp_to_edge, compare_func::less_equal);
        float3 q = light.see(v.at + n * light.step * sqrt(max(1 - toward * toward, 0.0)));
        float z = min(q.z, 1.0), lit = depths.sample_compare(nearer, q.xy, z, int2(-1, -1)) + depths.sample_compare(nearer, q.xy, z, int2(1, -1)) + depths.sample_compare(nearer, q.xy, z, int2(-1, 1)) + depths.sample_compare(nearer, q.xy, z, int2(1, 1));
        open = half(1 - shade * (1 - lit * 0.25));
    }
#endif
    // How much the surface looks halfway between the sun and the eye, to the 32nd.
    half shine = half(max((toward - plane * near) * rsqrt(max(2 - 2 * dot(sun, ray) * near, 1e-6)), 0.0));
    shine *= shine; shine *= shine; shine *= shine; shine *= shine; shine *= shine;
    float k = v.look.x + v.look.y * float(facing * open);
    shine *= half(v.look.z) * open;
#ifdef LIT
    // More light and more shine than the sun gives, what is mirrored here and how much there is of it, and how much this place mirrors.
    float3 look = ray * near, more = 0, gleam = 0;
    float4 seen = 0;
    float gloss = v.look.z * 2, share = 0, along = plane * near, flat_on = 1 - max(-along, 0.0), slant = flat_on * flat_on;
    slant *= slant * flat_on;
#endif
#ifdef SKY
    if (fx.all[0].w > 0) {
        float3 up = fx.all[0].xyz, less = fx.all[12].rgb * fx.all[12].rgb - 1;
        float rise = dot(n, up);
        more = air.sky * (mix(fx.all[3].rgb, fx.all[1].rgb, rise * 0.5 + 0.5) - 1) + less * ((1 - air.sky) * float(facing * open));
        gleam = less * float(shine);
        float y = dot(look, up) - 2 * along * rise; // how much the way it mirrors goes up
        float3 c = y > 0 ? mix(fx.all[2].rgb, fx.all[1].rgb, y * (2 - y)) : mix(fx.all[2].rgb, fx.all[3].rgb, min(y * -4, 1.0));
        seen = float4(c * c, 1);
        share = min(gloss, 1.0) * (0.04 + 0.96 * slant);
    }
#endif
#ifdef LAMPS
    // The same two loops as in space.frag.
    int next = 14;
    for (uint left = v.lamps; left != 0; left >>= 1, next += 2) if (left & 1) shine_on(fx.all[next], fx.all[next + 1], v.at, n, look, along, v.look.z, more, gleam);
    if (fx.all[2].w < 0) {
        float3 cell = floor(float3(dot(v.at, fx.all[14].xyz), dot(v.at, fx.all[15].xyz), dot(v.at, fx.all[16].xyz)) + float3(fx.all[14].w, fx.all[15].w, fx.all[16].w)), size = fx.all[17].xyz;
        int at = int((cell.z * size.y + cell.y) * size.x + cell.x), found = all(cell >= 0) && all(cell < size) ? int(rows[int(fx.all[17].w) + at / 4][at % 4]) : 0;
        for (int i = found / 64, end = i + found % 64; i < end; i++) {
            int k = int(fx.all[18].y) + int(rows[int(fx.all[18].x) + i / 4][i % 4]) * 2;
            shine_on(rows[k], rows[k + 1], v.at, n, look, along, v.look.z, more, gleam);
        }
    }
#endif
#ifdef MIRRORS
    if (mirrors) {
        constexpr sampler smooth(filter::linear, address::clamp_to_edge);
        float2 lean = n.xy - fx.all[4].xy;
        float4 behind = mirror.sample(smooth, v.position.xy * fx.all[5].zw + float2(lean.x, -lean.y) * 0.5);
        seen = float4(seen.rgb * (1 - behind.a) + behind.rgb * behind.rgb / max(behind.a, 0.004), seen.a + behind.a * (1 - seen.a));
        share = fx.all[5].x + (1 - fx.all[5].x) * slant;
    }
#endif
#ifdef LIT
    // Metal shows nothing but what it mirrors, in its own colour.
    float metal = clamp(gloss - 1, 0.0, 1.0);
    float3 own = float3(ink);
    own = own * (k + more * (1 - v.look.w)) * ((1 - share * seen.a) * (1 - metal * seen.a)) + seen.rgb * mix(float3(share), own + (1 - own) * share, metal);
    return float4(sqrt(min(own + shine + gleam, 1.0)) * there, there);
#endif
    return float4(sqrt(min(float3(ink) * k + shine, 1.0)) * there, there);
}

#ifdef BLOOM
struct Whole {
    float4 position [[position]];
    float2 spot;
};

// One face that covers the whole picture.
vertex Whole glow_vertex(uint corner [[vertex_id]]) {
    float2 spot = float2(corner & 1, corner >> 1) * 2;
    return {float4(spot.x * 2 - 1, 1 - spot.y * 2, 0, 1), spot};
}

// The same as blur.frag. `step` has the way to the next pixel, or 0 to lay it over the space, and how much.
fragment float4 glow_fragment(Whole v [[stage_in]], constant float3 &step [[buffer(0)]], texture2d<float> from [[texture(0)]]) {
    constexpr sampler smooth(filter::linear, address::clamp_to_edge);
    float3 at = from.sample(smooth, v.spot).rgb;
    if (step.x == 0 && step.y == 0) { at = min(at * step.z, 1.0); return float4(at, max3(at.r, at.g, at.b)); }
    float3 sum = at * at * 0.5;
    float all = 0.5;
    for (float k = 1.5; k < 16; k += 2) {
        float share = exp(-k * k / 40);
        float3 a = from.sample(smooth, v.spot + step.xy * k).rgb, b = from.sample(smooth, v.spot - step.xy * k).rgb;
        sum += (a * a + b * b) * share;
        all += share * 2;
    }
    return float4(sqrt(sum / all), 1);
}
#endif

#ifdef SPRAYS
struct Puff {
    float4 position [[position]];
    float2 spot;
    float low; // how high it is over the ground, 1 where it is all there
    float4 ink [[flat]];
};

static float roll(thread uint &next) {
    next = next * 747796405u + 2891336453u;
    uint x = ((next >> ((next >> 28u) + 4u)) ^ next) * 277803737u;
    return float(((x >> 22u) ^ x) >> 8u) / 16777216.0;
}

// The same as spray.vert.
vertex Puff spray_vertex(uint corner [[vertex_id]], uint index [[instance_id]], constant float4 *spray [[buffer(0)]], constant Air &air [[buffer(2)]],
                         constant Lens &lens [[buffer(3)]], constant More &more [[buffer(12)]]) {
    bool bright = spray[8].y > 0;
    Puff v = {float4(0, 0, 2, 1), float2(corner & 1, corner >> 1) * 2 - 1, 0, float4(0)};
    uint next = index * 1973u + uint(spray[8].z) * 9277u + 1u;
    float life = spray[2].w * (1 - 0.4 * roll(next)), age = spray[0].w;
    if (spray[8].x == 0) {
        float turns = age / life + roll(next), whole = floor(turns);
        next += uint(int(whole) & 65535) * 26699u;
        age = (turns - whole) * life;
    }
    if (age < 0 || age >= life || (more.pass == 2 && !bright)) return v;
    float t = age / life;
    float3 at = spray[0].xyz;
    for (int i = 3; i < 6; i++) at += spray[i].xyz * (roll(next) - 0.5);
    float z = roll(next) * 2 - 1;
    float around = roll(next) * 6.2831853;
    float far = roll(next);
    float r = sqrt(max(1 - z * z, 0.0)), slow = spray[8].w, gone = slow > 0 ? (1 - exp(-slow * age)) / slow : age;
    float3 way = spray[1].xyz;
    at += (way + float3(r * cos(around), r * sin(around), z) * (length(way) * spray[1].w * far)) * gone + spray[2].xyz * (0.5 * age * age);
    float size = spray[3].w * (1 + (spray[4].w - 1) * t) * (0.35 + 0.3 * roll(next));
    float3 seen = at, side = float3(v.spot * size, 0), up = more.all[4].xyz;
    if (more.pass == 1) {
        seen -= up * (2 * (dot(at, up) + more.all[4].w));
        side -= up * (2 * dot(side, up));
    }
    at += side;
    v.low = (dot(at, spray[9].xyz) + spray[9].w) * 1.5 / size;
    if (-seen.z <= max(size, 0.05)) return v;
    float4 ink = mix(spray[6], spray[7], t);
    ink.a *= (1 - t) * (bright ? 1 : min(t * 8, 1.0)) * (air.mist > 0 ? clamp(1 + seen.z / air.mist, 0.0, 1.0) : 1);
    ink.rgb *= ink.a;
    v.ink = float4(ink.rgb, bright ? max3(ink.r, ink.g, ink.b) : ink.a);
    float deep = max(-seen.z - lens.near, 0.0);
    if (more.pass == 1) deep = (dot(float4(more.all[8].z, more.all[9].z, more.all[10].z, more.all[11].z), float4(at, 1)) - seen.z) * 0.5;
    v.position = float4((seen.x + v.spot.x * size) * air.focus / lens.wide, (seen.y + v.spot.y * size) * air.focus, deep, -seen.z);
    return v;
}

fragment float4 spray_fragment(Puff v [[stage_in]]) {
    float there = max(1 - dot(v.spot, v.spot), 0.0);
    return v.ink * (there * there * clamp(v.low, 0.0, 1.0));
}
#endif
