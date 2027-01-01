// The app's `compute` for packages/flodd/extras/device/compute.blood. Each task has a worker with the module of the app, so no picture waits for it, and several run at once.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

// The worker gets the text of this function, so it uses nothing outside. The app itself knows nothing of this copy of its module.
async function compute(module, task) {
  const { exports: e } = await WebAssembly.instantiate(module)
  e.__wasm_call_ctors?.()
  const at = e.blood_alloc(task.length, 16) >>> 0
  new Uint8Array(e.memory.buffer).set(task, at)
  const found = e.fl_compute(at, task.length)
  if (!found) throw new Error("the app's compute takes another type")
  const size = Number(e.fl_computed(found, 0, 0)), to = e.blood_alloc(size, 16) >>> 0
  e.fl_computed(found, to, size)
  return new Uint8Array(e.memory.buffer, to, size).slice()
}

DEVICE[ORDER.compute] = ({ body }, done) => {
  let worker, url
  const end = said => {
    worker?.terminate()
    URL.revokeObjectURL(url)
    const failed = typeof said === "string"
    if (failed) console.warn("a task broke off:", said)
    done(failed ? RESULT.refused : RESULT.done, failed ? new Uint8Array(0) : said)
  }
  // Where the rules of a website allow no such worker, the page does the work itself.
  const alone = () => compute(DEVICE.module, body).catch(err => err.message).then(end)
  try {
    url = URL.createObjectURL(new Blob([`onmessage = ({ data }) => (${compute})(...data).catch(err => err.message).then(said => postMessage(said))`], { type: "text/javascript" }))
    worker = new Worker(url)
    worker.onmessage = ({ data }) => end(data)
    worker.onerror = alone
    worker.postMessage([DEVICE.module, body])
  } catch { alone() }
  return () => { worker?.terminate(); URL.revokeObjectURL(url) }
}
