// What `flodd serve FOLDER --pace` puts before a built app: every five seconds it says how long the pictures took. No app has it in itself.
(() => {
  const EVERY = 5000, raf = window.requestAnimationFrame.bind(window), now = () => performance.now()
  const empty = () => ({ script: new Map, chip: [], between: [], calls: 0, faces: 0, bytes: 0 })
  let all = empty(), last = 0, since = now()
  // Several parts of an app may ask for the same picture.
  window.requestAnimationFrame = f => raf(t => {
    const from = now()
    try { f(t) } finally { all.script.set(t, (all.script.get(t) ?? 0) + now() - from) }
  })
  if (navigator.serviceWorker) navigator.serviceWorker.register = async () => {}

  const gl = window.WebGL2RenderingContext?.prototype
  const hear = (name, note) => {
    const call = gl?.[name]
    if (call) gl[name] = function (...a) { const said = call.apply(this, a); note(a, said); return said }
  }
  const size = (data, count) => count ? count * (data.BYTES_PER_ELEMENT ?? 1) : data?.byteLength ?? 0
  const drew = (corners, times = 1) => { all.calls++; all.faces += corners / 3 * times }
  hear("drawArrays", a => drew(a[2]))
  hear("drawElements", a => drew(a[1]))
  hear("drawArraysInstanced", a => drew(a[2], a[3]))
  hear("drawElementsInstanced", a => drew(a[1], a[4]))
  hear("bufferData", a => { all.bytes += size(a[1], a[4]) })
  hear("bufferSubData", a => { all.bytes += size(a[2], a[4]) })
  hear("texImage2D", a => { all.bytes += size(a[8]) })
  hear("texSubImage2D", a => { all.bytes += size(a[8]) })
  // Flodd asks the chip itself how long a space took, where the browser lets it.
  hear("getQueryParameter", (a, said) => { if (a[1] === 0x8866 && said) all.chip.push(said / 1e6) })

  const mean = list => list.reduce((a, b) => a + b, 0) / list.length, ms = v => `${v.toFixed(2)} ms`, whole = v => Math.round(v).toLocaleString("en")
  function tell() {
    const script = [...all.script.values()].sort((a, b) => a - b), n = script.length, usual = [...all.between].sort((a, b) => a - b)[all.between.length >> 1]
    // Nothing moved, or nobody saw it.
    if (n < 10 || document.hidden) return
    const parts = [`${(n / (now() - since) * 1000).toFixed(1)} pictures a second, ${all.between.filter(b => b > usual * 1.5).length} late`,
      `script ${ms(mean(script))}, slowest 1 % ${ms(mean(script.slice(Math.floor(n * 0.99))))}`]
    if (all.chip.length) parts.push(`chip ${ms(mean(all.chip))}`)
    if (all.calls) parts.push(`${whole(all.calls / n)} calls with ${whole(all.faces / n)} faces and ${whole(all.bytes / n / 1024)} KB`)
    parts.push(`${Math.round(innerWidth * devicePixelRatio)} x ${Math.round(innerHeight * devicePixelRatio)}`)
    fetch("/pace", { method: "POST", body: parts.join(" | ") }).catch(() => {})
  }
  raf(function beat(t) {
    if (last) all.between.push(t - last)
    last = t
    if (now() - since > EVERY) { tell(); all = empty(); since = now() }
    raf(beat)
  })
})()
