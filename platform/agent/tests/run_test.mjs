// Tests `flodd run`, `test`, `check` and `api`: node --test platform/agent/tests/run_test.mjs
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it } from "node:test"
import { check, command, flodd, has, read, ROOT, trial } from "./flodd.mjs"

const run = (app, ...steps) => check(["run", app, ...steps])
const fails = (app, steps, ...parts) => check(["run", app, ...steps], 1, ...parts)

async function inFolder(use, base = os.tmpdir()) {
  const place = fs.mkdtempSync(path.join(base, "flodd-test-"))
  try { return await use(place) } finally { fs.rmSync(place, { recursive: true, force: true }) }
}

// Each works with an app of its own, so several can run at once.
describe("flodd", { concurrency: Math.max(2, Math.floor(os.availableParallelism() / 2)) }, () => {
  it("steps change the screen, and a restart keeps what was saved", async () => {
    has(await run("tasks", "tap #new-task", "type Milk", "key Enter", "tap #done-4", "restart", "expect 2 von 4"), 'checkbox "Erledigt: Milk" #done-4 on', "+ ")
  })

  it("a database answers, and a restart keeps it", () =>
    run("notes", "tap New note", "type Milk", "key Enter", "tap New note", "type Bread", "tap Add note", "restart", "expect Milk", "expect Bread"))

  it("a step that fails shows the screen and says why", () =>
    fails("hello", ["tap Add one", "tap Nothing"], 'text "Count: 1"', 'step 2 `tap Nothing`: nothing on the screen is named "Nothing"'))

  it("find scrolls a long list", async () =>
    assert.match(await run("tasks", "tap Zeilen", "find Zeile 300", "tap Zeile 300", "expect Zeile 300"), /choice "Zeile 300, \d+" on/))

  it("a role and the start of a name pick one of several", async () => {
    await run("tasks", "tap #delete-1", "tap button Löschen", "expect 0 von 2")
    await run("tasks", "tap Element-Baum in Blood", "expect Titel")
  })

  it("time passes only when told", async () =>
    assert.equal((await run("tasks", "tap Netz", "tap Abrufen", "see", "wait 3000")).split("> GET ").length, 3))

  it("a change of the page is a change of the state", async () => has(await run("tasks", "tap Netz"), "state page: .Tasks -> .Net"))

  it("the system can be dark, large and in another language", async () => {
    await run("native", "system dark text 1.5 de-AT", "restart", "see")
    await fails("native", ["system bright"], 'not "bright"')
  })

  it("shortcuts, lines and the clipboard are played", async () =>
    has(await run("gear", "key Mod+K", "expect Pressed Mod+K", "tap Call", "expect Open", "tap Say hello", "hear ab c", "expect Heard ab c", "tap Copy", "tap Hang up"),
      'copied "Flodd ä 🙂"', 'said "Hello ä"', "said 3 bytes", "closed the line"))

  it("secrets, signing in and the microphone are played", async () =>
    has(await run("vault", "tap Read it", "expect There is none", "tap Keep it", "expect Kept", "tap Read it", "expect The secret is Sesame ä", "tap Forget it", "tap Read it",
      "expect There is none", "tap Is it me?", "expect It is you", "tap Sign in", "expect Signed in with code, 8 signs to verify, back at app:/signed-in",
      "tap Record", "expect Recording", "tap Finish", "expect Heard 844 bytes of audio/wav", "tap Record", "tap Throw away", "tap Finish", "expect Thrown away"),
    "kept the secret token", 'who they are: "Show the secret"', "code_challenge=challenge", "nothing but silence"))

  it("an answer in pieces can come from a file", () => inFolder(async place => {
    const said = path.join(place, "said.txt")
    fs.writeFileSync(said, 'data: "It is "\n\ndata: "**good**"\n\n')
    await run("chat", "--reply", `/chat=${said}`, "tap #question", "type Hi", "tap Send", "expect It is good")
    await run("chat", "tap #question", "type Hi", "tap Send", "expect The connection is gone")
  }))

  it("a shot is a picture", () => inFolder(async place => {
    const file = path.join(place, "a.png")
    await run("hello", `shot ${file}`)
    // The size of the window, twice as large.
    const png = fs.readFileSync(file)
    assert.deepEqual([png.toString("latin1", 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], ["PNG", 780, 1440])
  }))

  it("pictures of an app are in its picture", () => inFolder(async place => {
    const file = path.join(place, "a.png")
    await run("gallery", `shot ${file}`)
    assert(fs.statSync(file).size > 50_000)
  }))

  it("steps that work become a test", () => trial("crooked", "saved", async app => {
    const folder = path.join(app, "tests"), steps = file => path.join(folder, file)
    const save = (...words) => ["run", "saved", "--save", "one", ...words]
    await check(save("tap Add"), 1, "needs a step that says")
    await check(save("tap Add", "expect 2 sums"), 1, "step 2")
    assert(!fs.existsSync(folder))
    await check(save("tap Add", "expect $120"))
    assert.equal(fs.readFileSync(steps("one.steps"), "utf8"), "tap Add\nexpect $120\n")
    await check(save("expect Add"), 1, "is there already")
    fs.writeFileSync(steps("two.steps"), "# Two.\ntap Add\nexpect $121\n")
    await check(["test", "saved"], 1, "passed    examples/saved/tests/one.steps", "FAILED    examples/saved/tests/two.steps:3: `expect $121`", 'text "$120"', "1 of 2 failed")
    await check(["test", "saved", "one"])
    await check(["check", "saved"], 1, "examples/saved/tests/two.steps:3:")
  }))

  it("a test answers requests and does not wait for timers", () => inFolder(async place => {
    const folder = path.join(ROOT, "examples/tasks/tests"), body = path.join(place, "body")
    assert(!fs.existsSync(folder), "examples/tasks/tests is in the way")
    try {
      fs.writeFileSync(body, "Hello from a file")
      await run("tasks", "--reply", `http=${body}`, "--save", "net", "tap Netz", "tap Abrufen", "expect Hello from a file")
      assert(fs.readFileSync(path.join(folder, "net.steps"), "utf8").startsWith(`reply http=../${path.basename(place)}/body\n`))
      await check(["test", "tasks"])
    } finally { fs.rmSync(folder, { recursive: true, force: true }) }
  }, path.join(ROOT, "examples/tasks")))

  it("api finds blocks, types and nothing", async () => {
    await check(["api"], 0, "ui.button(label: str, th: Theme, msg: Msg)  // A filled button.")
    await check(["api", "Dim"], 0, "Least(f32)")
    await check(["api", "nonsense"], 1)
  })

  it("api knows the names of Flutter and the web", async () => {
    for (const [word, call] of [["FilledButton", "ui.button(label"], ["toggle", "ui.switch(on"], ["modal", "ui.dialog("]]) await check(["api", word], 0, call)
    await check(["api", "switch"], 0, "// as in examples/")
    await check(["api", "icons"], 0, "flodd.icons: ADD, ")
  })

  it("what lies far below is there, and no news", () => trial("crooked", "distant", async () => {
    has(await run("distant", "expect Dark mode", "tap Dark mode", "expect Dark mode is on"), 'not: + button "Add"')
    await fails("distant", ["gone Dark mode"])
    has(await run("distant", "--all"), '"Dark mode" (further away)')
  }, text => text.replace('ui.label("Dark mode")', 'ui.box(flodd.Style { h: .Px(5000.0) })\n        ui.label("Dark mode")')))

  it("what lies behind a dialog is not missing", async () => {
    has(await run("tasks", "tap #delete-1", "tap Abbrechen"), "the rest lies behind it", 'not:  heading "Flodd"')
    await fails("tasks", ["tap #delete-1", "tap Zeilen"], "lies behind what is open")
  })

  it("the app in AGENTS.md works as a project", () => inFolder(async place => {
    const [app, tests] = [...read("AGENTS.md").matchAll(/```blood\n(.*?)```/gs)].map(m => m[1])
    await command(["create", "--name", "Shop"], place)
    fs.writeFileSync(path.join(place, "app.blood"), app)
    fs.writeFileSync(path.join(place, "app_tests.blood"), tests)
    has((await command(["run", "tap New item", "type Milk", "key Enter", "restart", "expect Milk", "tap button Milk", "expect Still to buy"], place))[1], "not: \n! ", 'button "Back"')
    has((await command(["test"], place))[1], "ok, 1 passed")
  }))

  it("a compiler error comes with the right names", () => trial("misspelt", "misspelt", () => fails("misspelt", [],
    "app.blood:17: there is no `ui.toggle`. There is `ui.switch(on: bool, th: Theme, msg: Msg)`", "`flodd.Style` has no field `spacing`", "app.blood:11: Blood reserves the name `copy`", "there is no `flodd.icons.TRASH`")))

  it("check finds each kind of mistake with its place", () => trial("broken", "broken", () => check(["check", "broken"], 1,
    "app.blood:34: button after ", 'app.blood:32: "Item ', "too tall for its box", "have the same key", "app.blood:16: the app crashed", "Add `icons: true`, `texts: true`", "\n5 to fix")))

  it("an app that cannot be compiled fails neither the check nor the tests of another", () => trial("crooked", "unreadable", async () => {
    await check(["check", "hello"], 0, "\nok")
    await check(["test", "tasks"], 0, "not: unreadable")
  }, text => `${text}\nfn (`))

  it("a screen that looks wrong is found without a picture, and explained", () => trial("crooked", "crooked", async () => {
    const out = await fails("crooked", ["tap Dark mode", "tap Add", "tap Not now"], "state dark: false -> true", '~ switch "Dark mode": off -> on', "state sums[1] added 120", '+ text "$120"',
      'equally high: "Short" 62, "Long" ', "| examples/crooked/app.blood:21 | fix: `cross: .Stretch`", '"Always on yellow" is hard to read: contrast 1.0', 'the word "$3" breaks in two',
      '"Not now" cannot be tapped', "not:     - ")
    assert.equal(out.split("\n! ").length, 4, out)
    has(await run("crooked", "why Short", "why $3"), "grow: 1", "its content needs 38, and 24 are padding", "examples/crooked/app.blood:39", "its text needs")
    await check(["check", "crooked"], 1, "\n    flodd run crooked 'tap Dark mode'")
  }))

  it("a page at the left of a wide window is found", async () => {
    const page = cross => text => `${text.split("fn view")[0]}fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = flodd.Theme.light()
    ui.column(flodd.Style { w: .Fill, h: .Fill, bg: th.page, cross: .${cross} }) { mut ui =>
        ui.at_most(500.0) { mut ui => ui.column(flodd.Style { w: .Fill, h: .Fill }) { mut ui => ui.text("Sums: \${s.sums.len()}", th.body()) } }
    }
}
`
    const said = "500 px wide and sits at the left of 1280 px"
    await trial("crooked", "leftmost", async () => has(await run("leftmost", "size 1280x800"), said), page("Start"))
    await trial("crooked", "leftmost", async () => has(await run("leftmost", "size 1280x800"), `not: ${said}`), page("Center"))
    await trial("crooked", "leftmost", () => fails("leftmost", [], "api: theme.with_accent("), text => page("Start")(text).replace("th.body()", "th.with_accent(3)"))
  })

  it("wait counts from the start of a timer", () => trial("crooked", "timed", async () => {
    await run("timed", "tap Add", "expect $120", "wait 3990", "expect $120", "wait 10", "gone $120")
    has(await run("timed", "tap Add"), "a timer fires with `wait 4000`")
    await run("timed", "tap Add", "wait 4000", "gone $120")
  }, text => text.replace("mut _w:", "mut w:").replace(".Add => s.sums.push(120)", ".Add => { s.sums.push(120); let _ = w.after(4000.0, .Drop) }")))

  it("the start of a name comes before its middle", () => trial("crooked", "started", async () => {
    await run("started", "tap Add m", "expect $120")
    await fails("started", ["type Milk"], "a tap elsewhere takes the focus away")
  }, text => text.replace('"Dark mode"', '"Before Add more"').replace('ui.button("Add"', 'ui.button("Add more of it"')))

  it("a button half below the window is scrolled in and tapped", () => trial("crooked", "halfway", () => run("halfway", "tap Add", "expect 2 sums"),
    text => `${text.split("fn view")[0]}fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = flodd.Theme.light()
    ui.scroll(flodd.Style { w: .Fill, h: .Fill }) { mut ui =>
        ui.column(flodd.Style { h: .Px(705.0) }) { mut _ui => }
        ui.button("Add", th, .Add)
        ui.text("\${s.sums.len()} sums", th.body())
    }
}
`))

  it("a password in the state is no trouble", () => run("gallery", "expect state.password is .secret"))

  it("expect knows states", () => trial("crooked", "expected", async () => {
    await run("expected", "expect Dark mode is off", "tap Dark mode", "expect Dark mode is on", 'expect switch "Dark mode" on', "expect state.dark is true",
      "expect state.sums.len is 1", "expect state.sums.len() is 1", "expect state.sums[0] is 3", 'expect "Always on yellow"', "gone lways", 'tap "Add"', "gone $12")
    for (const [step, why] of [["expect Dark mode is on", 'switch "Dark mode" off is not on'], ["expect state.dark is true", "state.dark is false"],
      ["expect state.dart is true", "there is no `dart`; it has dark, sums"], ["tap Dark mod3", 'There is switch "Dark mode" off'], ["gone Dark", '"Dark" is on the screen'],
      ["tab Add", "did you mean `tap`?"]]) await fails("expected", [step], why)
  }))

  it("json tells all, and cost counts", async () => {
    const got = JSON.parse(await run("hello", "tap Add one", "--json", "--cost"))
    assert.deepEqual([got.state, got.steps[0].changes[0], got.problems, got.screen.map(i => i.role)], [{ count: 1 }, "state count: 0 -> 1", [], ["text", "button"]])
    assert(got.steps[0].cost.built > 0)
    const [code, out] = await flodd("run", "hello", "tap Nothing", "--json")
    assert.equal(code, 1)
    assert.match(JSON.parse(out.split("\n")[0]).error, /^step 1 `tap Nothing`/)
  })
})
