// Sounds, for the order SOUND of packages/flodd/extras/device/gear.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

// A short sound that the app brings itself goes through one speaker that stays open. With an <audio> of its own for each, an iPhone holds the page up for some
// pictures whenever one begins, and a game begins ten in a second. Long ones would take much memory there, so they stay with <audio>, and so do files,
// what the speaker cannot decode, and what comes before the browser lets the speaker start, which it does in answer to the person.
const SHORT_SOUND = 1 << 20, SOUNDS_KEPT = 64, SOUND_KEPT_UP_TO = 10 /* s */, SPEAKER_RESTS = 10000 // ms
const heard = new Map() // sounds that are decoded, as the same ones come again and again
const playing = new Map() // how to change those that play, by the number of their order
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

// What lies in the middle is as loud on both sides as without the panner, which makes one channel softer there.
const loudOf = ({ volume, side }, channels) => channels > 1 ? volume : volume / Math.cos(Math.PI / 4 * (1 - Math.abs(side)))

const speak = (id, body, how, done, other) => {
  let node, stop = () => {
    stop = () => {}
    speaking--
    node?.stop()
    wakeSpeaker()
  }
  speaking++
  wakeSpeaker()
  const mine = stop
  playing.set(id, ({ volume, speed, side }) => { how = { ...how, volume, speed, side } }) // until it is decoded
  hearSound(body).then(buffer => {
    if (stop !== mine) return
    const loudness = speaker.createGain(), place = speaker.createStereoPanner()
    node = speaker.createBufferSource()
    Object.assign(node, { buffer, loop: how.loop, onended: () => { if (stop === mine) { stop(); done(RESULT.done) } } })
    const channels = buffer.numberOfChannels
    loudness.gain.value = loudOf(how, channels)
    node.playbackRate.value = how.speed
    place.pan.value = how.side
    node.connect(loudness).connect(place).connect(speaker.destination)
    node.start(0, how.from)
    // At once it would crackle.
    const slide = (what, to) => what.setTargetAtTime(to, speaker.currentTime, .015)
    playing.set(id, next => { slide(loudness.gain, loudOf(next, channels)); slide(node.playbackRate, next.speed); slide(place.pan, next.side) })
  }, () => { if (stop === mine) { stop(); stop = other() } })
  return () => stop()
}

const playAudio = (id, address, own, { volume, from, loop, speed }, done) => {
  const audio = new Audio(address)
  const stop = () => { audio.onended = audio.onerror = null; audio.pause(); if (own) URL.revokeObjectURL(address) }
  const over = (code, bytes) => { stop(); done(code, bytes) }
  Object.assign(audio, { volume, loop, currentTime: from, defaultPlaybackRate: speed, playbackRate: speed, preservesPitch: false })
  playing.set(id, next => Object.assign(audio, { volume: next.volume, playbackRate: next.speed }))
  audio.onended = () => over(RESULT.done)
  audio.onerror = () => over(navigator.onLine ? RESULT.refused : RESULT.offline)
  audio.play().catch(err => { if (err.name === "NotAllowedError") over(RESULT.refused) })
  return stop
}

DEVICE[ORDER.sound] = ({ id, ms, name, head, body }, over) => {
  const [volume, from, loops, speed, side] = head.split("\n").map(Number), how = { volume: volume / 100, from: from / 1000, loop: !!loops, speed: speed / 1000, side: side / 100 - 1 }
  if (ms) return void playing.get(ms)?.(how)
  const done = (...all) => { playing.delete(id); over(...all) }
  const quiet = stop => () => { playing.delete(id); stop() }
  if (!body.length) return quiet(playAudio(id, new URL(name, document.baseURI), false, how, done))
  if (!speaker) {
    speaker = new AudioContext()
    for (const kind of ["pointerup", "touchend", "keydown"]) document.addEventListener(kind, wakeSpeaker, true)
  }
  const aloud = () => playAudio(id, URL.createObjectURL(new Blob([body])), true, how, done)
  if (body.length < SHORT_SOUND && speaker.state === "running") return quiet(speak(id, body, how, done, aloud))
  wakeSpeaker()
  return quiet(aloud())
}
