// Written by `flodd tool numbers`. packages/flodd/host/numbers.blood says what each number means.
// `flodd tool page` puts the numbers in place of the names.
// EVENT: kinds of an event. `a`, `b` and `c` are described per kind; unused ones are 0.
export const EVENT = {
  down: 1, move: 2, up: 3, cancel: 4, wheel: 5, key: 6, resize: 7, insets_start: 8,
  insets_end: 9, pause: 10, system_text: 11, hover: 12, around: 13, back_swipe: 14
}
// WHEEL: what the `id` of a `WHEEL` can be, beside 1 for sideways.
export const WHEEL = {
  zoom: 2, held: 4, rolls: 8
}
// AROUND: what the `id` of an `AROUND` is a sum of.
export const AROUND = {
  glass: 1, mouse: 2, dark: 4, still: 8, contrast: 16, covered: 32, bold_text: 64, far: 128,
  slow: 256
}
// KEY: the keys, by their place.
export const KEY = {
  backspace: 0, delete: 1, left: 2, right: 3, home: 4, end: 5, enter: 6, escape: 7,
  back: 8, select_all: 9, copy: 10, cut: 11, paste: 12, word_left: 13, word_right: 14, up: 15,
  down: 16, top: 17, bottom: 18, undo: 19, redo: 20
}
// ANSWER: bits of the answer to an event.
export const ANSWER = {
  used: 1, copy: 2, paste: 4, held: 8, hand: 16, beam: 32, free: 64
}
// FRAME: bits of the answer to a frame.
export const FRAME = {
  changed: 1, animating: 2, keyboard: 4, edited: 8, again: 64, reworded: 128, dark_top: 16, dark_bottom: 32,
  backs: 8
}
// SENSE: what [[Host.semantics]] answers.
export const SENSE = {
  same: 0, new: 1, too_small: 2, words: 18
}
// FLAG: bits of an entry of that list.
export const FLAG = {
  on: 1, taps: 2, focused: 4, away: 8, lines: 16, holds: 32, named: 64, back: 128,
  shut: 256, open: 512, wrong: 1024, needed: 2048, aside: 4096
}
// ACT: requests for [[Host.act]]. `value` is a slider's new value or the offset to scroll to.
export const ACT = {
  tap: 1, set: 2, scroll: 3, show: 4, focus: 5, hold: 6
}
// ROLE: what an entry is for a screen reader.
export const ROLE = {
  auto: 0, hidden: 1, text: 2, heading: 3, status: 4, button: 5, checkbox: 6, switch: 7,
  choice: 8, slider: 9, progress: 10, field: 11, image: 12, group: 13, scroll: 14, list: 15,
  row: 16, dialog: 17, link: 18, tabs: 19, menu: 20, choices: 21, table: 22, cell: 23,
  head: 24, navigation: 25, main: 26, alert: 27, actions: 28
}
// PURPOSE: what a field is for, as the tenth number of [[Host.field]] and the value of its entry in the list, by its place.
export const PURPOSE = {
  plain: 0, address: 1, mail: 2, number: 3, phone: 4, password: 5, shown: 6, user: 7,
  new_password: 8, search: 9, code: 10
}
// ORDER: kinds of an order, see `embed_work.blood`.
export const ORDER = {
  fetch: 1, timer: 2, load: 3, save: 4, remove: 5, forget: 6, decode: 7, words: 8,
  pieces: 9, open: 10, address: 11, visit: 12, texts: 13, said: 0x40000000, share: 14, file: 15,
  photo: 16, note: 17, query: 18, change: 19, place: 20, scan: 21, now: 22, pick: 23,
  clip: 24, buzz: 25, awake: 26, sound: 27, socket: 28, tell: 29, shortcuts: 30, returned: 31,
  online: 32, views: 33, secret: 34, prove: 35, enter: 36, record: 37, recorded: 38, stream: 39,
  talk: 40, full: 41, call: 42, controls: 43, compute: 44, catch: 45, rumble: 46, asset: 47
}
// RESULT: how an order ends. From 100 on it is the status of an HTTP reply.
export const RESULT = {
  done: 0, offline: 1, timeout: 2, missing: 3, storage: 4, refused: 5, dismissed: 6, conflict: 7,
  piece: 100, fonts: 1
}
// VIEW: bits of what the host shows over the app, see `VIEWS`. Without any it is a video.
export const VIEW = {
  page: 1, controls: 2, plays: 4, loops: 8, muted: 16, covered: 32, picture: 64, own: 128
}
// WORD: bits of `look`, and of a letter in the answer.
export const WORD = {
  bold: 1, back: 2, open_left: 4, open_right: 8, system: 16, cut: 0x80000000
}
