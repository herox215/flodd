// What space.vert and swarm.vert have in common, which the host puts before them, after a few constants: with CAST they draw only how far solids are, for the picture of the light, see
// space_shade.blood, or for the eye, with HELD bones move the corner, see figure.blood, and SEEN is `Mesh.seen`, see space_mesh.blood. ACROSS says how normals change, and INKED how colours do.
layout(location = 0) in vec3 a_at;
layout(location = 1) in vec3 a_across;
layout(location = 2) in vec4 a_dye;
#ifdef SURFACES
layout(location = 12) in vec2 a_spot;
out highp vec2 v_spot;
#endif
#ifdef SHADE
uniform mat4x3 u_to; // from the eye to the picture of the light
uniform highp vec4 u_shade;
#endif
#ifdef LIT
uniform highp vec4 u_more[30]; // see packages/flodd/extras/space/space_effects.blood
uniform highp int u_pass; // 0 for the space, 1 for what its mirror shows, 2 for what glows
#endif
#ifdef LAMPS
uniform highp float u_edge; // no edge of the faces is longer
flat out highp uint v_lamps; // a bit for each of a few lamps that can reach this face
#endif
#ifdef MIRRORS
uniform highp vec3 u_eye; // 0 but for the mirror, where it is behind it
#endif
uniform vec3 u_lens; // how much wide and high count, and the nearest distance
uniform vec3 u_sun;
out highp vec3 v_at;
ACROSS out highp vec3 v_across;
INKED out highp vec4 v_ink;
flat out highp vec4 v_look; // the light in the shade, what the sun adds, how strong its highlight is, and `glow`
flat out highp vec2 v_face; // of a flat side: how far it turns to the sun, and how far its plane is from the eye
uniform vec2 u_air;

// The bytes of a colour. OpenGL ES 3.0 has no function for that.
vec4 bytes(uint v) { return vec4(uvec4(v, v >> 8, v >> 16, v >> 24) & 255u) / 255.0; }

// The directions of something that is turned by so many degrees about x, then about y, then about z.
mat3 turned(vec3 angles) {
    vec3 s = sin(radians(angles)), c = cos(radians(angles));
    return mat3(c.y * c.z, c.y * s.z, -s.y,
        s.x * s.y * c.z - c.x * s.z, s.x * s.y * s.z + c.x * c.z, s.x * c.y,
        c.x * s.y * c.z + s.x * s.z, c.x * s.y * s.z - s.x * c.z, c.x * c.y);
}

// Draws the corner `at` of a solid that lies in `turn` around `mid` before the eye. The same as `Pose3.facing` in space_mesh.blood.
void put(vec3 at, vec3 across, mat3 turn, vec3 mid, vec4 ink, vec2 look) {
    float far = 1.0;
    bool sunny = false; // the light looks, not the eye
#ifdef SHADE
    sunny = CAST && u_shade.x >= 0.0;
#endif
    if (SEEN == 1 || SEEN == 2) {
        // The light sees the far half of a ball, or its few faces would lie before those that the eye sees and darken them.
        vec3 to = sunny ? SEEN == 1 ? u_sun : -u_sun : -mid;
#ifdef MIRRORS
        if (!sunny) to += u_eye;
#endif
        vec3 side = vec3(dot(to, cross(turn[1], turn[2])), dot(to, cross(turn[2], turn[0])), dot(to, cross(turn[0], turn[1])));
        if (SEEN == 1) {
            // The corner between the three sides that one sees. A mirror would turn the faces inside out, so x and y change places as well.
            vec3 way = vec3(side.x < 0.0 ? -1.0 : 1.0, side.y < 0.0 ? -1.0 : 1.0, side.z < 0.0 ? -1.0 : 1.0);
            if (way.x * way.y * way.z < 0.0) { at = at.yxz; across = across.yxz; }
            at *= way;
            across *= way;
        } else {
            // The part of the ball that one sees, as three directions within it.
            float size = max(length(side), 1e-20), cosine = sunny ? 0.0 : min(0.5 * abs(dot(turn[0], cross(turn[1], turn[2]))) / size, 1.0), sine = sqrt(1.0 - cosine * cosine);
            vec3 e = side / size;
            float s = e.z < 0.0 ? -1.0 : 1.0, a = -1.0 / (s + e.z), b = e.x * e.y * a, up = sqrt(max(1.0 - dot(across.xy, across.xy) * sine * sine, 0.0));
            vec3 u = vec3(1.0 + s * e.x * e.x * a, s * b, -s * e.x) * sine, v = vec3(b, s + e.y * e.y * a, -e.y) * sine;
            far = across.z;
            at = 0.5 * (u * at.x + v * at.y + e * up);
            across = u * across.x + v * across.y + e * up;
        }
    }
    v_at = turn * at + mid;
    // A normal of something stretched leans the other way.
    if (SEEN != 1) across /= vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]));
    v_across = normalize(turn * across) * far;
    // What this corner glows and gleams on its own, see `Corner` in space_mesh.blood.
    uint own = 255u - uint(a_dye.a * 255.0 + 0.5);
    look = max(look, vec2(own & 15u, own >> 4) / 15.0);
    // Linear light is about the square of a colour.
    v_ink = vec4(ink.rgb * a_dye.rgb, ink.a);
    v_ink.rgb *= v_ink.rgb;
    v_look = vec4(mix(u_air.x, 1.0, look.y), (1.0 - u_air.x) * (1.0 - look.y), look.x * 0.5, look.y);
    v_face = vec2(dot(v_across, u_sun), dot(v_across, v_at));
#ifdef LAMPS
    v_lamps = 0u;
    if (!CAST && u_pass != 2 && u_more[2].w > 0.0) {
        float edge = u_edge * sqrt(max(dot(turn[0], turn[0]), max(dot(turn[1], turn[1]), dot(turn[2], turn[2]))));
        for (int i = 0; i < int(u_more[2].w); i++) {
            vec4 lamp = u_more[14 + i * 2];
            vec3 to = lamp.xyz - v_at;
            float reach = lamp.w + edge;
            // What is behind a flat side gives it no light.
            if (dot(to, to) < reach * reach && (SEEN != 1 && SEEN != 4 || dot(to, v_across) > 0.0)) v_lamps |= 1u << i;
        }
    }
#endif
#ifdef SURFACES
    v_spot = a_spot;
#endif
    // The first row of the picture is its upper edge.
    gl_Position = vec4(v_at.x * u_lens.x, -v_at.y * u_lens.y, -v_at.z - 2.0 * u_lens.z, -v_at.z);
#ifdef MIRRORS
    if (u_pass == 1) gl_Position = mat4(u_more[8], u_more[9], u_more[10], u_more[11]) * vec4(v_at, 1.0);
#endif
#ifdef SHADE
    if (sunny) { vec3 q = u_to * vec4(v_at, 1.0); gl_Position = vec4(q.xy * 2.0 - 1.0, max(q.z + u_shade.w, 0.0) * 2.0 - 1.0, 1.0); }
#endif
}
