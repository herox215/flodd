// The order of `Work.asset` in packages/flodd/extras/device/gear.blood. The page has put into DEVICE.assets where each file of the app is, or its bytes.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

DEVICE[ORDER.asset] = ({ name }, done) => {
  const file = DEVICE.assets?.[name]
  if (!file) return done(RESULT.missing)
  if (file instanceof Uint8Array) return done(RESULT.done, file)
  const stop = new AbortController()
  // Its name has a hash, so whatever the browser has is right.
  fetch(file, { signal: stop.signal, cache: "force-cache" })
    .then(async reply => { if (!reply.ok) throw new Error(reply.status); return new Uint8Array(await reply.arrayBuffer()) })
    .then(bytes => done(RESULT.done, bytes), () => { if (!stop.signal.aborted) done(RESULT.offline) })
  return () => stop.abort()
}
