// What only the app can draw, such as a shader, stands in the first picture as a few of its mean colours, which the browser blurs into each other. It
// is 100 to 300 bytes, and nothing when it looks like what lies under it.

import { AROUND } from "../web/numbers.js"

const SMALL = 0.25 // The mean colours are the same in a small window, which is drawn much faster.
const FINE = 48 // spots along the longer side that everything is compared with
const SIDES = [1, 4, 8, 16] // as many as a still may have; the smallest one that is close enough is taken
const CLOSE = 0.03 // the mean difference of a colour from 0 to 1 that nobody sees before the real one is there
const ALIKE = 1.3 // a box may be so much wider or narrower than the still that is stretched to it

const spots = (side, w, h) => w > h ? [side, Math.max(1, Math.round(side * h / w))] : [Math.max(1, Math.round(side * w / h)), side]
const apart = (a, b) => Math.sqrt(a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0) / a.length)
const over = (top, low) => top.map((v, i) => v + low[i] * (1 - top[i | 3]))

// The same picture with other spots: fewer of them are means, and between them the colours flow as in a browser.
function sized({ across, down, spots }, w, h) {
  const out = new Float32Array(w * h * 4), less = w < across || h < down
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (y * w + x) * 4
    let sum = 0
    const add = (px, py, k) => {
      const from = (Math.min(Math.max(py, 0), down - 1) * across + Math.min(Math.max(px, 0), across - 1)) * 4
      for (let c = 0; c < 4; c++) out[at + c] += spots[from + c] * k
      sum += k
    }
    if (less) for (let py = Math.floor(y * down / h); py < (y + 1) * down / h; py++) for (let px = Math.floor(x * across / w); px < (x + 1) * across / w; px++) add(px, py, 1)
    else {
      const [u, v] = [(x + 0.5) * across / w - 0.5, (y + 0.5) * down / h - 0.5], [px, py] = [Math.floor(u), Math.floor(v)]
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) add(px + dx, py + dy, (dx ? u - px : 1 - u + px) * (dy ? v - py : 1 - v + py))
    }
    for (let c = 0; c < 4; c++) out[at + c] /= sum
  }
  return { across: w, down: h, spots: out }
}

// Sixteen steps for each colour are enough for something blurred. page.blood makes a WebP of them.
const digits = ({ spots }) => [...spots].map((v, i) => Math.round(Math.min(1, i % 4 < 3 ? v / (spots[i | 3] || 1) : v) * 15).toString(16)).join("")
const address = small => `url(still:${small.across}x${small.down}:${digits(small)})`

const hex = parts => "#" + Array.from(parts.slice(0, 3), v => Math.round(Math.min(1, v) * 255).toString(16).padStart(2, "0")).join("")

// The colour of the page itself, by day and in a dark system, as CSS: most of what the window has at its sides, where cards and texts seldom reach. A photo or
// a gradient gives its mean. "" when something shines through.
export function ground(app, w, h) {
  const [day, night] = [0, AROUND.dark].map(look => {
    app.system(look)
    const all = [0, w - 1].flatMap(x => { const drawn = app.still(0, 2 ** 32, [x, 0, 1, h], 1, FINE); return Array.from({ length: FINE }, (_, i) => drawn.slice(i * 4, i * 4 + 4)) })
    if (all.some(spot => spot[3] < 0.99)) return ""
    const count = new Map()
    for (const color of all.map(hex)) count.set(color, (count.get(color) ?? 0) + 1)
    const [color, times] = [...count].reduce((most, one) => one[1] > most[1] ? one : most)
    return times > all.length / 10 ? color : hex([0, 1, 2].map(k => all.reduce((sum, spot) => sum + spot[k], 0) / all.length))
  })
  return day && night && (day === night ? day : `light-dark(${day},${night})`)
}

// `open(w, h, scale)` gives the app in a window of that size. Answers `of(id, w, h)`: for the thing with that number the class of its still, a colour in the
// day and one at night, or null when it needs none. `css()` has the classes.
export function stills(open) {
  const known = new Map(), made = []
  function draw(id, w, h) {
    const app = open(w, h, SMALL), seen = [false, true].map(dark => {
      app.system(dark ? AROUND.dark : 0)
      const line = app.commands().map(l => l.split(" ")).find(l => l[0] === "S" && l[6] === id)
      if (!line) return null
      const box = line.slice(1, 5).map(Number), at = +line[5], [across, down] = spots(FINE, box[2], box[3])
      const own = app.still(at, at + 1, box, across, down), under = app.still(0, at, box, across, down)
      return { across, down, spots: own, plain: apart(over(own, under), under) < CLOSE }
    })
    if (seen.some(one => !one) || seen.every(one => one.plain)) return null
    const [day, night] = seen
    for (const side of SIDES) {
      const [across, down] = spots(side, day.across, day.down), all = seen.map(one => sized(one, across, down))
      if (side !== SIDES.at(-1) && all.some((one, i) => apart(sized(one, day.across, day.down).spots, seen[i].spots) > CLOSE)) continue
      if (side === 1) return { colors: all.map(({ spots: [r, g, b, a] }) => [r / (a || 1), g / (a || 1), b / (a || 1), a].map(v => Math.round(v * 255))) }
      // One for a phone often serves a computer, too.
      let at = made.findIndex(old => old.every((one, i) => one.across === across && one.down === down && apart(one.spots, all[i].spots) < CLOSE))
      if (at < 0) at = made.push(all) - 1
      return { name: `s${at}` }
    }
  }
  return {
    of(id, w, h, box) {
      const like = known.get(id) ?? [], shape = box[0] / box[1]
      known.set(id, like)
      let one = like.find(one => Math.max(one.shape / shape, shape / one.shape) < ALIKE)
      if (!one) like.push(one = { shape, still: draw(id, w, h) })
      return one.still
    },
    css: () => made.map(([day, night], i) => {
      const same = apart(day.spots, night.spots) < CLOSE
      return `#first .s${i} { background: ${address(day)} 0 0 / 100% 100% }${same ? "" : `\n@media (prefers-color-scheme: dark) { #first .s${i} { background-image: ${address(night)} } }`}`
    }).join("\n"),
  }
}
