// The two ways to show a frame: WebGL 2, or pixels that the core drew on the CPU.
// Both offer size(width, height) for a new canvas size and frame(now), which answers the bits of fl_frame.
export const CHANGED = 1
// Nothing to draw yet: the frame waits for words of the system.
export const AGAIN = 64

export function pixelScreen(e, app, canvas) {
  const paint = canvas.getContext("2d", { alpha: false })
  const damage = e.blood_alloc(16, 16) >>> 0
  let px = 0, len = 0, w = 0, h = 0
  return {
    size(width, height) {
      if (px) e.blood_free(px, len * 4)
      w = canvas.width = width
      h = canvas.height = height
      len = w * h
      px = e.blood_alloc(len * 4, 16) >>> 0
    },
    frame(now) {
      const bits = e.fl_frame(app, now, px, len, damage, 4)
      if (bits & CHANGED) {
        // Memory may have grown, so views are made after the call.
        const [x, y, dw, dh] = new Int32Array(e.memory.buffer, damage, 4)
        const pixels = new Uint8ClampedArray(e.memory.buffer, px, len * 4)
        if (dw && dh) paint.putImageData(new ImageData(pixels, w, h), 0, 0, x, y, dw, dh)
      }
      return bits
    },
  }
}

const BOX = 32 // bytes per box, see packages/flodd/gpu.blood
const DROP = 0, LOAD = 1, BIND = 2, STEP = 16 // bytes per step for the textures of pictures

// Hands the shaders to the graphics driver, which compiles them beside the page. So call it before anything that
// takes time. Answers null when the browser has no WebGL 2; the canvas can then still show pixels.
export function openGpu(canvas, { vert, frag }) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false })
  if (!gl) return null
  // Its first picture would be black.
  canvas.style.visibility = "hidden"
  const link = () => {
    const program = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const shader = gl.createShader(kind)
      gl.shaderSource(shader, source.trim())
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    return program
  }
  return { gl, link, program: link() }
}

// `gpu` is the answer of openGpu.
export function gpuScreen(e, app, canvas, gpu, redraw) {
  const { gl } = gpu
  const info = e.blood_alloc(12, 16) >>> 0
  let boxes = 0, room = 0, atlas = 0, side = 0, fresh = 1, lost = false, stale = true
  let steps = 0, step_room = 0
  let view, texture_side = 0, pictures = []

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
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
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
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(1, 1, 1, 1)
    texture_side = 0
    fresh = 1
    stale = true
  }

  // Answers the number of boxes and the changed atlas rows.
  const fetch = () => {
    for (;;) {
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

  const draw = () => {
    const [count, from, to] = fetch()
    if (texture_side !== side) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, side, side, 0, gl.RED, gl.UNSIGNED_BYTE, null)
      texture_side = side
    }
    if (to > from) {
      const rows = new Uint8Array(e.memory.buffer, atlas + from * side, (to - from) * side)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, side, to - from, gl.RED, gl.UNSIGNED_BYTE, rows)
    }
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(view, canvas.width, canvas.height)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(e.memory.buffer, boxes, count * BOX), gl.STREAM_DRAW)
    let drawn = 0
    const todo = fetchSteps()
    gl.activeTexture(gl.TEXTURE1)
    for (let i = 0; i < todo.length; i += 4) {
      const [op, slot, a, b] = todo.subarray(i, i + 4)
      if (op === DROP) { gl.deleteTexture(pictures[slot]); pictures[slot] = null }
      if (op === LOAD) loadPicture(slot, a, b)
      if (op === BIND) {
        drawBoxes(drawn, a)
        gl.bindTexture(gl.TEXTURE_2D, pictures[slot])
        drawn = a
      }
    }
    drawBoxes(drawn, count)
    gl.activeTexture(gl.TEXTURE0)
  }

  canvas.addEventListener("webglcontextlost", ev => { ev.preventDefault(); lost = true })
  canvas.addEventListener("webglcontextrestored", () => { lost = false; gpu.program = gpu.link(); prepare(); redraw() })
  boxRoom(1024)
  atlasRoom(1024)
  prepare()
  return {
    size(width, height) {
      canvas.width = width
      canvas.height = height
      stale = true
    },
    frame(now) {
      const bits = e.fl_frame(app, now, 0, 0, 0, 0)
      if (!lost && !(bits & AGAIN) && (stale || bits & CHANGED)) {
        stale = false
        draw()
        canvas.style.visibility = ""
      }
      return bits
    },
  }
}
