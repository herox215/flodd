// Where the device is, for the order PLACE of packages/flodd/host/embed_work.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

DEVICE[ORDER.place] = ({ ms: exact }, done) => {
  if (!navigator.geolocation) return done(RESULT.refused)
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => done(RESULT.done, new Uint8Array(new Float64Array([coords.latitude, coords.longitude, coords.accuracy]).buffer)),
    ({ code }) => done([RESULT.dismissed, RESULT.missing, RESULT.timeout][code - 1]),
    { enableHighAccuracy: !!exact, timeout: 20000, maximumAge: exact ? 0 : 60000 })
}
