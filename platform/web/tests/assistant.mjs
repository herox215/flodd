// The server that `examples/chat` talks to: it says the same to everyone, in pieces. Its paths other than /chat each go wrong in one way.
//   node platform/web/tests/assistant.mjs     then open the example, which asks http://127.0.0.1:8787/chat
import { createServer } from "node:http"

export const ANSWER = 30
const WORDS = ["Käse ", "is **good", "** 🧀.\n\n", ...Array.from({ length: ANSWER }, (_, i) => `- Line ${i + 1}\n`)]

export function assistant() {
  const heard = []
  const server = createServer(async (req, res) => {
    const open = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }
    if (req.method === "OPTIONS") return res.writeHead(204, open).end()
    let body = ""
    for await (const part of req) body += part
    const one = { path: req.url, body, closed: false, type: req.headers["content-type"] }
    heard.push(one)
    res.on("close", () => { one.closed = !res.writableEnded })
    if (req.url === "/busy") return res.writeHead(429, open).end()
    res.writeHead(200, { ...open, "Content-Type": "text/event-stream" })
    if (req.url === "/slow") return res.write('data: "Wait"\n\n')
    const all = Buffer.from(WORDS.map(w => `data: ${JSON.stringify(w)}\n\n`).join("")), step = req.url === "/bytes" ? 1 : 25
    for (let at = 0; at < all.length; at += step) {
      if (req.url === "/broken" && at > 60) return res.destroy()
      res.write(all.subarray(at, at + step))
      await new Promise(done => setTimeout(done, step === 1 ? 1 : 30))
    }
    res.end("data: [DONE]\n\n")
  })
  return { server, heard }
}

if (process.argv[1]?.endsWith("assistant.mjs")) assistant().server.listen(8787, "127.0.0.1")
