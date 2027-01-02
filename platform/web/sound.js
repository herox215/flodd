// Sounds, for the order SOUND of packages/flodd/extras/device/gear.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

// A short sound that the app brings itself goes through one speaker that stays open. With an <audio> of its own for each, an iPhone holds the page up for some
// pictures whenever one begins, and a game begins ten in a second. Long ones would take much memory there, so they stay with <audio>, and so do files,
// what the speaker cannot decode, and what comes before the browser lets the speaker start, which it does in answer to the person.
const SHORT_SOUND = 1 << 20, SOUNDS_KEPT = 64, SOUND_KEPT_UP_TO = 10 /* s */, SPEAKER_RESTS = 10000 // ms
const heard = new Map() // sounds that are decoded, as the same ones come again and again
let speaker, speaking = 0, silence

// An open speaker takes power, so it closes after a while without a sound.
const wakeSpeaker = () => {
  clearTimeout(silence)
  speaker.resume().catch(() => {}) // also while it says that it runs, as it may be on its way to rest
  if (!speaking) silence = setTimeout(() => speaker.suspend(), SPEAKER_RESTS)
}

const hearSound = body => {
  let key = body.length
  for (const four of new Uint32Array(body.buffer, 0, key >> 2)) key = Math.imul(key, 31) + four | 0
  let sound = heard.get(key)
  if (!sound) {
    if (heard.size === SOUNDS_KEPT) heard.delete(heard.keys().next().value)
    heard.set(key, sound = speaker.decodeAudioData(body.slice().buffer))
    // Decoded, a minute of music takes over 20 MB.
    sound.then(({ duration }) => { if (duration > SOUND_KEPT_UP_TO) heard.delete(key) }, () => {})
  }
  return sound
}

const speak = (body, volume, from, loop, done, other) => {
  let node, stop = () => {
    stop = () => {}
    speaking--
    node?.stop()
    wakeSpeaker()
  }
  speaking++
  wakeSpeaker()
  const mine = stop
  hearSound(body).then(buffer => {
    if (stop !== mine) return
    const loudness = speaker.createGain()
    node = speaker.createBufferSource()
    Object.assign(node, { buffer, loop, onended: () => { if (stop === mine) { stop(); done(RESULT.done) } } })
    loudness.gain.value = volume
    node.connect(loudness).connect(speaker.destination)
    node.start(0, from)
  }, () => { if (stop === mine) { stop(); stop = other() } })
  return () => stop()
}

const playAudio = (address, own, volume, from, loop, done) => {
  const audio = new Audio(address)
  const stop = () => { audio.onended = audio.onerror = null; audio.pause(); if (own) URL.revokeObjectURL(address) }
  const over = (code, bytes) => { stop(); done(code, bytes) }
  Object.assign(audio, { volume, loop, currentTime: from })
  audio.onended = () => over(RESULT.done)
  audio.onerror = () => over(navigator.onLine ? RESULT.refused : RESULT.offline)
  audio.play().catch(err => { if (err.name === "NotAllowedError") over(RESULT.refused) })
  return stop
}

DEVICE[ORDER.sound] = ({ name, head, body }, done) => {
  const [volume, from, loops] = head.split("\n").map(Number), how = [volume / 100, from / 1000, !!loops, done]
  if (!body.length) return playAudio(new URL(name, document.baseURI), false, ...how)
  if (!speaker) {
    speaker = new AudioContext()
    for (const kind of ["pointerup", "touchend", "keydown"]) document.addEventListener(kind, wakeSpeaker, true)
  }
  const aloud = () => playAudio(URL.createObjectURL(new Blob([body])), true, ...how)
  if (body.length < SHORT_SOUND && speaker.state === "running") return speak(body, ...how, aloud)
  wakeSpeaker()
  return aloud()
}
