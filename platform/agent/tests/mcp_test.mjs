// Tests `flodd mcp` as a client uses it: node --test platform/agent/tests/mcp_test.mjs
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createInterface } from "node:readline"
import { it } from "node:test"
import { has, ROOT } from "./flodd.mjs"

async function serve(use) {
  const place = fs.mkdtempSync(path.join(os.tmpdir(), "flodd-mcp-"))
  const server = spawn(path.join(ROOT, "flodd"), ["mcp", place], { stdio: ["pipe", "pipe", "inherit"] })
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  const write = text => server.stdin.write(`${text}\n`)
  const next = async () => JSON.parse((await lines.next()).value)
  const ask = (method, params = {}) => { write(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })); return next() }
  // Answers the text, whether it failed, and the pictures.
  const tool = async (name, given = {}) => {
    const { content, isError } = (await ask("tools/call", { name, arguments: given })).result
    return [content[0].text, isError, content.slice(1)]
  }
  try { await use({ place, write, next, ask, tool }) } finally {
    server.stdin.end()
    if (server.exitCode === null) await once(server, "exit")
    fs.rmSync(place, { recursive: true, force: true })
  }
}

it("an app is made, changed, used and seen", () => serve(async ({ place, write, ask, tool }) => {
  assert.equal((await ask("initialize", { protocolVersion: "2025-03-26" })).result.protocolVersion, "2025-03-26")
  write('{"jsonrpc": "2.0", "method": "notifications/initialized"}')
  const { tools } = (await ask("tools/list")).result
  assert(tools.some(t => t.name === "run") && tools.every(t => t.description && t.inputSchema.type === "object"))
  has((await tool("create", { app: "shop", name: "Shop" }))[0], "Made Shop")
  has((await tool("files", { app: "shop" }))[0], "app.blood  ")
  has((await tool("read", { app: "shop", file: "app.blood" }))[0], '"Count: ', "   1 ")
  has((await tool("edit", { app: "shop", file: "app.blood", old: '"Count: ', new: '"Sum: ' }))[0], "changed app.blood:")
  let [said, failed, pictures] = await tool("run", { app: "shop", steps: ["tap Add one", "expect Sum: 1"], picture: "page", save: "one" })
  assert(!failed, said)
  has(said, "state count: 0 -> 1", "not: .png")
  assert.equal(Buffer.from(pictures[0].data, "base64").toString("latin1", 1, 4), "PNG")
  assert(fs.existsSync(path.join(place, "shop/tests/one.steps")));
  [said, failed] = await tool("run", { app: "shop", steps: ["tap Nothing"] })
  assert(failed)
  has(said, 'nothing on the screen is named "Nothing"')
}))

it("it shows an app until it ends", async () => {
  const there = async address => fetch(address).then(r => r.ok, () => false)
  let address
  await serve(async ({ tool }) => {
    await tool("create", { app: "shop", name: "Shop" })
    const [said, failed] = await tool("dev", { app: "shop", port: 8297 })
    assert(!failed, said)
    address = said.match(/http:\/\/\S+/)[0]
    assert(await there(address), said)
    assert.equal((await tool("dev", { app: "shop" }))[0], said)
    has((await tool("use", { app: "shop", steps: ["see"] }))[0], "no page shows the app")
  })
  for (let n = 0; n < 50 && await there(address); n++) await new Promise(r => setTimeout(r, 100))
  assert(!await there(address), "the page is still there")
})

it("it stays in its folder and survives mistakes", () => serve(async ({ place, write, next, ask, tool }) => {
  await tool("create", { app: ".", name: "Here" })
  fs.symlinkSync("/etc", path.join(place, "away"))
  for (const [app, file] of [["..", "x"], [".", "../x"], [".", "/etc/hostname"], [".", "away/hostname"], [".", ".flodd/AGENTS.md"]]) assert((await tool("read", { app, file }))[1], file)
  assert((await tool("write", { app: ".", file: "away/x", text: "x" }))[1])
  await tool("create", { app: "shop", name: "Shop" })
  for (const file of ["/etc/hostname", "../../../../../../etc/hostname", "../away/hostname"]) has((await tool("run", { app: "shop", steps: [`reply /x ${file}`] }))[0], `${file} lies outside of`)
  has((await tool("read"))[0], "needs app, file")
  has((await tool("run", { app: ".", steps: ["--net"] }))[0], "fields beside steps")
  has((await tool("run", { app: ".", steps: "see" }))[0], "steps is a list of texts")
  assert((await ask("tools/call", { name: "rm" })).error)
  assert((await ask("nonsense")).error)
  write("{")
  assert.equal((await next()).error.code, -32700)
  has((await tool("guide", { topic: "databases" }))[0], "## Databases")
  has((await tool("steps"))[0], "tap NAME")
  has((await tool("api", { words: ["FilledButton"] }))[0], "ui.button(")
}))
