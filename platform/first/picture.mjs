// The first frame of an app as plain HTML, for every usual window. `open` comes from app.mjs. This opens the app in
// windows of many sizes and writes down how each position follows from the width and height. A size where that does not
// work out gets no picture and waits for the app, as it would without all this.

import { AROUND } from "../web/numbers.js"
import { stills } from "./still.mjs"
import { safe } from "./text.mjs"

const NARROW = 320, WIDE = 2560, LOW = 300, TALL = 1400
// No phone is as tall as a computer's window. A line that breaks elsewhere far below its first screen must not cost it the picture.
const tall = w => w < 600 ? 1000 : TALL
// Windows of these heights get a picture of their own where none serves them, such as when a page is as high as the window up to some height.
const LOWER = [1200, 1000, 900, 800, 700, 600]
const SEEN = 800 // A photo or a shader that begins further down is seldom in the first window. It fades in with the app and costs nothing here.
const CLOSE = 0.75 // logical pixels that a position may be off
const LEAST = 1 // a range of widths that would have to be split further is left out: a line breaks elsewhere there
// Corners in the drawings of a picture. With more they would make the page too large and wait for the app.
const CORNERS = 1200
// Widths of phones, tablets and computers.
const USUAL = [360, 375, 384, 390, 393, 402, 412, 414, 428, 430, 440, 744, 768, 800, 810, 820, 834, 1024, 1180, 1280, 1366, 1440, 1536, 1728, 1920]

let app, seen, twofold // whether the picture also serves in the dark
let fixed // the shapes that are the same in windows of different widths
let charts // whether drawings made for one width, such as charts, are in the picture
let large // whether a range has more corners than CORNERS
let files // the names of the app's pictures by their numbers
let still // what stands for a shader in a range of widths, see still.mjs
// A photo fades in, and begins with an opacity that counts as painted for a browser.
const PHOTOS = `#first img { transition: opacity .2s }
#first img:not(.in) { opacity: .01 !important }
@media (prefers-reduced-motion: reduce) { #first img { transition: none } }`
// A colour in the CSS of a look, see look_css.blood.
const COLOR = /<[^>]*>/g
// The commands of the first frame in a window of that size. `key` is what stays the same in every window.
function picture(w, h) {
  const name = `${w} ${h}`
  if (!seen.has(name)) {
    const all = draw(w, h)
    seen.set(name, [all.filter(x => x.kind !== "D"), all])
  }
  return seen.get(name)[+charts]
}

// A drawing counts in 64ths of a pixel, an icon in units of its own.
const drawn = n => n[7] === n[2] * 64
const shape = line => line.split(" ").slice(3).join(" ")
function shapes(w) {
  app.resize(w, TALL)
  return new Set(app.commands().filter(l => l[0] === "I").map(shape))
}

// The commands in a system that is as `look` says. It stays so until the next `resize`, which is a frame less for each window.
function under(look) {
  app.system(look)
  return app.commands()
}

// Whether two frames differ in no more than their colours. For someone to whom the app shows something else the picture would be wrong.
function alike(one, other) {
  const bare = line => { const p = line.split(" "); if (p[0] === "L") return line.replace(COLOR, ""); if (!"CPS".includes(p[0])) p.fill("", p[0] === "F" ? 5 : 4, p[0] === "F" ? 9 : 8).fill("", p[0] === "F" ? 11 : 8, p[0] === "F" ? 15 : 8); return p.join(" ") }
  return one.length === other.length && one.every((l, i) => bare(l) === bare(other[i]))
}

function draw(w, h) {
  const items = []
  let clip = [0, 0, w, h]
  app.resize(w, h)
  const lines = app.commands()
  const night = under(AROUND.dark)
  if (!alike(lines, night)) twofold = false
  for (const [i, line] of lines.entries()) {
    const [kind, ...p] = line.split(" "), n = p.map(Number)
    // The colour at that place of the line in the dark.
    const dark = at => (night[i] ?? line).split(" ").slice(at).map(Number)
    if (kind === "C") clip = n
    // Boxes: place, colour, radius, border and its colour. Empty ones and clear ones show nothing.
    if (kind === "F" && n[2] > 0 && n[3] > 0 && (n[7] || (n[9] && n[13]))) {
      items.push({ kind, place: n.slice(0, 4), clip, key: `F ${p.slice(4, 8)} ${p[8] > 0} ${p.slice(9)}`, look: n.slice(4), radius: n[8], dark: dark(5) })
    }
    if (kind === "L" && n[2] > 0 && n[3] > 0) items.push({ kind, place: n.slice(0, 4), clip, key: `L ${p.slice(4)}`, look: p.slice(4).join(" "), dark: (night[i] ?? line).match(COLOR) })
    if (kind === "P" && n[2] > 0 && n[3] > 0 && files.has(p[4])) items.push({ kind, place: n.slice(0, 4), clip, key: `P ${p.slice(4)}`, look: n.slice(5), file: files.get(p[4]) })
    if (kind === "S" && n[2] > 0 && n[3] > 0) items.push({ kind, place: n.slice(0, 4), clip, key: `S ${p.slice(5)}`, id: p[5], look: [n[6]], file: p[7] && files.get(p[7]) })
    if (kind === "T") items.push({ kind, place: [n[0], n[1]], clip, key: line.replace(/^T \S+ \S+/, "T"), look: n.slice(2, 9), text: p.slice(9).join(" "), dark: dark(4) })
    if (kind === "I" && drawn(n) && !fixed.has(shape(line))) {
      // Its corners have a place each, so they follow the width as all else does. One line runs through all outlines.
      const path = p.slice(8).join(" "), corners = path.match(/-?[\d.]+/g).map((v, k) => n[k % 2] + v / 64)
      items.push({ kind: "D", place: corners, clip, key: `D ${n.slice(3, 7)} ${path.replace(/[^A-Z]/g, "")}`, look: n.slice(3, 7), starts: path.match(/[ML]/g).map(l => l === "M"), dark: dark(4) })
    } else if (kind === "I") items.push({ kind, place: [n[0], n[1]], clip, key: line.replace(/^I \S+ \S+/, "I"), look: n.slice(2, 8), text: p.slice(8).join(" "), dark: dark(4) })
  }
  // What lies over a list is never taken for something in it.
  for (const x of items) x.key += x.clip[2] === w && x.clip[3] === h
  return items
}

// Pairs the items of two pictures in their order: for each of `a` its place in `b`, or -1.
function pairs(a, b) {
  const best = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    best[i][j] = a[i].key === b[j].key ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
  }
  const found = new Array(a.length).fill(-1)
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i].key === b[j].key) found[i++] = j++
    else if (best[i + 1][j] >= best[i][j + 1]) i++
    else j++
  }
  return found
}

// A length as [start, share of the width, share of the height].
const value = ([p, q, r], w, h) => p + q * w + r * h
const minus = (a, b) => a.map((v, i) => v - b[i])

// How everything between the widths `a` and `b` follows from the window's size up to the height `high`, or null.
function rule(a, b, high) {
  const [left, right] = [picture(a, high), picture(b, high)]
  if (left.length !== right.length || left.some((x, i) => x.key !== right[i].key)) return null
  // A list shows fewer rows in a lower window. They have no partner there and hang from the top.
  const low = picture(a, high - 200), partner = pairs(left, low)
  const law = (i, part, k) => {
    const q = (right[i][part][k] - left[i][part][k]) / (b - a)
    const r = partner[i] < 0 ? 0 : (left[i][part][k] - low[partner[i]][part][k]) / 200
    return [left[i][part][k] - q * a - r * high, q, r]
  }
  const laws = left.map((x, i) => ({ ...x, place: x.place.map((_, k) => law(i, "place", k)), clip: [0, 1, 2, 3].map(k => law(i, "clip", k)) }))
  // Rows without a partner lie in the same frame as their neighbours.
  for (let i = 0; i < laws.length; i++) if (partner[i] < 0) {
    const same = left.findIndex((x, j) => partner[j] >= 0 && x.clip.every((v, k) => v === left[i].clip[k]))
    if (same >= 0) laws[i].clip = laws[same].clip
  }
  return laws
}

// Whether the laws draw what the app draws.
function fits(laws, w, h) {
  const real = picture(w, h), partner = pairs(laws, real)
  const met = new Set(partner)
  if (real.some((_, j) => !met.has(j))) return false
  return laws.every((x, i) => {
    const at = x.place.map(v => value(v, w, h)), clip = x.clip.map(v => value(v, w, h))
    if (partner[i] < 0) return at[1] - (x.kind === "T" ? above(x.look[0], x.look[5] >> 1) : 0) >= Math.min(h, clip[1] + clip[3]) - 1
    const there = real[partner[i]]
    return at.every((v, k) => Math.abs(v - there.place[k]) <= CLOSE) && clip.every((v, k) => Math.abs(v - there.clip[k]) <= CLOSE)
  })
}

const corners = list => list.reduce((n, x) => n + (x.starts?.length ?? 0), 0)

// Ranges of widths with one rule each, up to the height `most`.
function ranges(a, b, most) {
  if (large || !USUAL.some(w => w >= a && w <= b)) return []
  const high = Math.min(most, tall(b)), laws = rule(a, b, high)
  if (laws && between(a, b).every(w => fits(laws, w, high))) {
    // Each window takes work, and there may be a thousand.
    large = b - a > LEAST && corners(laws) > CORNERS
    return [{ a, b, laws, high }]
  }
  if (b - a <= LEAST) return []
  const half = (a + b) >> 1
  return [...ranges(a, half, most), ...ranges(half, b, most)]
}
const between = (a, b) => [0.25, 0.5, 0.75].map(k => Math.round(a + (b - a) * k))

// Neighbours that one rule can serve become one.
function joined(list) {
  const out = []
  for (const next of list) {
    const last = out.at(-1), laws = last?.b === next.a && rule(last.a, next.b, next.high)
    if (laws && [...between(last.a, next.b), next.a].every(w => fits(laws, w, next.high))) out[out.length - 1] = { ...next, a: last.a, laws }
    else out.push(next)
  }
  return out
}

// Lets each range grow into the gaps, up to the pixel where a line breaks elsewhere.
function grown(list, from, to) {
  list.forEach((p, i) => {
    while (p.b < (list[i + 1]?.a ?? to + 1) - 1 && fits(p.laws, p.b + 1, p.high)) p.b++
    while (p.a > (list[i - 1]?.b ?? from - 1) + 1 && fits(p.laws, p.a - 1, p.high)) p.a--
  })
  return list
}

// The last height on the way from `good`, for which the rule holds, to `end`.
function reach({ a, b, laws }, good, end) {
  const holds = h => [a, (a + b) >> 1, b].every(w => fits(laws, w, h))
  if ([0.37, 0.71, 1].every(k => holds(Math.round(good + (end - good) * k)))) return end
  while (Math.abs(end - good) > 1) {
    const h = (good + end) >> 1
    if (holds(h)) good = h
    else end = h
  }
  return good
}

// The lowest window for which a rule holds.
function lowest(p) {
  let low = p.high
  for (const h of [1200, 1000, 900, 800, 700, 600, 500, 400, LOW].filter(h => h < p.high)) {
    low = reach(p, low, h)
    if (low > h) break
  }
  return low
}

const short = v => `${Math.round(v * 100) / 100}`
function css(length) {
  const parts = [[length[0], "px"], [length[1] * 100, "cqw"], [length[2] * 100, "cqh"]].filter(([v]) => Math.abs(v) >= 0.005)
  if (!parts.length) return "0"
  if (parts.length === 1) return short(parts[0][0]) + parts[0][1]
  return `calc(${parts.map(([v, unit]) => short(v) + unit).join(" + ")})`
}
const both = (light, dark) => {
  const [day, night] = [ink(light), ink(dark)]
  return day === night || !twofold ? day : `light-dark(${day},${night})`
}
const ink = ([r, g, b, a]) => "#" + [r, g, b, ...(a < 255 ? [a] : [])].map(v => v.toString(16).padStart(2, "0")).join("")

// Where a browser puts the baseline of a line that is as high as its letters. It rounds what is above and below it.
let sizes // of each face: an em, and how far its letters go up and down
const above = (size, face) => sizes[face * 3 + 1] * size / sizes[face * 3]
function baseline(size, face) {
  const [em, up, down] = sizes.slice(face * 3)
  const top = Math.round(up * size / em), below = Math.round(down * size / em)
  return Math.floor((size - top - below) / 2) + top
}

// The outlines as one: from the end of each the line goes back to where the first began, and on to the next.
function outline(x, from) {
  const all = x.starts.map((_, i) => [0, 1].map(k => css(minus(x.place[i * 2 + k], from[k]))).join(" ")), out = []
  let begun
  all.forEach((at, i) => {
    if (x.starts[i] && i) out.push(begun, all[0])
    if (x.starts[i]) begun = at
    out.push(at)
  })
  return [...out, begun].join()
}

function element(x, from) {
  if (x.kind === "D") return `<i style="inset:0;background:${both(x.look, x.dark)};clip-path:polygon(${outline(x, from)})"></i>`
  const left = css(minus(x.place[0], from[0])), top = minus(x.place[1], from[1])
  if (x.kind === "F") {
    const [r, g, b, a, radius, border, ...edge] = x.look
    const line = border && edge[3] ? `;border:${short(border)}px solid ${both(edge, x.dark.slice(6))}` : ""
    return `<i style="left:${left};top:${css(top)};width:${css(x.place[2])};height:${css(x.place[3])}${a ? `;background:${both([r, g, b, a], x.dark)}` : ""}${radius ? `;border-radius:${short(radius)}px` : ""}${line}"></i>`
  }
  if (x.kind === "L") {
    const parts = text => text.slice(1, -1).split(",").map(Number)
    let at = 0
    const look = x.look.replace(COLOR, one => both(parts(one), parts(x.dark[at++] ?? one)))
    return `<i style="left:${left};top:${css(top)};width:${css(x.place[2])};height:${css(x.place[3])};${look}"></i>`
  }
  if (x.kind === "P" || x.kind === "S") {
    const [radius, alpha, stretch] = x.look, one = x.kind === "S" ? still(x) : null
    if (x.kind === "S" && !one) return ""
    const box = `left:${left};top:${css(top)};width:${css(x.place[2])};height:${css(x.place[3])}${radius ? `;border-radius:${short(radius)}px` : ""}`
    const waits = x.file ? ` data-for="${safe(x.file)}"` : ""
    if (one) return `<i${waits}${one.name ? ` class=${one.name}` : ""} style="${box}${one.colors ? `;background:${both(...one.colors)}` : ""}"></i>`
    return `<img${waits} src="picture:${safe(x.file)}" alt="" style="${box}${stretch ? "" : ";object-fit:cover"}${alpha < 255 ? `;opacity:${short(alpha / 255)}` : ""}">`
  }
  const [size, r, g, b, a, last, gap] = x.look
  if (x.kind === "I") {
    const box = `left:${left};top:${css(top)};width:${short(size)}px;height:${short(size)}px`
    return `<svg viewBox="0 0 ${short(last)} ${short(last)}" style="${box};fill:${both([r, g, b, a], x.dark)}"><path d="${x.text}"/></svg>`
  }
  const face = last >> 1, line = [top[0] - baseline(size, face), top[1], top[2]]
  return `<p ${face ? `class=f${face} ` : ""}style="left:${left};top:${css(line)};font-size:${short(size)}px;color:${both([r, g, b, a], x.dark)}${gap ? `;letter-spacing:${short(gap)}px` : ""}${last & 1 ? ";font-style:italic" : ""}">${safe(x.text)}</p>`
}

function screen({ a, b, laws, high }, made) {
  const wide = (a + b) >> 1
  still = x => made.of(x.id, wide, high, [2, 3].map(k => value(x.place[k], wide, high)))
  const window = JSON.stringify([[0, 0, 0], [0, 0, 0], [0, 1, 0], [0, 0, 1]].map(l => l.map(short)))
  const zero = [[0, 0, 0], [0, 0, 0]]
  let html = "", open = null
  for (const x of laws) {
    if ("PS".includes(x.kind) && value(x.place[1], wide, SEEN) >= SEEN) continue
    const clip = JSON.stringify(x.clip.map(l => l.map(short)).map(l => l.map(v => v === "-0" ? "0" : v)))
    if (clip !== open) {
      if (open && open !== window) html += "</div>"
      if (clip !== window) html += `<div style="left:${css(x.clip[0])};top:${css(x.clip[1])};width:${css(x.clip[2])};height:${css(x.clip[3])}">`
      open = clip
    }
    html += element(x, clip === window ? zero : x.clip)
  }
  return html + (open && open !== window ? "</div>" : "")
}

// The picture for a start at `address`, or "" when the app fits no rule. `letters` are the sizes of the fonts, and `names` the files of its pictures.
// `words`: the app follows the language of the system, and the picture has the texts of only one.
export function firstPicture(open, letters, address, words, names = []) {
  app = open(address, NARROW, TALL)
  files = new Map(names.map(name => [app.key(name), name]))
  const [phone, desk] = [400, 1000].map(shapes)
  fixed = new Set([...phone].filter(s => desk.has(s)))
  twofold = true;
  sizes = letters
  // Between two pixels no window is wide, so a range of one is served by its neighbours. A page of long texts breaks its lines
  // elsewhere at every few pixels, so only the ranges with a usual screen are kept, or the page would become large.
  const row = (from, to, most) => {
    large = false
    const list = ranges(from, to, most)
    if (large) return []
    return grown(joined(list).filter((p, i, all) => p.b - p.a > 1 || all[i - 1]?.b !== p.a || all[i + 1]?.a !== p.b), from, to)
      .filter(p => USUAL.some(w => w >= p.a && w <= p.b)).map((p, i, all) => ({ ...p, low: lowest(p), until: all[i + 1]?.a === p.b ? "<" : "<=" })).filter(p => p.low < p.high)
  }
  const small = list => !large && corners(list.flatMap(p => p.laws)) <= CORNERS
  seen = new Map()
  const found = all => {
    charts = all
    const list = row(NARROW, WIDE, TALL)
    if (!small(list)) return []
    for (const high of LOWER) {
      const open = w => high <= tall(w) && !list.some(p => w >= p.a && w <= p.b && p.low < high && p.high >= high)
      for (let a = NARROW, b; a <= WIDE; a = b + 1) {
        for (b = a; b < WIDE && open(b + 1) === open(a); ) b++
        if (!open(a)) continue
        // It reaches up to the picture for higher windows, or as far as it can.
        const more = row(a, b, high).map(p => {
          const top = Math.min(tall(p.b), ...list.filter(q => q.a <= p.b && q.b >= p.a && q.low >= high).map(q => q.low))
          return { ...p, high: top > high ? reach(p, high, top - 1) + 1 : high }
        })
        if (small([...list, ...more])) list.push(...more)
      }
    }
    return list
  }
  // An app with drawings that follow no rule has a picture without them.
  let parts = found(true)
  if (!parts.length) parts = found(false)
  const shows = parts.map(({ a, b, until, low, high }, i) => `@container (width >= ${a}px) and (width ${until} ${b}px) and (height >= ${low}px) and (height < ${high}px) { #first > :nth-child(${i + 1}) { display: block } }`)
  console.error(`first picture of "${address}": ${parts.map(p => `${p.a} to ${p.b} wide, ${p.low} to ${p.high} high, ${p.laws.length} pieces`).join("; ") || "none, because this app fits no rule"}`)
  if (!parts.length) return ""
  const serves = look => [400, 1000].every(w => { app.resize(w, TALL); return alike(app.commands(), under(look)) })
  const wrong = [...twofold ? [] : ["(prefers-color-scheme: dark)"], ...serves(AROUND.still) ? [] : ["(prefers-reduced-motion: reduce)"], ...serves(AROUND.contrast) ? [] : ["(prefers-contrast: more), (forced-colors: active)"]].join(", ")
  const made = stills((w, h, scale) => open(address, w, h, scale)), screens = parts.map(p => `<div>${screen(p, made)}</div>`).join(""), photos = screens.includes("<img")
  // Photos and shaders are not the same in the app at once, so they fade over.
  const soft = parts.some(p => p.laws.some(x => "PS".includes(x.kind)))
  // `flodd tool page` writes the fonts of its letters at FACES. They are there with the picture, so the browser lays it out once.
  // The page takes the picture away where it would be wrong: at another address, for a person who has saved something, see keep.js, and in
  // a system in which the app shows something else. The picture waits in a template, so that a search engine does not read every line once per width.
  return `<style>
#first { position: absolute; inset: 0; z-index: 1; container-type: size; pointer-events: none }
#first * { position: absolute; box-sizing: border-box; margin: 0; overflow: hidden }
#first > div { inset: 0; display: none }
#first p { font-family: system-ui, sans-serif; line-height: 1; white-space: pre; overflow: visible }
${[...photos ? [PHOTOS] : [], made.css(), ...shows].filter(Boolean).join("\n")}
</style>
<div id="first"${soft ? " data-soft=1" : ""} aria-hidden="true"></div><template>${screens}</template>
<script>{
  const first = document.getElementById("first"), parts = first.nextElementSibling
  let saved
  try { saved = localStorage.flodd } catch { /* nothing can be saved here */ }
  if (location.hash.length > 1 || saved${wrong && ` || matchMedia("${wrong}").matches`}${words ? ` || !navigator.language.startsWith(document.documentElement.lang)` : ""}) first.remove()
  else {${photos ? `
    first.addEventListener("load", ev => ev.target.classList.add("in"), true)` : ""}
    /*FACES*/first.append(parts.content)${photos ? `
    // Those for windows of another size.
    for (const el of first.querySelectorAll("img")) if (!el.getClientRects().length) el.loading = "lazy"` : ""}
  }
  parts.remove()
}</script>`
}
