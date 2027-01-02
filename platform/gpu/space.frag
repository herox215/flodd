#version 300 es
// The light on a solid. LIT is there for an app with any of the effects. The host puts the constants of solid.vert before it. The same formula as in packages/flodd/extras/space/space_paint.blood. For the picture of the light, CAST is true and only depth counts.
precision highp float;
in highp vec3 v_at;
ACROSS in highp vec3 v_across;
INKED in highp vec4 v_ink;
flat in highp vec4 v_look;
flat in highp vec2 v_face;
uniform vec3 u_sun;
uniform vec2 u_air;
uniform vec4 u_page[3]; // the page behind it when it goes right into the window: its colour above and below, and how far the first row is between them and each after it; or 0
#ifdef SURFACES
in highp vec2 v_spot;
uniform vec4 u_cover; // the colour without its picture, and 1 if that is here
uniform sampler2D u_picture;
#endif
#ifdef SHADE
uniform mat4x3 u_to; // from the eye to the picture of the light
uniform highp vec4 u_shade; // how dark, how far off the surface to look, how soon they fade, and how much nearer all is
uniform highp sampler2DShadow u_depths;
#endif
#ifdef LIT
uniform highp vec4 u_more[30]; // the numbers of the effects, see packages/flodd/extras/space/space_effects.blood
uniform highp int u_pass; // 0 for the space, 1 for what its mirror shows, 2 for what glows
uniform highp vec3 u_eye; // 0 but for the mirror, where it is behind it
#endif
#ifdef MIRRORS
uniform sampler2D u_mirror;
#endif
#ifdef LAMPS
uniform highp sampler2D u_bones;
flat in highp uint v_lamps;
vec4 row_of(int at) { return texelFetch(u_bones, ivec2(at % 192, at / 192), 0); }
// Adds what a lamp gives to the light and the shine of a place that looks to `n`. The eye looks there along `look`, and `along` is how much of that is along `n`.
void shine_on(vec4 lamp, vec4 tint, vec3 n, vec3 look, float along, inout mediump vec3 more, inout mediump vec3 gleam) {
    vec3 to = lamp.xyz - v_at;
    float far = dot(to, to), close = 1.0 - far * tint.w;
    if (close <= 0.0) return;
    to *= inversesqrt(far);
    float facing = dot(n, to);
    mediump float spot = max((facing - along) * inversesqrt(max(2.0 - 2.0 * dot(to, look), 1e-6)), 0.0);
    spot *= spot; spot *= spot; spot *= spot; spot *= spot; spot *= spot;
    mediump vec3 light = tint.rgb * (close * close);
    more += light * max(facing, 0.0);
    gleam += light * (spot * v_look.z);
}
#endif
out vec4 o_color;

void main() {
#ifdef SHADE
    if (CAST) return;
#endif
    // A flat side knows how far it turns to the sun, and how far its plane is from the eye.
    float toward = v_face.x, plane = v_face.y;
    vec3 n = v_across, ray = v_at;
    if (SEEN != 1 && SEEN != 4) { n = normalize(n); toward = dot(n, u_sun); plane = dot(n, v_at); }
    float deep = v_at.z;
#ifdef MIRRORS
    ray = v_at - u_eye;
    // What is flat, faces up and lies there, mirrors. Waves lean its normal.
    float above = dot(v_at, u_more[4].xyz) + u_more[4].w;
    bool mirrors = u_pass == 0 && u_more[5].x > 0.0 && dot(n, u_more[4].xyz) > 0.999 && abs(above) < v_at.z * -0.002;
    if (mirrors && u_more[5].y != 0.0) {
        float x = dot(v_at, u_more[6].xyz) + u_more[6].w, z = dot(v_at, u_more[7].xyz) + u_more[7].w, t = u_more[3].w;
        // Slow swells push the waves about, so that no grid shows.
        vec2 push = sin(vec2(0.43 * z - 0.19 * x + 0.5 * t, 0.37 * x + 0.23 * z - 0.4 * t)) * 1.7;
        x += push.x;
        z += push.y;
        vec3 w = cos(vec3(x + 0.6 * z + 1.5 * t, 1.9 * z - 1.3 * x + 2.1 * t, 3.1 * x + 1.7 * z - 2.7 * t)) * vec3(0.5, 0.3, 0.2);
        n = normalize(n - u_more[5].y * (u_more[6].xyz * dot(w, vec3(1.0, -1.3, 3.1)) + u_more[7].xyz * dot(w, vec3(0.6, 1.9, 1.7))));
    }
    toward = dot(n, u_sun);
    plane = dot(n, ray);
    if (u_pass == 1) deep -= 2.0 * above * u_more[4].z;
#endif
    // At an edge the middle of the pixel can lie far beyond the corners between whose colours this is.
    mediump vec3 ink = clamp(v_ink.rgb, 0.0, 1.0);
#ifdef SURFACES
    mediump vec3 cover = u_cover.a > 0.0 ? texture(u_picture, v_spot).rgb : u_cover.rgb;
    ink *= cover * cover;
#endif
    mediump float there = v_ink.a * (u_air.y > 0.0 ? clamp(1.0 + deep / u_air.y, 0.0, 1.0) : 1.0);
#ifdef BLOOM
    // What glows needs no light.
    if (u_pass == 2) { o_color = vec4(sqrt(min(ink * v_look.w, 1.0)) * there, there); return; }
#endif
    float near = inversesqrt(dot(ray, ray));
    mediump float facing = max(toward, 0.0), open = 1.0;
#ifdef SHADE
    mediump float shade = u_shade.x * clamp(5.0 + v_at.z * u_shade.z, 0.0, 1.0);
    if (shade > 0.0 && facing > 0.0) {
        vec3 q = u_to * vec4(v_at + n * u_shade.y * sqrt(max(1.0 - toward * toward, 0.0)), 1.0);
        float lit = textureOffset(u_depths, q, ivec2(-1, -1)) + textureOffset(u_depths, q, ivec2(1, -1)) + textureOffset(u_depths, q, ivec2(-1, 1)) + textureOffset(u_depths, q, ivec2(1, 1));
        open = 1.0 - shade * (1.0 - lit * 0.25);
    }
#endif
    // How much the surface looks halfway between the sun and the eye, to the 32nd.
    mediump float shine = max((toward - plane * near) * inversesqrt(max(2.0 - 2.0 * dot(u_sun, ray) * near, 1e-6)), 0.0);
    shine *= shine; shine *= shine; shine *= shine; shine *= shine; shine *= shine;
    mediump float k = v_look.x + v_look.y * facing * open;
    shine *= v_look.z * open;
    mediump vec4 under = PAGED ? mix(u_page[0], u_page[1], clamp(u_page[2].x + gl_FragCoord.y * u_page[2].y, 0.0, 1.0)) * (1.0 - there) : vec4(0.0);
    o_color = vec4(sqrt(min(ink * k + shine, 1.0)) * there, there) + under;
#ifdef LIT
    // More light and more shine than the sun gives, what is mirrored here and how much there is of it, and how much this place mirrors.
    // Half the precision is enough for all of this, and half the work for many chips.
    vec3 look = ray * near;
    float along = plane * near;
    mediump vec3 more = vec3(0.0), gleam = vec3(0.0);
    mediump vec4 seen = vec4(0.0);
    mediump float gloss = v_look.z * 2.0, share = 0.0, flat_on = 1.0 - max(-along, 0.0), slant = flat_on * flat_on;
    slant *= slant * flat_on;
#endif
#ifdef SKY
    if (u_more[0].w > 0.0) {
        mediump vec3 up = u_more[0].xyz, sun = u_more[12].rgb, above = u_more[1].rgb, around = u_more[2].rgb, below = u_more[3].rgb, less = sun * sun - 1.0;
        mediump float sky = u_air.x, rise = dot(n, up);
        more = sky * (mix(below, above, rise * 0.5 + 0.5) - 1.0) + less * ((1.0 - sky) * facing * open);
        gleam = less * shine;
        mediump float y = dot(look, up) - 2.0 * along * rise; // how much the way it mirrors goes up
        mediump vec3 c = y > 0.0 ? mix(around, above, y * (2.0 - y)) : mix(around, below, min(y * -4.0, 1.0));
        seen = vec4(c * c, 1.0);
        share = min(gloss, 1.0) * (0.04 + 0.96 * slant);
    }
#endif
#ifdef LAMPS
    // A few lamps are asked in a loop of their own, for with the reads of the other one in it each pixel takes longer.
    int next = 14;
    for (uint left = v_lamps; left != 0u; left >>= 1, next += 2) if ((left & 1u) != 0u) shine_on(u_more[next], u_more[next + 1], n, look, along, more, gleam);
    // Many lie in a grid behind the bones, and only those of the cell around this place are asked. See packages/flodd/extras/space/space_effects.blood.
    if (u_more[2].w < 0.0) {
        vec3 cell = floor(vec3(dot(v_at, u_more[14].xyz), dot(v_at, u_more[15].xyz), dot(v_at, u_more[16].xyz)) + vec3(u_more[14].w, u_more[15].w, u_more[16].w)), size = u_more[17].xyz;
        int at = int((cell.z * size.y + cell.y) * size.x + cell.x), found = all(greaterThanEqual(cell, vec3(0.0))) && all(lessThan(cell, size)) ? int(row_of(int(u_more[17].w) + at / 4)[at % 4]) : 0;
        for (int i = found / 64, end = i + found % 64; i < end; i++) {
            int k = int(u_more[18].y) + int(row_of(int(u_more[18].x) + i / 4)[i % 4]) * 2;
            shine_on(row_of(k), row_of(k + 1), n, look, along, more, gleam);
        }
    }
#endif
#ifdef MIRRORS
    if (mirrors) {
        vec2 lean = n.xy - u_more[4].xy;
        mediump vec4 behind = texture(u_mirror, gl_FragCoord.xy * u_more[5].zw + vec2(lean.x, -lean.y) * 0.5);
        seen = vec4(seen.rgb * (1.0 - behind.a) + behind.rgb * behind.rgb / max(behind.a, 0.004), seen.a + behind.a * (1.0 - seen.a));
        share = u_more[5].x + (1.0 - u_more[5].x) * slant;
    }
#endif
#ifdef LIT
    // Metal shows nothing but what it mirrors, in its own colour.
    mediump float metal = clamp(gloss - 1.0, 0.0, 1.0);
    mediump vec3 c = ink * (k + more * (1.0 - v_look.w)) * ((1.0 - share * seen.a) * (1.0 - metal * seen.a)) + seen.rgb * mix(vec3(share), ink + (1.0 - ink) * share, metal);
    o_color = vec4(sqrt(min(c + shine + gleam, 1.0)) * there, there) + under;
#endif
}
