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
    has(await run("tasks", "tap #new-task", "type Milk", "key Enter", "tap #done-4", "restart", "expect 2 of 4"), 'checkbox "Done: Milk" #done-4 on', "+ ")
  })

  it("a database answers, and a restart keeps it", () =>
    run("notes", "tap New note", "type Milk", "key Enter", "tap New note", "type Bread", "tap Add note", "restart", "expect Milk", "expect Bread"))

  it("a step that fails shows the screen and says why", () =>
    fails("hello", ["tap Add one", "tap Nothing"], 'text "Count: 1"', 'step 2 `tap Nothing`: nothing on the screen is named "Nothing"'))

  it("a step that cannot be carried out is refused", async () => {
    for (const [step, why] of [["wait nan", '"nan" is not a number'], ["wait inf", '"inf" is not a number'], ["size 0x0", 'not "0x0"'], ["size 100000x100000", 'not "100000x100000"'], ["size nanx9", 'not "nanx9"'],
      ["page none.png 1e9", "1 to 10000 px wide, not 1e9"], ["expect", "say what must be"], ['expect ""', "say what must be"], ["gone", "say what must not be"]]) await fails("hello", [step], `step 1 \`${step}\`: `, why)
    await check(["run", "hello", "--save", "", "expect Count: 0"], 1, "--save needs a name")
  })

  it("a command says what it needs, and refuses a word that it would not use", async () => {
    for (const verb of ["create", "build", "dev", "serve", "setup", "model", "lottie", "effect"]) await check([verb, "-h"], 0, "flodd build")
    await check(["serve"], 2, "say which website")
    await check(["agent"], 1, "not: trap")
    await check(["build", "release", "web"], 2, "build has no word web", "--platforms web")
    await check(["dev", "web", "linux"], 2, "one platform, not web and linux")
  })

  it("what `effect` and `lottie` make goes to the top of the app, and is shown as they say", () => inFolder(async place => {
    const from = path.join(ROOT, "examples/effects"), app = path.join(place, "app.blood"), deep = path.join(place, "assets/deep")
    await command(["create", "--name", "Match"], place)
    assert.equal(JSON.parse(fs.readFileSync(path.join(place, "flodd.json"), "utf8")).name, "match_app")
    fs.mkdirSync(deep, { recursive: true })
    for (const [verb, file, call] of [["effect", "glow.frag", "ui.effect(GLOW, "], ["lottie", "heart.json", "ui.lottie(HEART, "]]) {
      const [code, out] = await command([verb, path.join(from, file)], deep)
      assert.equal(code, 0, out)
      const shown = [...out.matchAll(/`([^`]+)`/g)].map(m => m[1]).find(t => t.startsWith(call))
      fs.writeFileSync(app, fs.readFileSync(app, "utf8").replace(/^( *)ui\.button\(/m, `$1${shown}\n$&`))
    }
    assert.deepEqual(fs.readdirSync(deep), [])
    const [code, out] = await command(["run", "expect Count: 0"], place)
    assert.equal(code, 0, out)
  }))

  it("a picture that is not in assets/ is named with its line", () => trial("shop", "lost", async () => {
    const lost = 'assets/ has no picture "photos/none.jpg" | fix: '
    assert.match(await run("lost"), new RegExp(`! examples/lost/app.blood:\\d+: ${lost.replace("|", "\\|")}`))
    await check(["check", "lost"], 1, lost)
  }, text => text.replace("            ui.text_field(s.name,", '            ui.image("photos/none.jpg", flodd.ImageStyle { }, flodd.Style { w: .Px(40.0), h: .Px(40.0) })\n$&')))

  it("a long calculation is done at once", () => run("primes", "tap Count", "expect 1270607 prime numbers"))

  it("find scrolls a long list", async () =>
    assert.match(await run("tasks", "tap Rows", "find Row 300", "tap Row 300", "expect Row 300"), /choice "Row 300, \d+" on/))

  it("a role and the start of a name pick one of several", async () => {
    await run("tasks", "tap #delete-1", "tap button Delete", "expect 0 of 2")
    await run("tasks", "tap Element tree in Blood", "expect Title")
  })

  it("time passes only when told", async () =>
    assert.equal((await run("tasks", "tap Network", "tap Fetch", "see", "wait 3000")).split("> GET ").length, 3))

  it("a change of the page is a change of the state", async () => has(await run("tasks", "tap Network"), "state page: .Tasks -> .Net"))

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
    await run("chat", `reply POST /chat ${said}`, "tap #question", "type Hi", "tap Send", "expect It is good")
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
      await run("tasks", "--save", "net", `reply * ${body}`, "tap Network", "tap Fetch", "expect Hello from a file")
      assert(fs.readFileSync(path.join(folder, "net.steps"), "utf8").startsWith(`reply * ../${path.basename(place)}/body\n`))
      await check(["test", "tasks"])
    } finally { fs.rmSync(folder, { recursive: true, force: true }) }
  }, path.join(ROOT, "examples/tasks")))

  it("prepared answers stand in for a server", () => trial("shop", "stocked", async app => {
    has(await run("stocked", "mock shop", "tap Battery", "expect Battery 80", "tap Sign in", "expect Milk", "gone Eggs", "tap New item", "type Eggs", "tap Add", "expect Eggs", "tap Load", "expect Eggs"),
      "> Battery.level: 200, as prepared", "> POST https://shop.example/api/items: 201, as prepared")
    // What comes later counts first, and lines that stand together take turns.
    await run("stocked", "mock shop", 'reply /login 401 {"why": "wrong"}', 'reply /login "x"', "tap Sign in", 'expect Refused with 401: {"why": "wrong"}', "unsent GET /items", "tap Sign in", "expect Milk",
      "reply * offline", "tap Load", "expect Trouble.Offline", "reply /items timeout", "tap Load", "expect Trouble.Timeout", "restart", "sent GET /items")
    await run("stocked", 'reply /login "x"', "reply /items after 40000", "tap Sign in", "expect Load", "wait 60000", "expect Trouble.Timeout")
    fs.writeFileSync(path.join(app, "mocks/whole.http"), "HTTP/1.1 418 I'm a teapot\r\nX-Tea: green\r\n\r\nShort\r\n\r\nand stout")
    await run("stocked", `reply /login ${path.join(app, "mocks/whole.http")}`, "tap Sign in", "expect Refused with 418: Short", "expect and stout")
    for (const [step, why] of [["reply", "write it as"], ["reply /items=a.txt", "is no address"], ["reply /items [1", "not valid JSON"], ["reply /items a.txt", "a.txt: No such file"], ["reply /items offline a.txt", "there is no"],
      ["reply /items after soon", "needs milliseconds"], ["mock none", "there is no mocks/none.mock, only: shop"], ["sent", "say which request"]]) await fails("stocked", [step], `step 1 \`${step}\`: `, why)
  }))

  it("a test says what was not sent and what nobody prepared", () => trial("shop", "asked", async app => {
    const test = (name, ...lines) => { fs.mkdirSync(path.join(app, "tests"), { recursive: true }); fs.writeFileSync(path.join(app, "tests", `${name}.steps`), `${lines.join("\n")}\n`) }
    test("a_fine", "# With the lines of the file but for one.", "mock shop", "tap Name", "type Ada", "tap Sign in", 'sent POST /login {"name": "Ada"}', "sent POST /login Ada", "unsent POST /items", "expect Bread")
    test("b_body", "mock shop", "tap Sign in", 'sent POST /login {"name": "Ada"}')
    test("c_never", "mock shop", "tap Sign in", "unsent /items")
    test("d_lacks", 'reply POST /login "ok"', "tap Sign in", "expect Milk")
    test("e_late", "tap Sign in", "expect Offline", "reply /login 500", "tap Sign in", "expect Refused with 500")
    fs.mkdirSync(path.join(app, "tests/more"))
    fs.writeFileSync(path.join(app, "tests/more/f_deep.steps"), "expect Sign in\n")
    has(await check(["test", "asked"], 1, "a_fine.steps", "e_late.steps", "tests/more/f_deep.steps", "3 of 6 failed"),
      'b_body.steps:3: `sent POST /login {"name": "Ada"}`: the app did not send it, but POST https://shop.example/api/login with {"name": "", "from": "app"}, GET https://shop.example/api/items',
      "c_never.steps:3: `unsent /items`: the app sent GET https://shop.example/api/items",
      "d_lacks.steps:2: `tap Sign in`: the app asked GET https://shop.example/api/items, and nothing is prepared for that. A line such as `reply GET /api/items FILE` answers it")
    fs.rmSync(path.join(app, "tests"), { recursive: true })
    await run("asked", "--save", "kept", "mock shop", `reply GET /items ${path.join(app, "mocks/more.txt")}`, "tap Sign in", "expect Eggs")
    assert.equal(fs.readFileSync(path.join(app, "tests/kept.steps"), "utf8"), "mock shop\nreply GET /items ../mocks/more.txt\ntap Sign in\nexpect Eggs\n")
  }))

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
    has(await run("tasks", "tap #delete-1", "tap Cancel"), "the rest lies behind it", 'not:  heading "Flodd"')
    await fails("tasks", ["tap #delete-1", "tap Rows"], "lies behind what is open")
  })

  it("the app in AGENTS.md works as a project", () => inFolder(async place => {
    const [app, tests] = [...read("AGENTS.md").matchAll(/```blood\n(.*?)```/gs)].map(m => m[1])
    await command(["create", "--name", "Shop"], place)
    fs.writeFileSync(path.join(place, "app.blood"), app)
    fs.writeFileSync(path.join(place, "app_tests.blood"), tests)
    has((await command(["run", "tap New item", "type Milk", "key Enter", "restart", "expect Milk", "tap button Milk", "expect Still to buy"], place))[1], "not: \n! ", 'button "Back"')
    has((await command(["test"], place))[1], "ok, 1 passed")
    const own = read("examples/hello/embed.blood").replace("namespace hello", "namespace shop"), file = path.join(place, "embed.blood")
    fs.writeFileSync(file, own)
    assert.equal((await command(["run"], place))[0], 0)
    fs.writeFileSync(file, own.replace("fonts: [u8])", "regular: [u8], bold: [u8])"))
    const [code, out] = await command(["run"], place)
    assert.equal(code, 1)
    has(out, "embed.blood comes from an older Flodd", "other exports: fl_open.\n", "Remove the file", "not: rejected")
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

  it("what a person who cannot see it would miss is found", () => trial("crooked", "unseen", async () => {
    const out = await run("unseen", "system contrast", "tap Forget")
    has(out, "a picture of 40x30 px has no name", "fix: say what it shows with `ui.label", 'the sign on "Pale" is hard to see: contrast 1.', "needed are 3", 'field "Name" needed wrong', 'button "Sort" shut', 'not: the sign on "Dark"',
      "3 rows of 3 texts look like a table", "fix: use `ui.table`, or say `.Table`", "not: 4 rows")
    assert.equal(out.split(" has no name").length, 2, out)
  }, text => `${text.split("fn view")[0]}fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = ui.theme()
    let look = flodd.Style { w: .Px(40.0), h: .Px(30.0) }
    ui.column(flodd.Style { w: .Fill, h: .Fill, bg: th.page }) { mut ui =>
        ui.image("a", flodd.ImageStyle { }, look)
        ui.label("A harbour")
        ui.image("a", flodd.ImageStyle { }, look)
        ui.meaning(flodd.Meaning { role: .Hidden })
        ui.image("a", flodd.ImageStyle { }, look)
        ui.label("Pale")
        ui.icon_button(flodd.icons.SEARCH, flodd.Color.hex(0xe0e0e0), .Dark)
        ui.label("Dark")
        ui.icon_button(flodd.icons.SEARCH, th.text, .Dark)
        ui.opens(false)
        ui.button("Sort", th, .Add)
        ui.needed()
        ui.checked_field("", "Name", "Something is missing", th) { _t => Msg.Dark }
        ui.button("Forget", th, .Dark)
        ui.column(flodd.Style { w: .Fill }) { mut ui => for i in 0..3u64 { loads(i, false, th, mut ui) } }
        ui.meaning(flodd.Meaning { role: .Table })
        ui.column(flodd.Style { w: .Fill }) { mut ui => for i in 0..4u64 { loads(i, true, th, mut ui) } }
    }
}

priv fn loads(i: u64, told: bool, th: flodd.Theme, mut ui: flodd.Ui<Msg>) {
    if told { ui.meaning(flodd.Meaning { role: .Row }) }
    ui.row(flodd.Style { w: .Fill }) { mut ui =>
        for text in ["Load $i", "$i s", "\${i * 3} s"] {
            if told { ui.meaning(flodd.Meaning { role: .Cell }) }
            ui.text_box(text, th.body(), flodd.Style { grow: 1.0 })
        }
    }
}
`))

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
