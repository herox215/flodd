// The blood that runs down the page of `flodd dev` while no version of the app is there yet: it drips from the upper edge into a pool
// that rises, and runs off as soon as the app shows. Only this page has it, no build. Everything follows from the time alone, so the
// page draws nothing while nothing loads.
const LEAVES = 500 // ms in which it falls off the page
const BLOOD = `
precision highp float;
uniform vec2 size;    // of the page, in CSS pixels
uniform float scale;  // pixels of the canvas for each of them
uniform float time;   // seconds in which it has run
uniform float gone;   // 0 while the app loads, and then up to 1 while the blood falls off the page

const float LANE = 54.0;    // each drip has a lane of its own
const float FALLS = 0.68;   // the part of its round at which a drop leaves it
const float PULL = 1500.0;

float dice(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
float dice(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x), mix(dice(i + vec2(0, 1)), dice(i + 1.0), f.x), f.y);
}
// The smaller distance, but shapes that come near flow into each other.
float melt(float a, float b, float reach) {
  float near = max(reach - abs(a - b), 0.0) / reach;
  return min(a, b) - near * near * reach * 0.25;
}

// How far the still pool lies below the upper edge. It never says that the work is done.
float pool() { return size.y * (1.0 - 0.55 * (1.0 - exp(-max(time - 1.2, 0.0) / 16.0))) + 14.0 * exp(-max(time - 1.2, 0.0)); }

// The middle of a lane's drip, how thick it is, where it ends, and since when a drop falls from there, in seconds.
vec4 drip(float lane) {
  float thick = mix(6.0, 23.0, pow(dice(lane + 57.0), 2.2));
  float round = mix(3.4, 7.0, dice(lane + 91.0));
  float t = max(time - 0.3 - 1.8 * dice(lane + 13.0), 0.0) / round, turn = floor(t), at = t - turn;
  float rest = turn > 0.0 || at > FALLS ? 40.0 + 70.0 * dice(lane + 31.0) : 0.0;
  float far = size.y * mix(0.14, 0.66, dice(lane * 3.1 + turn * 7.7));
  float run = at < FALLS ? pow(at / FALLS, 1.7) : 1.0 - smoothstep(FALLS, 1.0, at);
  return vec4((lane + 0.5 + 0.6 * (dice(lane) - 0.5)) * LANE, thick, mix(rest, far, run), (at - FALLS) * round);
}

// The distance to the surface of the pool, with the rings that the drops leave.
float sea(vec2 p) {
  float still = pool();
  // Nothing of the surface shows so far from it, and most of the page is.
  if (abs(p.y - still) > 70.0) return still - p.y;
  float top = still + 5.0 * sin(p.x * 0.013 + time * 1.1) + 3.0 * sin(p.x * 0.031 - time * 1.7);
  float here = floor(p.x / LANE);
  for (float i = -3.0; i <= 3.0; i++) {
    vec4 d = drip(here + i);
    float age = d.w - sqrt(max(still - d.z, 0.0) * 2.0 / PULL);
    if (d.w < 0.0 || age < 0.0) continue;
    float away = length(vec2(p.x - d.x, 9.0));
    top += d.y * 1.1 * exp(-age * 2.8 - away / 60.0) * cos(away * 0.09 - age * 13.0) * smoothstep(0.0, 0.08, age) * smoothstep(118.0, 50.0, away);
  }
  return top - p.y;
}

// The distance to the blood, less than 0 in it.
float blood(vec2 p) {
  // At the end all of it falls, here a little earlier than there.
  p.y -= gone * gone * (size.y + 60.0) * (1.0 + 0.5 * noise(vec2(p.x / 150.0, 5.0)));
  float edge = mix(-90.0, 26.0, smoothstep(-0.3, 1.1, time)) + 58.0 * noise(vec2(p.x / 83.0, 3.0 + time * 0.08)) + 24.0 * (1.0 - exp(-time / 9.0));
  float d = p.y - edge;
  float still = pool(), here = floor(p.x / LANE);
  if (p.y < still + 40.0) for (float i = -1.0; i <= 1.0; i++) {
    vec4 v = drip(here + i);
    vec2 q = p - v.xz;
    // A thread that becomes thinner, with a heavy end.
    float thread = max(abs(q.x) - v.y * mix(0.85, 0.42, smoothstep(0.0, max(v.z, 1.0), p.y)), q.y);
    d = melt(d, melt(thread, length(q) - v.y * smoothstep(0.0, 30.0, v.z), 10.0), 26.0);
    if (v.w < 0.0) continue;
    q.y -= PULL * 0.5 * v.w * v.w;
    if (v.z + q.y - p.y < 0.0 && p.y - q.y > still + 30.0) continue;
    d = melt(d, length(vec2(q.x, q.y * (q.y < 0.0 ? mix(1.0, 0.45, min(v.w * 2.0, 1.0)) : 1.0))) - v.y * 0.85, 12.0);
  }
  d = melt(d, sea(p), 18.0);
  return max(d, -30.0 - p.y);
}

float film(vec2 p) { return noise(vec2(p.x / 34.0, p.y / 80.0 - time * 0.55)) + 0.5 * noise(vec2(p.x / 13.0, p.y / 40.0 - time * 0.9)); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * scale - gl_FragCoord.y) / scale;
  float d = blood(p);
  float there = clamp(0.5 - d * scale, 0.0, 1.0);
  if (there == 0.0) { gl_FragColor = vec4(0); return; }
  vec2 way = vec2(blood(p + vec2(1, 0)), blood(p + vec2(0, 1))) - d;
  float round = 1.0 - clamp(-d / 17.0, 0.0, 1.0);
  float wet = film(p);
  vec2 lean = way * round * round * 1.9 + 1.7 * (vec2(film(p + vec2(1, 0)), film(p + vec2(0, 1))) - wet);
  vec3 up = normalize(vec3(lean, 1.0));
  float deep = smoothstep(0.0, size.y * 0.6, -sea(p));
  float light = dot(up, normalize(vec3(-0.45, -0.75, 0.75)));
  vec3 color = mix(vec3(0.27, 0.01, 0.05), vec3(0.80, 0.07, 0.17), clamp(light * 1.25 - 0.1, 0.0, 1.0));
  color *= mix(1.0, 0.34, deep);
  float shine = max(dot(up, normalize(vec3(-0.32, -0.62, 1.1))), 0.0);
  color += vec3(1.0, 0.72, 0.70) * (0.75 * pow(shine, 90.0) * round + 0.10 * pow(shine, 14.0) * (1.0 - deep));
  gl_FragColor = vec4(color, 1.0) * there;
}`

// Answers the blood on this canvas: `run()` while something loads, `rest()` when nothing does, and `leave()` once the app is there.
function bleed(canvas) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)")
  const gl = canvas.getContext("webgl", { antialias: false, depth: false, powerPreference: "low-power" })
  const program = gl && link(gl)
  // Without a graphics chip the processor draws, which has to build the app. Then coarser and less often.
  const slow = program && /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
  let time = 0, before = 0, runs = false, ends = 0, asked = 0
  if (!program) return { run() {}, rest() {}, leave() { canvas.remove() } }

  function draw(now) {
    asked = 0
    if (slow && now - before < 90) { ask(); return }
    // A page that nobody saw for a while goes on where it was.
    if (before) time += Math.min(now - before, 100) / 1000
    before = now
    // Who wants no movement sees a still picture, but not for a page that loads at once.
    if (runs && calm.matches && time < 0.3) { ask(); return }
    const { clientWidth: w, clientHeight: h } = canvas
    const scale = slow ? 0.2 : Math.min(devicePixelRatio, Math.sqrt(2.5e6 / (w * h)))
    const [wide, high] = [Math.round(w * scale), Math.round(h * scale)]
    if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high }
    gl.viewport(0, 0, wide, high)
    gl.uniform2f(program.size, w, h)
    gl.uniform1f(program.scale, scale)
    gl.uniform1f(program.time, calm.matches ? 9 : time)
    gl.uniform1f(program.gone, ends ? Math.max(0, 1 - (ends - now) / LEAVES) : 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (runs && !calm.matches) ask()
  }
  const ask = () => { asked ||= requestAnimationFrame(draw) }
  const resized = () => { if (!ends) ask() }
  addEventListener("resize", resized)

  return {
    run() { if (!runs && !ends) { runs = true; before = 0; ask() } },
    rest() { runs = false },
    leave() {
      if (ends) return
      removeEventListener("resize", resized)
      const seen = runs && time > 0.2 && !calm.matches
      ends = performance.now() + LEAVES
      // A browser has few contexts, and the app needs one.
      setTimeout(() => { runs = false; gl.getExtension("WEBGL_lose_context")?.loseContext(); canvas.remove() }, seen ? LEAVES : 0)
    },
  }
}

function link(gl) {
  const program = gl.createProgram()
  for (const [kind, code] of [[gl.VERTEX_SHADER, "attribute vec2 at; void main() { gl_Position = vec4(at, 0, 1); }"], [gl.FRAGMENT_SHADER, BLOOD]]) {
    const part = gl.createShader(kind)
    gl.shaderSource(part, code)
    gl.compileShader(part)
    if (!gl.getShaderParameter(part, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(part))
    gl.attachShader(program, part)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  // One triangle that is larger than the page.
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(gl.getAttribLocation(program, "at"), 2, gl.FLOAT, false, 0, 0)
  return Object.fromEntries(["size", "scale", "time", "gone"].map(name => [name, gl.getUniformLocation(program, name)]))
}
