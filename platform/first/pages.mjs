// Writes down what a website shows before the app is there, while it is built:
//   node platform/first/pages.mjs MODULE.wasm FONTS "UNITS ABOVE BELOW" WEBSITE.json [PATHS] > PAGES.json
// The numbers are what `flodd tool piece` says of the fonts, and WEBSITE.json is what `flodd tool about APP website` says of the app.
// A list of { address, language, title, about, data, text, first, ground, preview }, where `data` is what about.blood says or null, `text` HTML with the
// texts, `pictures` the names of those that it begins with on a phone and in a wide window, `first` the ready-made picture, `ground` the
// colour of the page and `preview` a PNG for shared links.
// The first page is the start, which also has `edges`, the colours of its upper edge. With the file PATHS there is one for each address that the app links to, found by following
// the links, and for each line of the file, which may be empty: an address that no link leads to. An app with several languages has all of them once
// for each. An address that shows the same texts and title as the start is a place on it, such as a section that the app scrolls to, and stays
// behind the #. The page with the address 404 is for those that do not exist. FIRST=0 leaves out the pictures, TEXT=0 the texts.
import fs from "node:fs"
import path from "node:path"
import { AROUND } from "../web/numbers.js"
import { opener } from "./app.mjs"
import { firstPicture } from "./picture.mjs"
import { png } from "./png.mjs"
import { ground } from "./still.mjs"
import { pageText } from "./text.mjs"

const MOST = 1000 // pages
const NOWHERE = "404"
// The size of a shared picture is 1200 by 630. Half of it with pixels twice as dense has letters that can be read in a messenger.
const CARD = [600, 315, 2]
const PHONE = [390, 800]
const [module, fonts, sizes, website, list] = process.argv.slice(2)
const open = await opener(module, fs.readFileSync(fonts))
const { FIRST = "1", TEXT = "1", DEVICE = "" } = process.env
const { languages, pictures, previews } = JSON.parse(fs.readFileSync(website, "utf8"))
const files = pictures.map(file => [path.basename(file), fs.readFileSync(file)]), names = files.map(([name]) => name)
const paths = list !== undefined

// The places on the start, by language and address.
const places = new Set()
// An address becomes a folder, so it must be a plain relative path.
const plain = a => a !== NOWHERE && a.split("/").every(part => part && !part.startsWith(".")) && !/[\\?#%:*"<>|\0-\x1f]/.test(a)
// `de/notes/5` is the address `notes/5` in German, and any other one is in the language of the page that it is on.
const parted = (a, language) => {
  const [one, ...way] = a.split("/")
  return languages.includes(one) ? [one, way.join("/")] : [language, a]
}
// A page has a <base>, so every link starts at the folder of the website.
const href = language => to => {
  const [tongue, a] = parted(to, language), home = languages.indexOf(tongue) > 0 ? tongue + "/" : ""
  return paths && plain(a) && !places.has(`${tongue} ${a}`) ? encodeURI(home + a) + "/" : a ? `${home}#${encodeURI(a)}` : home || "./"
}

const pages = []
// What a page says, with links as the app has them.
const said = (address, language) => pageText((address, w, h) => open(address, w, h, { language }), address, to => to, names)

function page(address, language) {
  const how = { language }
  const at = (address, w, h) => open(address, w, h, how), shown = (address, w, h, scale) => open(address, w, h, { ...how, scale, files })
  const { html, title, about, data } = pageText(at, address, href(language), names)
  // A website with several languages says with each page which one it has, whatever the browser prefers.
  const follows = !language && DEVICE.split(" ").includes("language")
  const first = FIRST === "0" ? "" : firstPicture(shown, sizes.split(" ").map(Number), address, follows, names)
  const needed = names.length ? [[390, 1000], [1000, 1400]].map(([w, h]) => names.filter(shown(address, w, h).seen)) : []
  pages.push({ address, language, title, about, data, pictures: needed, text: TEXT === "0" ? "" : html, first, ground: ground(shown(address, ...PHONE, 0.25), ...PHONE), preview: address === NOWHERE ? "" : preview(address, how) })
}

// What a link to the page shows in a messenger: the page itself, or nothing when the core cannot draw it or draws only one colour.
function preview(address, how) {
  if (!previews) return ""
  const [w, h, scale] = CARD, shown = open(address, w, h, { ...how, scale, files }).pixels()
  const all = shown && new Uint32Array(shown.bytes.buffer)
  if (!all || all.every(v => v === all[0])) return ""
  const file = path.join(previews, `${pages.length}.png`)
  fs.writeFileSync(file, png(shown))
  return file
}

// The colour at the upper edge of the start on a phone, by day and in a dark system. The bar with the clock takes it on where the website is installed.
function edges(language) {
  const app = open("", ...PHONE, { language, files })
  const all = [0, AROUND.dark].map(look => {
    app.system(look)
    const [r, g, b, a] = app.still(0, 2 ** 32, [0, 0, PHONE[0], 1], 1, 1)
    return a > 0.99 && "#" + [r, g, b].map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("")
  })
  return all.every(Boolean) ? all : []
}

if (previews) {
  fs.rmSync(previews, { recursive: true, force: true })
  fs.mkdirSync(previews, { recursive: true })
}
const found = []
for (const language of languages.length ? languages : [""]) {
  const start = said("", language), listed = paths ? fs.readFileSync(list, "utf8").split("\n").filter(plain) : [], queue = ["", ...listed]
  for (const address of queue) {
    // An address that the app does not know shows the start, and that has its page.
    if (address && open(address, 1000, 1000, { language }).address !== address) { console.error(`no page for "${address}": the app does not know it`); continue }
    const { html, title, links } = address ? said(address, language) : start
    if (address && !listed.includes(address) && html === start.html && title === start.title) { places.add(`${language} ${address}`); continue }
    if (found.length === MOST) { console.error(`only the first ${MOST} pages were written`); break }
    found.push([address, language])
    if (paths) for (const link of links) {
      const [tongue, to] = parted(link, language)
      if (tongue === language && plain(to) && !queue.includes(to)) queue.push(to)
    }
  }
}
for (const [address, language] of found) page(address, language)
// What a server shows for an address without a page. An app that knows the address 404 has a screen for it. Any other one shows its start, but
// not before it is there, because it may know the address itself.
const [start] = pages
if (open(NOWHERE, 1000, 1000, { language: start.language }).address === NOWHERE) page(NOWHERE, start.language)
else pages.push({ ...start, address: NOWHERE, about: "", data: null, first: "", preview: "" })
start.edges = edges(start.language)
console.log(JSON.stringify(pages))
