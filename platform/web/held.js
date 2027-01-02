// What is held on the keyboard and on gamepads, for packages/flodd/core/input/held.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const KEY_SIGNS = { Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Backquote: "`", Comma: ",", Period: ".", Slash: "/" }
// The place of the key, so that W A S D lie together on every keyboard.
const keyOf = code => KEY_SIGNS[code] ?? code.match(/^(?:Key|Digit|Numpad|Arrow)([A-Z0-9]|Up|Down|Left|Right|Enter)$/)?.[1]
  ?? code.match(/^(Shift|Control|Alt)(Left|Right)$|^(Space|Enter|Escape|Tab|Backspace|Delete|F\d+)$/)?.slice(1).find(Boolean)
// In the order of the standard mapping of a browser.
const PAD_BUTTONS = "A B X Y L R L2 R2 Select Start L3 R3 Up Down Left Right Home".split(" ")
const TREMBLE = 15 // percent in which a stick may tremble

DEVICE[ORDER.controls] = (_, done) => {
  const down = new Map()
  let said, asked = 0
  const stick = (x = 0, y = 0) => Math.hypot(x, y) * 100 < TREMBLE ? "0 0" : `${Math.round(x * 100)} ${Math.round(y * -100)}`
  const pads = () => {
    // A page that is embedded may not be allowed to ask.
    try { return [...navigator.getGamepads?.() ?? []].filter(p => p?.connected) } catch { return [] }
  }
  const tell = () => {
    const lines = [[...new Set(down.values())].join(" ")]
    const found = pads()
    // A page behind another window hears no more of them, and what was held then would stay.
    for (const { index, axes, buttons, mapping } of document.hasFocus() ? found : []) {
      const pulled = i => Math.round((buttons[i]?.value ?? 0) * 100)
      // One that the browser does not know may have a button at the back there, which rests at -1, and the eye would turn for ever.
      const look = mapping === "standard" ? stick(axes[2], axes[3]) : stick()
      lines.push([index, stick(axes[0], axes[1]), look, pulled(6), pulled(7), ...PAD_BUTTONS.filter((_, i) => buttons[i]?.pressed)].join(" "))
    }
    const all = lines.join("\n")
    if (all !== said) done(RESULT.piece, new TextEncoder().encode(said = all), "", stop)
    return found.length
  }
  // Nobody says when a button is pressed, so it is looked up for each picture, and only while there is a gamepad.
  const look = now => {
    asked = tell() ? requestAnimationFrame(look) : 0
    DEVICE.after(now)
  }
  const plugged = () => { asked ||= requestAnimationFrame(look) }
  const drop = () => { down.clear(); tell() }
  const hidden = () => { if (document.hidden) drop() }
  const pressed = ev => {
    const name = keyOf(ev.code)
    if (!name || ev.isComposing || ev.target.matches?.("input, textarea, [contenteditable]")) return
    // A Mac never says when a key goes up beside Command.
    if (ev.metaKey) return drop()
    if (!ev.repeat) { down.set(ev.code, name); tell() }
    if (ev.ctrlKey || ev.altKey || /^(Tab|Enter|Escape|F\d+)$/.test(name)) return
    ev.preventDefault()
    ev.stopPropagation()
  }
  const lifted = ev => { if (ev.key === "Meta") drop(); else if (down.delete(ev.code)) tell() }
  const all = [[document, "keydown", pressed], [document, "keyup", lifted], [document, "visibilitychange", hidden], [window, "blur", drop], [window, "gamepadconnected", plugged]]
  const stop = () => {
    cancelAnimationFrame(asked)
    for (const [target, event, heard] of all) target.removeEventListener(event, heard, true)
  }
  for (const [target, event, heard] of all) target.addEventListener(event, heard, true)
  look()
  return stop
}
//#ifdef RUMBLE

DEVICE[ORDER.rumble] = ({ ms: how }) => {
  const part = at => (how >>> at & 127) / 100
  navigator.getGamepads?.()[how >>> 27]?.vibrationActuator?.playEffect?.("dual-rumble", { duration: how & 8191, strongMagnitude: part(20), weakMagnitude: part(13) }).catch(() => {})
}
//#endif
