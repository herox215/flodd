// Code of the app's own for browsers, for packages/flodd/extras/device/call.blood. `flodd tool page` puts what each file in the app's folder web/ exports into CODE,
// under the name of the file.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

export const CODE = {}
const LATER = {}
const asBytes = said => said instanceof Uint8Array ? said : new TextEncoder().encode(said ?? "")

DEVICE[ORDER.call] = async ({ name, body, until }, done) => {
  const dot = name.lastIndexOf("."), code = CODE[name.slice(0, dot)], what = name.slice(dot + 1)
  // Only the first end counts, and nothing after the app cancelled it.
  let over = false, stop = () => {}
  const cancel = () => { over = true; stop() }
  const end = (code, said, head) => { if (!over) { over = true; done(code, asBytes(said), head) } }
  const call = {
    body, later: LATER,
    answer: (said, head) => end(RESULT.done, said, head),
    more: (said, head) => { if (!over) done(RESULT.piece, asBytes(said), head, cancel) },
    refuse: () => end(RESULT.refused), dismiss: () => end(RESULT.dismissed), missing: () => end(RESULT.missing), offline: () => end(RESULT.offline),
    onCancel: then => { if (over) then(); else stop = then }, // the app can cancel while the code still asks the person
  }
  until(cancel)
  try {
    if (!code || !Object.hasOwn(code, what)) throw new Error("there is no such code in web/")
    const said = await code[what](new TextDecoder().decode(body), call)
    if (said !== LATER) call.answer(said)
  } catch (err) {
    console.warn(`the call of ${name} failed:`, err)
    call.refuse()
  }
}
