#version 460 core
#include <flutter/runtime_effect.glsl>

// Soft bands of light that flow over a dark ground. A touch of noise keeps the bands from showing steps.
precision highp float;

uniform vec2 uSize;
uniform float uTime;
uniform float uWarmth; // 0 is cold and 1 is warm
uniform vec2 uTouch;   // a finger, as parts of the size

out vec4 fragColor;

// A hash without a sine, which looks the same on each graphics chip.
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float band(vec2 p, float height, float speed) {
  float wave = 0.0;
  float size = 0.16;
  for (int i = 0; i < 4; i++) {
    wave += size * sin(p.x * (1.6 + float(i) * 1.7) + uTime * speed * (1.0 + float(i) * 0.35) + float(i) * 2.1);
    size *= 0.55;
  }
  return 0.018 / (abs(p.y - height - wave) + 0.02);
}

void main() {
  vec2 p = FlutterFragCoord().xy / uSize;
  float wide = uSize.x / uSize.y;
  vec2 q = vec2(p.x * wide, p.y);

  vec3 cold = mix(vec3(0.05, 0.30, 0.75), vec3(0.10, 0.75, 0.70), p.x);
  vec3 warm = mix(vec3(0.85, 0.20, 0.35), vec3(0.95, 0.60, 0.20), p.x);
  vec3 ink = mix(cold, warm, uWarmth);

  vec3 light = ink * band(q, 0.38, 0.55) + ink.zxy * 0.7 * band(q + 3.0, 3.52, -0.4) + ink.yzx * 0.5 * band(q * 0.8 + 7.0, 7.15, 0.3);
  float near = length(q - uTouch * vec2(wide, 1.0));
  light += ink * 0.12 / (near + 0.25);

  vec3 color = vec3(0.015, 0.02, 0.05) + light;
  color = 1.0 - exp(-color * 1.4);
  color += (hash(FlutterFragCoord().xy) - 0.5) / 255.0;
  fragColor = vec4(color, 1.0);
}
