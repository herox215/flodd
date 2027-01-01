// Sounds, for the order SOUND of packages/flodd/extras/device/gear.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

DEVICE[ORDER.sound] = ({ name, head, body }, done) => {
  const [volume, from, loops] = head.split("\n").map(Number)
  const own = body.length ? URL.createObjectURL(new Blob([body])) : ""
  const audio = new Audio(own || new URL(name, document.baseURI))
  const stop = () => { audio.onended = audio.onerror = null; audio.pause(); URL.revokeObjectURL(own) }
  const over = (code, bytes) => { stop(); done(code, bytes) }
  audio.volume = volume / 100
  audio.loop = !!loops
  audio.currentTime = from / 1000
  audio.onended = () => over(RESULT.done, new Uint8Array(0))
  audio.onerror = () => over(navigator.onLine ? RESULT.refused : RESULT.offline)
  audio.play().catch(err => { if (err.name === "NotAllowedError") over(RESULT.refused) })
  return stop
}
