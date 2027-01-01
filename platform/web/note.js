// Notifications, for the order NOTE of packages/flodd/host/embed_work.blood. Phones show them only through the worker sw.js,
// which a website has and a single file has not.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

// Planned ones by their tag, and shown ones without a worker.
const planned = new Map(), shown = new Map()
// Opens an address as a link does, but without leaving the page.
const open = address => {
  if (!address) return
  history.pushState(null, "", DEVICE.places.link(address))
  dispatchEvent(new PopStateEvent("popstate"))
}
navigator.serviceWorker?.addEventListener("message", ev => { if (typeof ev.data === "string") open(ev.data) })

async function show(tag, title, body, address) {
  const worker = await DEVICE.service && await navigator.serviceWorker.ready
  if (worker) return worker.showNotification(title, { tag, body, data: address })
  const note = new Notification(title, { tag, body })
  note.onclick = () => { focus(); note.close(); open(address) }
  shown.set(tag, note)
}

async function withdraw(tag) {
  shown.get(tag)?.close()
  shown.delete(tag)
  const worker = await DEVICE.service
  for (const note of await worker?.getNotifications({ tag }) ?? []) note.close()
}

DEVICE[ORDER.note] = async ({ name, head }, done) => {
  const [tag, when, title, ...text] = head.split("\n")
  const from = Date.now()
  clearTimeout(planned.get(tag))
  planned.delete(tag)
  if (!title) return withdraw(tag)
  // It can be taken back while the browser asks the person.
  const mark = {}
  planned.set(tag, mark)
  const post = () => show(tag, title, text.join("\n"), name)
  try {
    if (!window.Notification) return done(RESULT.refused)
    if (await Notification.requestPermission() !== "granted") return done(RESULT.dismissed)
    if (planned.get(tag) !== mark) return done(RESULT.done)
    planned.delete(tag)
    if (when) {
      const [n, month, ...rest] = when.split(" ")
      const at = month ? +new Date(n, month - 1, ...rest) : from + +n
      // A timer of a browser holds 24 days at most.
      const wait = () => {
        const left = at - Date.now()
        if (left > 0) planned.set(tag, setTimeout(wait, Math.min(left, 1e9)))
        else post().catch(err => console.warn("no notification:", err.message))
      }
      wait()
    } else await post()
    done(RESULT.done)
  } catch (err) {
    console.warn("no notification:", err.message)
    done(RESULT.refused)
  }
}
