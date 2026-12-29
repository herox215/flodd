// Writes down what a website shows before the app is there, while it is built:
//   node platform/first/pages.mjs MODULE.wasm FONTS "UNITS ABOVE BELOW" [PATHS] > PAGES.json
// The three numbers are what platform/fonts/piece.py says of the fonts.
// A list of { address, title, about, data, text, first }, where `data` is what about.blood says or null, `text` HTML with the texts
// and `first` the ready-made picture.
// The first page is the start. With the file PATHS there is one for each address that the app links to, found by following
// the links, and for each line of the file, which may be empty: an address that no link leads to. FIRST=0 leaves out the pictures, TEXT=0 the texts.
import fs from "node:fs"
import { opener } from "./app.mjs"
import { firstPicture } from "./picture.mjs"
import { pageText } from "./text.mjs"

const MOST = 1000 // pages
const [module, fonts, sizes, list] = process.argv.slice(2)
const open = await opener(module, fs.readFileSync(fonts))
const { FIRST = "1", TEXT = "1", DEVICE = "" } = process.env
const paths = list !== undefined

// An address becomes a folder, so it must be a plain relative path.
const plain = a => a.split("/").every(part => part && !part.startsWith(".")) && !/[\\?#%:*"<>|\0-\x1f]/.test(a)
// A page has a <base>, so every link starts at the folder of the website.
const href = a => paths && plain(a) ? encodeURI(a) + "/" : a ? "#" + encodeURI(a) : "./"

const queue = ["", ...(paths ? fs.readFileSync(list, "utf8").split("\n").filter(plain) : [])], pages = []
for (const address of queue) {
  const { html, title, about, data, links } = pageText(open, address, href)
  // An address that the app does not know shows the start, and that has its page.
  if (address && open(address, 1000, 1000).address !== address) { console.error(`no page for "${address}": the app does not know it`); continue }
  pages.push({ address, title, about, data, text: TEXT === "0" ? "" : html, first: FIRST === "0" ? "" : firstPicture(open, sizes.split(" ").map(Number), address, DEVICE.split(" ").includes("language")) })
  if (paths) for (const to of links) if (plain(to) && !queue.includes(to)) queue.push(to)
  if (pages.length === MOST) { console.error(`only the first ${MOST} pages were written`); break }
}
console.log(JSON.stringify(pages))
