#!/usr/bin/env node
// What may know what in packages/flodd. The compiler says who uses whom, so nothing here has to be kept in step with the code:
//   tools/borders.mjs            fails when a border is crossed or the knot of the core has grown
//   tools/borders.mjs --list     every crossing that is allowed, and the files of the knot
//
// From below: `core` knows only itself. `extras` know the core, and of each other only what BESIDE says. `host` and `dev` know all of them.
// What the core asks of the folders over it stands in one file, core/extras.blood. Tests may use everything.
import { execFile } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { homedir } from "node:os"
import { fileURLToPath } from "node:url"

const root = "packages/flodd/", SWITCHBOARD = "core/extras.blood"
// Which extra builds on which others. It must not go in a circle.
const BESIDE = {
  space: ["effect"], map: ["space"], matter: ["space"], svg: ["lottie"],
  controls: ["look"], device: ["controls"], games: ["sprites"]
}
// The files that need each other in a circle, so that nobody can change one without the others. Less is better: lower it when it shrank.
const KNOT = 48
// What the compiler takes for another one of the same name.
const MISTAKEN = new Set(["flodd.do_heap flodd.MapView.step"])

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."))
process.env.PATH += `:${homedir()}/.blood/bin`

// Each definition and its file.
const files = readdirSync(root, { recursive: true }).filter(f => f.endsWith(".blood") && !f.endsWith("_tests.blood") && !f.endsWith("package.blood") && !f.startsWith("tests/"))
const at = new Map()
for (const file of files) {
  const text = readFileSync(root + file, "utf8"), space = text.match(/^namespace (\S+)/m)[1]
  for (const [, name] of text.matchAll(/^(?:@.*\)\s*|@\w+\s+)*(?:pub |priv )?(?:fn|struct|enum|const|trait|service|type) ([\w.]+)/gm))
    at.set(name.startsWith("flodd.") ? name : `${space}.${name}`, file)
}

// Who uses it. Four at once, as each asks the compiler's store alone.
const names = [...at.keys()], parts = [0, 1, 2, 3].map(k => names.filter((_, i) => i % 4 === k))
const ask = part => new Promise((done, fail) => execFile("blood", ["show", "--callers", "--kind", "all", "--json", ...part], { maxBuffer: 1 << 28 }, (error, out) => {
  try { done(JSON.parse(out)) } catch { fail(error ?? new Error(out)) }
}))
const uses = []
for (const said of await Promise.all(parts.map(ask))) {
  if (!said.ok) throw new Error(`the compiler does not know ${said.missing ?? JSON.stringify(said)}`)
  for (const { target, callers } of said.items) {
    for (const c of callers) {
      if (!c.file.startsWith(root)) continue
      const from = c.file.slice(root.length)
      if (at.has(target) && files.includes(from) && from !== at.get(target) && !MISTAKEN.has(`${c.name} ${target}`)) uses.push({ from, to: at.get(target), who: c.name, what: target, line: c.line })
    }
  }
}

const layer = f => f.split("/")[0], extra = f => f.split("/")[1]
const allowed = (from, to) => {
  const [a, b] = [layer(from), layer(to)]
  if (a === "core") return b === "core" || from === SWITCHBOARD
  if (a === "extras") return b === "core" || b === "extras" && (extra(from) === extra(to) || (BESIDE[extra(from)] ?? []).includes(extra(to)))
  return true
}
const crossed = uses.filter(u => !allowed(u.from, u.to))
for (const u of crossed) console.log(`${root}${u.from}:${u.line}: ${u.who} uses ${u.what} from ${u.to}`)
if (crossed.length) console.log(`
The core asks for what lies over it only in ${root}${SWITCHBOARD}: give it a function there with a line for each extra.
What several extras need belongs into the core. If one extra really builds on another, say so in BESIDE of tools/borders.mjs.`)

// Files in a circle, found as in any book on graphs (Tarjan). The switchboard would tie everything together, which is its job.
const knots = next => {
  const order = new Map(), low = new Map(), stack = [], found = []
  const visit = v => {
    order.set(v, order.size); low.set(v, order.get(v)); stack.push(v)
    for (const w of next.get(v) ?? []) {
      if (!order.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))) } else if (stack.includes(w)) low.set(v, Math.min(low.get(v), order.get(w)))
    }
    if (low.get(v) === order.get(v)) found.push(stack.splice(stack.indexOf(v)))
  }
  for (const v of next.keys()) if (!order.has(v)) visit(v)
  return found.filter(k => k.length > 1).sort((a, b) => b.length - a.length)
}
const graph = (name, only) => {
  const next = new Map()
  for (const u of uses.filter(only)) if (name(u.from) !== name(u.to)) next.set(name(u.from), (next.get(name(u.from)) ?? new Set()).add(name(u.to)))
  return next
}
const knot = knots(graph(f => f, u => u.from !== SWITCHBOARD && layer(u.from) === "core"))[0] ?? []
const circles = knots(graph(extra, u => layer(u.from) === "extras" && layer(u.to) === "extras"))
for (const c of circles) console.log(`these extras build on each other in a circle: ${c.sort().join(", ")}`)
if (knot.length > KNOT) console.log(`${knot.length} files of the core need each other in a circle, at most ${KNOT} may. tools/borders.mjs --list names them. Move what is needed at the bottom into a file that needs nothing else.`)

if (process.argv.includes("--list")) {
  for (const [from, to] of Object.entries(BESIDE)) console.log(`${from} builds on ${to.join(", ")}`)
  console.log(`\nthe knot of the core:\n${knot.sort().map(f => `  ${f}`).join("\n")}`)
}
if (crossed.length || circles.length || knot.length > KNOT) process.exit(1)
console.log(`ok: ${files.length} files keep to their borders, ${knot.length} of the core are in one knot${knot.length < KNOT ? `; lower KNOT to ${knot.length}` : ""}`)
