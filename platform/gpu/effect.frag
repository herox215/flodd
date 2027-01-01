// What stands around an effect of an app, see packages/flodd/extras/effect/effect_code.blood. The host writes the version and INPUTS before it, and after it the
// text from the core, which begins with EFFECT.
precision highp float;
uniform vec4 u_in[INPUTS];
uniform vec4 u_size; // that of a pixel, then that of the box, both in logical pixels
out vec4 o_color;
#define EFFECT vec4 effect(vec2 at, vec2 size)
EFFECT;
void main() {
  o_color = effect(gl_FragCoord.xy * u_size.xy, u_size.zw);
}
