# Flodd for agents

Flodd is a UI framework in [Blood](https://github.com/anomalyco/blood), a young language that you probably do not know. This file is enough
to write an app; [docs/guide.md](docs/guide.md) has the details, by heading. Everything is in English: code, names, comments and texts.

- `packages/flodd` is the framework, `examples/*` are apps, `platform/*` the hosts for web, Android, Linux, macOS and terminals.
- Blood 0.0.25 lies in `~/.blood/bin`. If it is missing, `tools/install/install.sh` of https://github.com/anomalyco/blood installs it.

## The loop

```sh
flodd run APP 'tap New item' 'type Milk' 'key Enter'    # plays steps, prints the screen as text
flodd run APP --save milk 'tap New item' .. 'expect Milk'   # keeps steps that work as a test, tests/milk.steps
flodd test APP                                           # plays these tests again; `--on web` in the real app
flodd check APP                                          # everything at once: compiler, lint, tests, layout, names, size
flodd use 'tap New item' 'shot out/b.png'                # the same steps in the real app that `flodd dev` shows, on any platform
flodd api                                                # every block and call in a line each; `flodd api tile Style` in full
```

- Look at the app with `run` after each change, and once the layout stands at a picture: `'shot out/a.png'`. `flodd run -h` lists the steps. Each `run` starts afresh; `restart` keeps what was saved.
- `run` is the quick way and always gives the same result. To see an app on its platform, leave `flodd dev PLATFORM` running in the background
  (web, android, macos, linux, terminal) and call `flodd use`: it waits for the newest code, goes on from the screen as it is, and touches neither
  mouse nor clipboard. On the web a browser must have the page open. `flodd use -h` has the rest.
- Build, try out, keep: once a feature works, save the steps that showed it as a test, see [Tests](#tests).
- Lines that start with `!` say what is wrong with the screen, those with `>` what the app did outside of it.
- You are done when `check` ends with `ok`. It uses the app by itself, also with large text in a narrow window. Each finding comes with a
  place, a fix and the `run` command that shows it.

## A new app

```sh
mkdir shop && cd shop
flodd create --name Shop --description 'What to buy' --platforms android,web    # makes it in the current folder and asks nothing
flodd dev                                                                       # hot reload in the browser; it runs until it is stopped
flodd build debug                                                               # into build/debug; `release` for the small version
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
    let th = flodd.Theme.light()
    ui.screens(s.routes, th.page, .Back) { mut ui, route =>
        match route {
            .Home => home(s, th, mut ui)
            .Item(id) => for i in s.items { if i.id == id { detail(i, th, mut ui) } }
        }
    }
}

priv fn home(s: State, th: flodd.Theme, mut ui: flodd.Ui<Msg>) {
    let safe = ui.insets
    // The space for the status bar is outside of the scroll, or what scrolls would run under the clock.
    ui.column(flodd.Style { w: .Fill, h: .Fill, pad: flodd.Insets { t: safe.t } }) { mut ui =>
        ui.scroll(flodd.Style { w: .Fill, grow: 1.0, gap: 12.0, pad: flodd.Insets { l: 20.0 + safe.l, t: 20.0, r: 20.0 + safe.r, b: 20.0 + safe.b } }) { mut ui =>
            ui.heading("Shopping", flodd.TextStyle { size: th.text_size * 1.75, color: th.text, bold: true })
            ui.text_field(s.draft, "New item", th) { t => Msg.Draft(t.clone()) }
            ui.on_enter(.Add)
            for i in s.items {
                ui.key(i.id)
                ui.row(flodd.Style { w: .Fill, cross: .Center, gap: 4.0 }) { mut ui =>
                    ui.label("Done: ${i.name}")
                    ui.checkbox(i.done, th, .Toggle(i.id))
                    ui.tappable(flodd.Style { grow: 1.0, h: .Least(flodd.TOUCH), cross: .Center }, .Open(i.id)) { mut ui =>
                        ui.text(i.name, flodd.TextStyle { size: th.text_size, color: th.text })
                    }
                }
            }
        }
    }
}

priv fn detail(i: Item, th: flodd.Theme, mut ui: flodd.Ui<Msg>) {
    ui.column(flodd.Style { w: .Fill, h: .Fill }) { mut ui =>
        ui.app_bar(i.name, .Some(.Back), th) { mut _ui => }
        ui.text_box(if i.done { "Bought" } else { "Still to buy" }, flodd.TextStyle { size: th.text_size, color: th.muted }, flodd.Style { pad: flodd.Insets.all(20.0) })
    }
}
```

## Rules for screens

- `Style` holds size, padding, gap, alignment and colour of `row`, `column`, `stack`, `scroll`, `wrap`, `box` and `tappable`. `w` and `h` are `.Hug` (default),
  `.Fill`, `.Px(n)` or `.Least(n)`. In a row or column `grow: 1.0` shares the rest. `main` is along it (`.Start .Center .End .Between`), `cross` across (`.Start .Center .End .Stretch`).
- A box with text in it takes `.Least(n)`, never `.Px(n)` as its height. Sizes of text come from `th.text_size`, colours from `th`: `page surface text muted line accent on_accent`.
- `ui.insets` is the space of the system bars and the open keyboard. A page without a bar at its top keeps `insets.t` in a box around its `ui.scroll`; `insets.b` goes into the scroll, unless a `ui.nav_bar` below has it.
- What does not fit side by side goes into `ui.wrap`. A page that can grow lies in `ui.scroll`. Hundreds of rows need `ui.list`.
- `ui.key(id)` goes before each item of a changing list. `ui.label("..")` goes before each control without text, `ui.test_id("..")` where a test needs a fixed name.
- Overlays (`ui.dialog`, `ui.sheet`, `ui.menu`, `ui.snackbar`) come after the screen in a `ui.stack` that fills the window. Call them on every build with `shown`. The last one lies on top and takes the taps there, so a `ui.snackbar` that a sheet should cover comes before it.
- A message that goes away: `ui.snackbar(s.gone, "Deleted", 0.0, th) { mut ui => ui.snackbar_action("Undo", th, .Undo) }`, and `w.after(4000.0, .Hide)` in `on`.
- Many rows, or data to search in, belong in a database: `w.query`, `w.change` and `examples/notes`. A released step never changes; add one at the end.
- A picture from the internet is one line: `ui.web_image(url, flodd.Style { w: .Fill, h: .Px(190.0), bg: th.line })`. Nothing in the state or `on` is needed.
- Saved data arrives after the first frame. Save nothing before that, nor after data that could not be read: `examples/tasks/saved.blood`.
- To feel more like the system, an app asks at the top of `view`: `ui.bounce(true)`, `ui.swipe_back(true)`, `th.with_accent(ui.system_accent())`,
  `if ui.has_mouse() { th = th.compact() }`. Only when the person wants it; the guide, "Native feel", has all of them.
- A text field shows what the state holds. Its closure makes the message, and `on` stores the text.

## Blood in short

- `let` can be changed, there is no `let mut`. Parameters are borrowed; `mut x` and `move x` stand at the call too: `f(mut x)`. A method's receiver needs neither.
- `x.clone()` copies a `str` or `Vec` out of a borrow. Compared with `==`, joined as `"$name has ${i.count + 1}"`, cut with `s[a..b]`. Numbers never convert alone: `n.to_f32()`.
- `.Some(x)`, `.None`; `if x is .Some(v) { }`, `let .Some(v) = x else { return }`, `x ?? fallback`. Ignore a result with `let _ = ..`.
- `pop`, `remove`, `insert` and `take` of a `Vec` can fail, and the compiler insists on an answer: `v.try_pop()` and `v.try_remove(i)` give an `Option`,
  and `let _ = try v.insert(i, x)` ignores it. `v[i]` outside of the list ends the app.
- `std.text.lower(s)` compares without case. JSON comes from `@derive(std.Json)` with `std.json.encode(x)` and `try std.json.decode<T>(text)`.
- A closure is `{ x => .. }` after the call. Several arms, fields and statements are separated by a new line or a comma, statements also by `;`.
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
- Tap by name or by `#id`, not by `X,Y`, so that a test survives a new layout. `flodd test -h` has the rest, such as answers to requests.

What the state does is a test in `app_tests.blood` beside the app, which needs no screen:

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

`examples/tasks/app_tests.blood` shows how a test answers requests and storage and looks at the screen. `blood test shop` runs one app.

## Work on the framework

- A new block lies over the existing primitives in a file of its own, with `///` above it, which is what `api` shows. It must not make `examples/hello` larger: `tools/size.sh`.
- `packages/flodd` has no native code and no capabilities; that belongs to `platform/`. The section "How a frame works" in `docs/guide.md` names the file for each stage.
- A new `Cmd` needs a case in `paint.blood`, `raster.blood`, `gpu.blood` and the three shaders.
- `flodd check` without a name covers all apps and all tests.
