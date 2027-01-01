// What the pages of packages/flodd/extras/device/talk.blood say to the app and hear from it. They are in the guests of views.js.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const said = []
let ear
const hear = () => {
  if (!ear || !said.length) return
  const done = ear, { origin, data } = said.shift()
  ear = null
  done(RESULT.done, new TextEncoder().encode(data), `From: ${origin}`)
}
const guests = () => [...DEVICE.canvas.parentNode.querySelectorAll("iframe")]
addEventListener("message", ev => {
  // Anyone can send this window something, such as an extension or the page that opened it.
  if (typeof ev.data !== "string" || !guests().some(p => p.contentWindow === ev.source)) return
  said.push(ev)
  hear()
})
DEVICE[ORDER.talk] = ({ ms, name, body }, done) => {
  if (ms) {
    const to = new URL(name, document.baseURI).origin
    for (const p of guests()) p.contentWindow.postMessage(new TextDecoder().decode(body), to)
    return
  }
  ear = done
  hear()
  return () => { if (ear === done) ear = null }
}
