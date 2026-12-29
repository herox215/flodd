// Measures and draws the words that the app's own font cannot, such as emoji, Arabic or Hindi, with the fonts of the
// system. packages/flodd/embed_words.blood describes the bytes.
const LOOK = { bold: 1, back: 2, openLeft: 4, openRight: 8, system: 16 }, MAY_BREAK = 0x80000000
const TALLEST = 4096
// Scripts without spaces between their words, and scripts whose letters join.
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u1950-\u1aad]/
const JOINING = /[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufefe]/

// Most apps need none of this on their first screen, so nothing happens before `load`. Its promise ends when words can
// be measured and drawn, and `ready` answers true from then on.
export function systemWords(regular, bold) {
  let paint, letters, loading
  const prepare = async () => {
    // The app's fonts come first, for a letter of theirs with an accent they lack.
    const own = [[regular, "400"], [bold, "700"]].map(([bytes, weight]) => new FontFace("flodd-app", bytes, { weight }).load())
    for (const font of await Promise.allSettled(own)) if (font.value) document.fonts.add(font.value)
    letters = new Intl.Segmenter(undefined, { granularity: "grapheme" })
    paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  }
  let speech
  const use = ({ size, flags }) => {
    paint.font = `${flags & LOOK.bold ? 700 : 400} ${size}px ${flags & LOOK.system ? "" : "flodd-app, "}system-ui, sans-serif`
    paint.direction = flags & LOOK.back ? "rtl" : "ltr"
    paint.textAlign = "left"
  }

  function* entries(body) {
    const view = new DataView(body.buffer, body.byteOffset, body.length)
    for (let at = 0; at < body.length; ) {
      const [size, flags, x0, x1, n] = [view.getFloat32(at, true), ...[4, 8, 12, 16].map(i => view.getInt32(at + i, true))]
      at += 20 + n
      yield { size, flags, x0, x1, text: new TextDecoder().decode(body.subarray(at - n, at)) }
    }
  }

  const bytesOf = text => {
    let n = 0
    for (const c of text) n += c < "\x80" ? 1 : c < "\u0800" ? 2 : c.length === 1 ? 3 : 4
    return n
  }

  function measure(body) {
    const out = []
    for (const entry of entries(body)) {
      use(entry)
      const { text } = entry
      const all = paint.measureText(text)
      const parts = [...letters.segment(text)]
      const cuts = new Set()
      if (UNSPACED.test(text)) {
        speech ??= new Intl.Segmenter(undefined, { granularity: "word" })
        for (const { index } of speech.segment(text)) cuts.add(index)
      }
      // The joiner keeps the last letter of a part in the shape it has inside the word.
      const joiner = JOINING.test(text) ? "\u200d" : ""
      const marks = []
      let at = 0, x = 0
      if (parts.length > 1) for (const { index, segment } of parts) {
        if (index) x = Math.min(all.width, Math.max(x, paint.measureText(text.slice(0, index) + joiner).width))
        marks.push([at + (index && cuts.has(index) ? MAY_BREAK : 0), x])
        at += bytesOf(segment)
      }
      out.push({ all, marks })
    }
    const bytes = new Uint8Array(out.reduce((n, o) => n + 16 + o.marks.length * 8, 0))
    const view = new DataView(bytes.buffer)
    let to = 0
    const number = n => { view.setUint32(to, n, true); to += 4 }
    const length = n => { view.setFloat32(to, n, true); to += 4 }
    for (const { all, marks } of out) {
      length(all.width)
      length(all.actualBoundingBoxAscent)
      length(all.actualBoundingBoxDescent)
      number(marks.length)
      for (const [first, x] of marks) { number(first); length(x) }
    }
    return bytes
  }

  // Draws the pieces below each other and reads them all at once, because reading is what takes time.
  function sheet(pieces, w, h) {
    if (paint.canvas.width < w || paint.canvas.height < h) {
      paint.canvas.width = Math.max(paint.canvas.width, w)
      paint.canvas.height = Math.max(paint.canvas.height, h)
    }
    paint.clearRect(0, 0, w, h)
    for (const p of pieces) {
      use(p)
      paint.save()
      paint.beginPath()
      paint.rect(0, p.y, p.w, p.h)
      paint.clip()
      paint.fillText(p.text, -p.left, p.y + p.up)
      paint.restore()
    }
    const pixels = paint.getImageData(0, 0, w, h).data
    for (const p of pieces) {
      const mask = new Uint8Array(p.w * p.h)
      let colored = false
      for (let y = 0, i = 0; y < p.h; y++) {
        for (let x = 0, at = (p.y + y) * w * 4; x < p.w; x++, at += 4) {
          mask[i++] = pixels[at + 3]
          // Letters are drawn in black.
          if (pixels[at] | pixels[at + 1] | pixels[at + 2]) colored = true
        }
      }
      p.colored = colored
      p.bytes = mask
      if (!colored) continue
      p.bytes = new Uint8Array(p.w * p.h * 4)
      for (let y = 0, i = 0; y < p.h; y++) {
        for (let x = 0, at = (p.y + y) * w * 4; x < p.w; x++, at += 4, i += 4) {
          const a = pixels[at + 3]
          for (let k = 0; k < 3; k++) p.bytes[i + k] = (pixels[at + k] * a + 127) / 255
          p.bytes[i + 3] = a
        }
      }
    }
  }

  function draw(body) {
    const pieces = []
    let some = [], w = 0, h = 0
    for (const p of entries(body)) {
      use(p)
      const box = paint.measureText(p.text)
      p.left = p.flags & LOOK.openLeft ? Math.min(p.x0, Math.floor(-box.actualBoundingBoxLeft) - 1) : p.x0
      const right = p.flags & LOOK.openRight ? Math.max(p.x1, Math.ceil(box.actualBoundingBoxRight) + 1) : p.x1
      p.up = Math.max(0, Math.ceil(box.actualBoundingBoxAscent) + 1)
      p.w = Math.max(1, right - p.left)
      p.h = Math.max(1, p.up + Math.ceil(box.actualBoundingBoxDescent) + 1)
      if (some.length && h + p.h > TALLEST) { sheet(some, w, h); some = []; w = h = 0 }
      p.y = h
      h += p.h
      w = Math.max(w, p.w)
      some.push(p)
      pieces.push(p)
    }
    if (some.length) sheet(some, w, h)
    const bytes = new Uint8Array(pieces.reduce((n, p) => n + 20 + p.bytes.length, 0))
    const view = new DataView(bytes.buffer)
    let to = 0
    for (const p of pieces) {
      for (const n of [p.w, p.h, p.left, -p.up, p.colored ? 1 : 0]) { view.setInt32(to, n, true); to += 4 }
      bytes.set(p.bytes, to)
      to += p.bytes.length
    }
    return bytes
  }

  return { measure, draw, ready: () => !!paint, load: () => loading ??= prepare() }
}
