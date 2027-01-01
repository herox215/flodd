// The camera until it sees a code, for the order SCAN of packages/flodd/host/embed_work.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

// The module of packages/scanner. Only browsers without a reader of their own load it, such as Safari and Firefox.
const READER = "/*SCANNER*/"
const FORMATS = ["qr_code", "ean_13", "ean_8", "upc_a"]
const WIDEST = 1280, TEXT = 8192

// Answers a function that reads the code in the current picture of a video.
async function codeReader() {
  try {
    const known = await BarcodeDetector.getSupportedFormats()
    if (FORMATS.every(f => known.includes(f))) {
      const own = new BarcodeDetector({ formats: FORMATS })
      return async video => {
        const [code] = await own.detect(video)
        // Written as EAN-13, as the module does it.
        return code && (code.format === "upc_a" ? "0" : "") + code.rawValue
      }
    }
  } catch { /* the browser has none */ }
  const { instance: { exports: e } } = await WebAssembly.instantiate(await (await fetch(READER)).arrayBuffer())
  e.__wasm_call_ctors?.()
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  let at = 0, size = 0
  return video => {
    const part = Math.min(1, WIDEST / Math.max(video.videoWidth, video.videoHeight))
    const w = pen.canvas.width = video.videoWidth * part, h = pen.canvas.height = video.videoHeight * part
    pen.drawImage(video, 0, 0, w, h)
    const { data, width, height } = pen.getImageData(0, 0, pen.canvas.width, pen.canvas.height), n = width * height
    if (n > size) {
      if (at) e.blood_free(at, size + TEXT)
      at = e.blood_alloc(n + TEXT, 16) >>> 0
      size = n
    }
    const gray = new Uint8Array(e.memory.buffer, at, n)
    for (let i = 0; i < n; i++) gray[i] = (data[4 * i] + 2 * data[4 * i + 1] + data[4 * i + 2]) >> 2
    const len = e.fl_scan(at, n, width, height, at + size, TEXT)
    return new TextDecoder().decode(new Uint8Array(e.memory.buffer, at + size, len))
  }
}

DEVICE[ORDER.scan] = async ({ name, head }, done) => {
  const [box, video, hint, close] = ["dialog", "video", "p", "button"].map(tag => document.createElement(tag))
  box.style = "position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; border: 0; padding: 0; background: #000"
  video.style = "width: 100%; height: 100%; object-fit: cover"
  hint.style = "position: absolute; inset: auto 0 calc(96px + env(safe-area-inset-bottom)); margin: 0 24px; text-align: center; color: #fff; font: 18px/1.4 system-ui; text-shadow: 0 0 6px #000"
  close.style = "position: absolute; inset: auto 0 calc(28px + env(safe-area-inset-bottom)); width: fit-content; min-height: 48px; margin: auto; padding: 0 28px; border: 0; border-radius: 24px; background: #fff; color: #000; font: 600 17px system-ui"
  video.muted = video.playsInline = true
  hint.textContent = head
  close.textContent = name
  box.append(video, hint, close)
  document.body.append(box)
  let open = true
  const stop = () => video.srcObject?.getTracks().forEach(track => track.stop())
  const end = (code, text = "") => {
    if (!open) return
    open = false
    stop()
    box.close()
    box.remove()
    done(code, new TextEncoder().encode(text))
  }
  close.onclick = box.onclose = () => end(RESULT.dismissed) // also Escape, and Back on Android
  box.showModal()
  try {
    const reader = codeReader()
    reader.catch(() => {}) // told below
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: WIDEST } } })
    if (!open) return stop() // closed while the browser asked
    await video.play()
    const read = await reader
    while (open) {
      const text = await read(video)
      if (text) end(RESULT.done, text)
      else await new Promise(next => setTimeout(next, 80))
    }
  } catch (err) {
    if (open) console.warn("no scan:", err.message)
    end(err.name === "NotAllowedError" ? RESULT.dismissed : RESULT.refused)
  }
}
