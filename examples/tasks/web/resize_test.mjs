// Changes the size of a website in each frame, as somebody does who pulls at the window, and looks at the canvas right before the browser
// shows it: it must have been drawn, and at its new size.
//   examples/tasks/web/build.sh tasks && NODE_PATH=$(npm root -g) node examples/tasks/web/resize_test.mjs [APP]
import assert from "node:assert/strict"
import { pagesOf } from "./chip_pages.mjs"

const { open, close } = await pagesOf(process.argv[2] ?? "tasks")
let failed = 0
for (const how of ["cpu", "chip"]) {
  const page = await open(how === "cpu" ? "#cpu" : "", 0)
  await page.waitForTimeout(1500)
  const seen = await page.evaluate(async () => {
    const seen = [], pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
    const canvas = document.getElementById("app")
    const look = () => {
      const all = [...document.querySelectorAll("canvas")].filter(c => c.width), front = all.at(-1), { width, height } = front
      pen.canvas.width = width
      pen.canvas.height = height
      pen.drawImage(front, 0, 0)
      const colors = new Set(new Uint32Array(pen.getImageData(0, 0, width, height).data.buffer))
      seen.push({ colors: colors.size, off: Math.abs(width - canvas.getBoundingClientRect().width * devicePixelRatio) })
    }
    // Comes after the observer of the app, in the same frame.
    const watch = new ResizeObserver(look)
    watch.observe(canvas)
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    seen.length = 0
    for (let n = 1; n <= 40; n++) {
      canvas.style.width = `${700 - n * 5}px`
      await new Promise(requestAnimationFrame)
    }
    await new Promise(requestAnimationFrame)
    return seen
  })
  const empty = seen.filter(s => s.colors < 2).length, off = seen.filter(s => s.off > 1).length
  console.log(`${how}: ${seen.length} sizes, ${empty} empty, ${off} at an old size`)
  if (seen.length < 30 || empty || off) failed++
}
await close()
assert.equal(failed, 0, "the window flickers while its size changes")
