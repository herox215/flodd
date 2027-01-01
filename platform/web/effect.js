// Draws the shaders that an app brings into the textures of their places, see packages/flodd/extras/effect/effect.blood, which then lie on the page
// like pictures. Only an app with `Ui.effect` has this.
import { DEVICE } from "./jobs.js"

const ARRIVES = 200 // ms

DEVICE.effect = (gl, core, link, done, redraw, space) => {
  // `late` holds what waits for its shader, by slot. A box is empty until then, so that nothing on the page stops for the driver, and
  // then it fades in: `since` says when its shader was there. `early` holds single pixels for shaders of boxes out of sight.
  const all = new Map(), sizes = [], late = new Map(), early = new Map(), since = []
  let layout, frame
  // Answers undefined while the driver is at work, and null for a shader that it does not take: that box stays empty.
  const usable = one => {
    if (one?.ok === undefined && one && done(one.program)) {
      one.ok = gl.getProgramParameter(one.program, gl.LINK_STATUS)
      one.ins = gl.getUniformLocation(one.program, "u_in")
      one.size = gl.getUniformLocation(one.program, "u_size")
//#ifdef SAMPLES
      one.pictures = gl.getUniformLocation(one.program, "u_p")
//#endif
    }
    return one?.ok
  }
  const texture = (w, h) => {
    const made = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, made)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, name, value)
    return made
  }
  const draw = (words, slot, pictures) => {
    const [rows, low, high, w, h, , , inputs, length] = words, id = high + ":" + low
    if (sizes[slot] !== w + "x" + h) {
      gl.deleteTexture(pictures[slot] ?? null)
      pictures[slot] = texture(w, h)
      sizes[slot] = w + "x" + h
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pictures[slot], 0)
    gl.viewport(0, 0, w, h)
    if (!all.has(id) && length) {
      const text = new TextDecoder().decode(new Uint8Array(words.buffer, (9 + inputs) * 4, length))
      all.set(id, { program: link(`/*EFFECT_VERT*/`, `#version 300 es\n#define INPUTS ${Math.ceil(inputs / 4) || 1}\n/*EFFECT_FRAG*/\n${text}`) })
    }
    const one = all.get(id)
    let ok = usable(one)
//#ifdef SAMPLES
    // The places of its pictures come last. It also waits for a space that it shows.
    const places = words.subarray(9 + inputs + (length + 3 >> 2))
    if (ok && places.some(place => space?.away.has(place))) ok = undefined
//#endif
    if (!ok) {
      if (one && ok === undefined) { (w > 1 ? late : early).set(slot, words); since[slot] = Infinity }
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    const [wide, tall] = new Float32Array(words.buffer, 20, 2), ins = new Float32Array(Math.ceil(inputs / 4) * 4 || 4)
    ins.set(new Float32Array(words.buffer, 36, inputs))
    gl.useProgram(one.program)
    gl.uniform4f(one.size, wide / w, tall / h, wide, tall)
    gl.uniform4fv(one.ins, ins)
//#ifdef SAMPLES
    // Their units belong to nobody else.
    places.forEach((place, i) => {
      gl.activeTexture(gl.TEXTURE8 + i)
      gl.bindTexture(gl.TEXTURE_2D, pictures[place])
    })
    gl.activeTexture(gl.TEXTURE1)
    if (places.length) gl.uniform1iv(one.pictures, [8, 9, 10, 11])
//#endif
    const now = performance.now(), part = (now + 16 - (since[slot] = Math.min(since[slot] ?? 0, now))) / ARRIVES
    // Nobody sees it behind the ready-made first picture, which fades out itself.
    if (part < 1 && w > 1 && !document.getElementById("first") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      late.set(slot, words)
      gl.enable(gl.BLEND)
      gl.blendColor(0, 0, 0, part)
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ZERO)
    }
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, rows & 0xffff, w, (rows >> 16) - (rows & 0xffff))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }
  // Draws what changed before the page is drawn, and leaves the state of WebGL as it was.
  const run = (steps, pictures, load) => {
    const { e, app } = core
//#ifdef SAMPLES
    // Effects can read pictures, so they are there before those are drawn. What the spaces of the page have done already stands among them, as 3.
    gl.activeTexture(gl.TEXTURE1)
    for (let i = 0; i < steps.length; i += 4) {
      const [op, slot, w, h] = steps.subarray(i, i + 4)
      if (op === 2 || op > 3) break
      if (op === 1 && h) {
        load(slot, w, h)
        steps[i] = 3
        sizes[slot] = 0
        late.delete(slot)
      }
    }
    gl.activeTexture(gl.TEXTURE0)
//#endif
    const todo = new Map([...late, ...early])
    // Once nothing is on its way, one more frame lets the core hand over the next shader.
    run.more = todo.size
    late.clear()
    early.clear()
    for (let i = 0; i < steps.length; i += 4) {
      const [op, slot, size, height] = steps.subarray(i, i + 4), count = size & 0x7fffffff
      if (op === 2 || op > 3) break
      if (op !== 1 || height || size === count) { sizes[slot] = 0; todo.delete(slot); continue }
      steps[i] = 3 // nothing left to do
      const at = e.blood_alloc(count * 4, 16) >>> 0
      if (!at) throw new Error("out of memory")
      e.fl_load(app, slot, at, count)
      todo.set(slot, new Uint32Array(e.memory.buffer, at, count).slice())
      e.blood_free(at, count * 4)
    }
    if (!todo.size) return
    const before = gl.getParameter(gl.CURRENT_PROGRAM)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame ??= gl.createFramebuffer())
    gl.bindVertexArray(layout ??= gl.createVertexArray())
    gl.disable(gl.BLEND)
    for (const [slot, words] of todo) draw(words, slot, pictures)
    gl.enable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindVertexArray(null)
    gl.useProgram(before)
    gl.activeTexture(gl.TEXTURE0)
    run.more ||= late.size + early.size
    if (run.more) setTimeout(redraw, 20)
  }
  return Object.assign(run, { late, early })
}
