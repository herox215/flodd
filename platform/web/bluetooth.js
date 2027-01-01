// Bluetooth Low Energy, for packages/flodd/extras/device/bluetooth.blood. The browser's own dialog finds a device, and one connection for each carries out one thing after the other.
import { CODE } from "./call.js"

const KNOWN = new Map()
// `180d` is short for a whole UUID.
const uuid = text => text.length === 4 ? parseInt(text, 16) : text

function use(device) {
  const link = { device, busy: Promise.resolve(), open: 0, follows: 0, rest: 0 }
  const settle = () => {
    clearTimeout(link.rest)
    if (!link.open && !link.follows) link.rest = setTimeout(() => device.gatt.disconnect(), 10000)
  }
  // One at a time, because a second order would fail.
  link.run = what => {
    link.open++
    clearTimeout(link.rest)
    const done = link.busy.then(what).finally(() => { link.open--; settle() })
    link.busy = done.catch(() => {})
    return done
  }
  link.follow = by => { link.follows += by; settle() }
  link.value = async name => {
    const [service, value] = name.split("/")
    const { gatt } = device
    if (!gatt.connected) await gatt.connect()
    return (await gatt.getPrimaryService(uuid(service))).getCharacteristic(uuid(value))
  }
  KNOWN.set(device.id, link)
  return link
}

const taken = view => new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice()

// Runs `what` with the value that the call names, and the bytes behind it.
async function touch(call, what) {
  const first = call.body.indexOf(10), second = call.body.indexOf(10, first + 1), text = new TextDecoder()
  const id = text.decode(call.body.subarray(0, first)), name = text.decode(call.body.subarray(first + 1, second))
  if (!navigator.bluetooth) return call.refuse()
  // After the page was opened anew, only some browsers still know the device.
  const link = KNOWN.get(id) ?? (await navigator.bluetooth.getDevices?.().catch(() => []) ?? []).filter(d => d.id === id).map(use)[0]
  if (!link) return call.missing()
  try {
    return await link.run(async () => what(await link.value(name), call.body.slice(second + 1), link))
  } catch (err) {
    console.warn("bluetooth:", err.message)
    if (err.name === "NetworkError") call.offline()
    else if (err.name === "NotFoundError") call.missing()
    else call.refuse()
  }
}

CODE.Bluetooth = {
  async find(text, call) {
    if (!navigator.bluetooth) return call.refuse()
    const all = text.split("\n")[0].split(" ").filter(Boolean).map(uuid)
    try {
      const device = await navigator.bluetooth.requestDevice(all.length ? { filters: [{ services: [all[0]] }], optionalServices: all } : { acceptAllDevices: true })
      if (!KNOWN.has(device.id)) use(device)
      call.answer(device.id, device.name ? `Name: ${device.name.replace(/\n/g, " ")}` : "")
    } catch (err) {
      if (err.name !== "NotFoundError") throw err
      call.dismiss()
    }
  },
  read: (_, call) => touch(call, async value => call.answer(taken(await value.readValue()))),
  write: (_, call) => touch(call, async (value, data) => {
    await (value.properties.write ? value.writeValueWithResponse(data) : value.writeValueWithoutResponse(data))
    call.answer("")
  }),
  async follow(_, call) {
    let over = false, stop = () => { over = true }
    call.onCancel(() => stop())
    await touch(call, async (value, _data, link) => {
      if (over) return
      const tell = () => call.more(taken(value.value))
      const lost = () => { stop(); call.offline() }
      value.addEventListener("characteristicvaluechanged", tell)
      link.device.addEventListener("gattserverdisconnected", lost)
      stop = () => {
        over = true
        stop = () => {}
        value.removeEventListener("characteristicvaluechanged", tell)
        link.device.removeEventListener("gattserverdisconnected", lost)
        link.follow(-1)
        if (link.device.gatt.connected) link.run(() => value.stopNotifications()).catch(() => {})
      }
      link.follow(1)
      try { await value.startNotifications() } catch (err) { stop(); throw err }
    })
    return call.later
  },
}
