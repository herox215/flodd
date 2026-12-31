// Shows, moves, cuts, hides and plays the video and the web page of the built example.
//   platform/web/build.sh cinema && NODE_PATH=$(npm root -g) node platform/web/tests/views_test.mjs [PICTURE.png [VIDEO]]
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import { createRequire } from "node:module"
const { chromium } = createRequire(import.meta.url)("playwright")

const KINDS = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".fonts": "application/octet-stream" }
const root = new URL("../../../", import.meta.url)
const [picture, film] = process.argv.slice(2)
// Three red pictures, 32 by 18.
const FILM = film ? await readFile(film) : Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIoEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggIS7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAxV0GNTGF2ZjYwLjE2LjEwMUSJiECCwAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYgXLP+Vb0H4EZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAvrwgDgibCBILqBEpqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDFzc9ZjwItjxYgXLP+Vb0H4EWfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuNjAwMDAwMDAwAB9DtnXu54EAo7uBAACA0AIAnQEqIAASAABHCIWFiIWEiAICAnWqA/gCCCEIPQD+/W7z/8guWF1yNf/kx38mO/kx3/yUAKOVgQDIALEBAAEQEAAYABhYL/QACHAAo5WBAZAAsQEAARAQABgAGFgv9AAIcAAcU7trkbuPs4EAt4r3gQHxggGf8IED", "base64")
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.replace(/\/$/, "/index.html")
  if (path === "/film.webm") return res.writeHead(200, { "Content-Type": "video/webm" }).end(FILM)
  try {
    res.writeHead(200, { "Content-Type": KINDS[extname(path)] }).end(await readFile(new URL(`out${path}`, root)))
  } catch { res.writeHead(404).end() }
})
await new Promise(done => server.listen(0, "127.0.0.1", done))
const home = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({ channel: "chromium" })
const page = await (await browser.newContext({ viewport: { width: 420, height: 700 } })).newPage()
page.on("pageerror", err => { throw err })
await page.route("https://example.com/**", r => r.fulfill({ contentType: "text/html", body: "<body style='font:20px sans-serif;background:#eef'><h2>Tickets</h2><button onclick='this.textContent=`Bought`;(window.flodd ?? parent).postMessage(`two seats`,`*`)'>Buy</button><p></p><script>addEventListener('message', ev => document.querySelector('p').textContent = ev.data)</script>" }))
const GIF = Buffer.from("R0lGODlhAQABAIAAAP8AAP///ywAAAAAAQABAAACAkQBADs=", "base64")
await page.route("https://upload.wikimedia.org/**", r => r.fulfill({ contentType: "image/gif", body: GIF }))
await page.goto(`${home}/cinema/#${home}/film.webm`)
const video = page.locator("video"), frame = page.locator("iframe")
const tap = async name => { const b = await page.locator(".flodd-reader").getByRole("button", { name, exact: true }).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2) }
const until = (what, told) => page.waitForFunction(what, null, { timeout: 5000 }).catch(() => assert.fail(told))
try {
  await until(() => document.querySelector("video")?.src.endsWith("film.webm"), "the video has its address")
  assert.equal(await video.count(), 1)
  const at = await video.boundingBox()
  assert.ok(at.x === 20 && at.width === 380 && Math.abs(at.height - 380 * 9 / 16) <= 1, JSON.stringify(at))
  assert.equal(await video.getAttribute("aria-label"), "Trailer")
  await until(() => document.querySelector("video").readyState >= 2, "it loads")
  assert.ok(await video.evaluate(v => v.paused && v.controls && v.loop && v.muted))

  // A video with the focus has its own keys, which do not scroll the page.
  assert.deepEqual(await video.evaluate(v => [" ", "ArrowDown", "Home"].filter(key => !v.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })))), [])

  await tap("Play")
  await until(() => !document.querySelector("video").paused && document.querySelector("video").currentTime > 0, "it plays")
  await until(() => document.querySelector("img")?.complete && document.querySelector("img").naturalWidth === 1, "the moving picture is there")
  const image = page.locator("img")
  assert.equal(await image.getAttribute("alt"), "The earth turns")
  assert.equal(await image.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + 9, r.y + 9).localName !== "img" }), true, "touches go through it")

  await tap("Tickets")
  await frame.waitFor()
  await page.frameLocator("iframe").getByRole("button", { name: "Buy" }).click()
  await page.frameLocator("iframe").getByText("Bought").waitFor()
  assert.equal(await frame.getAttribute("title"), "Tickets")
  await page.locator(".flodd-reader").getByText("The page says: two seats").waitFor({ state: "attached" })
  await page.frameLocator("iframe").getByText("Enjoy the film").waitFor()
  // Only the pages in the app are heard.
  await page.evaluate(() => postMessage("nobody", "*"))
  if (picture) { await page.waitForTimeout(300); await page.screenshot({ path: picture }) }

  // The wheel over the video moves the page, and the video with it, cut off at the top.
  await page.mouse.move(at.x + 50, at.y + 50)
  await page.mouse.wheel(0, 120)
  await until(() => document.querySelector("video").style.clipPath, "it is cut")
  await page.waitForTimeout(600)
  const moved = await video.boundingBox()
  assert.equal(moved.y, at.y - 120)
  assert.equal(await video.evaluate(v => v.style.clipPath), `inset(${120 - at.y}px 0px 0px)`)
  assert.ok(await video.evaluate(v => !v.paused), "it plays on")

  await tap("About")
  await until(() => document.querySelector("video").style.visibility === "hidden", "a dialog hides it")
  await page.waitForTimeout(500) // the dialog moves in, and its button with it
  await tap("Good")
  assert.equal(await page.locator(".flodd-reader").getByText("nobody").count(), 0)
  await until(() => document.querySelector("video").style.visibility === "", "it is back")
  await tap("Tickets")
  await until(() => !document.querySelector("iframe"), "the page is gone")
  await tap("Pause")
  await until(() => document.querySelector("video").paused, "it stops")

  // A video whose address is none stays empty, and the rest goes on.
  await page.goto("about:blank")
  await page.goto(`${home}/cinema/#http://[`)
  await until(() => document.querySelector("video")?.src === "about:blank" && document.querySelector("img"), "the moving picture after the video is there")
  console.log("ok: videos, moving pictures and web pages")
} finally { await browser.close(); server.close() }
