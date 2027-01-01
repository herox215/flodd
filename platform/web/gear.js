// The orders of packages/flodd/extras/device/gear.blood but for sounds: any file, the clipboard, a tremble, a screen that stays on, shortcuts, and word that
// the person or the network is back.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const NOTHING = new Uint8Array(0)
// An order for one event: listens until it comes or the app does not want it any more.
const once = (target, event, wanted, done) => {
  const heard = ev => { if (wanted(ev)) { stop(); done(RESULT.done, NOTHING) } }
  const stop = () => target.removeEventListener(event, heard)
  target.addEventListener(event, heard)
  return stop
}

DEVICE[ORDER.pick] = ({ name: kinds }, done) => {
  const input = DEVICE.input = document.createElement("input") // held, or Safari may forget it while the picker is open
  input.type = "file"
  input.accept = kinds
  input.oncancel = () => done(RESULT.dismissed)
  input.onchange = () => {
    const file = input.files[0]
    file.arrayBuffer().then(b => done(RESULT.done, new Uint8Array(b), `Name: ${file.name.replaceAll("\n", " ")}\nType: ${file.type}`), () => done(RESULT.storage))
  }
  if (navigator.userActivation?.isActive === false) done(RESULT.refused)
  else input.click()
}

DEVICE[ORDER.clip] = ({ body }) => { navigator.clipboard?.writeText(new TextDecoder().decode(body)).catch(err => console.warn("not copied:", err.message)) }

DEVICE[ORDER.buzz] = ({ ms: how }) => { navigator.vibrate?.([[8], [20], [15, 60, 15], [40, 60, 40]][how]) }

// A browser lets go of the screen whenever the page is out of sight.
let awake = false, lock
const hold = async () => {
  if (!awake || document.hidden) return
  try {
    lock = await navigator.wakeLock?.request("screen")
    if (!awake) lock?.release()
  } catch (err) { console.warn("the screen may go dark:", err.message) }
}
DEVICE[ORDER.awake] = ({ ms: on }) => {
  if (awake === !!on) return
  awake = !!on
  document[awake ? "addEventListener" : "removeEventListener"]("visibilitychange", hold)
  if (awake) hold()
  else lock?.release()
}

DEVICE[ORDER.full] = async ({ ms }) => {
  try {
    if (!ms) return void (document.fullscreenElement && await document.exitFullscreen())
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
    // Computers have nothing to turn.
    if (ms & 2) await screen.orientation.lock("landscape").catch(() => {})
  } catch (err) { console.warn("no full screen:", err.message) }
}

DEVICE[ORDER.shortcuts] = ({ body }, done) => {
  const mac = /Mac|iP/.test(navigator.platform)
  const names = { ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", " ": "Space" }
  const wanted = new TextDecoder().decode(body).split("\n").filter(Boolean)
  const heard = ev => {
    const mod = mac ? ev.metaKey : ev.ctrlKey, writes = ev.target.matches?.("input, textarea, [contenteditable]")
    if (ev.isComposing || (writes && !mod && !ev.altKey)) return
    // A Cyrillic or Greek letter counts as the Latin one on its key.
    const key = names[ev.key] ?? ((ev.altKey || ev.key > "\u036f") && /^Key|^Digit/.test(ev.code) ? ev.code.slice(-1) : ev.key.length === 1 ? ev.key.toUpperCase() : ev.key)
    // A sign such as ? needs Shift on many keyboards, so it counts with and without.
    const all = shift => [mod && "Mod", ev.altKey && "Alt", shift && "Shift", key].filter(Boolean).join("+")
    const found = wanted.find(w => w === all(ev.shiftKey) || (!/^[A-Z0-9]$/.test(key) && key.length === 1 && w === all(false)))
    if (!found) return
    ev.preventDefault()
    ev.stopImmediatePropagation()
    stop()
    done(RESULT.done, new TextEncoder().encode(found))
  }
  const stop = () => document.removeEventListener("keydown", heard, true)
  document.addEventListener("keydown", heard, true)
  return stop
}

DEVICE[ORDER.returned] = (_, done) => {
  let away = document.hidden
  return once(document, "visibilitychange", () => { const back = away && !document.hidden; away ||= document.hidden; return back }, done)
}

DEVICE[ORDER.online] = (_, done) => {
  if (!navigator.onLine) return once(window, "online", () => true, done)
  done(RESULT.done, NOTHING)
}
