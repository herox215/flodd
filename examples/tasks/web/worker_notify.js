// A part of the website's worker sw.js: shows the app after a tap on one of its notifications, see note.js.
addEventListener("notificationclick", ev => {
  const address = ev.notification.data
  ev.notification.close()
  ev.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(all => {
    const page = all.find(c => c.url.startsWith(registration.scope))
    if (!page) return clients.openWindow(registration.scope + (address && "#" + encodeURI(address)))
    page.postMessage(address)
    return page.focus()
  }))
})
