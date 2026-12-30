// Copies what is drawn so far, for glass and for layers that mix with it, as platform/gpu/behind.h does. Only an app with `Look.frosted` or
// `Ui.blend` has this.
import { DEVICE } from "./jobs.js"

DEVICE.behind = (gl, link) => {
  const program = link(`/*BEHIND_VERT*/`, `/*BEHIND_FRAG*/`), layout = gl.createVertexArray(), target = gl.createFramebuffer(), copies = []
  const uniform = name => gl.getUniformLocation(program, name)
  const smooth = () => {
    for (const [name, value] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], gl[value])
  }
  // The texture of pass `n`, bound. It keeps its size from frame to frame as long as the glass does.
  const copy = (n, w, h) => {
    const c = copies[n] ??= { texture: gl.createTexture() }
    gl.bindTexture(gl.TEXTURE_2D, c.texture)
    if (c.w !== w || c.h !== h) {
      smooth()
      // The first is only a copy, and the canvas has no opacity to copy.
      gl.texImage2D(gl.TEXTURE_2D, 0, n ? gl.RGBA8 : gl.RGB8, w, h, 0, n ? gl.RGBA : gl.RGB, gl.UNSIGNED_BYTE, null)
      Object.assign(c, { w, h })
    }
    return c.texture
  }
  // Leaves the copy on texture unit 2 and answers what tells the program of looks where it is.
  const behind = (from, to, blur, before) => {
    const x0 = from & 65535, y0 = from >>> 16, y1 = to >>> 16, halves = blur & 255, passes = halves + (blur >>> 8 && 2)
    let w = (to & 65535) - x0, h = y1 - y0
    gl.activeTexture(gl.TEXTURE2)
    copy(0, w, h)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, x0, gl.into.height - y1, w, h)
    if (passes) {
      gl.disable(gl.BLEND)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      gl.bindVertexArray(layout)
      gl.useProgram(program)
      gl.uniform1i(uniform("u_from"), 2)
      gl.uniform1f(uniform("u_sigma"), (blur >>> 8) / 4096)
      for (let n = 1; n <= passes; n++) {
        if (n <= halves) { w = w + 1 >> 1; h = h + 1 >> 1 }
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, copy(n, w, h), 0)
        gl.bindTexture(gl.TEXTURE_2D, copies[n - 1].texture)
        gl.viewport(0, 0, w, h)
        gl.uniform3i(uniform("u_how"), +(n === halves + 1), +(n === halves + 2), +(n === 1))
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      gl.bindTexture(gl.TEXTURE_2D, copies[passes].texture)
      gl.bindFramebuffer(gl.FRAMEBUFFER, gl.into.frame ?? null)
      gl.bindVertexArray(null)
      gl.viewport(0, 0, gl.into.width, gl.into.height)
      gl.enable(gl.BLEND)
      gl.useProgram(before)
    }
    gl.activeTexture(gl.TEXTURE1)
    // From a pixel of the canvas to a place in the copy. The lowest row of a plain copy is the first one.
    const sx = w << halves, sy = h << halves, spot = passes ? [1 / sx, 1 / sy, -x0 / sx, -y0 / sy] : [1 / sx, -1 / sy, -x0 / sx, y1 / sy]
    return looks => {
      gl.uniform1i(gl.getUniformLocation(looks, "u_behind"), 2)
      gl.uniform4fv(gl.getUniformLocation(looks, "u_spot"), spot)
    }
  }
  // Parts of the page with a texture of their own, see packages/flodd/leaf_gpu.blood: what follows goes into that of `slot`, or without one into
  // the window again. `start` clears that. Answers the first box that is still to draw.
  let frame
  behind.into = (slot, first, size, pictures, view, start) => {
    if (slot === 0xffffffff) {
      gl.into = gl.canvas
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      return start(first)
    }
    const width = size & 65535, height = size >>> 16 & 32767
    if (size >>> 31) {
      gl.deleteTexture(pictures[slot] ?? null)
      pictures[slot] = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, pictures[slot])
      smooth()
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    gl.into = { width, height, frame: frame ??= gl.createFramebuffer() }
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pictures[slot], 0)
    gl.bindTexture(gl.TEXTURE_2D, null) // nothing may read it while it is drawn
    gl.viewport(0, 0, width, height)
    gl.uniform2f(view, width, height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return first
  }
  // Takes away what `draw` covers.
  behind.cut = draw => {
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA)
    draw()
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }
  return behind
}
