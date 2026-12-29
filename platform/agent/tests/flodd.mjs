// What the tests here share: the command as a person calls it, and apps that only exist for a test.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, "../../..")

// Answers the exit code and all that was printed.
export const command = (words, cwd = ROOT) => new Promise(done => {
  const child = spawn(path.join(ROOT, "flodd"), words, { cwd, stdio: ["ignore", "pipe", "pipe"] })
  let said = "", wrong = ""
  child.stdout.setEncoding("utf8").on("data", d => said += d)
  child.stderr.setEncoding("utf8").on("data", d => wrong += d)
  child.on("close", code => done([code, said + wrong]))
})
export const flodd = (...words) => command(words)

// Runs the command, and wants its exit code and these parts of what it prints. Those that begin with `not: ` must not be there.
export async function check(words, code = 0, ...parts) {
  const [got, out] = await flodd(...words)
  assert.equal(got, code, `flodd ${words.join(" ")}\n${out}`)
  has(out, ...parts)
  return out
}

export function has(out, ...parts) {
  for (const part of parts) {
    if (part.startsWith("not: ")) assert(!out.includes(part.slice(5)), `should not have: ${part.slice(5)}\n${out}`)
    else assert(out.includes(part), `should have: ${part}\n${out}`)
  }
}

export const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8")

const same = text => text

// Puts an app of this folder, `from`, among the examples as `name` while `use` runs. `change` gets and answers its app.blood.
export async function trial(from, name, use, change = same) {
  const app = path.join(ROOT, "examples", name)
  assert(!fs.existsSync(app), `examples/${name} is in the way`)
  try {
    fs.cpSync(path.join(HERE, from), app, { recursive: true })
    const put = (file, text) => fs.writeFileSync(path.join(app, file), text.replace(/\bhello\b/g, name).replace(/^namespace .*/m, `namespace ${name}`))
    for (const file of ["embed.blood", "package.blood"]) put(file, read("examples/hello", file))
    const old = fs.readFileSync(path.join(app, "app.blood"), "utf8"), text = change(old)
    assert(change === same || text !== old, "the change did not fit")
    put("app.blood", text)
    await use(app)
  } finally {
    fs.rmSync(app, { recursive: true, force: true })
  }
}
