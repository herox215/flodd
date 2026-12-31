// The sensors of a phone in its browser, for ../sensors.blood. Browsers pause them by themselves while nobody sees the page.
const degree = Math.PI / 180

// How far the picture on the screen is turned, as sine and cosine.
const turned = () => { const angle = (screen.orientation?.angle ?? 0) * degree; return [Math.sin(angle), Math.cos(angle)] }

// From the sides of the device to those of the screen. A browser on a computer sends an event without numbers.
const sides = (x, y, z) => { const [sin, cos] = turned(); return x != null && [x * cos - y * sin, x * sin + y * cos, z] }

const heading = ev => {
  // Safari does not know where north is in the angles, but beside them. Below 0 the compass is not ready.
  if (ev.webkitCompassHeading != null) return ev.webkitCompassAccuracy >= 0 && [(ev.webkitCompassHeading + (screen.orientation?.angle ?? 0)) % 360]
  if (!ev.absolute || ev.alpha == null) return
  // The upper edge of the screen and the back of the device, added up, seen from above.
  const [a, b, c] = [ev.alpha, ev.beta, ev.gamma].map(n => n * degree), { sin, cos } = Math, [turnSin, turnCos] = turned()
  const east = turnSin * (cos(a) * cos(c) - sin(a) * sin(b) * sin(c)) - turnCos * cos(b) * sin(a) - cos(c) * sin(a) * sin(b) - cos(a) * sin(c)
  const north = turnSin * (sin(a) * cos(c) + cos(a) * sin(b) * sin(c)) + turnCos * cos(b) * cos(a) - sin(a) * sin(c) + cos(a) * cos(c) * sin(b)
  return [(Math.atan2(east, north) / degree + 360) % 360]
}

const follow = (kind, type, read) => async (every, call) => {
  const Kind = globalThis[type]
  if (Kind?.requestPermission && await Kind.requestPermission() !== "granted") { call.dismiss(); return call.later }
  let next = 0, late
  const hear = ev => {
    const said = read(ev)
    if (!said) return
    clearTimeout(none)
    clearTimeout(late)
    const tell = () => {
      next = Math.max(next + +every, ev.timeStamp)
      call.more(said.map(n => Math.round(n * 1000)).join(" "))
    }
    // One that comes too early waits. It may be the last for long, as when somebody puts the phone down.
    if (ev.timeStamp < next) late = setTimeout(tell, next - ev.timeStamp)
    else tell()
  }
  // A browser without the sensor says nothing at all.
  const none = setTimeout(() => { removeEventListener(kind, hear); call.missing() }, 1500)
  addEventListener(kind, hear)
  call.onCancel(() => { clearTimeout(none); clearTimeout(late); removeEventListener(kind, hear) })
  return call.later
}

export default {
  gyroscope: follow("devicemotion", "DeviceMotionEvent", ({ rotationRate: r }) => r && sides(r.alpha, r.beta, r.gamma)),
  // Safari sends it with the opposite sign.
  accelerometer: follow("devicemotion", "DeviceMotionEvent", ({ accelerationIncludingGravity: a }) => {
    const sign = navigator.vendor.startsWith("Apple") ? -1 : 1
    return a?.x != null && sides(a.x * sign, a.y * sign, a.z * sign)
  }),
  compass: follow("ondeviceorientationabsolute" in globalThis ? "deviceorientationabsolute" : "deviceorientation", "DeviceOrientationEvent", heading),
}
