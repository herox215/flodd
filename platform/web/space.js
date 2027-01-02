// Draws each space, see packages/flodd/extras/space/space_gpu.blood, into a texture of its own, which then lies on the page like a picture. Only an
// app with `Ui.space` has this, and what stands between `//#ifdef` and `//#endif` only one with that part as well.
import { DEVICE } from "./jobs.js"

DEVICE.space = (gl, core, link, done, redraw) => {
  // Solids, those that move on their own, those of them that do all of it at once, those with bones, crowds, and solids that the chip turns, see `Shape.loose` in
  // packages/flodd/extras/space/space.blood. The same six draw the picture of the light, and all of them come once for corners that lie where they are, once for blocks with three sides, once for caps, once for shapes that the app built and once for those with flat sides, see `Mesh.seen` in packages/flodd/extras/space/space_mesh.blood.
  const SWARMS = 1, FULL = 2, HELD = 3, CROWDS = 4, TURNED = 5, CASTS = 6, SEEN = 12, HEAD = 16
  const all = new Map(), shared = `/*SOLID_VERT*/`, vert = `/*SPACE_VERT*/`, frag = `/*SPACE_FRAG*/`, programs = [], at = []
  // Whether a space can go right into the canvas. Only then the programs know of the page.
  let samples
  const sampled = () => samples ??= gl.getParameter(gl.SAMPLES)
  // A program is built when the first solid needs it.
  const build = which => {
    if (!programs[which]) {
      const cast = which % SEEN >= CASTS, part = which % CASTS, seen = Math.floor(which / SEEN)
      const constants = `\nconst bool CAST = ${cast}, HELD = ${part === HELD}, FULL = ${part === FULL}, TURNED = ${part === TURNED}, PAGED = ${sampled() > 0};\nconst int SEEN = ${seen};\n#define ACROSS ${seen === 1 || seen === 4 ? "flat" : ""}\n#define INKED ${seen === 3 ? "" : "flat"}\n`
      let source = part === SWARMS || part === FULL ? `/*SWARM_VERT*/` : vert
//#ifdef CROWDS
      if (part === CROWDS) source = `/*CROWD_VERT*/`
//#endif
      const [first, ...rest] = [source, frag].map((text, k) => text.trim().replace("\n", constants + (k ? "" : shared + "\n")))
      programs[which] = link(first, ...rest)
    }
    return programs[which]
  }
  // It gets the numbers of a space once for each picture.
  const use = which => {
    const program = build(which)
    if (!at[which]) {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("the shaders of spaces do not link")
      gl.useProgram(program)
      for (const [unit, name] of [[3, "depths"], [4, "bones"], [5, "mirror"], [6, "picture"]]) gl.uniform1i(gl.getUniformLocation(program, "u_" + name), unit)
      at[which] = Object.fromEntries(["lens", "sun", "air", "frame", "time", "cover", "to", "shade", "more", "pass", "eye", "page", "edge"].map(name => [name, gl.getUniformLocation(program, "u_" + name)]))
    }
    gl.useProgram(program)
    const to = at[which]
    if (to.told === scene) return
    to.told = scene
    gl.uniform3fv(to.lens, scene.lens)
    gl.uniform3fv(to.sun, scene.sun)
    gl.uniform2fv(to.air, scene.air)
    gl.uniformMatrix4x3fv(to.to, false, scene.shade.subarray(0, 12))
    gl.uniform4fv(to.shade, scene.shade.subarray(12))
    gl.uniform4fv(to.page, scene.page)
//#ifdef LIT
    gl.uniform4fv(to.more, scene.more)
    gl.uniform3fv(to.eye, scene.eye)
    gl.uniform1i(to.pass, scene.pass)
//#endif
  }
  const show = link(...[`/*SHOW_VERT*/`, `/*SHOW_FRAG*/`].map(text => text.trim()))
  let view
//#ifdef BLOOM
  const blur = link(...[`/*BLUR_VERT*/`, `/*BLUR_FRAG*/`].map(text => text.trim()))
//#endif
  let scene, bodies, pages, early
  const away = new Set() // the places of spaces whose programs the driver still builds
  // The space of the last picture without a texture of full size, as it went right into the page, see goes_direct in platform/gpu/space.h, or was drawn
  // coarser. For a chip that is too slow, spaces are that while they move, by the rule of platform/gpu/share.h.
  let held, share = 1, step = 0, slow = 0, rest = 0, waits = 0, query, drew, straight = 0
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2")
  const tell = busy => {
    slow = busy > 1e9 / 60 ? slow + 1 : Math.max(slow - 1, 0)
    if (slow >= 20) {
      slow = 0
      if (step === 2) return
      step++
      rest = waits = Math.min(waits * 2 || 300, 18000)
    } else if (step && --rest <= 0) {
      step--
      rest = waits
    }
  }
  const CLEAR = Array(12).fill(0), AT_ONCE = 0, LATER = 1, AGAIN = 2
  // A pair of buffers with four samples a pixel for the spaces, for what their mirrors show and for what glows in them.
  const rooms = [], WHOLE = 0, MIRRORED = 1, GLOW = 2
  const prepare = () => {
    bodies = gl.createBuffer()
  }
  const field = (at, size, type, normal, step, offset) => {
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, size, type, normal, step, offset)
  }
  // What a corner of the mesh `m` gets from its solid. That it does so stays with the mesh, and only where the numbers lie is another place for each run.
  const once = (m, at) => {
    if (m.on >> at & 1) return
    m.on |= 1 << at
    gl.enableVertexAttribArray(at)
    gl.vertexAttribDivisor(at, 1)
  }
  const each = (m, at, size, type, normal, step, offset) => {
    once(m, at)
    gl.vertexAttribPointer(at, size, type, normal, step, offset)
  }
  const numbers = (m, at, size, step, offset) => {
    once(m, at)
    gl.vertexAttribIPointer(at, size, gl.UNSIGNED_INT, step, offset)
  }
  const mesh = words => {
    const [, corners, count, extras] = words, layout = gl.createVertexArray(), parts = [gl.createBuffer(), gl.createBuffer()]
    let end = 4 + corners * 7 + count, wide = gl.UNSIGNED_INT
    gl.bindVertexArray(layout)
    gl.bindBuffer(gl.ARRAY_BUFFER, parts[0])
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, parts[1])
//#ifdef BUILT
    // See `Mesh.build` in packages/flodd/extras/space/built.blood.
    if ((extras >> 2 & 7) === 3) {
      const from = 4 + corners * 4
      end = from + count
      if (corners <= 65536) {
        wide = gl.UNSIGNED_SHORT
        end = from + (count + 1 >> 1)
      }
      gl.bufferData(gl.ARRAY_BUFFER, words.subarray(4, from), gl.STATIC_DRAW)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, words.subarray(from, end), gl.STATIC_DRAW)
      field(0, 3, gl.SHORT, true, 16, 0)
      field(1, 4, gl.INT_2_10_10_10_REV, true, 16, 8)
      field(2, 4, gl.UNSIGNED_BYTE, true, 16, 12)
    } else
//#endif
    {
      const faces = words.slice(4 + corners * 7, end)
      // The last corner of a face has what the whole face takes. Most chips beneath a browser want that first, and turning it round costs time in each picture.
      if (early === undefined) {
        early = gl.getExtension("WEBGL_provoking_vertex")
        early?.provokingVertexWEBGL(early.FIRST_VERTEX_CONVENTION_WEBGL)
      }
      if (early) for (let i = 0; i < count; i += 3) faces.set([faces[i + 2], faces[i], faces[i + 1]], i)
      gl.bufferData(gl.ARRAY_BUFFER, words.subarray(4, 4 + corners * 7), gl.STATIC_DRAW)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW)
      field(0, 3, gl.FLOAT, false, 28, 0)
      field(1, 3, gl.FLOAT, false, 28, 12)
      field(2, 4, gl.UNSIGNED_BYTE, true, 28, 24)
    }
    if (extras & 3) {
      parts.push(gl.createBuffer())
      gl.bindBuffer(gl.ARRAY_BUFFER, parts[2])
      gl.bufferData(gl.ARRAY_BUFFER, words.subarray(end), gl.STATIC_DRAW)
      if (extras & 1) field(12, 2, gl.FLOAT, false, 8, 0)
      if (extras & 2) {
        const from = extras & 1 ? corners * 8 : 0
        gl.enableVertexAttribArray(13)
        gl.vertexAttribIPointer(13, 4, gl.UNSIGNED_BYTE, 8, from)
        field(14, 4, gl.UNSIGNED_BYTE, true, 8, from + 4)
      }
    }
    return { layout, count, parts, extras, wide }
  }
  // The solids that move on their own stay with the chip. Those that come anew in each picture keep their buffer.
  const swarm = (words, old) => {
    if (!old?.parts || old.layout) { drop(old); old = { parts: [gl.createBuffer()] } }
    gl.bindBuffer(gl.ARRAY_BUFFER, old.parts[0])
    gl.bufferData(gl.ARRAY_BUFFER, words.subarray(HEAD), gl.STATIC_DRAW)
    return old
  }
  // With a `texture` the solids are drawn right into that, with one sample a pixel.
  const room = (which, w, h, texture) => {
    const r = rooms[which] ??= { frame: gl.createFramebuffer(), parts: [gl.createRenderbuffer(), gl.createRenderbuffer()] }
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.frame)
    if (r.w === w && r.h === h && r.texture === texture) return
    Object.assign(r, { w, h, texture })
    for (const [i, format, part] of [[0, gl.RGBA8, gl.COLOR_ATTACHMENT0], [1, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      if (texture && !i) { gl.framebufferTexture2D(gl.FRAMEBUFFER, part, gl.TEXTURE_2D, texture, 0); continue }
      gl.bindRenderbuffer(gl.RENDERBUFFER, r.parts[i])
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, texture ? 0 : 4, format, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, part, gl.RENDERBUFFER, r.parts[i])
    }
  }
  // Something with a texture of this size and what draws into it: `old` if it fits.
  const canvas = (old, w, h) => {
    if (old?.w === w && old.h === h) return old
    drop(old)
    const texture = gl.createTexture(), target = gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, name, value)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { texture, target, w, h }
  }
//#ifdef SURFACES
  // Puts a picture on the solids that come next. One that lies on a surface for the first time gets its halves. Asking the texture for them would
  // stop the page in Safari until the chip has all before it.
  let repeat
  const halved = new WeakSet()
  // The picture that lies on the runs already: a world has hundreds of runs under one, and a browser checks each call.
  let lies
  const coverWith = (place, color, to) => {
    if (to.ink !== (place ? -1 : color)) {
      to.ink = place ? -1 : color
      gl.uniform4f(to.cover, (color & 255) / 255, (color >> 8 & 255) / 255, (color >> 16 & 255) / 255, place ? 1 : 0)
    }
    if (!place || lies === pages[place - 1]) return
    if (!repeat) {
      repeat = gl.createSampler()
      gl.samplerParameteri(repeat, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.samplerParameteri(repeat, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.bindSampler(6, repeat) // the unit 2 belongs to behind.js, whose copies have no halves for it
    }
    const picture = lies = pages[place - 1]
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, picture)
    if (!picture || halved.has(picture)) return
    gl.generateMipmap(gl.TEXTURE_2D)
    halved.add(picture)
  }
//#endif
  // Where the numbers of a run's swarm are, if it has one, and the program that draws the run.
  const swarmAt = (words, last) => HEAD + words[3] * 4 + (last & 0x7fff) * 16 - 16
  const kind = (mesh, last, home, old) => (last & 0x7fff ? home === 0xffffffff ? TURNED : old ? CROWDS : SWARMS + (last >> 15 & 1) : mesh.extras & 2 && HELD) + (mesh.extras >> 2 & 7) * SEEN
  // Whether the driver has the programs for the first `count` solids of a space, and with `cast` those for their depths. It gets those that it lacks, and
  // builds them beside the page.
  const built = (words, count, cast) => {
    let ready = true
    for (let i = 0; i < count; i++) {
      const [slot, , , last] = words.subarray(HEAD + i * 4), [home, old] = words.subarray(swarmAt(words, last) + 13), which = cast + kind(all.get(slot), last, home, old)
      if (!at[which] && !done(build(which))) ready = false
    }
    return ready
  }
//#ifdef LAMPS
  const EDGES = [1e9, 0.25, 0.354, 0.5, 0.7072, 1, 1.4143, 2] // see `Mesh.longest_edge`
//#endif
  // Draws all solids, or with `cast` only how far the opaque ones are, from the eye or from the light. The bit `unseen` of a run says that nobody there sees it.
  const drawRuns = (words, cast, unseen) => {
    let now, group = 0
//#ifdef SURFACES
    lies = 0
//#endif
    for (let i = 0, run = HEAD; i < (cast ? words[10] : words[3]); i++, run += 4) {
      const first = words[run + 1], count = words[run + 2], last = words[run + 3]
      if (count >>> unseen & 1) continue // see NOT_SEEN in packages/flodd/extras/space/swarm.blood
      const m = all.get(words[run]), next = last & 0x7fff, long = last >> 15 & 1, from = swarmAt(words, last), home = words[from + 13], old = words[from + 14], loose = next && home === 0xffffffff, which = cast + kind(m, last, home, old)
      if (i === words[10]) {
        gl.enable(gl.BLEND) // which does what `page` is for
        scene = { ...scene, page: CLEAR }
        now = undefined
      }
      gl.bindVertexArray(m.layout)
      if (which !== now) use(which)
      if (next && (which !== now || next !== group)) {
        const frame = new Float32Array(words.buffer, words.byteOffset + from * 4, 13)
        gl.uniformMatrix4x3fv(at[which].frame, false, frame.subarray(0, 12))
        gl.uniform1f(at[which].time, frame[12])
      }
      now = which
      group = next
//#ifdef LAMPS
      const rim = m.extras >> 5 & 7
      if (!cast && at[which].rim !== rim) gl.uniform1f(at[which].edge, EDGES[at[which].rim = rim])
//#endif
//#ifdef SURFACES
      if (!cast) coverWith(last >>> 16, m.extras >>> 8, at[which])
//#endif
//#ifdef CROWDS
      if (next && old) {
        m.source = undefined
        gl.bindBuffer(gl.ARRAY_BUFFER, all.get(home).parts[0])
        each(m, 3, 3, gl.FLOAT, false, 20, first * 20)
        each(m, 7, 4, gl.UNSIGNED_BYTE, true, 20, first * 20 + 12)
        each(m, 8, 2, gl.UNSIGNED_BYTE, true, 20, first * 20 + 16)
        for (const [step, place, turn] of [[old, 4, 5], [words[from + 15], 6, 9]]) {
          gl.bindBuffer(gl.ARRAY_BUFFER, all.get(step - 1).parts[0])
          each(m, place, 3, gl.FLOAT, false, 20, first * 20)
          each(m, turn, 4, gl.SHORT, true, 20, first * 20 + 12)
        }
      } else
//#endif
      {
        const source = next && !loose ? all.get(home).parts[0] : bodies
        // Most runs lie where they did in the picture before, and always where the light saw them.
        if (m.source !== source || m.first !== first || m.long !== long) {
          m.source = source
          m.first = first
          m.long = long
          gl.bindBuffer(gl.ARRAY_BUFFER, source)
          if (source !== bodies) {
            const size = long ? 92 : 72, from = first * 4
            for (let k = 0; k < 4; k++) numbers(m, 3 + k, 4, size, from + k * 16)
            numbers(m, 7, long ? 4 : 2, size, from + 64)
            if (long) numbers(m, 8, 3, size, from + 80)
          } else {
            for (let k = 0; k < 3; k++) each(m, 3 + k, 4, gl.FLOAT, false, 64, first * 64 + k * 16)
            numbers(m, 6, 4, 64, first * 64 + 48)
          }
        }
      }
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.wide, 0, count & 0x3fffffff)
    }
  }
//#ifdef DEPTHS
  // Draws only how far the solids are, so that the chip then lights nothing that another solid hides, see space_depths.blood. Phones with Android have
  // chips that look for that on their own, as their makers say.
  const drawDepths = words => {
    if (words[2] & 1 && scene.pass !== GLOW && !navigator.userAgent.includes("Android") && built(words, words[10], CASTS)) {
      const lit = scene
      scene = { ...lit, shade: lit.shade.slice() }
      scene.shade[12] = -1 // see solid.vert
      gl.colorMask(false, false, false, false)
      gl.enable(gl.POLYGON_OFFSET_FILL)
      gl.polygonOffset(1, 4) // a little further than they are, or they would hide themselves
      drawRuns(words, CASTS, 31)
      gl.disable(gl.POLYGON_OFFSET_FILL)
      gl.colorMask(true, true, true, true)
      scene = lit
    }
  }
//#endif
//#ifdef FIGURES LAMPS
  let bones
  const loadBones = rows => {
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D, bones ??= gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 192, rows.length / 768, 0, gl.RGBA, gl.FLOAT, rows)
  }
//#endif
//#ifdef SHADE
  // Draws the picture of the light and leaves it for the solids to look at.
  let depths, light, side = 0
  const drawLight = words => {
    gl.activeTexture(gl.TEXTURE3)
    gl.bindFramebuffer(gl.FRAMEBUFFER, light ??= gl.createFramebuffer())
    if (side !== words[13]) {
      side = words[13]
      gl.deleteTexture(depths ?? null)
      gl.bindTexture(gl.TEXTURE_2D, depths = gl.createTexture())
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, side, side)
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]])
        gl.texParameteri(gl.TEXTURE_2D, name, value)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depths, 0)
    }
    gl.bindTexture(gl.TEXTURE_2D, null) // nobody may read what is drawn
    gl.viewport(0, 0, side, side)
    gl.disable(gl.CULL_FACE) // a sheet is dark behind whichever side it shows
    gl.clear(gl.DEPTH_BUFFER_BIT)
    drawRuns(words, CASTS, 30)
    gl.enable(gl.CULL_FACE)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, depths)
  }
//#endif
  // Draws the solids into a canvas. `more` are the numbers of the effects.
  const drawPass = (to, words, pass, more) => {
    scene = { ...scene, pass, eye: pass === MIRRORED ? more.subarray(52, 55) : [0, 0, 0] }
    // Waves break what a mirror shows, so nobody sees steps at its edges. Without samples, what glows would jump as its edge moves from pixel to pixel.
    const rough = pass === MIRRORED && more[21]
    room(pass, to.w, to.h, rough ? to.texture : undefined)
    gl.frontFace(pass === MIRRORED ? gl.CCW : gl.CW) // the picture stands on its head, and what a mirror shows goes round the other way
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.disable(gl.BLEND)
    gl.viewport(0, 0, to.w, to.h)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
//#ifdef DEPTHS
    drawDepths(words)
//#endif
    drawRuns(words, 0, 31)
    gl.enable(gl.BLEND)
//#ifdef SPRAYS
    if (sprays.length) drawSprays(pass, more)
//#endif
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    if (rough) return gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT])
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.target)
    gl.blitFramebuffer(0, 0, to.w, to.h, 0, 0, to.w, to.h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
//#ifdef BLOOM
    // Laid on here it costs each pixel once, and before the samples were put together each of them.
    if (pass === WHOLE && words[15]) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      drawBlur(glow, 0, 0, Math.sqrt(more[51]))
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    }
//#endif
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT])
  }
//#ifdef SPRAYS
  // Draws what flies over the solids, which hide it but are not hidden by it. Each has 40 numbers.
  let spray, sprays, bare
  const drawSprays = (pass, more) => {
    if (!spray) {
      spray = { program: link(...[`/*SPRAY_VERT*/`, `/*SPRAY_FRAG*/`].map(text => text.trim())) }
      for (const name of ["spray", "more", "lens", "mist", "pass"]) spray[name] = gl.getUniformLocation(spray.program, "u_" + name)
    }
    gl.useProgram(spray.program)
    gl.uniform4fv(spray.more, more)
    gl.uniform3fv(spray.lens, scene.lens)
    gl.uniform1f(spray.mist, scene.air[1])
    gl.uniform1i(spray.pass, pass)
    gl.bindVertexArray(bare ??= gl.createVertexArray())
    gl.disable(gl.CULL_FACE)
    gl.depthMask(false)
    for (let i = 0; i < sprays.length; i += 40) {
      gl.uniform4fv(spray.spray, sprays.subarray(i, i + 40))
      // Light on light never gets brighter than white.
      gl.blendFuncSeparate(gl.ONE, sprays[i + 33] ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprays[i + 23])
    }
    gl.depthMask(true)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }
//#endif
//#ifdef BLOOM
  let glow, other, steps, empty
  const drawBlur = (from, dx, dy, much) => {
    steps ??= ["from", "step", "much"].map(name => gl.getUniformLocation(blur, "u_" + name))
    gl.useProgram(blur)
    gl.uniform1i(steps[0], 5)
    gl.uniform2f(steps[1], dx, dy)
    gl.uniform1f(steps[2], much)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, from.texture)
    gl.bindVertexArray(empty ??= gl.createVertexArray())
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  // Draws what glows and spreads it, to the sides and then up and down.
  const drawGlow = (words, more) => {
    const w = words[15] >>> 16, h = words[15] & 65535
    glow = canvas(glow, w, h)
    other = canvas(other, w, h)
    gl.bindTexture(gl.TEXTURE_2D, null) // nobody may read what is drawn
    drawPass(glow, words, GLOW, more)
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER, other.target)
    drawBlur(glow, 1 / w, 0, 1)
    gl.bindFramebuffer(gl.FRAMEBUFFER, glow.target)
    drawBlur(other, 0, 1 / h, 1)
  }
//#endif
//#ifdef MIRRORS
  let seen
//#endif
  // Draws a space into its texture. LATER does all but that, for `lay`, and AGAIN draws one that the chip has the solids of already.
  const draw = (words, old, when) => {
    const fine = when === AT_ONCE && words[2] >>> 31 ? share : 1, [, both] = words, w = Math.ceil((both >>> 16) * fine), h = Math.ceil((both & 65535) * fine), near = Math.abs(new Float32Array(words.buffer, words.byteOffset + 8, 1)[0]), [focus, x, y, z, sky, mist] = new Float32Array(words.buffer, words.byteOffset + 16, 6)
    // The numbers for shadows, then the bones, then the effects, then the solids.
    const after = HEAD + words[3] * 4 + words[11] * 16, rows = after + (words[13] ? 16 : 0), effects = rows + words[12] * 12, start = effects + words[14]
    const floats = (from, to) => new Float32Array(words.buffer, words.byteOffset + from * 4, to - from)
    if (when !== AGAIN) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bodies)
      gl.bufferData(gl.ARRAY_BUFFER, words.subarray(start), gl.STREAM_DRAW)
    }
    // From here on with numbers of its own, as `lay` needs them when those of the core are gone.
    if (when === LATER || fine < 1) held = words = words.slice(0, start)
    const now = when === LATER ? old ?? {} : canvas(old, w, h), more = words[14] ? floats(effects, effects + 120) : new Float32Array(120)
    more[22] = 1 / w // of the picture that is drawn
    more[23] = 1 / h
//#ifdef SPRAYS
    sprays = words[14] ? floats(effects + 120, start) : []
//#endif
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.disable(gl.BLEND)
    const shade = words[13] ? floats(after, rows) : new Float32Array(16)
    scene = { lens: [focus * h / w, focus, near], sun: [x, y, z], air: [sky, mist], shade, more, eye: [0, 0, 0], pass: WHOLE, page: CLEAR }
//#ifdef FIGURES LAMPS
    if (words[12]) loadBones(floats(rows, effects))
//#endif
//#ifdef SHADE
    if (words[13]) drawLight(words)
//#endif
    gl.activeTexture(gl.TEXTURE5)
//#ifdef BLOOM
    if (words[15]) drawGlow(words, more)
//#endif
//#ifdef MIRRORS
    gl.activeTexture(gl.TEXTURE5)
    if (more[20] > 0) {
      seen = canvas(seen, w + 1 >> 1, h + 1 >> 1)
      gl.bindTexture(gl.TEXTURE_2D, null)
      drawPass(seen, words, MIRRORED, more)
      gl.activeTexture(gl.TEXTURE5)
      gl.bindTexture(gl.TEXTURE_2D, seen.texture)
    }
//#endif
    if (when !== LATER) drawPass(now, words, WHOLE, more)
    // What is on the page before the space comes first, and it is flat.
    gl.enable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return now
  }
  const drop = one => {
    if (!one) return
    if (one.target) { // the buffers are large
      room(WHOLE, 1, 1)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
    gl.deleteTexture(one.texture ?? null)
    gl.deleteFramebuffer(one.target ?? null)
    gl.deleteVertexArray(one.layout ?? null)
    for (const part of one.parts ?? []) gl.deleteBuffer(part)
  }
  // Whether a space needs no texture. `boxAt` answers the numbers of a box. An app with a mirror or a glow has a canvas without samples, see screen.js.
  // Answers what the shaders need to know of the page: nothing, or its colour above and below and how far a pixel is between them, as `ui.shaded` draws
  // strips from one to the other.
  const goesDirect = (steps, slot, words, boxAt) => {
    let first, leaf, cut
    for (let i = 0; i < steps.length; i += 4) {
      const [op, place, from, size] = steps.subarray(i, i + 4), here = op === 2 && place === slot
      // Glass copies the canvas. A leaf, which comes before the page, and a part of the page are no reason, as long as the space is not in them.
      if (op === 5 || here && (first !== undefined || leaf || cut)) return
      if (here) first = from
      if (op === 6) leaf = place !== 0xffffffff
      if (op === 8) cut = size
    }
    if (first === undefined || !sampled()) return
    const box = boxAt(first), low = v => v & 65535, high = v => v >>> 16, number = at => new Float32Array(words.buffer, words.byteOffset + at * 4, 1)[0]
    if (box[0] !== box[2] || box[1] !== box[3] || box[4] >>> 24 !== 255 || box[6] || box[7] !== 3 << 16 || words[1] !== (low(box[1]) - low(box[0]) << 16 | high(box[1]) - high(box[0])) >>> 0) return
    let light
//#ifdef SPRAYS
    const over = HEAD + words[3] * 4 + words[11] * 16 + (words[13] ? 16 : 0) + words[12] * 12 + words[14]
    for (let i = over - words[14] + 120; i < over; i += 40) light ||= words[i + 33]
//#endif
    // What fades in the mist shows the page, so the shaders have to know that.
    if (!number(9) && !light) return CLEAR
    const all = boxAt(0, first), middle = i => (high(all[i * 8]) + high(all[i * 8 + 1])) / 2, part = (i, by) => all[i * 8 + 4] >>> by & 255, last = first - 1
    let i = first, end = high(box[1])
    do {
      const at = --i * 8
      if (i < 0 || low(all[at]) > low(box[0]) || low(all[at + 1]) < low(box[1]) || high(all[at + 1]) < end || part(i, 24) !== 255 || all[at + 6] || all[at + 7]) return
      end = high(all[at])
    } while (end > high(box[0]))
    const long = middle(last) - middle(i) || 1, half = i + last >> 1, t = (middle(half) - middle(i)) / long
    // Light adds to each colour of the page here, and to what is in a texture as a whole. Nobody sees that on a page that is almost black.
    if (light && (all[i * 8 + 4] | all[last * 8 + 4]) & 0xe0e0e0) return
    if ([0, 8, 16].some(by => Math.abs(part(i, by) * (1 - t) + part(last, by) * t - part(half, by)) > 2)) return
    return [...[i, last].flatMap(n => [0, 8, 16, 24].map(by => part(n, by) / 255)), (gl.into.height - middle(i)) / long, -1 / long, 0, 0]
  }
  // Reads what comes before the solids, which tells the programs, and leaves the last word of that, so that the core keeps all.
  const ask = (slot, at) => {
    const { e, app } = core
    // The memory can move with each call.
    const load = n => { e.fl_load(app, slot, at, n); return new Uint32Array(e.memory.buffer, at, n) }
    const [, , , runs, , , , , , , , swarms] = load(HEAD)
    const words = load(HEAD + runs * 4 + swarms * 16 - 1), lit = built(words, runs, 0)
    return (!words[13] || built(words, words[10], CASTS)) && lit
  }
  // Does the steps that concern spaces before the page is drawn, and leaves the state of WebGL as it was.
  const space = (steps, pictures, load, boxAt) => {
    const { e, app } = core
    pages = pictures
//#ifdef SURFACES
    // Pictures can lie on solids, so they are there before those are drawn.
    gl.activeTexture(gl.TEXTURE1)
    for (let i = 0; i < steps.length && steps[i] < 2; i += 4) {
      const [op, slot, w, h] = steps.subarray(i, i + 4)
      if (op && !h) continue
      drop(all.get(slot))
      if (all.delete(slot)) pictures[slot] = null
      if (op) load(slot, w, h)
      else { gl.deleteTexture(pictures[slot] ?? null); pictures[slot] = null }
      steps[i] = 3 // nothing left to do
    }
    gl.activeTexture(gl.TEXTURE0)
//#endif
    const spaces = []
    let before
    away.clear()
    if (timer && !query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query = gl.createQuery())
    const keep = () => before ??= [gl.getParameter(gl.CURRENT_PROGRAM), gl.getParameter(gl.ARRAY_BUFFER_BINDING), gl.activeTexture(gl.TEXTURE1)]
    if (held) {
      // It is still there and nothing in it moved, so it gets a full texture now, which serves all pictures that follow.
      let gone
      for (let i = 0; i < steps.length && steps[i] !== 2; i += 4) gone ||= steps[i + 1] === held.slot
      if (!gone) {
        keep()
        const now = draw(held, all.get(held.slot), AGAIN)
        all.set(held.slot, now)
        pictures[held.slot] = now.texture
      }
      held = undefined
    }
    for (let i = 0; i < steps.length; i += 4) {
      const [op, slot, count, height] = steps.subarray(i, i + 4), old = all.get(slot)
      if (op === 3) continue
      if (op > 1) break
      // A place goes from a picture to a space and back, and whoever had it lets go of its texture.
      const other = height || count >>> 31 // a picture or an effect
      if (old && (!op || other)) { drop(old); all.delete(slot); pictures[slot] = null }
      if (!op || other) continue
      steps[i] = 3 // nothing left to do
      keep()
      if (!old) gl.deleteTexture(pictures[slot] ?? null)
      const at = e.blood_alloc(count * 4, 16) >>> 0
      if (!at) throw new Error("out of memory")
      e.fl_load(app, slot, at, 1)
      if (new Uint32Array(e.memory.buffer, at, 1)[0] === 1) { spaces.push([slot, at, count, old]); continue }
      e.fl_load(app, slot, at, count)
      const words = new Uint32Array(e.memory.buffer, at, count)
      if (words[0]) all.set(slot, swarm(words, old))
      else { drop(old); all.set(slot, mesh(words)) }
      e.blood_free(at, count * 4)
    }
    if (!before) return
    // After all meshes, which they need.
    if (spaces.length > 1) share = 1
    for (const [slot, from, count, old] of spaces) {
      if (!bodies) prepare()
      // One that comes into view stays away while the driver builds its programs, so that nothing on the page stops for that. The core offers it
      // again until all of it is asked for.
      if (!old && !ask(slot, from)) {
        away.add(slot)
        e.blood_free(from, count * 4)
        continue
      }
      e.fl_load(app, slot, from, count)
      const words = new Uint32Array(e.memory.buffer, from, count), direct = spaces.length === 1 && (share === 1 || !(words[2] >>> 31)) && goesDirect(steps, slot, words, boxAt)
      drew ||= words[2] >>> 31 // only for one with `coarse_if_slow`, as the question for it costs time
      // Its texture is of no use then, but large, so one that goes back and forth between both ways keeps it.
      straight = direct ? straight + 1 : 0
      if (straight >= 60) drop(old)
      const now = draw(words, straight < 60 ? old : undefined, direct ? LATER : AT_ONCE)
      if (held) Object.assign(held, { slot, direct })
      all.set(slot, now)
      pictures[slot] = now.texture
      e.blood_free(from, count * 4)
    }
    if (away.size) setTimeout(redraw, 20)
    gl.bindVertexArray(null)
    gl.useProgram(before[0])
    gl.bindBuffer(gl.ARRAY_BUFFER, before[1])
    gl.activeTexture(gl.TEXTURE0)
  }
  // Draws a box with `draw` if it is nothing but a whole space, see show_space in platform/gpu/gl.c, and answers whether it was.
  space.lay = (slot, box, program, draw) => {
    if (away.has(slot)) return true
    if (held?.direct && held.slot === slot) {
      const { width: wide, height: high } = gl.into
      scene = { ...scene, lens: [scene.lens[0], -scene.lens[1], scene.lens[2]], page: held.direct } // the page stands on its feet
      gl.activeTexture(gl.TEXTURE6)
      gl.enable(gl.DEPTH_TEST)
      gl.enable(gl.CULL_FACE)
      gl.disable(gl.BLEND)
      gl.frontFace(gl.CCW)
      gl.viewport(box[0] & 65535, high - (box[1] >>> 16), held[1] >>> 16, held[1] & 65535)
      const buffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING)
//#ifdef DEPTHS
      drawDepths(held)
//#endif
      drawRuns(held, 0, 31)
      gl.enable(gl.BLEND)
//#ifdef SPRAYS
      if (sprays.length) drawSprays(WHOLE, scene.more)
//#endif
      gl.disable(gl.DEPTH_TEST)
      gl.disable(gl.CULL_FACE)
      gl.viewport(0, 0, wide, high)
      gl.bindVertexArray(null)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.activeTexture(gl.TEXTURE1)
      gl.useProgram(program)
      return true
    }
    if (!all.get(slot)?.target || box[6] || box[7] !== 3 << 16) return
    gl.useProgram(show)
    if (!view) {
      view = gl.getUniformLocation(show, "u_view")
      gl.uniform1i(gl.getUniformLocation(show, "u_picture"), 1)
    }
    gl.uniform2f(view, gl.into.width, gl.into.height)
    draw()
    gl.useProgram(program)
    return true
  }
  // Safari on phones does not tell the chip's time. There a picture took too long if it kept the next one waiting and the chip still works on it, a good while
  // after it got all of it. A mark behind a picture and the question for it both stop the page until the chip has all before it, so only late pictures get one.
  let began = 0, given = 0, late, mark
  const guess = () => {
    const now = performance.now()
    late = now - began > 20
    if (drew) tell(late && mark && now - given > 10 && gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED ? Infinity : 0)
    if (mark) gl.deleteSync(mark)
    mark = undefined
    drew = false
    began = now
  }
  // Before each picture: whether something moves in it. True when the last one has a space that is not in full and nothing moves any more.
  space.moves = moves => {
    if (!timer) guess()
    if (query?.over && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) tell(gl.getQueryParameter(query, gl.QUERY_RESULT))
      gl.deleteQuery(query)
      query = undefined
    }
    share = moves ? 1 - step / 4 : 1
    return !moves && held && !held.direct
  }
  // At the end of each picture.
  space.over = () => {
    if (late && drew) {
      mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      given = performance.now()
    }
    if (!query || query.over) return
    gl.endQuery(timer.TIME_ELAPSED_EXT)
    query.over = true
  }
  return Object.assign(space, { away })
}
