// A photo from the camera app or the person's own ones, for the order PHOTO of packages/flodd/host/embed_work.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

DEVICE[ORDER.photo] = ({ ms: library }, done) => {
  const input = DEVICE.input = document.createElement("input") // held, or Safari may forget it while the camera is open
  input.type = "file"
  // Phones turn their own formats into one of these, which all browsers show.
  input.accept = library ? "image/jpeg,image/png,image/webp,image/gif" : "image/*"
  if (!library) input.setAttribute("capture", "environment")
  input.oncancel = () => done(RESULT.dismissed)
  input.onchange = () => input.files[0].arrayBuffer().then(b => done(RESULT.done, new Uint8Array(b)), () => done(RESULT.storage))
  // Without a tap the browser would do nothing and not say so.
  if (navigator.userActivation?.isActive === false) done(RESULT.refused)
  else input.click()
}
