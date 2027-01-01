// Lines that stay open, for the orders SOCKET and TELL of packages/flodd/extras/device/gear.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const lines = new Map()

DEVICE[ORDER.socket] = ({ id, name }, done) => {
  let line
  try {
    line = new WebSocket(new URL(name, document.baseURI).href.replace(/^http/, "ws"))
  } catch (err) {
    console.warn("line refused:", err.message)
    done(RESULT.refused)
    return
  }
  const stop = () => { line.onopen = line.onmessage = line.onclose = null; line.close(); lines.delete(id) }
  line.binaryType = "arraybuffer"
  lines.set(id, line)
  line.onopen = () => done(101, new Uint8Array(0), "", stop)
  line.onmessage = ({ data }) => typeof data === "string" ? done(200, new TextEncoder().encode(data), "", stop) : done(202, new Uint8Array(data), "", stop)
  line.onclose = () => { lines.delete(id); done(RESULT.offline) }
  return stop
}

DEVICE[ORDER.tell] = ({ ms: id, head, body }) => {
  const line = lines.get(id)
  if (line?.readyState === WebSocket.OPEN) line.send(head ? body : new TextDecoder().decode(body))
}
