// The requests of `Work.fetch` in packages/flodd/core/app/work.blood and of `Ui.web_image`: order 1.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

// The request that an order means. It throws for one that no page may send.
export function asked(url, head, body, signal) {
  const [method, ...lines] = head.split("\n"), target = new URL(url, location.href)
  if (!/^https?:$/.test(target.protocol)) throw new TypeError(`${target.protocol} is not supported`)
  const headers = lines.map(l => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])
  return new Request(target, { method, headers, body: body.length ? body : undefined, signal })
}

export const headers = reply => [...reply.headers].map(([k, v]) => `${k}: ${v}`).join("\n")

DEVICE[ORDER.fetch] = ({ ms, name: url, head, body }, done) => {
  const stop = new AbortController()
  let late = false, over = false
  const limit = setTimeout(() => { late = true; stop.abort() }, ms)
  const end = (...result) => { clearTimeout(limit); if (!over) done(...result) }
  let ready
  try { ready = asked(url, head, body, stop.signal) } catch (err) {
    console.warn("request refused:", err.message)
    return end(RESULT.refused)
  }
  fetch(ready)
    .then(async reply => [reply.status, new Uint8Array(await reply.arrayBuffer()), headers(reply)])
    .catch(() => [late ? RESULT.timeout : RESULT.offline])
    .then(result => end(...result))
  return () => { over = true; clearTimeout(limit); stop.abort() }
}
