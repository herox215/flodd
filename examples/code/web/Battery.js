// What `w.call("Battery.level", ..)` and `w.call("Battery.follow", ..)` do in a browser. One without `getBattery` throws here, which the app sees as `.Err(.Refused)`.
const percent = battery => String(Math.round(battery.level * 100))

export default {
  level: async () => percent(await navigator.getBattery()),
  async follow(text, call) {
    const battery = await navigator.getBattery(), tell = () => call.more(percent(battery))
    battery.addEventListener("levelchange", tell)
    call.onCancel(() => battery.removeEventListener("levelchange", tell))
    tell()
    return call.later
  },
}
