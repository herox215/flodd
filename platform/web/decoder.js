// Turns picture files into pixels with the browser's own decoders.
// It works in a worker. Some embedded pages forbid those; then it works here, between two frames.
const IDLE = 5000 // ms until the worker is given back

// Also runs in the worker, as text, so it uses nothing from outside. Answers `w` by `h` RGBA pixels with
// premultiplied alpha, or null for a damaged file.
async function decode(file, w, h) {
  try {
    // Photos come out upright. Of the other formats the core ignores the EXIF block, so the browser must too.
    const photo = file[0] > 254
    // Their colours come as they are in the file, and the first canvas multiplies them with their alpha. Else a browser rounds a WebP and a PNG each in its own way.
    let from, pen
//#ifdef SVG
    if (file.close) from = file; else
//#endif
    from = await createImageBitmap(new Blob([file]), photo ? {} : { imageOrientation: "none", premultiplyAlpha: "none" })
    if (!photo && (from.width !== w || from.height !== h)) {
      const whole = new OffscreenCanvas(from.width, from.height)
      whole.getContext("2d", { willReadFrequently: true }).drawImage(from, 0, 0)
      from = await createImageBitmap(whole)
    }
    // Halving step by step averages all pixels; one large step would skip some.
    do {
      const to = new OffscreenCanvas(Math.max(w, from.width >> 1), Math.max(h, from.height >> 1))
      pen = to.getContext("2d", { willReadFrequently: true })
      pen.drawImage(from, 0, 0, to.width, to.height)
      from = to
    } while (from.width !== w || from.height !== h)
    const pixels = pen.getImageData(0, 0, w, h).data
    for (let i = 3; i < pixels.length; i += 4) {
      const a = pixels[i]
      if (a < 255) for (let c = i - 3; c < i; c++) pixels[c] = (pixels[c] * a + 127) / 255
    }
    return new Uint8Array(pixels.buffer)
  } catch (err) {
    console.warn("a picture could not be decoded:", err.message)
    return null
  }
}

//#ifdef SVG
const SVG_REST = 8, LONGEST_REST = 250 // times as long as an SVG took to draw, and in ms
const rests = new Map() // until when an SVG rests, by the length of its file

// Waits while an SVG of this length rests, and answers whether it had to. A large one keeps the browser busy, and a window that somebody pulls at gives
// it a new size with each frame.
export async function rested(length) {
  const ms = rests.get(length) - performance.now()
  if (ms > 0) await new Promise(done => setTimeout(done, ms))
  return ms > 0
}

// An SVG as a picture with just the pixels asked for. The browser draws it here, as a worker has no documents, and `decode` does the rest.
async function drawing(file, w, h) {
  const start = performance.now()
  const root = new DOMParser().parseFromString(new TextDecoder().decode(file), "image/svg+xml").documentElement
  const seen = new Image(w, h), to = new OffscreenCanvas(w, h)
  // Without a box of its own it would keep its size and be cut off.
  if (!root.hasAttribute("viewBox")) root.setAttribute("viewBox", `0 0 ${root.width.baseVal.value || 300} ${root.height.baseVal.value || 150}`)
  root.setAttribute("width", w)
  root.setAttribute("height", h)
  seen.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: "image/svg+xml" }))
  try {
    await seen.decode()
    to.getContext("2d").drawImage(seen, 0, 0, w, h)
    return to.transferToImageBitmap()
  } finally {
    URL.revokeObjectURL(seen.src)
    const end = performance.now()
    rests.set(file.length, end + Math.min((end - start) * SVG_REST, LONGEST_REST))
  }
}
//#endif

// A name of its own, because a minifier may give the function another.
const WORKER = `const decode = ${decode}
onmessage = async ({ data: { id, file, w, h } }) => {
  const pixels = await decode(file, w, h)
  postMessage({ id, pixels }, pixels ? [pixels.buffer] : [])
}`

// The result decodes one file to `w` by `h` pixels.
export function decoder() {
  const waiting = new Map()
  let worker, blocked = false, last = 0, idle

  function finish(id, pixels) {
    const job = waiting.get(id)
    waiting.delete(id)
    if (!waiting.size) idle = setTimeout(() => { worker?.terminate(); worker = null }, IDLE)
    job?.done(pixels)
  }

  function give(id) {
    const { file, w, h } = waiting.get(id)
//#ifdef SVG
    if (file[0] === 60) {
      const then = seen => { if (waiting.has(id)) { waiting.get(id).file = seen; give(id) } }
      return drawing(file, w, h).then(then, () => then([])) // which is no picture either
    }
//#endif
    if (blocked) decode(file, w, h).then(pixels => finish(id, pixels))
    else worker.postMessage({ id, file, w, h })
  }

  function openWorker() {
    const refused = () => {
      if (blocked) return
      blocked = true
      worker?.terminate()
      worker = null
      for (const id of [...waiting.keys()]) give(id)
    }
    try {
      const url = URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" }))
      worker = new Worker(url)
      worker.onmessage = ({ data }) => finish(data.id, data.pixels)
      worker.onerror = worker.onmessageerror = refused
    } catch { refused() }
  }

  return (file, w, h) => {
    clearTimeout(idle)
    const id = ++last
    if (!blocked && !worker) openWorker()
    return new Promise(done => { waiting.set(id, { file, w, h, done }); give(id) })
  }
}
