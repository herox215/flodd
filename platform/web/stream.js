// Answers in pieces, for packages/flodd/extras/device/stream.blood.
import { asked, headers } from "./fetch.js"
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

DEVICE[ORDER.stream] = ({ ms, name, head, body }, done) => {
  const stop = new AbortController()
  let quiet = false, late = false, clock
  const wait = () => { clearTimeout(clock); clock = setTimeout(() => { late = true; stop.abort() }, ms) }
  const hangUp = () => { quiet = true; clearTimeout(clock); stop.abort() }
  const say = (code, bytes, head, more) => { if (!quiet) done(code, bytes, head, more) }
  const go = async () => {
    let ready
    try { ready = asked(name, head, body, stop.signal) } catch (err) {
      console.warn("request refused:", err.message)
      return say(RESULT.refused)
    }
    try {
      wait()
      const reply = await fetch(ready)
      say(reply.status, undefined, headers(reply), hangUp)
      const from = reply.body?.getReader()
      for (let piece; from && !(piece = await from.read()).done; ) { wait(); say(RESULT.piece, piece.value, "", hangUp) }
      say(RESULT.done)
    } catch { say(late ? RESULT.timeout : RESULT.offline) }
    clearTimeout(clock)
  }
  go()
  return hangUp
}
