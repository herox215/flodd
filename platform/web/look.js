// Draws the layers of looks, see packages/flodd/extras/look/look_gpu.blood: gradients, soft shadows and borders. Only an app with `Ui.look` has this.
import { DEVICE } from "./jobs.js"

DEVICE.looks = (gl, link, boxes) => {
  const program = link(`/*LOOK_VERT*/`, `/*LOOK_FRAG*/`), layout = gl.createVertexArray()
  let view
  // Draws `count` boxes from `first` on and leaves the state of WebGL as it was, but for the texture of the picture. `more` sets what else the program needs.
  return (first, count, before, picture, more) => {
    if (!view) {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("the shaders of looks do not link")
      view = gl.getUniformLocation(program, "u_view")
      gl.useProgram(program)
      gl.uniform1i(gl.getUniformLocation(program, "u_picture"), 1)
    }
    if (picture) gl.bindTexture(gl.TEXTURE_2D, picture)
    gl.useProgram(program)
    gl.uniform2f(view, gl.into.width, gl.into.height)
    more?.(program)
    gl.bindVertexArray(layout)
    gl.bindBuffer(gl.ARRAY_BUFFER, boxes)
    for (let at = 0; at < 6; at++) {
      gl.enableVertexAttribArray(at)
      gl.vertexAttribDivisor(at, 1)
      if (at < 2) gl.vertexAttribIPointer(at, 4, gl.UNSIGNED_INT, 96, first * 32 + at * 16)
      else gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 96, first * 32 + at * 16)
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count / 3)
    gl.bindVertexArray(null)
    gl.useProgram(before)
  }
}
