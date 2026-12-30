// Draws each space, see packages/flodd/space_gpu.blood, into a texture of its own, which then lies on the page like a picture. Only an
// app with `Ui.space` has this.
import { DEVICE } from "./jobs.js"

DEVICE.space = (gl, core, link) => {
  const all = new Map(), programs = [link(`/*SPACE_VERT*/`, `/*SPACE_FRAG*/`), link(`/*SWARM_VERT*/`, `/*SPACE_FRAG*/`)]
  let at, bodies, depth, size = ""
  const prepare = () => {
    at = programs.map(program => {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("the shaders of spaces do not link")
      return Object.fromEntries(["lens", "sun", "air", "frame", "time"].map(name => [name, gl.getUniformLocation(program, "u_" + name)]))
    })
    bodies = gl.createBuffer()
    depth = [gl.createRenderbuffer(), gl.createRenderbuffer(), gl.createFramebuffer()]
  }
  const field = (at, size, type, normal, step, offset, each) => {
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, size, type, normal, step, offset)
    gl.vertexAttribDivisor(at, each)
  }
  const mesh = words => {
    const [, corners, count] = words, layout = gl.createVertexArray(), parts = [gl.createBuffer(), gl.createBuffer()]
    gl.bindVertexArray(layout)
    gl.bindBuffer(gl.ARRAY_BUFFER, parts[0])
    gl.bufferData(gl.ARRAY_BUFFER, words.subarray(4, 4 + corners * 7), gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, parts[1])
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, words.subarray(4 + corners * 7), gl.STATIC_DRAW)
    field(0, 3, gl.FLOAT, false, 28, 0, 0)
    field(1, 3, gl.FLOAT, false, 28, 12, 0)
    field(2, 4, gl.UNSIGNED_BYTE, true, 28, 24, 0)
    return { layout, count, parts }
  }
  // The solids that move on their own stay with the chip.
  const swarm = words => {
    const parts = [gl.createBuffer()]
    gl.bindBuffer(gl.ARRAY_BUFFER, parts[0])
    gl.bufferData(gl.ARRAY_BUFFER, words.subarray(12), gl.STATIC_DRAW)
    return { parts }
  }
  // One pair of buffers with four samples a pixel serves all spaces.
  const room = (w, h) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, depth[2])
    if (size === w + "x" + h) return
    size = w + "x" + h
    for (const [i, format, part] of [[0, gl.RGBA8, gl.COLOR_ATTACHMENT0], [1, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth[i])
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, format, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, part, gl.RENDERBUFFER, depth[i])
    }
  }
  const draw = (words, old) => {
    const [, both, , runs] = words, w = both >>> 16, h = both & 65535, near = new Float32Array(words.buffer, words.byteOffset + 8, 1)[0], [focus, x, y, z, sky, mist] = new Float32Array(words.buffer, words.byteOffset + 16, 6), solid = words[10]
    const swarms = 12 + runs * 4, start = swarms + words[11] * 16
    let { texture, target } = old ?? {}
    if (old?.w !== w || old?.h !== h) {
      drop(old)
      texture = gl.createTexture()
      target = gl.createFramebuffer()
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
        gl.texParameteri(gl.TEXTURE_2D, name, value)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    }
    room(w, h)
    gl.viewport(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.frontFace(gl.CW) // the picture stands on its head
    gl.disable(gl.BLEND)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    for (const k of words[11] ? [1, 0] : [0]) {
      gl.useProgram(programs[k])
      gl.uniform3f(at[k].lens, focus * h / w, focus, near)
      gl.uniform3f(at[k].sun, x, y, z)
      gl.uniform2f(at[k].air, sky, mist)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, bodies)
    gl.bufferData(gl.ARRAY_BUFFER, words.subarray(start), gl.STREAM_DRAW)
    let now = 0
    for (let i = 0; i < runs; i++) {
      const [slot, first, count, group] = words.subarray(12 + i * 4), m = all.get(slot)
      if (i === solid) gl.enable(gl.BLEND)
      gl.bindVertexArray(m.layout)
      if (group !== now) {
        now = group
        gl.useProgram(programs[now ? 1 : 0])
        gl.bindBuffer(gl.ARRAY_BUFFER, bodies)
        if (now) {
          const from = swarms + now * 16 - 16, frame = new Float32Array(words.buffer, words.byteOffset + from * 4, 13)
          gl.uniformMatrix4x3fv(at[1].frame, false, frame.subarray(0, 12))
          gl.uniform1f(at[1].time, frame[12])
          gl.bindBuffer(gl.ARRAY_BUFFER, all.get(words[from + 13]).parts[0])
        }
      }
      if (now) {
        for (let k = 0; k < 4; k++) field(3 + k, k < 3 ? 4 : 3, gl.FLOAT, false, 128, first * 128 + k * 16, 1)
        field(7, 4, gl.UNSIGNED_BYTE, true, 128, first * 128 + 60, 1)
        for (let k = 0; k < 4; k++) field(8 + k, 4, gl.FLOAT, false, 128, first * 128 + 64 + k * 16, 1)
        gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0, count)
        continue
      }
      for (let k = 0; k < 4; k++) field(3 + k, 3, gl.FLOAT, false, 64, first * 64 + k * 12, 1)
      field(7, 4, gl.UNSIGNED_BYTE, true, 64, first * 64 + 48, 1)
      field(8, 2, gl.FLOAT, false, 64, first * 64 + 52, 1)
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0, count)
    }
    gl.enable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target)
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT])
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { texture, target, w, h }
  }
  const drop = one => {
    if (!one) return
    if (one.target) { // the buffers are large
      room(1, 1)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
    gl.deleteTexture(one.texture ?? null)
    gl.deleteFramebuffer(one.target ?? null)
    gl.deleteVertexArray(one.layout ?? null)
    for (const part of one.parts ?? []) gl.deleteBuffer(part)
  }
  // Does the steps that concern spaces before the page is drawn, and leaves the state of WebGL as it was.
  return (steps, pictures) => {
    const { e, app } = core
    const spaces = []
    let before
    for (let i = 0; i < steps.length; i += 4) {
      const [op, slot, count, height] = steps.subarray(i, i + 4), old = all.get(slot)
      if (op > 1) break
      // A place goes from a picture to a space and back, and whoever had it lets go of its texture.
      const other = height || count >>> 31 // a picture or an effect
      if (old && (!op || other)) { drop(old); all.delete(slot); pictures[slot] = null }
      if (!op || other) continue
      steps[i] = 3 // nothing left to do
      before ??= [gl.getParameter(gl.CURRENT_PROGRAM), gl.getParameter(gl.ARRAY_BUFFER_BINDING), gl.activeTexture(gl.TEXTURE1)]
      if (!old) gl.deleteTexture(pictures[slot] ?? null)
      const at = e.blood_alloc(count * 4, 16) >>> 0
      if (!at) throw new Error("out of memory")
      e.fl_load(app, slot, at, count)
      const words = new Uint32Array(e.memory.buffer, at, count)
      if (words[0] === 1) spaces.push([slot, words.slice(), old])
      else if (words[0]) { drop(old); all.set(slot, swarm(words)) }
      else { drop(old); all.set(slot, mesh(words)) }
      e.blood_free(at, count * 4)
    }
    if (!before) return
    // After all meshes, which they need.
    for (const [slot, words, old] of spaces) {
      if (!at) prepare()
      const now = draw(words, old)
      all.set(slot, now)
      pictures[slot] = now.texture
    }
    gl.bindVertexArray(null)
    gl.useProgram(before[0])
    gl.bindBuffer(gl.ARRAY_BUFFER, before[1])
    gl.activeTexture(gl.TEXTURE0)
  }
}
