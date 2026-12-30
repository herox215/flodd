// A part of the website's worker sw.js: a push becomes a notification, unless the person looks at the app and it takes them itself, see push.js.
const heard = (page, push) => new Promise(done => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = ev => done(ev.data)
  setTimeout(done, 1000)
  page.postMessage({ push }, [port2])
})
addEventListener("push", ev => ev.waitUntil((async () => {
  const push = ev.data?.text() ?? ""
  const page = (await clients.matchAll({ type: "window", includeUncontrolled: true })).find(c => c.url.startsWith(registration.scope) && c.visibilityState === "visible")
  if (page && await heard(page, push)) return
  const { title, text, address = "", tag = "push" } = JSON.parse(push)
  if (title) await registration.showNotification(title, { body: text, tag, data: address })
})()))
