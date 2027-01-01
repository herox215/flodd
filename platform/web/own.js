// The views of the app's own code in web/, for `ui.native_view` of packages/flodd/core/pictures/views.blood.
import { DEVICE } from "./jobs.js"
import { CODE } from "./call.js"

// Lets the code fill the element for "Camera.preview front", and answers how to end what it began.
DEVICE.own = (el, said) => {
  const [, name, what, text] = /^(\S*)\.(\S*) ([^]*)$/.exec(said) ?? []
  const made = (async () => CODE[name][what](text, el))().catch(err => console.warn(`the view "${said}" failed:`, err))
  return async () => (await made)?.()
}
