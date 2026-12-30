// Ties the browser's Back and Forward buttons, its address line and its tabs to the app. The history holds one entry for
// each Back press the app can use, so Back on the first screen leaves the page as usual. The app's address is the
// part of the URL after "#", which works on any server. An address that has a page of its own is a real path instead.
const PART = "flodd"

// `back` tells the app about one press. `paths` lists the addresses with a page of their own, see platform/first/pages.mjs,
// and is null for a website with only one. Call `sync` with the app's count after each frame.
export function pages(back, paths) {
  const home = paths && new URL(".", document.baseURI)
  const at = () => window.history.state?.[PART]
  const decoded = text => { try { return decodeURI(text) } catch { return text } }
  const address = () => {
    const part = decoded(location.hash.slice(1))
    if (part || !paths) return part
    return decoded(location.pathname.slice(home.pathname.length)).replace(/(^|\/)index\.html$/, "").replace(/\/$/, "")
  }
  // The URL of an address.
  const link = to => {
    if (paths) return new URL(paths.includes(to) ? encodeURI(to) + (to && "/") : "#" + encodeURI(to), home).href
    return to ? new URL("#" + encodeURI(to), location.href).href : location.pathname + location.search
  }
  // Entries of this page behind the current one. A reload keeps those of the last visit.
  let entries = at() ?? 0, moving = false, wanted = 0
  let shown = null, visitor = null, fresh = true
  // The app has not yet heard which address it was started with, so the history stays as it is.
  let greeting = false

  const url = () => shown === null ? location.href : link(shown)
  const mark = (how, n) => window.history[how]({ ...window.history.state, [PART]: n }, "", url())

  const settle = () => {
    if (moving || greeting) return
    if (entries > wanted) {
      moving = true
      window.history.go(wanted - entries)
      return
    }
    try {
      while (entries < wanted) mark("pushState", ++entries)
      // A link with "#" to an address with a page also becomes its path.
      if (shown !== null && (shown !== address() || (paths?.includes(shown) && location.hash))) mark("replaceState", entries)
    } catch {
      // Some embedded pages have no history. The app's own buttons still work.
      moving = true
    }
  }
  const tell = () => {
    const to = visitor
    visitor = null
    greeting = false
    to(address())
  }

  // Entries without a number are new ones, so the first gets its own.
  try { if (at() === undefined) mark("replaceState", 0) } catch { /* see settle */ }

  window.addEventListener("popstate", () => {
    const from = entries, now = at()
    // An address that was typed, or a link inside the page, makes an entry without a number.
    entries = now ?? from + 1
    if (moving) moving = false
    else if (entries < from) {
      // The next frame answers with the new count.
      for (let n = from; n > entries; n--) back()
      return
    }
    else if (visitor && (now === undefined || entries > from)) {
      shown = null
      if (now === undefined) mark("replaceState", entries)
      return tell()
    }
    // Nobody wants to know where Forward leads, so this goes back again.
    settle()
  })
  return {
    link,
    sync(count) { wanted = count; settle() },
    // The next `sync` writes the address, because only then is it known whether it belongs to a new entry.
    show(address, title) {
      shown = address
      if (title) document.title = title
    },
    // Calls `to` with the address that a person opened: the first time with the one of the start, later with the next.
    visit(to) {
      visitor = to
      if (!fresh) return
      fresh = false
      greeting = true
      tell()
    },
  }
}
