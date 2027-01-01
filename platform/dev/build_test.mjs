// Builds a new app in a folder with a space and signs of the shell in its path, for the web and on Linux also with a window, and opens the website with `flodd serve`:
//   node platform/dev/build_test.mjs
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const flodd = fileURLToPath(new URL("../../flodd", import.meta.url))
const linux = spawnSync("pkg-config", ["--exists", "gtk4", "libsoup-3.0", "egl", "glesv2"]).status === 0 && process.platform === "linux"
const dir = mkdtempSync(join(tmpdir(), "flodd R&D $HOME "))
let server
try {
  execFileSync(flodd, ["create", "--name", "Spacey", "--platforms", linux ? "web,linux" : "web"], { cwd: dir })
  // A file that Flodd had before an update and that no longer compiles does not stop the build.
  const gone = join(dir, ".flodd/packages/flodd/gone.blood")
  writeFileSync(gone, 'namespace flodd\n\nextern service Gone { fn gone(n: u32) = "fl_gone"; }\n')
  for (const kind of ["release", "debug"]) execFileSync(flodd, ["build", kind], { cwd: dir, stdio: ["ignore", "ignore", "inherit"] })
  assert(!existsSync(gone))
  // The second build did not take the first one for a part of the app.
  assert(!existsSync(join(dir, ".flodd/examples/spacey/build")))
  if (linux) assert(statSync(join(dir, "build/release/linux/spacey")).size > 0 && existsSync(join(dir, "build/debug/linux/spacey")))

  const site = join(dir, "build/release/web")
  for (const port of ["99999", "abc", "-1"]) {
    const said = spawnSync(flodd, ["serve", site, port], { encoding: "utf8", timeout: 10_000 })
    assert.notEqual(said.status, 0)
    assert(said.stderr.includes(`${port} is not a port`), said.stderr)
  }
  server = spawn(flodd, ["serve", site], { stdio: ["ignore", "pipe", "inherit"] })
  const address = await new Promise(done => server.stdout.on("data", text => { const at = /http\S+/.exec(text); if (at) done(at[0]) }))
  // The page is read before the next request, because Node 22.23.4 crashes when a connection ends before that.
  const whole = await fetch(address), body = await whole.arrayBuffer(), head = await fetch(address, { method: "HEAD" })
  assert.deepEqual([whole.status, head.status], [200, 200])
  assert.equal(Number(head.headers.get("content-length")), body.byteLength)
  assert.equal(head.headers.get("content-type"), whole.headers.get("content-type"))
  assert.equal((await head.arrayBuffer()).byteLength, 0)
  assert.equal((await fetch(`${address}none`, { method: "HEAD" })).status, 404)
  console.log("ok")
} finally {
  if (server) { server.kill(); await once(server, "exit") }
  rmSync(dir, { recursive: true, force: true })
}
