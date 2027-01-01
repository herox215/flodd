#!/usr/bin/env node
// What must not grow: sizes of finished apps, and the work that frames take.
//   tools/limits.mjs web/hello speed     measures what was built and fails above a limit; `speed` is all that begin with it
//   tools/limits.mjs --write web/hello   writes down what it is now; lowers only, unless RAISE=1
// The limits are in tools/limits.txt. tools/test.mjs builds what is measured here. tools/size.sh and tools/speed.sh compare with main instead,
// where many small steps in the wrong direction pass one by one.
import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { gzipSync } from "node:zlib"

const file = new URL("limits.txt", import.meta.url)
const lines = readFileSync(file, "utf8").split("\n")
const limits = new Map(lines.filter(l => l && !l.startsWith("#")).map(l => l.split(/\s+/)).map(([name, n]) => [name, Number(n)]))
const write = process.argv[2] === "--write", wanted = process.argv.slice(write ? 3 : 2)
const names = [...limits.keys()].filter(n => !wanted.length || wanted.some(w => n === w || n.startsWith(`${w}/`)))
const lost = wanted.filter(w => !names.some(n => n === w || n.startsWith(`${w}/`)))
if (lost.length) { console.error(`tools/limits.txt has no ${lost.join(", ")}`); process.exit(2) }

// Compressed, as it travels. Compilers of other versions differ a little.
const packed = path => gzipSync(readFileSync(path), { level: 9 }).length
const SIZES = {
  web: app => packed(`out/${app}.wasm`) + packed(`out/${app}/index.html`),
  bare: app => readFileSync(`out/linux/${app}/${app}`).length,
  android: () => readFileSync("out/android/flodd.apk").length
}
// Instructions, which hardly vary from run to run, unlike time.
const work = name => new Promise((done, fail) => {
  const child = spawn("valgrind", ["--tool=callgrind", "--callgrind-out-file=/dev/null", "out/bench", "assets/WorkSans.fonts", name], { stdio: ["ignore", "ignore", "pipe"] })
  let said = ""
  child.stderr.on("data", d => said += d)
  child.on("close", () => { const n = said.match(/Collected : (\d+)/); n ? done(Number(n[1])) : fail(new Error(said)) })
})
const arm = process.arch !== "x64"
const measured = new Map(), left = [...names]
await Promise.all(Array.from({ length: availableParallelism() }, async () => {
  while (left.length) {
    const name = left.shift(), [kind, what] = name.split("/")
    // Another processor has other instructions.
    if (kind === "speed" && arm) continue
    measured.set(name, kind === "speed" ? await work(what) : SIZES[kind](what))
  }
}))

let over = 0
for (const name of names) {
  const now = measured.get(name), limit = limits.get(name), speed = name.startsWith("speed/")
  if (now === undefined) { console.log(`-     ${name}: its limit counts on x64`); continue }
  const show = n => speed ? `${(n / 1e6).toFixed(1)} million instructions` : `${n} bytes`
  const much = now > limit * (speed ? 1.02 : 1.005), change = `${now >= limit ? "+" : ""}${((now / limit - 1) * 100).toFixed(1)} %`
  if (much) over++
  console.log(`${much ? "OVER " : "ok   "} ${name}: ${show(now)}, limit ${show(limit)} (${change})`)
  if (write && (now < limit || process.env.RAISE)) lines[lines.findIndex(l => l.split(/\s+/)[0] === name)] = `${name} ${now}`
}
if (write) writeFileSync(file, lines.join("\n"))
else if (over) {
  console.error("Every app pays for this. Find what became larger or slower (tools/size.sh, tools/speed.sh), or say in the commit why it is worth it and raise the limit: RAISE=1 tools/limits.mjs --write NAME")
  process.exit(1)
}
