// Pushes, for packages/flodd/extras/device/push.blood. They reach the worker sw.js, see worker_push.js, which a website has and a single file has not.
import { DEVICE } from "./jobs.js"
import { CODE } from "./call.js"

let hearing
navigator.serviceWorker?.addEventListener("message", ev => {
  if (ev.data?.push === undefined) return
  ev.ports[0].postMessage(!!hearing)
  hearing?.more(ev.data.push)
})

CODE.Push = {
  async on(key, call) {
    if (!window.Notification || !window.PushManager) return call.refuse()
    if (await Notification.requestPermission() !== "granted") return call.dismiss()
    if (!await DEVICE.service) return call.refuse()
    const { pushManager } = await navigator.serviceWorker.ready
    const old = await pushManager.getSubscription(), text = key.trim().replace(/=+$/, "")
    const known = old && btoa(String.fromCharCode(...new Uint8Array(old.options.applicationServerKey))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    // Another server needs another subscription.
    if (old && known !== text) await old.unsubscribe()
    try {
      call.answer(JSON.stringify(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: text })), "Type: application/json")
    } catch (err) {
      // The browser has no way to its own server.
      if (err.name !== "AbortError") throw err
      console.warn("no pushes:", err.message)
      call.offline()
    }
  },
  async off() {
    const worker = await DEVICE.service
    await (await worker?.pushManager.getSubscription())?.unsubscribe()
  },
  hear(_, call) {
    hearing = call
    call.onCancel(() => { if (hearing === call) hearing = null })
    return call.later
  },
}
