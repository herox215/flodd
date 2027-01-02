# Flodd for agents

Flodd is a cross-platform framework for apps and games in [Blood](https://github.com/anomalyco/blood), a young language that you probably do not know.
This file is enough to write an app; [docs/guide.md](docs/guide.md) has the details, by heading. Everything is in English: code, names, comments and texts.

- `packages/flodd` is the framework, `examples/*` are apps, `platform/*` the hosts for web, Android, iOS, Linux, macOS and terminals.
- Blood 0.0.30 lies in `~/.blood/bin`. If it is missing, `tools/install/install.sh` of https://github.com/anomalyco/blood installs it.

## The loop

```sh
flodd run APP 'tap New item' 'type Milk' 'key Enter'    # plays steps, prints the screen as text
flodd run APP --save milk 'tap New item' .. 'expect Milk'   # keeps steps that work as a test, tests/milk.steps
flodd test APP                                           # plays these tests again; `--on web` in the real app
flodd check APP                                          # everything at once: compiler, lint, tests, layout, names, size
flodd use 'tap New item' 'shot out/b.png'                # the same steps in the real app that `flodd dev` shows, on any platform
flodd api                                                # every block and call in a line each; `flodd api tile Style` in full with an example
flodd api FilledButton modal                             # names of Flutter and the web lead to what Flodd has
```

- Look at the app with `run` after each change. Below each step it prints what that step changed, in the state and on the screen, and at the end the whole screen.
  `flodd run -h` lists the steps. Each `run` starts afresh; `restart` keeps what was saved.
- One picture is enough, once the layout stands: `'page out/a.png'` shows the whole page as a phone, a small phone and a desktop see it, side by side. `run` and `check` measure
  what a look would find: unequal cards, broken words, text and signs without contrast, controls too small to tap, pictures without a name. Do not measure in pictures.
- Something is too wide, too low or in the wrong place? `'why NAME'` says which rule made it so, for the element and all that it lies in, with their lines in the app.
- `'expect Dark mode is on'` and `'expect state.dark is true'` test states; the step `state` prints everything the app knows.
- `run` is the quick way and always gives the same result. To see an app on its platform, leave `flodd dev PLATFORM` running in the background
  (web, android, macos, linux, terminal) and call `flodd use`: it waits for the newest code, goes on from the screen as it is, and touches neither
  mouse nor clipboard. On the web a browser must have the page open. `flodd use -h` has the rest.
- Build, try out, keep: once a feature works, save the steps that showed it as a test, see [Tests](#tests).
- Lines that start with `!` say what is wrong with the screen, where in the app that comes from and how to fix it, those with `>` what the app did outside of it.
- Without a shell: `flodd mcp FOLDER` is an MCP server with all of this, for the apps in FOLDER.
- You are done when `check` ends with `ok`. It uses the app by itself, also with large text in a narrow window. Each finding comes with a
  place, a fix and the `run` command that shows it.

## A new app

```sh
mkdir shop && cd shop
flodd create --name Shop --description 'What to buy' --platforms android,web    # makes it in the current folder and asks nothing
flodd dev                                                                       # hot reload in the browser; it runs until it is stopped
flodd build debug                                                               # into build/debug; `release` for the small version
flodd build debug --platforms ios                                               # for the simulator, on a Mac with Xcode; the guide, "iPhone and iPad"
```

Change `app.blood`. All files of a folder share one namespace, so nothing is imported.
Flodd's names need `flodd.` in front. In an app's own folder, the commands take no `APP`. The apps in `examples/` also have an `embed.blood`,
where `PARTS` names what they show; `check` says what to add there.

```blood
/// What this file is about.
namespace shop

@derive(Copy, Eq, flodd.Keep) enum Route { Home, Item(u64) }
@derive(Eq, flodd.Keep) enum Msg { Start, Loaded, Draft(str), Add, Toggle(u64), Open(u64), Back }
@derive(flodd.Keep) struct Item { id: u64, name: str, done: bool = false }
@derive(flodd.Keep) struct State {
    routes: flodd.Routes<Route> = flodd.Routes.new<Route>(.Home)
    items: Vec<Item> = []
    draft: str = ""
    next: u64 = 1
}

/// The only place that changes the state. `w` orders slow work, and its result comes back as a message.
fn on(mut s: State, move m: Msg, mut w: flodd.Work<Msg>) {
    match move m {
        .Start => { let _ = w.load("names", .Loaded) }
        .Loaded => if w.reply() is .Ok(r) { for name in r.text().lines() { s.add(name) } }
        .Draft(text) => s.draft = text
        .Add => {
            let name = s.draft.trim()
            if name.is_empty() { return }
            s.add(name)
            s.draft = ""
            let _ = w.save("names", std.bytes.of_str(std.text.join(s.items.map { i => i.name.clone() }, "\n")))
        }
        .Toggle(id) => for i in mut s.items { if i.id == id { i.done = !i.done } }
        .Open(id) => s.routes.push(.Item(id))
        .Back => { let _ = s.routes.pop() }
    }
}

fn State.add(mut s: State, name: str) {
    s.items.push(Item { id: s.next, name: name.clone() })
    s.next += 1
}

/// Describes the whole screen from the state, each time anew. It changes nothing.
fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = ui.theme()
    ui.screens(s.routes, th.page, .Back) { mut ui, route =>
        match route {
            .Home => home(s, th, mut ui)
            .Item(id) => for i in s.items { if i.id == id { detail(i, th, mut ui) } }
        }
    }
}

priv fn home(s: State, th: flodd.Theme, mut ui: flodd.Ui<Msg>) {
    ui.page("Shopping", .None, th) { mut ui =>
        ui.text_field(s.draft, "New item", th) { t => Msg.Draft(t.clone()) }
        ui.on_enter(.Add)
        for i in s.items {
            ui.key(i.id)
            ui.row(flodd.Style { w: .Fill, cross: .Center, gap: 4.0 }) { mut ui =>
                ui.label("Done: ${i.name}")
                ui.checkbox(i.done, th, .Toggle(i.id))
                ui.tappable(flodd.Style { grow: 1.0, h: .Least(flodd.TOUCH), cross: .Center }, .Open(i.id)) { mut ui => ui.text(i.name, th.body()) }
            }
        }
    }
}

priv fn detail(i: Item, th: flodd.Theme, mut ui: flodd.Ui<Msg>) {
    ui.page(i.name, .Some(.Back), th) { mut ui =>
        ui.text(if i.done { "Bought" } else { "Still to buy" }, flodd.TextStyle { color: th.muted, ..th.body() })
    }
}
```

## Rules for screens

- `Style` holds size, padding, gap, alignment and colour of `row`, `column`, `stack`, `scroll`, `wrap`, `box` and `tappable`. `w` and `h` are `.Hug` (default),
  `.Fill`, `.Px(n)` or `.Least(n)`. In a row or column `grow: 1.0` shares the rest. `main` is along it (`.Start .Center .End .Between`), `cross` across (`.Start .Center .End .Stretch`).
- Cards side by side are equally high in a row with `cross: .Stretch`, and in a `ui.grid` when they have `h: .Fill`. This works in a scroll too.
- `ui.tappable` is a row: texts below each other go into a `ui.column` in it. `ui.card` has a padding of 16.
- A text before a button in a row is a `ui.text_box` with `grow: 1.0`, so that it wraps and leaves room for the button.
- A box with text in it takes `.Least(n)`, never `.Px(n)` as its height. Sizes of text come from `th.text_size`, colours from `th`: `page surface text muted line accent on_accent`.
- `ui.page(title, back, th)` is a whole screen: it scrolls, keeps clear of the system bars and stays readable in a wide window. Texts are `th.title()`, `th.heading()`, `th.body()`
  and `th.note()`, and `flodd.TextStyle { align: .Center, ..th.note() }` changes one of them.
- The dotted pattern at the lower edge of filled buttons is the look of the default theme, not a flaw of the picture. `flodd.Theme { grain: flodd.CLEAR, ..th }` is plain.
- Words and icons in the colour of the app take `th.accent_text()`. `th.accent` is for grounds, with `th.on_accent` on them. A box of your own that should look like a card takes `..th.panel()`.
- A screen of another shape: `ui.insets` is the space of the system bars and the open keyboard. A page without a bar at its top keeps `insets.t` in a box around its `ui.scroll`. The scroll takes
  `pad: ui.safe(flodd.Insets { l: 16.0, t: 8.0, r: 16.0, b: 24.0 })`, which adds the bar at the bottom and the camera at the side of a phone that lies on its side; above a `ui.nav_bar` leave out the bottom.
- `ui.show(s.turn)` right after a widget scrolls the page to it whenever that number changes, such as for a button that leads to a section. `ui.focus(s.turn)` right after a field puts the cursor there, also in a dialog that just opened.
- A part that looks different where it is narrow asks for its own room, not for the window's: `ui.room(flodd.Style { grow: 1.0 }) { mut ui, w, _h => if w >= 480.0 { .. } else { .. } }`.
- What does not fit side by side goes into `ui.wrap`. A page that can grow lies in `ui.scroll`. Hundreds of rows need `ui.list`, or `ui.feed` when they differ in height (chat, comments, posts): `ui.feed(s.posts.len(), flodd.Feed { }, style) { mut ui, i => .. }`.
- `ui.key(id)` goes before each item of a changing list. `ui.label("..")` goes before each control without text, `ui.test_id("..")` where a test needs a fixed name.
- Overlays (`ui.dialog`, `ui.sheet`, `ui.menu`, `ui.snackbar`) come after the screen in a `ui.stack` that fills the window. Call them on every build with `shown`. The last one lies on top and takes the taps there, so a `ui.snackbar` that a sheet should cover comes before it.
- What belongs to one thing on the page instead lies beside it: `ui.float(s.open, style) { .. }` right after that thing, which takes no space and leaves the page in use. `ui.hoverable` hears the mouse come and go, `ui.mouse()` says where it is, seen from the container around it, and `ui.tip("Delete", th) { .. }` around an icon button names it.
- A list that rows are added to and taken from: `ui.animated_list(ids, style) { mut ui, i => .. }` in place of a column with `ui.key`. One thing in place of another, such as a step or an answer after a spinner: `ui.cross_fade(id, style) { mut ui => .. }`.
- A message that goes away: `ui.snackbar(s.gone, "Deleted", 0.0, th) { mut ui => ui.snackbar_action("Undo", th, .Undo) }`, and `let _ = w.after(4000.0, .Hide)` in `on`.
- Many rows, or data to search in, belong in a database: `w.query`, `w.change` and `examples/notes`. A released step never changes; add one at the end.
- A picture from the internet is one line: `ui.web_image(url, flodd.Style { w: .Fill, h: .Px(190.0), bg: th.line })`. Nothing in the state or `on` is needed.
- Saved data arrives after the first frame. Save nothing before that, nor after data that could not be read: `examples/tasks/saved.blood`.
- To feel more like the system, an app asks at the top of `view`: `ui.bounce(true)`, `ui.swipe_back(true)`, `th.with_accent(ui.system_accent())`,
  `if ui.has_mouse() { th = th.compact() }`. Only when the person wants it; the guide, "Native feel", has all of them.
- `ui.theme()` is light or dark, with texts as large and as much contrast as the person set for the system. An app in its own colour takes
  `ui.fitted(flodd.Theme.from(flodd.Color.hex(0x0b6e4f), ui.is_dark()))` in place of it: all the colours follow and stay readable.
- For people who hear the app Flodd names switches, fields and sliders after the words beside them, texts in `th.title()` and `th.heading()` as headings, and icon buttons in English. An app adds `ui.label("..")` before what has no words
  or is one of many ("Remove Milk"), `ui.needed()` before a field that must be filled in, `ui.checked_field` for one that can be wrong, `ui.opens(s.open)` before a button that opens something,
  `ui.label("..")` before each picture and before a group of choices, `ui.meaning(flodd.Meaning { role: .Alert })` before a snackbar that cannot wait. The guide, "Screen readers and keyboard", has the roles for boxes of your own.
- An app that should look like Material or like an iPhone takes `let look = flodd.Kit.material(ui.is_dark())`, or `apple`, and calls `look.button(mut ui, "Save", .Save)`: the guide,
  "The looks of Material and of iPhones", and `examples/looks`. Only when the person wants it; other blocks take `look.th`.
- A design from Figma: gradients, corners that differ, coloured shadows, dashed or uneven borders and glass are `ui.look` right after the block, other shapes `ui.clip`, modes to mix `ui.blend`, and its fonts go into `"fonts"` of `flodd.json`: the guide, "Looks from a design tool", and `examples/design`.
- A map is `ui.map` with `ui.pin`, one that turns and tilts `ui.map3d` with `ui.pin3d`, a map for offline `w.keep_pictures(tiles.around(..), .Kept)`, a soft shadow `ui.raised`: the guide, "Shadows and maps", and `examples/tour`.
- Things in three dimensions, moving or to tap, are `ui.space` with `g.block`, `g.ball` and `g.model`, and `flodd model FILE.glb` brings a shape, a large one with `--to assets` as a file. Shadows are `g.shadows(0.8)`, in a large world with a reach as in `g.shadows(0.8, 60.0)`,
  a picture on solids `g.picture("grass.jpg", 4.0) { mut g => .. }`, a figure that walks `g.figure(FOX, [FOX_WALK.at(t)], solid)`, what it holds or wears `g.on_bone`, water and floors that mirror `g.mirror`, metal `gloss: flodd.METAL` with
  `g.sky`, lamps `g.lamp`, light around what glows `g.bloom`, and dust, smoke or sparks `g.spray`. Thousands that move are a `g.swarm`, or a `g.crowd` when a simulation moves them.
  When they hide each other under shadows and lamps, `g.skip_hidden()` can save a third of the time of a picture in a browser; measure it, as it costs time where little is hidden.
  Shapes that the app builds while it runs, such as pieces of a world, are `g.mesh(id, changes, solid) { mut m => m.quad(a, b, c, d, color) }`, also in a `g.picture`: `examples/delve`, `examples/switchback`.
  Stones that fall, hit each other and pile up are `g.matter(s.round, s.throws) { mut m => m.block(solid) }`, and a push to `s.throws` throws a ball: `examples/tumble`.
  Crates that a figure pushes, stands on and shoots at are `flodd.Bodies` in the state of the game: `examples/yard`.
  Up to a million small balls that bounce off each other, moved by the graphics chip alone after rules in GLSL, are `g.grains(RULES, flodd.Grains { count: 1000000 })`: `examples/dust`. All of it:
  the guide, "Things in three dimensions", `examples/space`, `examples/fox`, `examples/lake` and `examples/storm`. `Camera { coarse_if_slow: true }` lets weak
  chips draw a moving space coarser; without it the look never changes.
- A game: keys that are held and gamepads are `w.hold(.Held)` with `s.held.has("W")`, a mouse that looks around
  `w.catch_mouse(.Mouse)` with `s.mouse.x` and `s.mouse.hit(.Left)`, several fingers `ui.touches`, `ui.stick` and `ui.trigger`, a beat for each picture
  `ui.every_frame`, a figure that walls, hills (`walls.mesh`) and houses (`walls.model`) stop `s.walls.walk(mut s.hero, way, seconds)`, and what a shot hits `s.walls.ray(from, way)`: the guide, "Games", and `examples/yard`.
  Names and bars of health over figures are `ui.over(camera, at) { .. }` after the space.
  A gamepad trembles with `w.rumble(p.id, 1.0, 0.4, 200)`, and `p.hit("A")` of one in `s.held.pads` is for two who play together.
  Its steps for `flodd run` are `'press W'`, `'release W'`, `'stick left 0 1'`, `'finger 1 Walk'` and `'lift 1'`, and after `'system mouse'` and a tap `'mouse by 40,-10'` and `'press Mouse Left'`.
- How long its pictures take, on any browser or phone: `flodd build release --platforms web`, then `flodd serve build/release/web --pace`, which prints a line every five seconds.
- A game on a plane draws thousands of figures and shots with `ui.sprites` from one sheet of pictures, and `flodd.Near` says who is near whom: the guide, "Sprites", and `examples/moths`.
- A game that runs and jumps takes `flodd.TileMap`, whose levels are text, and `flodd.Runner`: the guide, "Worlds of tiles", and `examples/rivet`.
- A crowd that goes to the same goal asks one `flodd.FlowField` for its way: the guide, "Ways for a crowd", and `examples/hedgerow`.
- Crates and balls that fall, pile up and are knocked over are `flodd.FlatBodies`: the guide, "Crates that fall", and `examples/jarbreak`.
- Confetti, snow, sparks and other small things that fly over a page are `ui.particles`. They cost no build of the view.
- An animation from a designer is `ui.lottie` after `flodd lottie FILE.json`, a shader `ui.effect` after `flodd effect FILE.frag`, or `ui.picture_effect` when it reads photos. `ui.space_effect` shows a space through one, such as a drawing with a pen: the guide, "Animations and effects from files", and `examples/effects`.
- A video is `ui.video`, a web page inside the app `ui.web_page`, a GIF `ui.moving_image`: the guide, "Videos, moving pictures and web pages". An answer in Markdown is `ui.markdown`, numbers are `ui.chart`.
- What takes longer than a few milliseconds is `w.compute(task, .Done)` with a function `compute` beside `on` and `view`: the guide, "Long calculations", and `examples/primes`.
- An answer that arrives in pieces, as from an AI, is `w.stream` with `s.stream.hear`: the guide, "Network, timers and storage", and `examples/chat`. No key of a provider goes into an app.
- Links from outside open the app with `"links": ["greenhouse://"]` in `flodd.json`, and `w.visit` answers their address: the guide, "Links that open the app".
- A website that people should find has `"site": "https://example.com/"` in `flodd.json` and a file `web/paths`, `ui.label("What it shows")` before each picture that matters, and titles from `w.address`.
  The build makes the pages, the pictures of shared links and `sitemap.xml`. Several `"languages"`, `"unlisted"` pages and the address `404` are there too: the guide, "Found by search engines", and `examples/walks`.
- People can install every website as an app. `"offline": true` in `flodd.json` lets it start without a network, and `web/icon.png` with 512 by 512 pixels, or a plain `web/icon.svg`, is its icon: the guide, "Install as an app".
- A sound, a level or a table of the app itself lies in `assets/` and comes with `w.asset("jump.mp3", .Jump)`, its bytes in `w.reply()`.
- Files, the clipboard, sounds, shortcuts of a keyboard, a web socket: the guide, "Files, sounds, shortcuts and lines to a server".
- A token or password never goes into `w.save`: `w.keep_secret` and `w.secret`. Signing in with OAuth is `w.sign_in`, Touch ID or a fingerprint `w.confirm_person`, the microphone `w.record`: the guide, "Secrets, signing in and the microphone".
- Messages from a server while the app is closed are `w.push_on`, purchases `w.buy`, a device with Bluetooth `w.find_bluetooth`. What Flodd has no block for is Java in `android/`, JavaScript in `web/` and Objective-C in `ios/` behind `w.call`, and `ui.native_view` for a view such as a live camera on Android and the web,
  and what several apps share is a folder in `packages/`: the guide, "Code of your own for a platform" and "Packages".
- The gyroscope, the accelerometer and the compass come with `Dep { name: "sensors" }` in `package.blood`: `sensors.accelerometer(mut w, 20, .Held)`, then `sensors.axes(r)`. Stop them with `w.cancel` when their page closes: the guide, "The sensors of a phone", and `examples/tilt`.
- A text field shows what the state holds. Its closure makes the message, and `on` stores the text.

## Blood in short

- `let` can be changed, there is no `let mut`. Parameters are borrowed; `mut x` and `move x` stand at the call too: `f(mut x)`. A method's receiver needs neither.
- `x.clone()` copies a `str` or `Vec` out of a borrow. Compared with `==`, joined as `"$name has ${i.count + 1}"`, cut with `s[a..b]`. Numbers never convert alone: `n.to_f32()`.
- `.Some(x)`, `.None`; `if x is .Some(v) { }`, `let .Some(v) = x else { return }`, `x ?? fallback`. Ignore a result with `let _ = ..`.
- `pop`, `remove`, `insert` and `take` of a `Vec` can fail, and the compiler insists on an answer: `v.try_pop()` and `v.try_remove(i)` give an `Option`,
  and `let _ = try v.insert(i, x)` ignores it. `v[i]` outside of the list ends the app.
- `std.text.lower(s)` compares without case. JSON comes from `@derive(std.Json)` with `std.json.encode(x)` and `try std.json.decode<T>(text)`.
- A closure is `{ x => .. }` after the call. Several arms, fields and statements are separated by a new line or a comma, statements also by `;`.
- `@derive(Copy)` works only without a `str` or `Vec` inside. An app stores its `Msg` with `.clone()` then, or as an id.
- No function of yours can be named `copy` or `clone`, and there is no `guard`: `let .Some(v) = x else { return }` does that. A list of decimals names its type once: `[100.0f32, 340.0]`.
- `match` covers every case, and its arms are expressions. Unused names start with `_`.
- `blood guide std` lists the standard library, `blood show NAME` shows any source, `blood guide traps` common mistakes.

## Tests

What a person does with the app is a test of steps. It comes from trying the feature out, and ends with what must be on the screen then:

```sh
flodd run --save milk 'tap New item' 'type Milk' 'key Enter' restart 'expect Milk'
flodd use 'tap New item' 'type Milk' 'key Enter'     # or in the running app, over as many calls as it takes
flodd use --save milk 'expect Milk'                  # saves everything since the app was opened
```

- Both write `tests/milk.steps`, a step in each line, but only if the test passes in an app that starts with nothing saved. Take out detours and
  say in a comment with `#` what it is about; then `flodd test milk`.
- `flodd test` plays all of them without a window, in well under a second each, and names the line that failed with the screen at that point. `flodd check`
  plays them too. `flodd test --on macos` (web, linux, android, terminal) plays them in the app that `flodd dev macos` shows. It opens the
  app anew for each test and leaves alone what the person has saved in it.
- When a test fails after a change, repair the app. Change the test only if the app is meant to behave differently now.
- Tap by name or by `#id`, not by `X,Y`, so that a test survives a new layout. `flodd test -h` has the rest.
- An app with a server is tested without it. `mocks/shop.mock` beside the app holds the answers, one line for each request, and `mock shop` in a test uses them;
  lines of the test itself count first. The same file answers while you work on the app: `flodd dev --mock shop`. Begin with it when the server is not there yet.

  ```
  reply POST /login {"token": "abc"}
  # The first request gets a file that lies beside this one, and all others the JSON.
  reply GET /items items.json
  reply GET /items [{"name": "Milk"}]
  reply DELETE /items/* 204
  ```

  ```
  mock shop
  reply POST /login 401 {"error": "wrong password"}
  tap Sign in
  expect Wrong password
  sent POST /login {"name": "Ada"}
  ```

What the state does is a test in `app_tests.blood` beside the app, which needs no screen. `flodd test` plays these too:

```blood
namespace shop

test "an item is added once and survives a restart" {
    let s = State { draft: " Milk " }
    let w = flodd.Work.new<Msg>()
    on(mut s, .Add, mut w)
    on(mut s, .Add, mut w)
    assert s.items.len() == 1 && s.items[0].name == "Milk" && s.draft == ""
}
```

`examples/tasks/app_tests.blood` shows how a test answers requests and storage and looks at the screen.

## Work on the framework

- `packages/flodd/core` has what every app needs, and `packages/flodd/extras` all that lies over it, see `packages/flodd/package.blood`. A new block goes to `extras`, in a file of its own, with `///` above it, which is what `api` shows. It must not make `examples/hello` larger: `tools/size.sh`. Frames must not take more work: `tools/speed.sh`.
- The core calls extras only in `packages/flodd/core/extras.blood`, and `node tools/borders.mjs` fails on any other way. `docs/guide.md`, "The core and its extras", has the steps for a new one.
- `packages/flodd` has no native code and no capabilities; that belongs to `platform/`. The section "How a frame works" in `docs/guide.md` names the file for each stage.
- A number that the platforms need too goes into a group of `packages/flodd/host/numbers.blood`, and `flodd tool numbers` tells them. After a platform learned an order,
  `flodd tool abilities` writes the table of the guide anew. `check` and the quick tests fail while one of them is old.
- `pub` is what an app may use, and `flodd api` shows it. All else is `priv`. It has no mark only when Blood asks for that: a method that another file calls, and what another namespace or a host needs.
- A new `Cmd` needs a case in `paint.blood`, `raster.blood`, `gpu.blood` and the three shaders. What an extra draws itself is a `.Film` and needs none.
- `node tools/test.mjs quick` takes about a minute and has to pass before each commit. `node tools/test.mjs` runs all that this computer can test, `node tools/test.mjs web/space` one of them. A new file of tests gets a line there.
- `tools/limits.txt` has limits for size and speed. Raise one only with a reason in the commit.
