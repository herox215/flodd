#version 300 es
// One of the small soft things of a spray, as a square that looks at the eye. The same as Effects.drop in packages/flodd/extras/space/space_spray.blood.
uniform highp vec4 u_spray[10];
uniform highp vec4 u_more[30]; // see packages/flodd/extras/space/space_effects.blood
uniform highp vec3 u_lens; // as in solid.vert
uniform highp float u_mist;
uniform highp int u_pass;
out highp vec2 v_spot;
flat out highp vec4 v_ink;
out highp float v_low; // how high it is over the ground, 1 where it is all there
uint next;

float roll() {
    next = next * 747796405u + 2891336453u;
    uint x = ((next >> ((next >> 28u) + 4u)) ^ next) * 277803737u;
    return float(((x >> 22u) ^ x) >> 8u) / 16777216.0;
}

void main() {
    bool bright = u_spray[8].y > 0.0;
    v_spot = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_ink = vec4(0.0);
    v_low = 0.0;
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // out of sight
    next = uint(gl_InstanceID) * 1973u + uint(u_spray[8].z) * 9277u + 1u;
    float life = u_spray[2].w * (1.0 - 0.4 * roll()), age = u_spray[0].w;
    if (u_spray[8].x == 0.0) {
        float turns = age / life + roll(), whole = floor(turns);
        next += uint(int(whole) & 65535) * 26699u;
        age = (turns - whole) * life;
    }
    if (age < 0.0 || age >= life || u_pass == 2 && !bright) return;
    float t = age / life;
    vec3 at = u_spray[0].xyz;
    for (int i = 3; i < 6; i++) at += u_spray[i].xyz * (roll() - 0.5);
    float z = roll() * 2.0 - 1.0;
    float around = roll() * 6.2831853;
    float far = roll();
    float r = sqrt(max(1.0 - z * z, 0.0)), slow = u_spray[8].w, gone = slow > 0.0 ? (1.0 - exp(-slow * age)) / slow : age;
    vec3 way = u_spray[1].xyz;
    at += (way + vec3(r * cos(around), r * sin(around), z) * (length(way) * u_spray[1].w * far)) * gone + u_spray[2].xyz * (0.5 * age * age);
    float size = u_spray[3].w * (1.0 + (u_spray[4].w - 1.0) * t) * (0.35 + 0.3 * roll());
    vec3 seen = at, side = vec3(v_spot * size, 0.0), up = u_more[4].xyz;
    if (u_pass == 1) {
        seen -= up * (2.0 * (dot(at, up) + u_more[4].w));
        side -= up * (2.0 * dot(side, up));
    }
    at += side;
    v_low = (dot(at, u_spray[9].xyz) + u_spray[9].w) * 1.5 / size;
    if (-seen.z <= max(size, 0.05)) return;
    vec4 ink = mix(u_spray[6], u_spray[7], t);
    ink.a *= (1.0 - t) * (bright ? 1.0 : min(t * 8.0, 1.0)) * (u_mist > 0.0 ? clamp(1.0 + seen.z / u_mist, 0.0, 1.0) : 1.0);
    ink.rgb *= ink.a;
    v_ink = vec4(ink.rgb, bright ? max(ink.r, max(ink.g, ink.b)) : ink.a);
    // Each corner has a depth of its own in a mirror, whose plane is where depth begins. Elsewhere it can be nearer than all solids.
    float deep = max(-seen.z - 2.0 * u_lens.z, seen.z);
    if (u_pass == 1) deep = dot(vec4(u_more[8].z, u_more[9].z, u_more[10].z, u_more[11].z), vec4(at, 1.0));
    gl_Position = vec4((seen.x + v_spot.x * size) * u_lens.x, -(seen.y + v_spot.y * size) * u_lens.y, deep, -seen.z);
}
