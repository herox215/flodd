#version 300 es
// The same formulas as in packages/flodd/extras/look/look_draw.blood, which explains them.
precision highp float;
precision highp int;
uniform highp sampler2D u_atlas;
uniform mediump sampler2D u_picture;
in highp vec2 v_at;
in highp vec2 v_to;
flat in highp vec4 v_box;
flat in highp vec4 v_round;
flat in highp vec4 v_wide;
flat in mediump vec4 v_color;
flat in highp vec3 v_dash;
flat in highp ivec4 v_stops;
flat in highp ivec2 v_kind;
#ifdef BEHIND
uniform mediump sampler2D u_behind;
uniform highp vec4 u_spot;
flat in highp int v_mode;
#endif
out mediump vec4 o_color;

const float PI = 3.14159265;

// How much of the pixel one corner leaves, an ellipse, at `q` from its middle outwards.
float corner(vec2 q, vec2 r) {
    if (min(q.x, q.y) <= 0.0) return 1.0;
    q /= r;
    float k = length(q), slope = length(q / r);
    return slope <= 0.0 ? 1.0 : clamp(0.5 - k * (k - 1.0) / slope, 0.0, 1.0);
}

// How much of the pixel lies inside a box whose corners are ellipses of their own. Two across from each other may both cut it.
float inside(vec4 box, vec4 rx, vec4 ry) {
    vec2 a = v_at - box.xy, b = box.zw - v_at;
    if (min(min(a.x, a.y), min(b.x, b.y)) <= 0.0) return 0.0;
    return min(min(corner(vec2(rx.x, ry.x) - a, vec2(rx.x, ry.x)), corner(vec2(rx.y, ry.y) - vec2(b.x, a.y), vec2(rx.y, ry.y))),
               min(corner(vec2(rx.z, ry.z) - b, vec2(rx.z, ry.z)), corner(vec2(rx.w, ry.w) - vec2(a.x, b.y), vec2(rx.w, ry.w))));
}

float back_from(float r, float d) { return d >= r ? 0.0 : r - sqrt(max(0.0, r * r - (r - d) * (r - d))); }

vec2 bell(vec2 v) {
    vec2 a = abs(v), d = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
    d *= d;
    return sign(v) * (1.0 - 1.0 / (d * d));
}

// A soft copy of a box, sliced from above to below.
float soft(vec4 box, vec4 r, float sigma) {
    float from = max(box.y, v_at.y - 3.0 * sigma), to = min(box.w, v_at.y + 3.0 * sigma), sum = 0.0;
    if (to <= from || box.z <= box.x) return 0.0;
    float size = (to - from) / 8.0;
    for (int i = 0; i < 8; i++) {
        float at = from + (float(i) + 0.5) * size, d = (at - v_at.y) / sigma;
        vec2 ends = vec2(box.x + max(back_from(r.x, at - box.y), back_from(r.w, box.w - at)), box.z - max(back_from(r.y, at - box.y), back_from(r.z, box.w - at)));
        vec2 b = bell((v_at.x - ends) * (0.70710678 / sigma));
        sum += exp(-0.5 * d * d) * 0.5 * (b.x - b.y);
    }
    return clamp(sum * size / (sigma * 2.5066283), 0.0, 1.0);
}

float around(vec4 s, vec4 r) {
    vec2 size = v_box.zw - v_box.xy;
    vec4 m = max(vec4(0.0), r - v_wide.x * 0.5);
    float quarter = PI * 0.5, near = min(min(s.x, s.y), min(s.z, s.w));
    if (s.x < r.x && s.y < r.x && s.x + s.y < s.z + s.w) return 2.0 * (size.x + size.y - r.x - r.y - r.z - r.w) + quarter * (m.y + m.z + m.w) + atan(r.x - s.y, r.x - s.x) * m.x;
    float at = size.x - r.x - r.y;
    if (s.z < r.y && s.y < r.y && s.z + s.y < s.x + s.w) return at + atan(r.y - s.z, r.y - s.y) * m.y;
    if (s.y == near) return s.x - r.x;
    at += quarter * m.y;
    if (s.z < r.z && s.w < r.z) return at + size.y - r.y - r.z + atan(r.z - s.w, r.z - s.z) * m.z;
    if (s.z == near) return at + s.y - r.y;
    at += size.y - r.y - r.z + quarter * m.z;
    if (s.x < r.w && s.w < r.w) return at + size.x - r.z - r.w + atan(r.w - s.x, r.w - s.w) * m.w;
    if (s.w == near) return at + s.z - r.z;
    return at + size.x - r.z - r.w + quarter * m.w + s.w - r.w;
}

float dashed() {
    vec4 s = vec4(v_at - v_box.xy, v_box.zw - v_at);
    float at, period = v_dash.y;
    if (v_dash.z <= 0.0) at = around(s, v_round);
    else if (s.y < v_wide.y || s.w < v_wide.w || v_wide.x + v_wide.z == 0.0) at = s.x;
    else { at = s.y; period = v_dash.z; }
    float on = v_dash.x * period, m = at - floor(at / period) * period;
    return clamp(min(m, on - m) + 0.5, 0.0, 1.0) + clamp(m - period + 0.5, 0.0, 1.0);
}

float byte_at(int stop, int i) { return texelFetch(u_atlas, v_stops.xy + ivec2(stop * 6 + i, 0), 0).r; }
float stop_at(int stop) { return (byte_at(stop, 0) * 65280.0 + byte_at(stop, 1) * 255.0) / 65535.0; }
vec4 stop_color(int stop) { return vec4(byte_at(stop, 2), byte_at(stop, 3), byte_at(stop, 4), byte_at(stop, 5)); }

vec4 gradient(float t) {
    float before = 0.0;
    for (int i = 0; i < v_stops.z; i++) {
        float at = stop_at(i);
        if (t < at) return i == 0 ? stop_color(0) : mix(stop_color(i - 1), stop_color(i), (t - before) / (at - before));
        before = at;
    }
    return stop_color(v_stops.z - 1);
}

#ifdef BEHIND
vec4 behind() { return textureLod(u_behind, v_at * u_spot.xy + u_spot.zw, 0.0); }

float light(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
float least(vec3 c) { return min(c.r, min(c.g, c.b)); }
float range(vec3 c) { return max(c.r, max(c.g, c.b)) - least(c); }

vec3 with_light(vec3 c, float l) {
    c += l - light(c);
    float low = least(c), high = low + range(c);
    if (low < 0.0) c = l + (c - l) * l / (l - low);
    if (high > 1.0) c = l + (c - l) * (1.0 - l) / (high - l);
    return c;
}

vec3 with_range(vec3 c, float s) { return range(c) <= 0.0 ? vec3(0.0) : (c - least(c)) * s / range(c); }

float one_mixed(int how, float b, float s) {
    if (how == 3) { float t = b; b = s; s = t; }
    if (how == 1) return b * s;
    if (how == 2) return b + s - b * s;
    if (how == 4) return min(b, s);
    if (how == 5) return max(b, s);
    if (how == 6) return b <= 0.0 ? 0.0 : s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s));
    if (how == 7) return b >= 1.0 ? 1.0 : s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s);
    if (how == 3 || how == 8) return s <= 0.5 ? b * 2.0 * s : b + (2.0 * s - 1.0) * (1.0 - b);
    if (how == 9) return s <= 0.5 ? b - (1.0 - 2.0 * s) * b * (1.0 - b) : b + (2.0 * s - 1.0) * ((b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b)) - b);
    if (how == 10) return abs(b - s);
    if (how == 11) return b + s - 2.0 * b * s;
    return b + s;
}

// packages/flodd/extras/look/behind.blood has the same.
vec4 mingled(vec3 b, vec4 ink) {
    if (ink.a <= 0.0) return ink;
    vec3 s = min(ink.rgb / ink.a, 1.0), c;
    if (v_mode == 12) c = with_light(with_range(s, range(b)), light(b));
    else if (v_mode == 13) c = with_light(with_range(b, range(s)), light(b));
    else if (v_mode == 14) c = with_light(s, light(b));
    else if (v_mode == 15) c = with_light(b, light(s));
    else c = vec3(one_mixed(v_mode, b.r, s.r), one_mixed(v_mode, b.g, s.g), one_mixed(v_mode, b.b, s.b));
    return vec4(clamp(c, 0.0, 1.0) * ink.a, ink.a);
}
#endif

vec4 color() {
    if (v_kind.y == 0) return v_color;
    if (v_kind.y == 5) return textureLod(u_picture, v_to, 0.0) * v_color.a;
#ifdef BEHIND
    if (v_kind.y == 6) return behind() * v_color.a;
#endif
    float t = v_kind.y == 1 ? v_to.x : v_kind.y == 2 ? length(v_to) : v_kind.y == 4 ? abs(v_to.x) + abs(v_to.y) : fract(atan(v_to.y, v_to.x) / (2.0 * PI));
    return gradient(t) * v_color.a;
}

void main() {
    float cover = inside(v_box, v_round, v_round);
    if (v_kind.x == 2) {
        vec4 w = v_wide;
        cover -= inside(v_box + vec4(w.xy, -w.zw), v_round - w.xzzx, v_round - w.yyww);
        if (v_dash.x > 0.0) cover *= dashed();
    } else if (v_kind.x > 2) {
        bool within = v_kind.x == 4;
        float by = within ? -v_wide.w : v_wide.w;
        vec4 box = v_box + v_wide.xyxy + vec4(-by, -by, by, by), r = mix(vec4(0.0), max(vec4(0.0), v_round + by), greaterThan(v_round, vec4(0.0)));
        float open = within ? cover : 1.0 - inside(v_box + vec4(1.0, 1.0, -1.0, -1.0), v_round - 1.0, v_round - 1.0);
        float dark = open <= 0.0 ? 0.0 : v_wide.z > 0.0 ? soft(box, r, v_wide.z) : inside(box, r, r);
        cover = open * (within ? 1.0 - dark : dark);
    }
    o_color = color() * max(0.0, cover);
#ifdef BEHIND
    if (v_mode > 0) o_color = mingled(behind().rgb, o_color);
#endif
}
