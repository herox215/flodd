// Whether it is the person, for packages/flodd/safe.blood: a browser has no question for that without a server.
import { DEVICE, RESULT } from "./jobs.js"

DEVICE[35] = (_, done) => done(RESULT.refused)
