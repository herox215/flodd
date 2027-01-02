#version 300 es
precision highp float;
precision highp int;
uniform mediump sampler2D u_atlas;
uniform mediump sampler2D u_picture;
in highp vec2 v_at;
flat in highp vec4 v_box;
flat in mediump vec4 v_fill;
flat in mediump vec4 v_edge;
flat in highp vec3 v_shape;
in highp vec2 v_fade;
out mediump vec4 o_color;

// How much of the pixel lies inside a rounded box; the same formula as in raster.blood.
float inside(vec4 box, float r) {
    vec2 d = max(vec2(0.0), max(box.xy + r - v_at, v_at - box.zw + r));
    return d.x == 0.0 || d.y == 0.0 ? 1.0 : clamp(r + 0.5 - length(d), 0.0, 1.0);
}

vec4 premultiplied(vec4 color, float cover) {
    float a = color.a * cover;
    return vec4(color.rgb * a, a);
}

// The picture is centred on its box; kind 2 covers it and kind 3 is stretched to it.
vec4 picture() {
    vec2 size = vec2(textureSize(u_picture, 0));
    vec2 k = (v_box.zw - v_box.xy) / size;
    if (v_shape.z == 2.0) k = vec2(max(k.x, k.y));
    return textureLod(u_picture, (v_at - (v_box.xy + v_box.zw) * 0.5) / (k * size) + 0.5, 0.0);
}

// Whether an ordered dither lights this pixel; the same formula as in grain.blood.
bool lit() {
    int cell = int(v_shape.y);
    ivec2 at = ivec2(v_at - v_box.xy) / cell;
    int rows = (int(v_box.w - v_box.y) + cell - 1) / cell;
    int d = at.x ^ at.y, y = at.y;
    int rank = (d & 1) << 3 | (y & 1) << 2 | (d & 2) | (y & 2) >> 1;
    int level = v_shape.z == 5.0 ? 6 * (2 * y + 1) / rows + 4 : 12 * (2 * y + 1) / rows - 10;
    return rank < level;
}

void main() {
#ifdef SPRITES
    if (v_shape.z == 10.0) {
        vec2 at = clamp(v_at, v_box.xy, v_box.zw);
        if (v_shape.y >= 256.0) at = floor(at) + 0.5;
        vec4 color = textureLod(u_picture, at / vec2(textureSize(u_picture, 0)), 0.0) * vec4(v_fill.rgb * v_fill.a, v_fill.a);
        // What glows hides less of what is behind it.
        o_color = vec4(color.rgb, color.a * (1.0 - mod(v_shape.y, 256.0) / 255.0));
        return;
    }
#endif
    if (v_shape.z > 7.0) {
        // Mixed with their opacity, as in fade.blood, so a clear end has no colour of its own.
        float t = v_shape.z == 8.0 ? v_fade.x : length(v_fade);
        o_color = mix(premultiplied(v_fill, 1.0), premultiplied(v_edge, 1.0), clamp(t, 0.0, 1.0)) * texelFetch(u_atlas, ivec2(v_at), 0).r;
        return;
    }
    if (v_shape.z == 6.0) {
        // v_at is the edge between the second and the third of the four bytes. Half a byte more keeps
        // rounding from choosing the wrong side.
        ivec2 at = ivec2(v_at + vec2(0.5, 0.0)) - ivec2(2, 0);
        vec4 color;
        for (int i = 0; i < 4; i++) color[i] = texelFetch(u_atlas, at + ivec2(i, 0), 0).r;
        o_color = color * v_fill.a;
        return;
    }
    if (v_shape.z == 7.0) {
        // A turned part of the page with soft edges; the same formula as in leaf.blood.
        vec2 size = vec2(textureSize(u_picture, 0));
        highp vec2 at = v_at / max(v_fade.x, 1e-6);
        vec2 near = clamp(size * 0.5 - abs(at) + 0.5, 0.0, 1.0);
        o_color = textureLod(u_picture, at / size + 0.5, 0.0) * (v_fill.a * near.x * near.y);
        return;
    }
    if (v_shape.z >= 4.0) {
        o_color = lit() ? premultiplied(v_fill, inside(v_box, v_shape.x)) : vec4(0.0);
        return;
    }
    if (v_shape.z == 1.0) {
        o_color = premultiplied(v_fill, texelFetch(u_atlas, ivec2(v_at), 0).r);
        return;
    }
    if (v_shape.z > 1.0) {
        o_color = picture() * (v_fill.a * inside(v_box, v_shape.x));
        return;
    }
    float r = v_shape.x, border = v_shape.y;
    float outer = inside(v_box, r);
    o_color = premultiplied(v_fill, outer);
    if (border > 0.0) {
        vec4 hole = v_box + vec4(border, border, -border, -border);
        bool open = all(greaterThan(v_at, hole.xy)) && all(lessThan(v_at, hole.zw));
        vec4 ring = premultiplied(v_edge, outer - (open ? inside(hole, max(0.0, r - border)) : 0.0));
        o_color = ring + o_color * (1.0 - ring.a);
    }
}
