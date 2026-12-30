// The view for `ui.native_view("Clock.face", ..)`. What a function gives back ends what it began, when the view goes.
export default {
  face(zone, el) {
    el.style.font = "32px monospace"
    const tick = () => { el.textContent = new Date().toLocaleTimeString("en-GB", { timeZone: zone }) }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  },
}
