#!/usr/bin/env node
// Every test of Flodd behind one command:
//   tools/test.mjs              all that this computer can run; the rest is named with what it lacks
//   tools/test.mjs quick        what a push waits for, see tools/hooks/pre-push: compiler, lint, tests, sizes and speed
//   tools/test.mjs NAME...      only these; a name also stands for all below it, so `web` is all of `web/...`. Only a name runs those with
//                               `shows`, which open a window on the screen of whoever sits there
//   tools/test.mjs --list       what there is
// Each one leaves what it said in out/tests/NAME.log. Ends with 1 when one failed. With STRICT=1 a test that cannot run fails too.
//
// A new test gets a line in TESTS. One that is in no line fails the run, so none is forgotten.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { availableParallelism, homedir } from "node:os"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), logs = join(root, "out/tests")
process.chdir(root)
process.env.PATH += `:${homedir()}/.blood/bin`
const answers = (...words) => spawnSync(words[0], words.slice(1), { stdio: "ignore" }).status === 0
const has = name => answers("sh", "-c", `command -v ${name}`)
if (process.env.ANDROID_HOME) process.env.PATH += `:${process.env.ANDROID_HOME}/platform-tools`
const mac = process.platform === "darwin", linux = process.platform === "linux"
if (!process.env.NODE_PATH && has("npm")) process.env.NODE_PATH = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim()

// What a test can need, and how to get it.
const NEEDS = {
  mac: [() => mac, "a Mac"],
  linux: [() => linux, "Linux"],
  browser: [() => answers("node", "-e", "require('playwright')"), "playwright: npm install -g playwright && npx playwright install chromium"],
  gtk: [() => linux && answers("pkg-config", "--exists", "gtk4", "libsoup-3.0", "egl", "glesv2"), "apt install libgtk-4-dev libsoup-3.0-dev libegl-dev libgles-dev"],
  window: [() => linux && ["xvfb-run", "xdotool", "setxkbmap", "import"].every(has), "apt install xvfb xdotool x11-xkb-utils imagemagick"],
  tmux: [() => has("tmux"), "apt install tmux"],
  // Clang has the library that finds faults of memory in a package of its own.
  sanitizer: [() => mac || answers("sh", "-c", "echo 'int main(void) { return 0; }' | clang -fsanitize=address -x c - -o /dev/null"), "apt install libclang-rt-dev"],
  sqlite: [() => mac || answers("sh", "-c", "echo '#include <sqlite3.h>' | clang -E -"), "apt install libsqlite3-dev"],
  // Without a JDK, a Mac still has a `javac`, which only says where to get one.
  java: [() => answers("javac", "-version") && has("mvn"), "a JDK and maven"],
  valgrind: [() => has("valgrind"), "valgrind, which only Linux has: apt install valgrind"],
  android: [() => existsSync(`${process.env.ANDROID_HOME}/ndk`) && answers("javac", "-version"), "ANDROID_HOME with an NDK, build-tools and a platform, and a JDK"],
  // The tests install apps and change settings, so they leave a real phone alone unless it is named.
  phone: [() => has("adb") && (!!process.env.ANDROID_SERIAL || /^emulator-.*\tdevice$/m.test(execFileSync("adb", ["devices"], { encoding: "utf8" }))), "an emulator that runs, or a phone that ANDROID_SERIAL names"],
  name: [() => false, "its name after tools/test.mjs, because it opens windows on this screen"]
}

// `web` names the websites that are built first, and `first` another command before it. What builds in this folder has `builds`, as only one
// can do that at a time.
const web = (name, ...apps) => ({ name: `web/${name}`, run: `node platform/web/tests/${name}_test.mjs`, needs: ["browser"], web: apps })
const TESTS = [
  { name: "check", run: "blood check", builds: true, quick: true },
  { name: "lint", run: "blood lint", builds: true, quick: true },
  { name: "blood", run: "blood test", builds: true, quick: true },
  { name: "borders", run: "node tools/borders.mjs", builds: true, quick: true },
  ...["written", "guide"].map(job => ({ name: job, run: `./flodd agent job ${job} | tee /dev/stderr | grep -q '"lines":\\[\\]'`, quick: true })),
  { name: "limits/web", run: "node tools/limits.mjs web/hello web/tasks", web: ["hello", "tasks"], builds: true, quick: true },
  { name: "limits/bare", run: "node tools/limits.mjs bare/hello", first: "BARE=1 platform/linux/build.sh hello", needs: ["linux"], builds: true },
  { name: "limits/android", run: "node tools/limits.mjs android/hello", first: "platform/android/build.sh hello", needs: ["android"], builds: true },
  { name: "limits/speed", run: "node tools/limits.mjs speed", first: "blood build bench.main --opt z --lto full --strip-blame -o out/bench", needs: ["valgrind"], builds: true, quick: true },

  web("call", "code", "remote", "nearby", "tilt"), web("catch", "yard"), web("chat", "chat"), web("compute", "primes"), web("database", "notes"), web("decoder"), web("device", "device"),
  web("effect", "effects"), web("found", "walks"), web("fox", "fox"), web("gear", "gear"), web("halves", "tasks", "hello"), web("held"), web("install", "tasks", "walks"), web("lake", "lake"), web("lanterns", "lanterns"), web("marks", "walks"),
  web("letters", "notes"), web("look", "design"), web("matter", "tumble"), web("pictures", "tasks"), web("reader", "tasks", "gallery", "effects", "looks"), web("resize", "tasks"),
  web("site", "tasks", "gallery", "blog"), web("space", "space"), web("sprites", "moths"), web("pads", "rivet"), web("pace", "fox"), web("system", "native"), web("vault", "vault"), web("views", "cinema"), web("words", "scripts"),
  { ...web("glass"), first: "platform/gpu/tests/glass.sh && out/glass/platform/web/build.sh fox", builds: true },
  { name: "web/picture", run: "node platform/first/picture_test.mjs" },

  { name: "linux/window", run: "node platform/linux/tests/window_test.mjs", needs: ["gtk", "window"] },
  { name: "linux/catch", run: "node platform/linux/tests/catch_test.mjs", needs: ["gtk", "window"] },
  { name: "linux/open", run: "platform/linux/tests/open_test.sh out/linux/showcase/showcase", first: "platform/linux/build.sh showcase", needs: ["gtk", "window"], builds: true },
  { name: "linux/bare", run: "platform/linux/tests/bare_test.sh", needs: ["linux", "window"], builds: true },
  { name: "macos/reader", run: "platform/macos/tests/run.sh", needs: ["mac"], builds: true, shows: true },
  { name: "macos/catch", run: "platform/macos/tests/run.sh catch", needs: ["mac"], builds: true, shows: true },
  { name: "ios/reader", run: "FOR=mac platform/ios/tests/run.sh", needs: ["mac"], builds: true, shows: true },
  { name: "android/view", run: "platform/android/tests/run.sh", needs: ["linux", "java"], builds: true },
  { name: "android/open", run: "platform/android/tests/open_test.sh out/android/flodd.apk", first: "platform/android/build.sh showcase", needs: ["android", "phone"], builds: true },
  { name: "android/reload", run: "platform/android/dev/tests/run.sh" },

  { name: "gpu", run: "platform/gpu/tests/run.sh", needs: ["gtk"], builds: true },
  { name: "gpu/metal", run: "platform/gpu/tests/metal.sh", needs: ["mac"], builds: true },
  { name: "small", run: "platform/small/tests/run.sh", needs: ["linux"], builds: true },
  { name: "database", run: "platform/database/tests/run.sh", needs: ["sqlite", "sanitizer"] },

  { name: "flodd/build", run: "node platform/dev/build_test.mjs" },
  { name: "flodd/dev", run: "node platform/dev/dev_test.mjs", needs: ["browser"] },
  { name: "flodd/program", run: "platform/dev/program_test.sh", needs: ["tmux"], builds: true },
  { name: "flodd/run", run: "node --test platform/agent/tests/run_test.mjs", builds: true },
  { name: "flodd/mcp", run: "node --test platform/agent/tests/mcp_test.mjs", builds: true },
  { name: "flodd/use", run: "node platform/agent/tests/use_test.mjs", needs: ["browser", "gtk", "window", "tmux"], builds: true },
  // Last, as it takes the longest.
  { name: "apps", run: "./flodd check", builds: true }
]

// All websites that no line above opens are opened at least.
const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n"), used = new Set(TESTS.flatMap(t => t.web ?? []))
const others = tracked.map(f => f.match(/^examples\/(\w+)\/embed\.blood$/)?.[1]).filter(app => app && !used.has(app))
TESTS.splice(-1, 0, { ...web("open", ...others), run: `node platform/web/tests/open_test.mjs ${others.join(" ")}` })

// A file with a test that no line calls.
const files = tracked.filter(f => /_test\.(mjs|sh|c|m)$|\/tests\/\w+\.sh$/.test(f))
const called = JSON.stringify(TESTS)
const forgotten = files.filter(f => !called.includes(f))
if (forgotten.length) { console.error(`no line in tools/test.mjs runs ${forgotten.join(", ")}`); process.exit(1) }

const wanted = process.argv.slice(2)
if (wanted.includes("--list")) { for (const t of TESTS) console.log(t.name.padEnd(18), t.run); process.exit() }
const names = (w, t) => t.name === w || t.name.startsWith(`${w}/`)
const chosen = TESTS.filter(t => !wanted.length || wanted.some(w => w === "quick" ? t.quick : names(w, t)))
const unknown = wanted.filter(w => w !== "quick" && !TESTS.some(t => names(w, t)))
if (unknown.length) { console.error(`no test ${unknown.join(", ")}; --list names them`); process.exit(2) }
mkdirSync(logs, { recursive: true })

// Where nobody sits, as on a server, STRICT=1 runs all.
const hidden = t => t.shows && !process.env.STRICT && !wanted.some(w => names(w, t))
const lacks = t => [...t.needs ?? [], ...hidden(t) ? ["name"] : []].filter(n => { const need = NEEDS[n]; need.there ??= need[0](); return !need.there })
const here = chosen.filter(t => !lacks(t).length), missing = chosen.filter(t => lacks(t).length)

// Runs a command of the shell and answers whether it went well. What it says goes into the log.
const run = (command, log) => new Promise(done => {
  const out = openSync(log, "a")
  const child = spawn("sh", ["-c", command], { stdio: ["ignore", out, out], detached: true })
  const late = setTimeout(() => process.kill(-child.pid, "SIGKILL"), 15 * 60_000)
  child.on("close", code => { clearTimeout(late); closeSync(out); done(code === 0) })
})

// So many may run at once: one that builds, and some beside it. More would make those fail that look at a clock.
const gate = free => {
  const waiting = []
  return { enter: () => free > 0 ? void free-- : new Promise(go => waiting.push(go)), leave: () => waiting.length ? waiting.shift()() : free++ }
}
const building = gate(1), beside = gate(Math.max(1, Math.floor(availableParallelism() / 2)))
const sites = {}
const site = app => sites[app] ??= (async () => {
  const log = join(logs, `build-${app}.log`)
  await run(`: > '${log}'`, log); await building.enter()
  try { return await run(`platform/web/build.sh ${app}`, log) ? "" : log } finally { building.leave() }
})()

const failed = []
const test = async t => {
  const log = join(logs, `${t.name.replaceAll("/", "-")}.log`)
  await run(`: > '${log}'`, log)
  const broken = (await Promise.all((t.web ?? []).map(site))).find(l => l)
  const lane = t.builds ? building : beside
  await lane.enter()
  const start = Date.now()
  const well = !broken && (!t.first || await run(t.first, log)) && await run(t.run, log)
  lane.leave()
  console.log(`${well ? "ok    " : "FAILED"} ${t.name.padEnd(18)} ${((Date.now() - start) / 1000).toFixed(0).padStart(4)} s`)
  if (!well) {
    failed.push(t.name)
    console.log(readFileSync(broken ?? log, "utf8").trimEnd().split("\n").slice(-25).map(l => `       ${l}`).join("\n"))
  }
}
const begin = Date.now()
// Two runs in one copy of the repository would take files, windows and examples from under each other.
const other = join(logs, "running")
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
if (existsSync(other) && alive(Number(readFileSync(other, "utf8")))) { console.error(`another run of the tests is going on here, process ${readFileSync(other, "utf8")}`); process.exit(2) }
writeFileSync(other, String(process.pid))
process.on("exit", () => rmSync(other, { force: true }))
// So would tests that call the command while it builds itself, which it does when its code changed.
if (spawnSync("./flodd", ["help"], { stdio: ["ignore", "ignore", "inherit"] }).status) process.exit(1)
await Promise.all(here.map(test))
for (const t of missing) console.log(`-      ${t.name.padEnd(18)} needs ${lacks(t).map(n => NEEDS[n][1]).join("; ")}`)
console.log(`${here.length - failed.length} passed, ${failed.length} failed${failed.length ? ` (${failed.join(" ")})` : ""}, ${missing.length} cannot run here, ${((Date.now() - begin) / 60_000).toFixed(1)} min`)
process.exit(failed.length || (process.env.STRICT && missing.length) ? 1 : 0)
