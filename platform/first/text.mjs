// The texts of a screen as plain HTML, for search engines and for people without JavaScript. It comes from what the app
// tells a screen reader, in a window so high that nothing has to be scrolled.
import { ROLE } from "../web/numbers.js"

const WORDS = [ROLE.text, ROLE.status, ROLE.cell, ROLE.head, ROLE.alert]
const WIDTH = 1000, HEIGHT = 16000
const ABOUT = 155 // letters that search engines show below a title

export const safe = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")

// `href` turns an address of the app into one of the page, and `names` are the files of its pictures. Answers the HTML, the title, a description, what the app says that the page is
// about, and the addresses of the app that it links to.
export function pageText(open, address, href, names) {
  const app = open(address, WIDTH, HEIGHT), entries = app.entries(), pictures = app.pictures(names), links = new Set()
  const target = to => {
    if (!to.startsWith("#")) return /^(https?|mailto|tel):/i.test(to) ? to : null
    links.add(to.slice(1))
    return href(to.slice(1))
  }
  const link = (to, name) => { const url = target(to); return url === null ? safe(name) : `<a href="${safe(url)}">${safe(name)}</a>` }
  const holds = (a, b) => a !== b && a.role === ROLE.text && b.role === ROLE.link && a.inside === b.inside && b.y >= a.y - 1 && b.y <= a.y + a.h && a.label.includes(b.label)

  // A heading can be all one link, which is the entry after it.
  const heads = (a, b) => a?.role === ROLE.heading && b?.role === ROLE.link && a.inside === b.inside && a.label === b.label

  let html = "", about = "", top = null, titles = 0
  for (const [i, e] of entries.entries()) {
    if (!e.label || heads(entries[i - 1], e)) continue
    const next = entries[i + 1]
    if (e.role === ROLE.heading) { const level = titles++ ? 2 : 1; html += `\n<h${level}>${heads(e, next) ? link(next.content, e.label) : safe(e.label)}</h${level}>` }
    else if (WORDS.includes(e.role)) {
      // The links of a paragraph follow it as entries of their own.
      let rest = e.label, words = ""
      for (const l of entries.filter(l => holds(e, l))) {
        const at = rest.indexOf(l.label)
        if (at < 0) continue
        words += safe(rest.slice(0, at)) + link(l.content, l.label)
        rest = rest.slice(at + l.label.length)
      }
      words += safe(rest)
      // Texts beside each other are one line.
      if (top && WORDS.includes(top.role) && top.inside === e.inside && Math.abs(top.y - e.y) < 1) html = html.replace(/<\/p>$/, () => ` ${words}</p>`)
      else html += `\n<p>${words}</p>`
      if (!about && titles && e.label.length > 40) about = e.label
    }
    // The build knows what the file is called in the website. A page with the app has the texts, but never shows them, so nothing is loaded for them.
    else if (pictures.has(e.id)) {
      const file = pictures.get(e.id), src = /^https?:/i.test(file) ? file : `picture:${file}`
      html += `\n<p><img src="${safe(src)}" alt="${safe(e.label)}" width="${Math.round(e.w)}" height="${Math.round(e.h)}" loading="lazy" style="max-width:100%;height:auto"></p>`
    }
    else if (e.role === ROLE.image) html += `\n<p>${safe(e.label)}</p>`
    else if (e.role === ROLE.link && !entries.some(p => holds(p, e))) html += `\n<p>${link(e.content, e.label)}</p>`
    top = e
  }
  if (about.length > ABOUT) about = about.slice(0, about.lastIndexOf(" ", ABOUT)) + " …"
  return { html: html.trim(), title: app.title ?? "", about, data: app.about(), links: [...links] }
}
