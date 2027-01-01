// The translation that a browser offers. It changes the texts of the page, which nobody sees, because the app draws its
// own. So as soon as the browser has changed one, this shows it every text of the app, each in an element of its own, and
// hands the app what became of them. The app draws them and lays itself out again. See packages/flodd/core/semantics/said.blood.
import { ORDER } from "./numbers.js"

const APART = "\u001e"
const MOST = 2000 // texts that are kept, so that one that comes back needs no new translation

// `root` holds the elements of reader.js. An element there knows as `said` what was written into it.
export function translation({ e, app, lend, ask, root }) {
  let box = null
  const known = new Map() // a text of the app: its element
  const source = new Map() // a translated text: the text of the app
  const bytes = text => new TextEncoder().encode(text)
  const say = (old, now) => lend(bytes(old), (h, hn) => lend(bytes(now), (b, bn) => e.fl_answer(app, ORDER.said, 0, h, hn, b, bn)))
  // The element that holds what changed.
  const holder = (record, within) => {
    let el = record.target
    while (el && el !== within && el.said === undefined) el = el.parentNode
    return el === within ? null : el
  }

  const start = new MutationObserver(records => {
    if (!records.some(r => { const el = holder(r, root); return el && el.textContent !== el.said })) return
    start.disconnect()
    // An app without this part stays as it is.
    if (!say("", "")) { document.documentElement.translate = false; return }
    root.translate = false
    box = document.createElement("div")
    box.setAttribute("aria-hidden", "true")
    // Some browsers translate only what is in the window.
    box.style.cssText = "position:fixed;inset:0;overflow:hidden;opacity:0;pointer-events:none;z-index:-1"
    root.after(box)
    changed.observe(box, { subtree: true, childList: true, characterData: true })
    ask()
  })
  const wait = () => start.observe(root, { subtree: true, childList: true, characterData: true })

  const changed = new MutationObserver(records => {
    const els = new Set(records.map(r => holder(r, box)).filter(el => el && el.now !== el.textContent))
    if (!els.size) return
    for (const el of els) {
      el.now = el.textContent
      source.set(el.now, el.said)
      say(el.said, el.now)
    }
    // The browser went back to the original.
    if ([...known.values()].every(el => el.now === el.said)) {
      say("", "")
      changed.disconnect()
      box.remove()
      known.clear()
      source.clear()
      root.translate = true
      box = null
      wait()
    }
    ask()
  })
  wait()

  // The texts of the screen, some of them translated already.
  return all => {
    if (!box) return
    for (const text of new TextDecoder().decode(all).split(APART)) {
      const said = source.get(text) ?? text
      if (known.has(said) || !/\p{L}/u.test(said)) continue
      const el = document.createElement("p")
      el.style.cssText = "position:absolute;top:0;left:0;margin:0;font-size:1px"
      el.textContent = el.said = el.now = said
      known.set(said, el)
      box.append(el)
    }
    for (const [said, el] of known) {
      if (known.size <= MOST) break
      known.delete(said)
      source.delete(el.now)
      el.remove()
    }
  }
}
