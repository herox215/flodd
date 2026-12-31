// The part of a website's service worker that starts the app without a network, see "Install as an app" in docs/guide.md.
// `flodd tool page` fills in the files of the build, whose names hold a hash, and the addresses that have a page of their own.
const FILES = /*FILES*/, PAGES = /*PAGES*/
const HOME = registration.scope
const WAIT = 500 // ms for the network to answer with the page, before the stored one shows

// Any change to the website changes this script, so the browser runs this again. It loads only the files that are new.
// The page comes last: until then the stored page still has all of its files.
addEventListener("install", ev => ev.waitUntil((async () => {
  const store = await caches.open(HOME)
  await Promise.all(FILES.map(async file => await store.match(file) || store.add(file)))
  const page = await fetch(HOME, { cache: "no-cache" }), text = await page.text()
  // While a server gets a new version, the page may be of another one. The browser tries again at the next visit.
  if (!page.ok || !FILES.every(file => text.includes(file))) throw new Error("the page does not belong to these files")
  await store.put(HOME, new Response(text, { headers: page.headers }))
})()))

// Runs when no window shows the version before any more.
addEventListener("activate", ev => ev.waitUntil((async () => {
  await registration.navigationPreload?.enable()
  const store = await caches.open(HOME), keep = new Set(["", ...FILES].map(file => HOME + file))
  for (const { url } of await store.keys()) if (!keep.has(url)) await store.delete(url)
})()))

// The network decides which version starts, so nobody stays on an old one. The stored page is for no or a bad network.
async function page(ev, address) {
  const live = (async () => await ev.preloadResponse || fetch(ev.request))()
  ev.waitUntil(live.catch(() => {}))
  const got = await Promise.race([live, new Promise(done => setTimeout(done, WAIT))]).catch(() => {})
  // Firefox answers a visit without a network with a response that is an error.
  if (got && got.type !== "error" && got.status < 500) return got
  // Only the first page is stored. It knows the others by their old address.
  if (address) return Response.redirect(HOME + "#" + address)
  return await (await caches.open(HOME)).match(HOME) || live
}

addEventListener("fetch", ev => {
  const { mode, method, url } = ev.request, [path] = url.split(/[?#]/)
  if (method !== "GET" || !path.startsWith(HOME)) return
  const name = path.slice(HOME.length), address = name.replace(/\/$/, "")
  if (mode === "navigate" && PAGES.includes(address)) ev.respondWith(page(ev, address))
  else if (FILES.includes(name)) ev.respondWith(caches.open(HOME).then(s => s.match(path)).then(got => got || fetch(ev.request)))
})
