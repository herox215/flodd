// The mouse for a game alone, for packages/flodd/extras/device/caught.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const MOUSE_LINE = 33 // as in host.js
const MOUSE_RESTS = 1500, MOUSE_AGAIN = 100 // ms. After Escape a browser gives the mouse to nobody for a while, so the wish waits.
const MOUSE_BITS = [1, 4, 2, 8, 16] // of the buttons in the order of `button`
let mouseFreed = -MOUSE_RESTS

DEVICE[ORDER.catch] = (_, done) => {
  const { canvas } = DEVICE
  // A phone has none, and iPhones do not know the call.
  if (!canvas.requestPointerLock || !matchMedia("(any-pointer: fine)").matches) return done(RESULT.refused)
  let caught = false, buttons = 0, timer, why
  const tell = (x, y, wheel) => done(RESULT.piece, new Uint8Array(new Float32Array([x, y, wheel, buttons]).buffer), "", stop)
  // Nothing of it reaches the rest of the page. Fingers still do.
  const heard = ev => {
    if (!caught || (ev.pointerType && ev.pointerType !== "mouse")) return
    ev.stopPropagation()
    if (ev.cancelable && !ev.type.startsWith("pointer")) ev.preventDefault()
    const bit = MOUSE_BITS[ev.button]
    if (ev.type === "mousemove") { if (ev.movementX || ev.movementY) tell(ev.movementX, ev.movementY, 0) }
    else if (ev.type === "wheel") tell(0, 0, ev.deltaY * [1, MOUSE_LINE, innerHeight][ev.deltaMode])
    else if (ev.type === "mousedown") { buttons |= bit; tell(0, 0, 0) }
    else if (ev.type === "mouseup" && buttons & bit) { buttons ^= bit; tell(0, 0, 0) }
  }
  const changed = () => {
    if (document.pointerLockElement !== canvas) { if (caught) { mouseFreed = performance.now(); end(RESULT.dismissed) }; return }
    if (caught) return
    // What the mouse pressed and what it was on is over. Its number is 0 or 1, by the browser.
    for (const pointerId of [0, 1]) canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId, pointerType: "mouse" }))
    canvas.dispatchEvent(new PointerEvent("pointerleave"))
    caught = true
    tell(0, 0, 0)
  }
  const ask = () => { why = {}; canvas.requestPointerLock()?.catch?.(err => { why = err }) }
  const failed = () => {
    if (performance.now() - mouseFreed < MOUSE_RESTS) { timer = setTimeout(ask, MOUSE_AGAIN); return }
    // The reason comes after the event. A page in a frame that may not do it has a SecurityError, which is for good.
    timer = setTimeout(() => { console.warn("the mouse is not caught:", why.message); end(why.name === "SecurityError" ? RESULT.refused : RESULT.dismissed) })
  }
  const all = [["pointerlockchange", changed], ["pointerlockerror", failed]]
  for (const type of ["pointerdown", "pointermove", "pointerup", "mousedown", "mousemove", "mouseup", "click", "auxclick", "contextmenu", "wheel"]) all.push([type, heard])
  const stop = () => {
    clearTimeout(timer)
    for (const [type, hears] of all) document.removeEventListener(type, hears, true)
    caught = false
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  const end = code => { stop(); done(code) }
  for (const [type, hears] of all) document.addEventListener(type, hears, { capture: true, passive: false })
  if (document.pointerLockElement === canvas) changed(); else ask()
  return stop
}
