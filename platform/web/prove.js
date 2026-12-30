// Whether it is the person, for packages/flodd/safe.blood: a browser has no question for that without a server.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./orders.js"

DEVICE[ORDER.prove] = (_, done) => done(RESULT.refused)
