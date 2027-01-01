// The date and time, for the order NOW of packages/flodd/host/embed_work.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

DEVICE[ORDER.now] = (_, done) => {
  const d = new Date()
  done(RESULT.done, new TextEncoder().encode([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].join(" ")))
}
