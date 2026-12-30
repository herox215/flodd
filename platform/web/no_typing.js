// In place of typing.js in an app without text to write in or to select: the focus stays on the canvas, and host.js has the keys.
export const USED = 1
export const MAC = /Mac|iP(hone|ad)/.test(navigator.platform)
export const secrecy = () => false
export function typing({ canvas }) {
  canvas.tabIndex = -1
  const none = () => {}, no = () => false
  return { mirror: none, offer: none, input: () => canvas, owned: none, taking: no, open: no, pointer: () => canvas.focus({ preventScroll: true }) }
}
