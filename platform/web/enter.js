// Signing in, for packages/flodd/extras/device/safe.blood: a window of its own, until it is back at the address of this page.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const plain = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
const random = () => plain(crypto.getRandomValues(new Uint8Array(32)))

DEVICE[ORDER.enter] = ({ name: url }, done) => {
  // At once, because a browser opens it only in answer to a tap.
  const page = crypto.subtle && open("about:blank", "_blank", "popup,width=480,height=720")
  if (!page) return done(RESULT.refused)
  const back = location.origin + location.pathname, state = random(), verifier = random()
  crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)).then(hash => {
    page.location.href = url.replaceAll("{back}", encodeURIComponent(back)).replaceAll("{state}", state).replaceAll("{challenge}", plain(hash))
  })
  const stop = () => { clearInterval(clock); page.close() }
  const clock = setInterval(() => {
    let at = ""
    if (!page.closed) try { at = page.location.href } catch { return } // the pages of another site keep theirs to themselves
    if (!page.closed && !at.startsWith(back)) return
    stop()
    if (!at) done(RESULT.dismissed)
    else if (url.includes("{state}") && !at.includes(state)) done(RESULT.refused)
    else done(RESULT.done, new TextEncoder().encode(at), `Back: ${back}\nVerifier: ${verifier}`)
  }, 100)
  return stop
}
