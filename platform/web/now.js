// The date and time, for the order NOW of packages/flodd/embed_work.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./orders.js"

DEVICE[ORDER.now] = (_, done) => {
  const d = new Date()
  done(RESULT.done, new TextEncoder().encode([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].join(" ")))
}
