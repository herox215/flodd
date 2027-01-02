// The two ways to show a frame: WebGL 2, or pixels that the core drew on the CPU.
// Both offer size(width, height) for a new canvas size and frame(now, all), which answers the bits of fl_frame. Without `all` it may leave a part of a
// picture for the next call.
import { DEVICE } from "./jobs.js"
import { FRAME } from "./numbers.js"

// The core draws so many rows at a time, which need little memory and stay in the cache of the processor. An effect can take long for each of them.
const STRIPE = 16
// After so many ms the rest of the picture waits for the next frame, so that the page answers in between.
const TURN = 16

// A canvas is empty once its size is set, so that waits until there is a frame to fill it. Until then the browser stretches the last one.
const fit = (canvas, size) => { if (size) [canvas.width, canvas.height] = size }

// Lays `el` over the canvas, to the fraction of a pixel, or the browser would stretch a picture and blur it.
export function lay(el, canvas) {
  el.style.left = el.style.top = "0"
  const own = el.getBoundingClientRect(), r = canvas.getBoundingClientRect()
  Object.assign(el.style, { left: `${r.left - own.left}px`, top: `${r.top - own.top}px`, width: `${r.width}px`, height: `${r.height}px` })
}

function pixelScreen(e, app, canvas) {
  const paint = canvas.getContext("2d", { alpha: false })
  const damage = e.blood_alloc(16, 16) >>> 0
  let px = 0, len = 0, wide, next, x, y, w, end = 0
  // The row to go on with, and the first `count` stripes of a picture that is not finished: nobody sees the half of one.
  let top = 0, kept = [], count = 0, bits = 0
  const lay = (image, at) => {
    next = fit(canvas, next)
    paint.putImageData(image, 0, at, x, 0, w, Math.min(STRIPE, end - at))
  }
  // Answers false when the time was over before the picture was finished, or would be with as long a stripe as the last one.
  const draw = until => {
    let now = performance.now(), took = 0
    for (; top < end; top += STRIPE) {
      if (now + took > until) return false
      e.fl_rows(app, top, px, len)
      took = performance.now() - now
      now += took
      // Memory may have grown, so views are made after the call.
      const pixels = new Uint8ClampedArray(e.memory.buffer, px, len * 4)
      if (until === Infinity) lay(new ImageData(pixels, wide, STRIPE), top)
      else (kept[count++] ??= new ImageData(wide, STRIPE)).data.set(pixels)
    }
    for (let i = 0; i < count; i++) lay(kept[i], y + i * STRIPE)
    count = 0
    return true
  }
  return {
    size(...size) {
      if (px) e.blood_free(px, len * 4)
      next = size
      wide = size[0]
      len = wide * STRIPE
      px = e.blood_alloc(len * 4, 16) >>> 0
      kept = []
      count = end = 0
    },
    frame(now, all) {
      const until = all ? Infinity : performance.now() + TURN
      // While a picture is still drawn, the app has as many screens as before.
      if (!draw(until)) return bits & ~255 | FRAME.animating
      bits = e.fl_frame(app, now, 0, 0, damage, 4)
      if (bits & FRAME.changed) {
        let h
        [x, y, w, h] = new Int32Array(e.memory.buffer, damage, 4)
        top = y
        end = w && y + h
        // The first picture is waited for.
        if (!draw(next ? Infinity : until)) return bits | FRAME.animating
      }
      return bits
    },
    late: () => top < end,
    close() { e.blood_free(px, len * 4) },
  }
}

const BOX = 32 // bytes per box, see packages/flodd/core/paint/gpu.blood
const DROP = 0, LOAD = 1, BIND = 2, LAYERS = 4, BEHIND = 5, INTO = 6, CUT = 7, CLIP = 8, STEP = 16 // bytes per step for the textures of pictures
const LEAVES = 1, LATE = 4, EARLY = 8, WINDOW = 0xffffffff // what this host can do and what it lacked, see packages/flodd/core/paint/leaf_gpu.blood, and the place that is none

// Hands the shaders to the graphics driver, which compiles them beside the page. Answers null without a graphics chip: then
// the browser has no WebGL 2, or plays one on the processor, which takes several times as long as the pixels of the core.
function openGpu(canvas, { vert, frag }, core, redraw) {
  // A space can go right into a canvas with samples and a depth. Glass copies the canvas, which takes longer with samples. A space with a mirror or a glow
  // has a texture of its own, and then the samples of the canvas would cost four times the pixels for nothing.
  let fine = !!DEVICE.space && !DEVICE.behind
//#ifdef MIRRORS BLOOM
  fine = false
//#endif
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: fine, depth: fine })
  // A browser that has none left may hand out one that is lost already, as Safari does.
  if (!gl || gl.isContextLost()) return null
  gl.into = canvas // what is drawn into, for the parts that need its size
  const real = gl.getExtension("WEBGL_debug_renderer_info")
  if (/swiftshader|llvmpipe|softpipe|basic render/i.test(gl.getParameter(real ? real.UNMASKED_RENDERER_WEBGL : gl.RENDERER))) {
    gl.getExtension("WEBGL_lose_context")?.loseContext()
    return null
  }
  const soon = gl.getExtension("KHR_parallel_shader_compile"), gpu = { gl }
  // Firefox has no such question. There a mark behind the order to link is passed when the driver is done, and asking for it does not wait.
  const done = program => gl.isContextLost() || (soon ? gl.getProgramParameter(program, soon.COMPLETION_STATUS_KHR) : gl.getSyncParameter(program.mark, gl.SYNC_STATUS) === gl.SIGNALED)
  let all
  const link = (vert, frag) => {
    const program = gl.createProgram()
    all.push(program)
    for (const [kind, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const shader = gl.createShader(kind)
      gl.shaderSource(shader, source.trim())
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!soon) {
      program.mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      gl.flush()
    }
    return program
  }
  // All shaders of the app at once, so that none is waited for when its first box comes into view.
  gpu.start = () => {
    all = []
    gpu.program = link(vert, frag)
    gpu.boxes = gl.createBuffer()
    gpu.space = DEVICE.space?.(gl, core, link, done, redraw)
    gpu.effect = DEVICE.effect?.(gl, core, link, done, redraw, gpu.space)
    gpu.looks = DEVICE.looks?.(gl, link, gpu.boxes)
    gpu.behind = DEVICE.behind?.(gl, link)
  }
  gpu.start()
  gpu.ready = () => !gl.isContextLost() && all.every(done)
  // Whether something in sight still waits for its shaders.
  gpu.late = () => gpu.effect?.late.size || gpu.space?.away.size
  return gpu
}

const idle = window.requestIdleCallback ?? setTimeout
// Frames of the core that take longer than SLOW hold up the way to the GPU, so what moves rests until that is ready. If the driver
// needs more than REST after the first frame, it moves on all the same. Both in ms. A page that stands still draws each change at once, such as the answer to a tap.
const SLOW = 12, REST = 500

// Spaces, effects and glass take the core long to draw. An app with them hands its shaders over while its program still loads, and
// starts with the GPU if that is ready then, or at most HURRY ms later. `core` gets the program when it is there.
const HURRY = 100
export function earlyGpu(canvas, shaders, core, redraw) {
  const early = shaders && (DEVICE.space || DEVICE.effect || DEVICE.behind)
  const gpu = early ? openGpu(canvas, shaders, core, redraw) : undefined
  // Asking for the chip makes the canvas black, which would hide the ready-made first picture below it until the program is there.
  if (early) canvas.style.opacity = 0
  return async () => {
    const { e, app } = core
    for (const from = performance.now(); gpu && !gpu.ready() && performance.now() - from < HURRY;) await new Promise(done => setTimeout(done, 5))
    canvas.style.opacity = "" // the first frame is drawn before the browser shows this
    if (gpu?.ready()) return gpuScreen(e, app, canvas, gpu, redraw)
    return shaders ? quickScreen(core, canvas, shaders, redraw, gpu) : pixelScreen(e, app, canvas)
  }
}

// Starts with pixels of the core, so that nobody waits for the graphics driver, and goes on with the GPU once that is ready.
// Without one it stays with the pixels. They have a canvas of their own over `canvas`, because one canvas cannot do both.
// `gpu` is an answer of openGpu, or undefined when nobody has asked yet.
function quickScreen(core, canvas, shaders, redraw, gpu) {
  const { e, app } = core
  const over = canvas.cloneNode()
  over.removeAttribute("id")
  over.ariaHidden = true
  let screen = pixelScreen(e, app, over), size, shown = 0, ready, last, rests = false
  const wait = () => {
    if (gpu.gl.isContextLost()) return // it stays with the pixels
    if (!gpu.ready()) return setTimeout(wait, 20)
    screen.close()
    screen = gpuScreen(e, app, canvas, gpu, redraw)
    screen.size(...size)
    ready = true
    rests = false
    redraw()
  }
  return {
    late: () => screen.late(),
    size(...now) {
      size = now
      screen.size(...size)
      rests = false // the last picture has the wrong size
      over.style.cssText = `position:absolute;pointer-events:none;border-radius:${getComputedStyle(canvas).borderRadius}`
      lay(over, canvas)
    },
    frame(now, all) {
      const from = performance.now()
      if (rests && from - shown < REST) return last
      const bits = screen.frame(now, all)
      if (bits & FRAME.again) return bits
      if (!shown) {
        shown = performance.now()
        canvas.after(over)
        lay(over, canvas)
        const begin = () => {
          if (gpu === undefined) gpu = openGpu(canvas, shaders, core, redraw)
          if (gpu) return wait()
          rests = false
          redraw()
        }
        // The GPU needs the whole module, see host.js. A page that moves from its first frame on may never be idle.
        Promise.resolve(core.whole).then(() => idle(begin, { timeout: 100 }), () => {})
      } else if (ready && over.width && !gpu.late()) {
        over.remove()
        over.width = 0 // gives its memory back now
      }
      const at = performance.now()
      if (!ready && gpu !== null && !rests && bits & FRAME.animating && !screen.late() && at - from > SLOW) {
        rests = true
        last = bits & ~255 | FRAME.animating
      }
      return bits
    },
  }
}

// `gpu` is the answer of openGpu.
function gpuScreen(e, app, canvas, gpu, redraw) {
  const { gl } = gpu
  const info = e.blood_alloc(12, 16) >>> 0
  let boxes = 0, room = 0, atlas = 0, side = 0, fresh = 1, lost = false, stale = true
  let steps = 0, step_room = 0
  let view, texture_side = 0, pictures = [], shown = 0, next, leaf

  const boxRoom = count => {
    if (boxes) e.blood_free(boxes, room * BOX)
    boxes = e.blood_alloc(count * BOX, 16) >>> 0
    room = count
    if (!boxes) throw new Error("out of memory")
  }
  const atlasRoom = n => {
    if (n > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error("too many large glyphs")
    if (atlas) e.blood_free(atlas, side * side)
    atlas = e.blood_alloc(n * n, 16) >>> 0
    side = n
    if (!atlas) throw new Error("out of memory")
  }

  // Lets the next draw call start at the box `first`; WebGL has no call that does.
  const aim = first => {
    const field = (at, size, type, normal, offset) => gl.vertexAttribPointer(at, size, type, normal, BOX, first * BOX + offset)
    field(0, 4, gl.UNSIGNED_SHORT, false, 0)
    field(1, 4, gl.SHORT, false, 8)
    field(2, 4, gl.UNSIGNED_BYTE, true, 16)
    field(3, 4, gl.UNSIGNED_BYTE, true, 20)
    field(4, 1, gl.FLOAT, false, 24)
    field(5, 2, gl.UNSIGNED_SHORT, false, 28)
  }

  const picture = (w, h, pixels) => {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return texture
  }

  const prepare = () => {
    const { program } = gpu
    // Asking waits for the driver.
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("the shaders do not link")
    view = gl.getUniformLocation(program, "u_view")
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.boxes)
    for (let at = 0; at < 6; at++) {
      gl.enableVertexAttribArray(at)
      gl.vertexAttribDivisor(at, 1)
    }
    gl.useProgram(program)
    gl.uniform1i(gl.getUniformLocation(program, "u_picture"), 1)
    // Until a picture is bound, unit 1 needs some texture.
    gl.activeTexture(gl.TEXTURE1)
    picture(1, 1, null)
    pictures = []
    leaf = null
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    texture_side = 0
    fresh = 1
    stale = true
  }

  // Answers the number of boxes and the changed atlas rows.
  const fetch = () => {
    for (;;) {
      new Uint32Array(e.memory.buffer, info, 1)[0] = LEAVES | (gpu.late() ? LATE : !gpu.effect?.early.size && EARLY)
      const need = e.fl_boxes(app, boxes, room * BOX / 4, atlas, side * side, side, fresh, info, 3)
      const [count, from, to] = new Uint32Array(e.memory.buffer, info, 3)
      if (need === 2) atlasRoom(side * 2)
      else fresh = 0
      if (need === 1) boxRoom(count * 3 >> 1)
      if (need === 0) return [count, from, to]
    }
  }

  // Answers the steps for textures as rows of four numbers.
  const fetchSteps = () => {
    for (;;) {
      const count = e.fl_steps(app, steps, step_room * STEP / 4) * 4 / STEP
      if (count <= step_room) return new Uint32Array(e.memory.buffer, steps, count * STEP / 4).slice()
      if (steps) e.blood_free(steps, step_room * STEP)
      step_room = count * 2
      steps = e.blood_alloc(step_room * STEP, 16) >>> 0
      if (!steps) throw new Error("out of memory")
    }
  }

  const loadPicture = (slot, w, h) => {
    const at = e.blood_alloc(w * h * 4, 16) >>> 0
    if (!at) throw new Error("out of memory")
    e.fl_load(app, slot, at, w * h)
    gl.deleteTexture(pictures[slot] ?? null)
    pictures[slot] = picture(w, h, new Uint8Array(e.memory.buffer, at, w * h * 4))
    e.blood_free(at, w * h * 4)
  }

  const drawBoxes = (from, to) => {
    if (to <= from) return
    aim(from)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, to - from)
  }

  // Clears the window for the boxes from `first` on and answers the first that is still to draw.
  const start = first => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(view, canvas.width, canvas.height)
    // A page over the whole canvas costs the GPU nothing as the colour to clear with, see gl.c.
    const [lt, rb, , , ink, , round, kind] = new Uint32Array(e.memory.buffer, boxes + first * BOX, 8)
    const page = first < shown && !lt && rb === (canvas.width | canvas.height << 16) >>> 0 && ink >>> 24 === 255 && !round && !kind
    gl.clearColor(...[0, 8, 16].map(by => page ? (ink >> by & 255) / 255 : 1), 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    return first + page
  }

//#ifdef TURN
  // Parts of the page with a texture of their own, see packages/flodd/core/paint/leaf_gpu.blood: what follows goes into that of `slot`, or into the window again.
  // Answers the first box that is still to draw.
  const into = (slot, first, size) => {
    if (slot === WINDOW) {
      gl.into = canvas
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      return start(first)
    }
    const width = size & 65535, height = size >>> 16 & 32767
    if (size >>> 31) pictures[slot] = picture(width, height, null)
    gl.into = { width, height, frame: leaf ??= gl.createFramebuffer() }
    gl.bindFramebuffer(gl.FRAMEBUFFER, leaf)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pictures[slot], 0)
    gl.bindTexture(gl.TEXTURE_2D, null) // nothing may read it while it is drawn
    gl.viewport(0, 0, width, height)
    gl.uniform2f(view, width, height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return first
  }
//#endif

  const draw = () => {
    const [count, from, to] = fetch()
    shown = count
    if (texture_side !== side) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, side, side, 0, gl.RED, gl.UNSIGNED_BYTE, null)
      texture_side = side
    }
    if (to > from) {
      const rows = new Uint8Array(e.memory.buffer, atlas + from * side, (to - from) * side)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, side, to - from, gl.RED, gl.UNSIGNED_BYTE, rows)
    }
    const todo = fetchSteps()
    const boxAt = (i, many = 1) => new Uint32Array(e.memory.buffer, boxes + i * BOX, 8 * many)
    gpu.space?.(todo, pictures, loadPicture, boxAt)
//#ifdef EFFECT
    gpu.effect(todo, pictures, loadPicture)
//#endif
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(e.memory.buffer, boxes, count * BOX), gl.STREAM_DRAW)
    gl.activeTexture(gl.TEXTURE1)
    let more, drawn
    for (let i = 0; i < todo.length; i += 4) {
      const [op, slot, a, b] = todo.subarray(i, i + 4)
      if (op === DROP) { gl.deleteTexture(pictures[slot]); pictures[slot] = null }
      if (op === LOAD) loadPicture(slot, a, b)
      if (op >= BIND) drawn ??= op === INTO ? a : start(0)
      if (op === BIND) {
        drawBoxes(drawn, a)
        gl.bindTexture(gl.TEXTURE_2D, pictures[slot])
        drawn = a
//#ifdef SPACE
        if (a < count && gpu.space.lay(slot, boxAt(a), gpu.program, () => drawBoxes(a, a + 1))) drawn++
//#endif
      }
      if (op === BEHIND) {
        // The layers after it need all that is under them.
        drawBoxes(drawn, drawn = todo[i + 6])
        more = gpu.behind(slot, a, b, gpu.program)
      }
//#ifdef TURN
      if (op === INTO) {
        drawBoxes(drawn, a)
        drawn = into(slot, a, b)
      }
      if (op === CUT) {
        drawBoxes(drawn, a)
        drawn = a + b
        gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA)
        drawBoxes(a, drawn)
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      }
//#endif
//#ifdef SPRITES
      if (op === CLIP) {
        drawBoxes(drawn, drawn = a)
        if (b) {
          const x = slot & 65535, y = slot >>> 16
          gl.enable(gl.SCISSOR_TEST)
          gl.scissor(x, gl.into.height - (b >>> 16), (b & 65535) - x, (b >>> 16) - y)
        } else gl.disable(gl.SCISSOR_TEST)
      }
//#endif
      if (op === LAYERS) {
        drawBoxes(drawn, a)
        gpu.looks(a, b, gpu.program, pictures[slot], more)
        drawn = a + b
      }
    }
    drawBoxes(drawn ?? start(0), count)
    gl.activeTexture(gl.TEXTURE0)
  }

  canvas.addEventListener("webglcontextlost", ev => { ev.preventDefault(); lost = true })
  canvas.addEventListener("webglcontextrestored", () => { lost = false; gpu.start(); prepare(); redraw() })
  boxRoom(1024)
  atlasRoom(1024)
  prepare()
  return {
    late: gpu.late,
    size(...size) {
      next = size
      stale = true
    },
    frame(now) {
      const bits = e.fl_frame(app, now, 0, 0, 0, 0)
      const coarse = !lost && gpu.space?.moves(bits & FRAME.animating)
      if (!lost && !(bits & FRAME.again) && (stale || coarse || bits & FRAME.changed || gpu.effect?.more || gpu.space?.away.size)) {
        stale = false
        next = fit(canvas, next)
        draw()
        gpu.space?.over()
      }
      return bits
    },
  }
}
