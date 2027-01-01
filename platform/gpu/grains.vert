// One grain: a point while it is only a few pixels wide, and a corner of a ball otherwise. grains.glsl and the rules of the app come before this.
# if defined POINTS
layout(location = 0) in uvec2 a_place;
layout(location = 1) in uvec2 a_way;
uniform mat4x3 u_frame; // to the eye
uniform vec3 u_lens; // as in solid.vert
uniform vec2 u_air; // the light in the shade, and the mist
uniform vec4 u_more[30]; // see packages/flodd/extras/space/space_effects.blood
uniform vec4 u_dot; // half the height of the picture, 1 when only what glows is drawn, and for how many grains each one stands
uniform int u_pass;
flat out vec4 v_ink;
flat out float v_edge;

void main() {
    vec3 at = place_of(a_place) + way_of(a_way) * u_grid.w, seen = u_frame * vec4(at, 1.0);
    float glow = 0.0, r = size_of(a_place) * length(u_frame[0]), wide = 2.0 * r * u_dot.x * abs(u_lens.y) / max(-seen.z, 0.001);
    bool glows = u_dot.y > 0.0;
    vec3 c = ink(at, heat_of(a_way), glow), light = vec3(u_air.x + (1.0 - u_air.x) * 0.3);
    c *= c; // linear light
#ifdef LAMPS
    for (int i = 0; i < int(u_more[2].w); i++) {
        // As much as the eye sees of a small ball that is lit from there.
        vec4 lamp = u_more[14 + i * 2];
        vec3 to = lamp.xyz - seen;
        float near = dot(to, to), close = max(1.0 - near / (lamp.w * lamp.w), 0.0);
        light += u_more[15 + i * 2].rgb * (close * close * (0.35 - 0.3 * dot(to, seen) * inversesqrt(max(near * dot(seen, seen), 1.0e-9))));
    }
#endif
    c = glows ? c * glow : c * mix(light, vec3(1.0), glow);
    // A point is at least a pixel wide, so a smaller grain is fainter: by less than its size says, because half of the light is more than half as bright to the eye.
    // The edge of a larger one is soft.
    bool small = wide < 1.4;
    float dots = small ? max(wide, 1.0) : wide + 1.0;
    float there = (small ? glows ? min(wide * wide * 0.785 * u_dot.z, 1.0) : pow(min(wide * wide * 0.785, 1.0), 0.7) : 1.0) * (u_air.y > 0.0 ? clamp(1.0 + seen.z / u_air.y, 0.0, 1.0) : 1.0);
    v_ink = vec4(sqrt(min(c, 1.0)), 1.0) * there;
    v_edge = small ? 0.0 : dots;
    gl_PointSize = dots;
    // The first row of the picture is its upper edge.
    gl_Position = vec4(seen.x * u_lens.x, -seen.y * u_lens.y, -seen.z - 2.0 * u_lens.z, -seen.z);
#ifdef MIRRORS
    if (u_pass == 1) gl_Position = mat4(u_more[8], u_more[9], u_more[10], u_more[11]) * vec4(seen, 1.0);
#endif
}
# else
layout(location = 3) in uvec2 a_place;
layout(location = 4) in uvec2 a_way;
uniform mat4x3 u_frame;

void main() {
    vec3 at = place_of(a_place) + way_of(a_way) * u_grid.w;
    float glow = 0.0, wide = 2.0 * size_of(a_place);
    vec3 c = ink(at, heat_of(a_way), glow);
    put(a_at, a_across, mat3(u_frame) * mat3(wide), u_frame * vec4(at, 1.0), vec4(c, 1.0), vec2(0.47, glow));
}
# endif
