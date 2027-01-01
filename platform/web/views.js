// The videos, moving pictures, web pages and own views of packages/flodd/core/pictures/views.blood. They lie over the canvas, and each order says where all of them are.
import { DEVICE } from "./jobs.js"
import { ORDER, VIEW } from "./numbers.js"

const views = new Map()
let ground
// Another scheme, such as javascript:, could run code in this page.
const loads = url => { try { return /^https?:/.test(new URL(url, document.baseURI).protocol) } catch { return false } }
function drop(id) {
  views.get(id).end?.()
  views.get(id).remove()
  views.delete(id)
}
DEVICE[ORDER.views] = ({ body }) => {
  const canvas = DEVICE.canvas
  if (!ground) {
    ground = document.createElement("div")
    ground.style.cssText = "position:absolute;width:0;height:0"
    canvas.parentNode.append(ground)
    // The page of the app moves on when the wheel turns over a video.
    ground.addEventListener("wheel", ev => { if (ev.defaultPrevented) return; ev.preventDefault(); canvas.dispatchEvent(new WheelEvent("wheel", ev)) }, { passive: false })
  }
  // The canvas may have moved since the last time.
  ground.style.left = ground.style.top = "0"
  const now = ground.getBoundingClientRect(), at = canvas.getBoundingClientRect()
  ground.style.left = `${at.left - now.left}px`
  ground.style.top = `${at.top - now.top}px`
  const gone = new Set(views.keys())
  for (const line of new TextDecoder().decode(body).split("\x1e")) {
    if (!line) continue
    const [numbers, url, name] = line.split("\x1f"), [id, ...rest] = numbers.split(" ")
    const [flags, x, y, w, h, left, top, right, bottom] = rest.map(Number)
    const page = flags & VIEW.page, image = flags & VIEW.picture, plays = !!(flags & VIEW.plays)
    let el = views.get(id)
//#ifdef OWN
    // The app's own view is made for its text, and anew for another one.
    const own = flags & VIEW.own
    if (own && el && el.from !== url) { drop(id); el = undefined }
//#endif
    if (!el) {
      el = document.createElement(page ? "iframe" : image ? "img" : flags & VIEW.own ? "div" : "video")
      el.style.cssText = "position:absolute;border:0;object-fit:contain"
      if (page) el.allow = "fullscreen; geolocation; autoplay"
      else if (image) el.style.pointerEvents = "none"
      else el.playsInline = true
      views.set(id, el)
      ground.append(el)
    }
    gone.delete(id)
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`,
      clipPath: left || top || right || bottom ? `inset(${top}px ${right}px ${bottom}px ${left}px)` : "", visibility: flags & VIEW.covered ? "hidden" : "" })
//#ifdef OWN
    if (own) {
      if (!el.end) { el.from = url; el.end = DEVICE.own(el, url) }
      continue
    }
//#endif
    if (page) el.title = name
    else if (image) el.alt = name
    else {
      el.setAttribute("aria-label", name)
      el.controls = !!(flags & VIEW.controls)
      el.loop = !!(flags & VIEW.loops)
      el.muted = !!(flags & VIEW.muted)
    }
    // Setting it again would load it again.
    if (el.from !== url) { el.from = url; el.src = loads(url) ? url : "about:blank"; el.plays = false }
    if (!page && !image && el.plays !== plays) {
      el.plays = plays
      if (plays) el.play().catch(err => console.warn("the video does not start:", err.message))
      else el.pause()
    }
  }
  gone.forEach(drop)
}
