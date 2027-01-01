// The microphone, for packages/flodd/extras/device/record.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

const recordings = new Map()

DEVICE[ORDER.record] = ({ id, ms: longest }, done) => {
  let over = false, recorder, clock
  const quiet = () => { recorder?.stream.getTracks().forEach(t => t.stop()); clearTimeout(clock); recordings.delete(id) }
  // While the person is still asked, there is nothing to finish.
  recordings.set(id, () => { over = true; quiet(); done(RESULT.dismissed) })
  const ask = navigator.mediaDevices?.getUserMedia({ audio: true }) ?? Promise.reject(new Error("only on https"))
  ask.then(stream => {
    const parts = []
    recorder = new MediaRecorder(stream, MediaRecorder.isTypeSupported("audio/mp4") ? { mimeType: "audio/mp4" } : {})
    if (over) return quiet()
    recorder.ondataavailable = ev => parts.push(ev.data)
    recorder.onstop = async () => {
      quiet()
      if (over) return
      const all = new Blob(parts)
      done(RESULT.done, new Uint8Array(await all.arrayBuffer()), `Type: ${recorder.mimeType.split(";")[0]}`)
    }
    recorder.start()
    clock = setTimeout(() => recorder.stop(), longest)
    recordings.set(id, () => recorder.stop())
  }).catch(err => {
    console.warn("no recording:", err.message)
    quiet()
    if (!over) done(err.name === "NotAllowedError" ? RESULT.dismissed : RESULT.refused)
  })
  return () => { over = true; if (recorder?.state === "recording") recorder.stop(); else quiet() }
}

DEVICE[ORDER.recorded] = ({ ms: id }) => recordings.get(id)?.()
