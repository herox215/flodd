// SQLite, for the orders QUERY and CHANGE of packages/flodd/host/embed_work.blood. Browsers have none, so the first order
// loads it, and database_worker.js runs it beside the page.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const waiting = new Map()
let worker, count = 0

// `DEVICE.database` says where the worker and its module are. A page in a single file has both in it.
async function begin() {
  const { script, module, fleeting } = DEVICE.database
  const made = new Worker(script)
  made.onmessage = ({ data: { id, code, why, body } }) => {
    if (code) console.warn("the database refused:", why)
    waiting.get(id)(code, body)
    waiting.delete(id)
  }
  made.onerror = () => {
    worker = undefined
    for (const done of waiting.values()) done(RESULT.storage)
    waiting.clear()
  }
  const file = await module()
  made.postMessage({ module: file, fleeting })
  return made
}

function order(change) {
  return async ({ ms, name, head, body }, done) => {
    // The ready-made first picture shows an app without saved data, so from now on it is left out.
    if (change) try { localStorage.flodd = 1 } catch {}
    const id = ++count
    waiting.set(id, done)
    worker ??= begin()
    try { (await worker).postMessage({ id, name, steps: new TextEncoder().encode(head), change, count: ms, body }) }
    catch (err) {
      // Without a network the next order tries again.
      worker = undefined
      waiting.delete(id)
      console.warn("no database:", err.message)
      done(RESULT.storage)
    }
  }
}

DEVICE[ORDER.query] = order(false)
DEVICE[ORDER.change] = order(true)
