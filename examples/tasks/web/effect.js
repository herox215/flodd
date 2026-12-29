// Draws the shaders that an app brings into the textures of their places, see packages/flodd/effect.blood, which then lie on the page
// like pictures. Only an app with `Ui.effect` has this.
import { DEVICE } from "./jobs.js"

DEVICE.effect = (gl, e, app) => {
  const VERT = `/*EFFECT_VERT*/`, FRAG = `/*EFFECT_FRAG*/`
  const all = new Map(), sizes = []
  let layout, frame
  const compile = (inputs, text) => {
    const program = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, `#version 300 es\n#define INPUTS ${Math.ceil(inputs / 4) || 1}\n${FRAG}\n${text}`]]) {
      const shader = gl.createShader(kind)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    // A box whose shader the driver does not take stays empty.
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
    return { program, ins: gl.getUniformLocation(program, "u_in"), size: gl.getUniformLocation(program, "u_size") }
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
    const [, low, high, w, h, , , inputs, length] = words, id = high + ":" + low
    if (sizes[slot] !== w + "x" + h) {
      gl.deleteTexture(pictures[slot] ?? null)
      pictures[slot] = texture(w, h)
      sizes[slot] = w + "x" + h
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pictures[slot], 0)
    gl.viewport(0, 0, w, h)
    if (!all.has(id) && length) all.set(id, compile(inputs, new TextDecoder().decode(new Uint8Array(words.buffer, (9 + inputs) * 4, length))))
    const one = all.get(id)
    if (!one) {
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    const [wide, tall] = new Float32Array(words.buffer, 20, 2), ins = new Float32Array(Math.ceil(inputs / 4) * 4 || 4)
    ins.set(new Float32Array(words.buffer, 36, inputs))
    gl.useProgram(one.program)
    gl.uniform4f(one.size, wide / w, tall / h, wide, tall)
    gl.uniform4fv(one.ins, ins)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  // Draws what changed before the page is drawn, and leaves the state of WebGL as it was.
  return (steps, pictures) => {
    let before
    for (let i = 0; i < steps.length; i += 4) {
      const [op, slot, size, height] = steps.subarray(i, i + 4), count = size & 0x7fffffff
      if (op === 2 || op > 3) break
      if (op !== 1 || height || size === count) { sizes[slot] = 0; continue }
      steps[i] = 3 // nothing left to do
      if (!before) {
        before = [gl.getParameter(gl.CURRENT_PROGRAM), gl.activeTexture(gl.TEXTURE1)]
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame ??= gl.createFramebuffer())
        gl.bindVertexArray(layout ??= gl.createVertexArray())
        gl.disable(gl.BLEND)
      }
      const at = e.blood_alloc(count * 4, 16) >>> 0
      if (!at) throw new Error("out of memory")
      e.fl_load(app, slot, at, count)
      draw(new Uint32Array(e.memory.buffer, at, count).slice(), slot, pictures)
      e.blood_free(at, count * 4)
    }
    if (!before) return
    gl.enable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindVertexArray(null)
    gl.useProgram(before[0])
    gl.activeTexture(gl.TEXTURE0)
  }
}
