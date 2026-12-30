#version 460 core
#include <flutter/runtime_effect.glsl>

// A photo that stands in water: below the shore it is upside down, and waves move it.
uniform vec2 uSize;
uniform float uTime;
uniform float uShape; // the width of the photo by its height
uniform sampler2D uPhoto;
out vec4 fragColor;

const float SHORE = 0.62;

// The photo covers the part above the shore, whatever shape that has.
vec4 photo(vec2 p) {
  float own = uSize.x / (uSize.y * SHORE);
  vec2 part = own > uShape ? vec2(1.0, uShape / own) : vec2(own / uShape, 1.0);
  return texture(uPhoto, (p - 0.5) * part + 0.5);
}

void main() {
  vec2 p = FlutterFragCoord().xy / uSize;
  if (p.y < SHORE) {
    fragColor = photo(vec2(p.x, p.y / SHORE));
    return;
  }
  // Near waves are larger than those at the shore.
  float deep = (p.y - SHORE) / (1.0 - SHORE);
  float wave = sin(30.0 / (deep + 0.25) + uTime * 2.4) * 0.5 + sin(p.x * 9.0 + 57.0 / (deep + 0.4) - uTime * 1.7) * 0.5;
  vec2 at = vec2(p.x + wave * 0.012 * (0.3 + deep), 1.0 - deep * (1.0 - SHORE) / SHORE + wave * 0.02 * deep);
  vec3 seen = photo(at).rgb;
  fragColor = vec4(mix(seen, vec3(0.05, 0.16, 0.24), 0.25 + 0.4 * deep) + max(wave, 0.0) * 0.05, 1.0);
}
