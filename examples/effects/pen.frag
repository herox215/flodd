#version 460 core
#include <flutter/runtime_effect.glsl>

// What stands in a space, drawn with a pen: a line around each thing, and strokes that are wider where less light falls.
uniform vec2 uSize;
uniform sampler2D uScene;
out vec4 fragColor;

const vec3 PAPER = vec3(0.957, 0.937, 0.890);
const vec3 INK = vec3(0.098, 0.090, 0.145);

// How much the scene changes across a place.
float change(vec2 p, vec2 by) {
  vec4 d = abs(texture(uScene, (p + by) / uSize) - texture(uScene, (p - by) / uSize));
  return max(max(d.r, d.g), max(d.b, d.a));
}

void main() {
  vec2 p = FlutterFragCoord().xy;
  vec4 one = texture(uScene, p / uSize);
  float line = smoothstep(0.10, 0.20, max(change(p, vec2(0.8, 0.0)), change(p, vec2(0.0, 0.8))));
  float light = dot(one.rgb, vec3(0.3, 0.6, 0.1));
  float row = abs(fract((p.x + p.y) / 7.0) * 2.0 - 1.0);
  float stroke = one.a * smoothstep(-0.15, 0.15, 0.95 - 1.25 * light - row);
  fragColor = vec4(mix(PAPER, INK, max(line, stroke)), 1.0);
}
