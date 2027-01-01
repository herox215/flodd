// In place of typing.js in an app without text to write in or to select: the focus stays on the canvas, and host.js has the keys.
export const MAC = /Mac|iP(hone|ad)/.test(navigator.platform)
export function typing({ canvas }) {
  canvas.tabIndex = -1
  const none = () => {}, no = () => false
  return { mirror: none, offer: none, input: () => canvas, open: no, pointer: () => canvas.focus({ preventScroll: true }) }
}
