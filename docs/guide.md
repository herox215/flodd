# The guide to Flodd

Everything in detail, by heading. [README.md](../README.md) says what Flodd is and how to start, and [AGENTS.md](../AGENTS.md) is the short
guide to write an app. All commands run in the main folder of the repository.

## Work on Flodd

`flodd` stands for `./flodd` here. Not every line needs to work on your computer: `flodd` names what is missing for a platform.

```sh
node tools/test.mjs quick                            # before each push, about a minute: compiler, lint, tests, names, guide, and the limits of size and speed
node tools/test.mjs                                  # everything that this computer can test; names what is missing for the rest, and what would open windows on a Mac
node tools/test.mjs web/space android                # one test, or all whose name begins so; `--list` shows each with its command
git config core.hooksPath tools/hooks                # once for each copy of the repository: no push without the quick tests
blood test
blood build tasks.main -o out/draw                   # native, writes PNG files
out/draw assets/WorkSans.fonts out assets
platform/web/build.sh                                # WebAssembly, writes the website out/tasks/ and the single file out/tasks.html
platform/android/build.sh                            # Android, writes out/android/flodd.apk
platform/terminal/build.sh                           # one file for a terminal, out/terminal/tasks
platform/linux/build.sh                              # a window on Linux, in out/linux/tasks
platform/macos/build.sh                              # a double-clickable app for the Mac, in out/macos/tasks
flodd run tasks 'tap Rows'                           # uses an app without a window and prints its screen as text
flodd test showcase                                  # plays the tests in examples/showcase/tests, which `flodd run --save` makes
flodd check                                          # compiler, lint, tests, layout, names and size, with a place and a fix for each finding
blood test -k "random steps" --seeds 0:3000 --release    # tries many random changes against a fresh start, `-k damaged` the same with broken files; `blood test` does eight of each
tools/flodd dev                                      # hot reload of an example in the browser, with --android on a device
tools/size.sh                                        # how much apps grew since main
tools/speed.sh                                       # which frames take more work than on main
maestro -p web test --headless -e URL=.. examples/tasks/maestro/web.yaml   # the same with Maestro, see the file
blood build bench.main -o out/bench
out/bench assets/WorkSans.fonts
```

- `tools/test.mjs` has one line for each test, with what it builds first and what it needs. A new file of tests needs a line there, or the command fails and names it.
- Each test says at the top of its file what it does and how it runs alone. What it printed is in `out/tests/NAME.log`.
- An example that has no test of its own is opened at least: `web/open`. `linux/open` and `android/open` start a finished program and the APK itself, as a person
  gets them, because tests that run the code of an app see nothing of how it is packed: `platform/android/tests/open_test.sh FILE.apk [OLDER.apk]` takes any APK.
- `.gitea/workflows/test.yml` runs the same on a server when somebody starts it there. Tests for a Mac, an emulator or a phone run where there is one; a real phone only when `ANDROID_SERIAL` names it.

## The command `flodd`

```sh
ln -s "$PWD/flodd" ~/.local/bin/flodd    # once, to call it from anywhere
mkdir notes && cd notes
flodd create                             # asks for the name, a description and the platforms
flodd dev                                # opens the app in the browser and shows every change that you save
flodd build                              # asks for release or debug; `flodd build release` does not
```

An app lies in its own folder: `app.blood`, its tests, and `flodd.json` with its name, description, id and platforms. Pictures go to
`assets/`. `flodd` copies Flodd and the app to `.flodd/` there, runs the scripts of `platform/` in it and puts the results in `build/`.

- `flodd dev` is [hot reload](#hot-reload) for such an app in the browser. `flodd dev macos`, `linux`, `terminal` and `android` do the same
  there. `--port` picks the port of the page. Without a terminal it opens no browser and only prints the address.
- With several phones and emulators, `flodd dev android` lists them and asks. `--device` picks one by its serial or a part of its name,
  such as `--device pixel`. Without a terminal it never asks, but ends with the list.
- `flodd build` says at the end how to open what it built. A website needs a server: browsers load no app from a file.
- `release` is as small as possible: only the parts of Flodd that the app shows, no names and no places of errors.
- `debug` marks what is larger than its box, keeps the names of functions and the places of errors, and has the calls for hot reload.
  On Android it installs beside the released app, because its id ends in `.dev`. One key in `~/.android/flodd.keystore` signs all
  Android apps of a computer, because Android updates an app only with the key that it came with.
- Every question has an option, `flodd help` lists them. Without a terminal `flodd` asks nothing and shows no animation.
- `flodd run`, `use`, `test`, `check` and `api` are for people and agents who write an app, see [AGENTS.md](../AGENTS.md).
- An app with an `embed.blood` of its own keeps it. Without one, the build makes it and fills in `PARTS`. A file of an older Flodd whose
  exports no longer fit is refused, with what to do.
- Before a build, `flodd` names every program that is missing and how to get it: lld for the web and for each release, the Android SDK
  with an NDK (27 or newer) and a JDK for Android, the files of GTK for Linux. `packages/command/needs.blood` holds the list, also for a new platform.
  In a terminal it offers to install them, with Homebrew, apt or dnf, and runs nothing without a yes. On other systems it only names them. `flodd setup` does the same for all platforms of an app at any time.
  A release for Linux also builds without `llvm-dis`, which Fedora has in the package `llvm`, but is then up to three times as large. The build says so.
- `build` and `check` show in a terminal how far they are: each step is a part of the shore that the water covers when it went well, and a rock
  stays where something is to fix. A pipe gets the plain lines. A command with steps of its own uses `packages/command/progress/tide.blood`.
- Until `dev` has something to show, blood runs: down the page in the browser, and down the terminal while the first version is made. It rests when that fails, and is gone with
  the first picture of the app. Who wants less movement sees a still picture in the browser, and without a terminal nothing is drawn there. A page that loads again shows it only if that takes a moment.
  It is drawn by `platform/dev/blood.js` and `packages/command/progress/blood.blood`, and no build has it.
- `dev` marks the app with a badge in the upper right corner: blood with "Dev" in it. A drop falls from it now and then and after each hot reload, but not while an agent uses the app. It takes no touches, no tool or screen reader sees it, and no build has it, neither `release` nor `debug`.
- `dev` checks the app by itself after each change, when a terminal shows it: the water stays at the lower end, and what is to fix stands above
  it once. The check starts at most every five seconds, runs beside the hot reload and gives way to the next change. `--check off` leaves it
  out, and `flodd dev terminal` has none, because the app fills the screen there. Without a terminal it does not run: agents call `flodd check`.
- A new platform is a script `platform/NAME/build.sh APP`, with `DEV=1` for a debug build, and one entry in
  `packages/command/platforms.blood`. `examples/starter` is what a new app begins with.

## An app

```blood
@derive(Copy, Eq, flodd.Keep) enum Msg { Start, Add }
@derive(flodd.Keep) struct State { count: u64 = 0 }

fn view(s: State, mut ui: flodd.Ui<Msg>) {
    ui.column(flodd.Style { w: .Fill, h: .Fill, gap: 12.0, pad: flodd.Insets.all(24.0) }) { mut ui =>
        ui.text("Count: ${s.count}", flodd.TextStyle { size: 24.0 })
        ui.button("Add one", flodd.Theme.light(), .Add)
    }
}

fn on(mut s: State, move m: Msg, mut _w: flodd.Work<Msg>) { match m { .Start => { }, .Add => s.count += 1 } }
```

A block for apps with any kind of message says that a message can be stored, or it cannot call `ui.slider`, `ui.pager` and others
that make one: `fn volume<Msg: std.Storable>(x: f32, send: (f32) -> Msg, mut ui: flodd.Ui<Msg>) { ui.slider(x, flodd.Theme.light(), send) }`.

## Screens and dialogs

The app keeps the open screens in its state, and `ui.screens` shows the top one. Opening one is a
`push` in `on`, going back a `pop`; the slide between them follows from that. In a window from 700 points on they fade instead.

```blood
@derive(Copy, Eq, flodd.Keep) enum Route { Home, Task(u64) }
@derive(flodd.Keep) struct State { routes: flodd.Routes<Route> = flodd.Routes.new<Route>(.Home), asking: bool = false }

ui.stack(flodd.Style { w: .Fill, h: .Fill }) { mut ui =>
    ui.screens(s.routes, th.page, .Back) { mut ui, route =>
        match route { .Home => home(s, mut ui), .Task(id) => task(s, id, mut ui) }
    }
    ui.dialog(s.asking, th, .Cancel) { mut ui => ui.text("Delete it?", flodd.TextStyle { }) }
}
```

- `Routes` has `push`, `pop`, `replace` and `home`. Covered screens keep their scroll positions and cost no work.
- A screen or dialog that closes is not built again while it leaves, so the app can drop its data at once.
- `ui.sheet` is a dialog at the bottom edge. Both take all input while open.
- Back closes the keyboard, then the dialog on top, then the screen, then leaves the app. `ui.on_back` adds a step of your own, and the back button of `ui.app_bar` is
  one if there is no other: the Back gesture of Android and two fingers that draw a Z for VoiceOver do what it does.

## Hot reload

`flodd dev` in the folder of an app, or `tools/flodd dev [EXAMPLE]` here, shows the app in the browser and builds it after every saved change. The new code goes
on where the old one was, about 0.8 s after saving. `flodd dev android` does the same on a phone or an emulator, `flodd dev linux`
or `macos` in a window and `flodd dev terminal` in the terminal; `tools/flodd dev` has `--android`, `--window` and `--terminal` for that. In the browser the app has the whole page. `--mock NAME` answers the requests of the app from a file, see [An app without its server](#an-app-without-its-server). How long a reload took, which fields went back to their default and what is larger than its box is in the browser's console.
A change that does not compile leaves the app as it was: the browser and the terminal
show the error over it, a window says the place in its title, and all but the terminal print it where they were started. The app's state
and messages derive `flodd.Keep`, and so does every type inside them:

```blood
@derive(flodd.Keep) pub struct State { page: Page = .Tasks, draft: str = "" }
```

- An app with `g.matter` is optimised here too, because thousands of falling stones are ten times slower in a development build. A change then takes about half a second longer.
- Kept: the state, open screens, scroll positions, the focus with its selection, orders that still run, and pictures the app added.
- Fields and cases are found by name. A new field gets its default, a removed one is dropped, and one whose type
  changed goes back to its default and is reported.
- Not kept: the undo history, the keyboard's preview, touches and movements under way. A scroll position or the focus is lost
  when the code around it moves in the tree, unless `ui.key` names the place.
- A new default for a field that the state already has shows after loading the page again in the browser, after `flodd use restart`, or after starting the app again on Android.
- In the browser, running requests answer `.Offline` and timers end at once, because each version has a page of its own.
- Code that does not compile, or fails in its first frame, changes nothing: the old code goes on. After a later failure the next change
  goes on from the state at the last one.
- On Android, only changes to Blood files reach the running app. It is a second app beside the released one.

A released build has none of this: `flodd tool overlay` adds the exports only to development builds.

`App.snapshot` and `App.restore` also let an app go on after the system ended it. `STATE=1 platform/android/build.sh` builds it in
with `platform/android/state`. It costs about 7 KB compressed for `hello` and 13 KB for `tasks`, so it is off by default. The person
finds the screen as they left it, unless they closed the app themselves; an update of the app keeps what still fits.

## Network, timers and storage

`on` orders slow work through its third parameter and never waits. Each order names the message that
arrives when it is done, and `on` then finds the result in `w.reply()`:

```blood
.Open(id) => s.order = w.fetch(flodd.Request { url: "https://example.org/notes/$id" }, .Loaded(id))
.Loaded(id) => match move w.reply() {
    .Ok(r) => if r.is_ok() { s.show(id, r.text()) } else { s.problem = "Status ${r.status}" }
    .Err(why) => s.problem = if why is .Offline { "No connection" } else { "No answer" }
}
.Leave => w.cancel(s.order)                          // no message comes for it any more
.Typed(t) => { s.draft = t; w.cancel(s.wait); s.wait = w.after(400.0, .Keep) }
.Keep => { let _ = w.save("draft", std.bytes.of_str(s.draft)) }
.Start => { let _ = w.load("draft", .Restored) }     // a missing key answers .Err(.Missing)
```

- The app gets its first message from `App.send`, see `fl_open` in `examples/tasks/embed.blood`.
- Loads, saves and removals happen in the order they were given. A cancelled save is still carried out.
- A test plays the host with `app.next_order()` and `app.answer(..)`, see `examples/tasks/app_tests.blood`.
- The storage is not encrypted. It is a database of the browser, or files in the app's own folder on Android.
- A file goes to a server as in the form of a website: fill a `flodd.Upload` with `text` and `file`, and send its `request(url)` with `w.fetch`.
- In a browser, other sites must allow the page (CORS). Android allows only `https` unless the manifest says otherwise.

An answer that takes long, such as that of an assistant, comes in pieces, and the app shows each at once:

```blood
.Ask => s.stream = w.stream(flodd.Request { url: s.server.clone(), method: "POST", body: question }, .Piece)
.Piece => match s.stream.hear(mut w, .Piece) {
    .Start(r) => if !r.is_ok() { s.problem = "The server says ${r.status}" }
    .Text(t) => for e in move s.events.take(t) { s.answer.push(e.data) }     // `s.answer.push(t)` for a plain text
    .End => s.waits = false
    .Broken(_) => s.problem = "The connection is gone"
}
.Stop => w.cancel(s.stream.id)
```

- The state holds a `flodd.Stream { }`, and a `flodd.Events { }` when the server sends events (`text/event-stream`), as those of assistants do.
- `ui.markdown` shows half an answer as well, and `ui.feed` with `Feed { end: true }` stays at its end while it grows. `examples/chat` has all of it,
  and `node platform/web/tests/assistant.mjs` is a server for it.
- No letter comes in halves. `timeout` is how long nothing at all may come, 30 seconds by default.
- The key of a provider belongs on your server, never into an app: anybody can read it there.
- On macOS and Linux an answer without a length that breaks off can look like its end. Let the server say when it is done, as with `data: [DONE]`.
- `flodd run chat 'reply POST /chat FILE' ..` plays the answer of a file, in one piece.
- It costs 1.5 KB of WebAssembly and 0.4 KB of script, `Events` 1.4 KB more, and nothing in an app without it.

## Long calculations

`on` and `view` run between two pictures. What takes longer than a few milliseconds, such as reading a large file or searching in ten thousand notes, goes to a function `compute` beside
them, and `w.compute` runs it elsewhere. `examples/primes` has all of it:

```blood
@derive(flodd.Keep) enum Task { Primes(u64), Search { notes: Vec<str>, word: str } }

fn compute(task: Task) -> Vec<u64> {
    match task { .Primes(below) => primes(below), .Search { notes, word } => search(notes, word) }
}

// in `on`
.Count => s.job = w.compute(Task.Primes(s.below), .Counted)
.Counted => if w.reply() is .Ok(r) { s.primes = r.value() ?? [] }
.Stop => w.cancel(s.job)                             // no message comes for it any more
```

- That is a thread of its own on Android, Linux, macOS, iPhones and iPads, and a worker of the browser on the web. Several run at once.
- The function sees its task and nothing else of the app. The task goes there as bytes and what it gives back returns as bytes, so both have `@derive(flodd.Keep)`.
  Pictures and files go as a `flodd.Blob`, which takes a sixth of the room of a `Vec<u8>`.
- A task that breaks off, such as by reading behind the end of a `Vec`, answers `.Err(.Refused)`, and the app goes on.
- After `w.cancel` a browser ends the worker at once. A thread elsewhere works to its end, and nobody hears of it.
- A website whose rules allow no `blob:` worker calculates in the page, and an app in a terminal answers `.Err(.Refused)`.
- `flodd run` and `flodd check` calculate at once, so a test needs no waiting. In a test of your own `flodd.run_task(o.body, compute)` plays the host.
- It costs 2 KB of WebAssembly and 0.6 KB of script, 7 KB in an APK, which needs a heap for several threads then, and nothing in an app without it.

## An app without its server

Tests and work on an app need no server when somebody has written down what it answers: in `mocks/shop.mock` beside the app, a line for each request.

```
# As it was agreed on. The app is not signed in at first.
reply POST /login {"token": "abc"}
reply GET /items items.json
reply GET /items more.json
reply POST /items 201 after 300
reply GET /items/* 404 {"error": "gone"}
reply GET /prices network
```

```sh
flodd dev --mock shop                        # the app gets these answers, on every platform, and new ones as soon as the file is saved
flodd use 'reply GET /items 500' 'tap Reload'         # another answer in the running app, until it is opened again
flodd run 'mock shop' 'tap Sign in' 'expect Milk'     # the same in `flodd run` and in tests
```

- The app does not know of it: it calls the same addresses, and gets its answers from the real server as soon as `--mock` is gone. No release contains any of this.
- `flodd test -h` has the whole form of a line. An address is the end of a path, the answer is JSON, a text in quotes or a file, and `offline` and `timeout` are answers too.
- Several lines for the same request take turns, and the last one stays: above the second `GET /items` gets `more.json`.
- A request without a line does not leave the computer. A test fails with it and names the line that is missing, and a running app gets the status 501. `reply * network` sends all others to the real server.
- `sent POST /items {"name": "Milk"}` in a test looks at what the app asked for: a text in a header or the body, or fields of JSON. `unsent` says that it did not.
- A test starts with nothing saved, neither files nor databases, and `restart` in it keeps what was saved since. What it needs beforehand, it does in the app.
- It answers what `w.fetch`, `w.stream` and `w.call` ask, and pictures from the network. A line of `w.connect` is played with the step `hear`.
- The answers are compiled into the development build and take the place of the request before the platform hears of it (`platform/dev/embed_mocks.blood`), so no host needs code for it.

## Databases

SQLite, with the same code on every platform:

```blood
fn notes() -> flodd.Database {
    flodd.Database { name: "notes", steps: ["CREATE TABLE note (id INTEGER PRIMARY KEY, text TEXT NOT NULL)"] }
}

.Search(t) => { w.cancel(s.asked); s.asked = w.query(notes(), "SELECT id, text FROM note WHERE text LIKE ?", [.Text("%$t%")], .Found) }
.Found => match move w.rows() {
    .Ok(r) => s.found = r.map { r, i => Note { id: r.int(i, 0), text: r.text(i, 1) } }
    .Err(why) => s.problem = "The notes could not be read"
}
.Add => {
    let c = flodd.Changes.new()                    // all of it happens or nothing
    for t in s.drafts { c.run("INSERT INTO note (text) VALUES (?)", [.Text(t.clone())]) }
    let _ = w.change(notes(), move c, .Added)        // then `w.rows()` has `changed` and `last_id`
}
```

- `steps` make the tables. A new version of the app adds steps at the end and never changes a released one. Each device runs those it
  has not had, all or none, before the next order. A database that a newer version has used is refused.
- Nothing waits for SQLite: it runs beside the app, in the order that the app gave. A cancelled query brings no message, a cancelled
  change still happens.
- Values belong in `?`, never in the SQL. The same SQL again is prepared once, so one `Changes` with 10,000 runs is the fast way to add rows.
- `.Err(.Conflict)`: a `UNIQUE`, `NOT NULL`, `CHECK` or foreign key was in the way, and nothing changed. `.Refused`: the SQL is
  wrong, or the browser lets the page keep nothing. `.Storage`: the disk is full or broken. The log of the host has the words of SQLite.
- A query cannot change anything and a change answers no rows, so there is no `RETURNING`. One string holds one statement.
- On Android a query runs on the main thread when it took less than 0.2 ms the last time, because another thread costs more than that.
  Changes and all other queries always run beside it.
- Android uses the SQLite of the phone, which is old on old phones: 3.22 on Android 9, 3.32 on 12, 3.44 on 15. Without JSON functions,
  window functions (3.25) and `UPDATE .. FROM` (3.33) the SQL runs on all; `ON CONFLICT .. DO UPDATE` needs 3.24, Android 10.
  The browser build leaves out JSON.
- In browsers one tab at a time has the file, and they hand it to each other by themselves. The single file `out/APP.html` keeps its
  database only while it is open where the browser gives a local file no storage.
- A database is not encrypted. `flodd run` keeps one in memory, and `restart` keeps what is in it.
- A test plays the host with `app.answer` and `flodd.rows_reply`, see `examples/notes`.

Only an app with a `Database` gets any of this, compressed:

| Platform | SQLite | Adds |
|---|---|---|
| Android | of the system | 3 KB |
| Terminal, Linux, macOS, iPhone and iPad | of the system | 6 KB, not compressed |
| Web | in a worker, loaded with the first order | 243 KB once (214 KB with Brotli), and 0.5 KB in the page |

`platform/database/web/build.sh` makes the module for browsers from the source of SQLite. It is in the repository, so a build of an app
needs no compiler for C.

## Sharing, photos, notifications, places and codes

```blood
.Share => { let _ = w.share(flodd.Share { text: s.title, url: "https://example.org/7" }, .Shared) }
.Send => { let _ = w.share_file("list.pdf", "application/pdf", s.pdf, .Shared) }
.Camera => { let _ = w.photo(.Camera, .Taken) }             // or .Library
.Taken => match move w.reply() {
    .Ok(r) => { s.photo = (try w.add_picture("photo", r.body)).is_ok(); let _ = w.save("photo", r.body) }
    .Err(why) => { }                                        // .Dismissed: the person closed the camera
}
.Bell => { let _ = w.notify(flodd.Note { tag: "milk", title: "Buy milk", address: "notes/7" }, .Noted) }
.Later => { let _ = w.remind(note, .At(day, time), .Noted) } // or .In(600000.0)
.Bought => w.withdraw("milk")                               // shown or still planned
.Near => { let _ = w.locate(.Found) }                       // or w.locate_exactly
.Found => if w.reply() is .Ok(r) { s.place = r.position() } // latitude, longitude and the possible error in metres
.Scan => { let _ = w.scan(flodd.Scan { hint: "Point the camera at the code" }, .Read) }
.Read => if w.reply() is .Ok(r) { s.code = r.text() }       // a QR code, or the number under the bars on goods
.Clock => { let _ = w.now(.Told) }                          // the date and time of the device's clock
.Told => if w.reply() is .Ok(r) { s.now = r.moment() }      // .day and .time, in the time zone of the device
```

An app names nothing for this. The build finds which of these it can reach and adds the code of the host, and on Android the
permission, only for those. `examples/device` shows them all. What each adds, compressed:

| | Web | Android | Permission on Android |
|---|---|---|---|
| `w.share` | 1.0 KB | 1.2 KB | none |
| `w.share_file` | 0.6 KB | 1.7 KB | none |
| `w.photo` | 0.3 KB | 2.4 KB | none, the camera app takes the photo |
| `w.notify` | 1.6 KB | 2.6 KB | notifications, asked for at the first one |
| `w.remind`, with `w.notify` | 2.0 KB | 4.2 KB | the same, and to hear that the phone was restarted |
| `w.locate` | 0.3 KB | 1.9 KB | the rough place |
| `w.locate_exactly` | 0.3 KB | 2.1 KB | the exact place, and the person can choose the rough one |
| `w.scan` | 1.2 KB, and 19 KB when the first scan starts | 28 KB | camera |
| All eight | 4.3 KB, and the 19 KB | 36 KB | |

- A tap on a notification opens the app at its `address`, which arrives like any other, see `w.visit` below. Android does this too.
- A reminder is never early. Android may bring it up to an hour late while the phone rests, because exact alarms need a permission
  that only clocks and calendars get. Browsers cannot plan any: there it comes only while the page is open.
- Safari on iPhones notifies only from websites that were added to the home screen. Without a share sheet, as in some browsers on
  computers, text is copied and a file is saved; `r.text()` is then `copied` or `saved`.
- Browsers allow sharing and choosing a photo only in answer to a tap. On a computer `.Camera` opens a choice of files.
- macOS, iPhones and iPads have a share sheet, and the system keeps reminders while the app is closed. On Linux a text is copied and a file is saved, as
  in those browsers, and a reminder comes only while the program runs. `.Camera` takes a photo on a Mac with a camera, and opens a choice of files on Linux.
- In a terminal all of these but `w.now` answer `.Err(.Refused)`.
- Linux asks GeoClue for the place, the service of its desktops, and reads codes from the camera through GStreamer. A system without them answers
  `.Err(.Refused)`. macOS and iOS ask the person for both, and read the codes themselves.
- `packages/flodd/extras/scan/scan.blood` reads the codes, because Android and most browsers bring nothing for it. Where a browser does, as
  Chrome on Android, that is used and the 19 KB stay on the server. It reads QR codes, also light on dark, tilted or partly
  damaged, and EAN-13, EAN-8 and UPC-A; other bar codes, and QR codes in the Japanese short form, are not read.
- `w.now` answers on every platform. `flodd run` and `flodd check` always start on Wednesday, 7 January 2026 at 9:00.
- `w.locate` answers once. An app that follows a walk asks again after each answer.
- Browsers give the place and the camera only to pages with https, and to `localhost`.
- Photos come in their full size, often 3 to 10 MB. If Android ends the app while the camera is open, the photo is lost.

## Files, sounds, shortcuts and lines to a server

```blood
.Open => { let _ = w.pick_file(".csv,application/pdf", .Opened) }           // any file; "" for all kinds
.Opened => if move w.reply() is .Ok(r) { s.name = r.header("Name") ?? ""; s.data = move r.body }
.Start => { let _ = w.asset("jump.mp3", .Jump) }                            // a file of the app itself, from `assets/`
.Jump => if move w.reply() is .Ok(r) { s.jump = move r.body }               // its bytes, or `r.text()` of a level or a table
.Copy => w.copy_text(s.code)
.Turned => w.buzz(.Tick)                                                    // a tremble: .Tick .Push .Done .Wrong
.Film => w.full_screen(.Sideways)                                            // no bars, and a phone on its side; or .On, .Off; in a browser only for a tap
.Cook(on) => w.stay_awake(on)                                               // the screen does not go dark
.Ring => s.ring = w.play(flodd.Sound { url: "https://example.org/a.mp3" }, .Over)     // or `bytes`; w.cancel(s.ring) stops it
.Shot(side) => { let _ = w.play(flodd.Sound { bytes: s.shot.clone(), speed: 0.94 + (s.shots % 3).to_f32() * 0.06, side }, .Heard) }   // no two alike, and from -1, the left, to 1
.Drive(t) => w.tune(s.engine, flodd.Sound { volume: 0.5, speed: 0.6 + s.car.speed * 0.02 })  // changes one that plays; an engine `loops`
.Start => { let _ = w.shortcuts(["Mod+K", "Mod+S", "?"], .Pressed) }        // Mod is Command on a Mac, iPhone and iPad and Control elsewhere
.Pressed => if w.reply() is .Ok(r) { act(mut s, r.text()); let _ = w.shortcuts(["Mod+K", "Mod+S", "?"], .Pressed) }
.Left => { let _ = w.when_back(.Again) }                                    // once, when the person returns to the app
.Failed => { let _ = w.when_online(.Again) }                                // once, when there is a network

.Join => s.line = w.connect("wss://example.org/chat", .Line)                // a web socket
.Line => match move w.hear(s.line, .Line) {                                 // call it once for each `.Line`
    .Open => w.say(s.line, "hello")
    .Text(t) => s.lines.push(t.clone())
    .Bytes(_) => { }
    .Closed(_) => { let _ = w.after(3000.0, .Join) }                        // the app decides when to try again
}
```

`examples/gear` shows them all. As above, each is only in an app that calls it: the clipboard, a tremble and the screen take about 0.1 KB
each, a shortcut 0.5 KB, a sound 1 KB and a line 3.6 KB of WebAssembly, and at most 1.1 KB of script for all of them but a sound, which takes 1.5 KB, and a line, which takes 0.4 KB.

- Web, Android, iOS, Linux and macOS have all of them. A computer does not tremble, and a terminal answers `.Err(.Refused)`, but `w.shortcuts` and `w.when_back` work there, and `w.when_online` answers after five seconds.
- `w.asset` reads any file in `assets/` but a picture: sounds, levels, tables and the text of a large model. Each build packs those whose full name stands between quotes in the source,
  so write the names out, as for pictures. In a browser each is a file of its own beside the page, which is loaded when the app asks for it and then kept, so a game with a hundred levels
  starts as fast as one with two. An app with `"offline": true` has them all without a network. Elsewhere they lie in the app. `.Err(.Missing)` says that there is none, and `flodd run`
  and `check` name the line.
- Sounds play on Linux only where the parts of GStreamer are installed, and in a browser only after the first tap. Linux knows no `side`, and there `speed` is only for a WAV and stays as it began.
- In a browser and on an iPhone and a Mac, `bytes` of up to 1 MB and ten seconds play through one speaker that stays open, so that a game can begin many in a second and no picture waits for them.
  Longer sounds and a `url` have a player each, which Safari on an iPhone takes some pictures to start, so begin them where nothing moves. Such a player has no `side` in a browser, and with `bytes` it gets
  only faster on an iPhone and a Mac, not higher.
- Android allows `ws:` as little as `http:`, so a line needs `wss:`.
- `flodd run` plays them: `'key Mod+K'` presses a shortcut, and `'hear TEXT'` lets the server speak. What the app copied, said and played stands in the output.

## Secrets, signing in and the microphone

```blood
.Got => { let _ = w.keep_secret("token", token, .Kept) }                    // where the system keeps passwords; never `w.save`
.Start => { let _ = w.secret("token", .Token) }
.Token => match move w.reply() { .Ok(r) => s.token = r.text(), .Err(_) => s.signed_in = false }      // .Err(.Missing) without one
.Leave => w.forget_secret("token")

.Show => { let _ = w.confirm_person("Show the password", .Shown) }          // a finger, the face or the code of the device
.Shown => s.open = w.reply() is .Ok(_)

.SignIn => { let _ = w.sign_in(flodd.SignIn { url: "https://id.example.com/authorize?response_type=code&client_id=app&scope=openid&redirect_uri={back}&state={state}&code_challenge={challenge}&code_challenge_method=S256" }, .Back) }
.Back => if move w.reply() is .Ok(r) {                                      // the app now changes the code for a token
    let form = "grant_type=authorization_code&client_id=app&code=${r.param("code") ?? ""}&redirect_uri=${r.header("Back") ?? ""}&code_verifier=${r.header("Verifier") ?? ""}"
    let _ = w.fetch(flodd.Request { url: "https://id.example.com/token", method: "POST", body: std.bytes.of_str(form),
        headers: [flodd.Header { name: "Content-Type", value: "application/x-www-form-urlencoded" }] }, .Got)
}

.Speak => s.take = w.record(60000.0, .Heard)                                // at most a minute
.Enough => w.finish_recording(s.take)                                       // `w.cancel(s.take)` throws it away
.Heard => if move w.reply() is .Ok(r) { s.kind = r.header("Type") ?? ""; s.sound = move r.body }     // `w.play` plays it
```

The device fills in `{back}`, `{state}` and `{challenge}`, so an app neither needs random numbers nor SHA-256 for PKCE, and it checks the `state` that comes
back. The server has to know where a page may lead back to:

| | `{back}` |
|---|---|
| Web | the address of the app's page, without what stands after `#` |
| Android, macOS, iPhone and iPad | the id of the app as the start of an address, such as `com.example.app:/signed-in`, in small letters and with `-` for `_` |
| Linux | `http://127.0.0.1:PORT/signed-in` with a port that is new each time, as RFC 8252 wants it |

| | `keep_secret` | `confirm_person` |
|---|---|---|
| Web | encrypted with a key that no script can read out, only on `https` | `.Err(.Refused)` |
| Android | encrypted with a key of the keystore | the finger, the face or the code; on Android 9 only the finger |
| macOS | the keychain | Touch ID, the watch or the password |
| iPhone and iPad | the keychain | Face ID, Touch ID or the code |
| Linux | the keyring, through libsecret | `.Err(.Refused)` |

- `examples/vault` shows them all. Each is only in an app that calls it: 0.1 to 0.2 KB of WebAssembly, `Reply.param` 0.5 KB, and 0.5 KB of script each for secrets, signing in and the microphone.
- A secret on the web is safe from someone who copies the disk, but not from a foreign script on the same site. For what must not get out, let a server keep it in a cookie with `HttpOnly`.
- After a move to a new Android phone the secrets are gone, because the key stays on the old one. The app then asks to sign in again.
- `.Err(.Dismissed)` after `sign_in` means that the person closed the page. If Android ends the app while the browser is open, there is no answer, and the person signs in again.
- `flodd run` plays them: it keeps secrets, the person always proves who they are, the page answers with the code `code`, and the microphone hears silence.
- For tests on Linux, `FLODD_MICROPHONE="audiotestsrc is-live=true"` stands in for a microphone.

## Messages from a server

```blood
.Bell => { let _ = w.push_on(KEY, .Pushes) }
.Pushes => match move w.reply() {
    .Ok(r) => send_home(r.text(), mut w)                    // your server keeps this text, and sends to it
    .Err(why) => { }                                        // .Dismissed: the person said no
}
```

They arrive also while the app is closed. Android and browsers get them in the same way, by the standard Web Push, so one server reaches both, and nobody needs
a project at Firebase. `npx web-push generate-vapid-keys` makes the two keys once: `KEY` is the public one, and the server keeps the other. Its
part is a few lines with a library for Web Push, which every language has:

```js
import * as push from "web-push"
push.setVapidDetails("https://example.org", PUBLIC, PRIVATE)
await push.sendNotification(JSON.parse(subscription), JSON.stringify({ title: "Buy milk", text: "Until six", address: "notes/7", tag: "milk" }))
```

- `title`, `text`, `address` and `tag` mean what they mean in a `flodd.Note`: a tap opens the app at `address`, and a later message with the same `tag` takes the place of the first.
- The address of a phone or a browser can change. An app that has pushes calls `w.push_on` at every start and passes the answer on. When the server hears 404 or 410 for one, it forgets it.
- `s.pushes = w.hear_pushes(.Pushed)` gives the app the messages that arrive while the person looks at it, instead of a notification, for example in a chat. `w.called(s.pushes, .Pushed)` reads them.
- Android needs the services of Google on the phone, which bring the messages; elsewhere the answer is `.Err(.Refused)`. Flodd speaks to them without a library, in about 5 KB. Google
  describes that for its own library and not for apps, so try it on a phone before a release.
- Browsers give pushes only to pages with https and to `localhost`, and ask only in answer to a tap. Safari on iPhones wants the website on the home screen.
- Apps on iPhones, iPads, Linux, macOS and in terminals answer `.Err(.Refused)`.
- `examples/remote` shows this and the next section. `node platform/web/tests/call_test.mjs` plays the server in a browser.

## Things to buy

```blood
.Start => { let _ = w.products(["coffee", "pro"], .Shelf); let _ = w.purchases(.Owned) }
.Shelf => if w.reply() is .Ok(r) { s.shelf = r.products() }  // .title, .text and .price, in the person's language and currency
.Buy(id) => { let _ = w.buy(id, .Owned) }                    // opens the store's page to pay
.Owned => if w.reply() is .Ok(r) {
    for p in r.purchases() { if p.paid && !p.finished { let _ = w.finish_purchase(p.token, p.id == "coffee", .Finished) } }
}
```

- Android sells through Google Play. The products and prices are set up in the Play Console, and work only in an app that came from the store, also from its closed test.
- A subscription has its plan behind a colon, `pro:monthly`, and `.every` says how often it is paid.
- `w.finish_purchase` says that the person got it; Google gives the money back after three days without. With `true` it can be bought again.
- What is worth money is given out by a server that asks Google whether `p.token` is real.
- Google wants its own library for this, so it comes into an app with one of these calls: about 340 KB, and 200 KB if `"letters"` in `flodd.json` names the app's languages, which leaves out the
  other 80. The build fetches it once from Google. It is the only library of others that Flodd brings, and no app without purchases has it.
- Elsewhere the answer is `.Err(.Refused)`. A website sells with the page of a payment service, through `w.open`.

## Devices nearby, with Bluetooth

```blood
.Find => { let _ = w.find_bluetooth(["180d"], .Found) }     // the service "heart rate"
.Found => if w.reply() is .Ok(r) { s.belt = r.text(); s.beats = w.follow_bluetooth(s.belt, "180d/2a37", .Beat) }
.Beat => match move w.called(s.beats, .Beat) {
    .More(r) => s.rate = r.body[1].to_u32()
    .Last(_) | .Failed(_) => s.beats = 0                    // out of reach
}
```

`w.read_bluetooth(s.belt, "180f/2a19", ..)` and `w.write_bluetooth(s.belt, "180d/2a39", [1], ..)` read and write a value once. A value is named by its service and its characteristic, with four digits or a whole UUID.

- The person picks the device in a dialog of the system, so the app needs no permission to scan. Android asks once whether the app may connect.
- Nobody opens or closes connections: the first order opens one, and it closes ten seconds after the last, or when nothing is followed any more. Orders wait for each other, as Bluetooth takes one at a time.
- Android remembers a picked device for good. Browsers forget it with the page, except some, and then the answer is `.Err(.Missing)`: let the person pick again.
- Bluetooth Low Energy only, and not in Safari, Firefox, iPhones, iPads, Linux, macOS and terminals, which answer `.Err(.Refused)`.
- `examples/nearby` shows it, in 10 KB more of an APK than `examples/hello`, with its screen, and 1.7 KB of script.

## Code of your own for a platform

What Flodd has no block for is a class in the app's folder `android/`, a file in `web/` and one in `ios/`, with any library behind them. `w.call` reaches all of them by the same name:

```blood
.Level => { let _ = w.call("Battery.level", "", .Told) }
.Told => if w.reply() is .Ok(r) { s.level = r.text() }
```

```java
package org.example.notes;                                  // android/Battery.java

public final class Battery implements dev.flodd.Native {
    @Override public void call(dev.flodd.Call call) {
        switch (call.name) {
            case "level": call.answer(level(call.activity)); break;
            default: call.refuse();
        }
    }
}
```

```js
export default {                                            // web/Battery.js
  level: async (text, call) => String(Math.round((await navigator.getBattery()).level * 100)),
}
```

```objc
#import "native.h"                                          // ios/Battery.m

void Battery(FloddCall *call) {
    if ([call.name isEqual:@"level"]) [call answer:level()]; else [call refuse];
}
```

On Android and the web, the same class or file can also make a view of its own that stands in the layout, such as a live camera, a payment field, an ad or a map of another maker:

```blood
ui.native_view("Clock.face", "Asia/Tokyo", flodd.Style { w: .Fill, h: .Px(48.0) })
```

```java
@Override public View view(Activity activity, String what, String text) { TextClock clock = new TextClock(activity); clock.setTimeZone(text); return clock; }
```

```js
export default {                                            // web/Camera.js
  async preview(text, el) {
    const film = Object.assign(document.createElement("video"), { autoplay: true, playsInline: true })
    film.style.cssText = "width:100%;height:100%;object-fit:cover"
    film.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: text } })
    el.append(film)
    return () => film.srcObject.getTracks().forEach(track => track.stop())      // when the view goes
  },
}
```

- A view is made anew when its text changes. What else happens goes through `w.call` to the same class or file: a photo of the camera is a call, and what the person does in
  the view comes with `call.more(..)`. On Android the view ends what it holds in `onDetachedFromWindow`.
- It lies over the picture of the app and gets the touches there. A dialog hides it, as with `ui.video`. `ui.label` names it for a screen reader.
- The text there and back is up to you, JSON for example. `w.call_bytes` sends bytes, and `call.answer` takes them too.
- For something that goes on, such as a sensor, the code calls `call.more(..)` as often as it likes, and the app reads each with `w.called`. `w.cancel(id)` ends it and runs what the code gave to `call.onCancel(..)`.
- On Android `call.chip()` says how many nanoseconds the graphics chip worked on one of the last pictures, for an app that shows what it costs. Single pictures differ a lot, so show the mean of some.
- On Android, `call.whileShown(start, stop)` is for what empties the battery, such as a sensor: it rests while the app is not on the screen, and ends when the app cancels the call.
- `call.refuse()`, `dismiss()`, `missing()` and `offline()` are the errors of `w.reply()`. An exception, and a platform without this code, is `.Err(.Refused)`.
- On Android, calls come on the main thread, and an answer may come from any. `call.allow(then, permissions..)` asks the person first, and `call.start(intent, then)` opens another activity.
- Beside the classes, `android/` can have `libraries.txt`, `AndroidManifest.xml` with what to add to the app's own, `res/` and rules for R8 in `*.pro`. `libraries.txt` names libraries of Maven, one in a line:

  ```
  com.google.android.gms:play-services-auth:21.3.0
  -com.google.android.gms:play-services-stats              # leave this one out
  https://jitpack.io                                       # another place to look
  ```

  `platform/android/Libraries.java` fetches them and what they need, without Gradle, and keeps them in `~/.cache/flodd/maven`. R8 takes out what the app does not reach.
- The code can also be in Kotlin. Then `libraries.txt` names `org.jetbrains.kotlin:kotlin-stdlib` with a version, and the build fetches the compiler of that version. Flodd itself needs no Kotlin.
- `platform/ios/native.h` has the methods of a `FloddCall`. The build links each framework that a file in `ios/` imports, as with `#import <CoreMotion/CoreMotion.h>`, and adds `ios/Info.plist` to that
  of the app, for the sentences with which iOS asks a person.
- A file in `web/` is part of the page's one script, so it has no `import` at its top. `await import("https://..")` loads a library when it is needed.
- `flodd run` has no such code: the step `reply Battery.level "80"` answers a call, see [An app without its server](#an-app-without-its-server), and others are refused. Linux, macOS and terminals refuse them all.
- `examples/code` shows both. An app without them has nothing of this; the first costs about 3 KB on Android and 0.7 KB on the web, and then only your own code counts.

## Packages

A package is what only some apps need. An app without it has not one byte of it.

**A package of Flodd** needs only its name in the app's `package.blood`, and has the version of the Flodd that builds the app:

```blood
deps: [Dep { name: "flodd" }, Dep { name: "sensors" }]
```

So far there is one, for [the sensors of a phone](#the-sensors-of-a-phone).

**A package of your own or of somebody else** is a folder in `packages/` of the app. Copy it there, or `git submodule add URL packages/battery`; the app names it nowhere else and calls it by its name:

```
packages/battery/package.blood          its name, and that it uses flodd
packages/battery/battery.blood          what it can do: `namespace battery`, `pub fn ask(..)`
packages/battery/battery_tests.blood    its tests, which `flodd test` plays with those of the app
packages/battery/android/               Java, libraries and what else code for Android needs
packages/battery/web/                   JavaScript
packages/battery/ios/                   Objective-C, and what to add to Info.plist
```

```blood
/// How full the battery is.
namespace battery
pub fn ask<Msg>(mut w: flodd.Work<Msg>, move then: Msg) -> u32 { w.call("Battery.level", "", move then) }
```

`battery.ask(mut w, .Told)` then works in the app. The last three folders are as in the section above, and any of the parts can be missing: a package of widgets is only Blood. The classes of all packages for `w.call` need different names.
`packages/sensors` in Flodd's repository has all of these parts.

## The sensors of a phone

How a phone turns, how it is held and shaken, and where north is. They come with `Dep { name: "sensors" }` in `package.blood`:

```blood
.Open => s.follows = sensors.accelerometer(mut w, 20, .Held)      // about every 20 milliseconds
.Held => match move w.called(s.follows, .Held) {
    .More(r) | .Last(r) => s.pull = sensors.axes(r)
    .Failed(_) => s.follows = 0                                   // no sensor here, or the person said no
}
.Leave => { w.cancel(s.follows); s.follows = 0 }
```

| Call | A reading | On a table, face up |
|---|---|---|
| `sensors.gyroscope` | `sensors.axes(r)`: how fast it turns about each axis, in degrees a second | 0, 0, 0 |
| `sensors.accelerometer` | `sensors.axes(r)`: what pushes it, with gravity, in metres per second squared | 0, 0, 9.8 |
| `sensors.compass` | `sensors.heading(r)`: where its upper edge points, or its back when it stands, in degrees from magnetic north | 90 when it points to the east |

- The axes are those of the screen, also when it lies on its side: `x` to the right, `y` up, `z` out of it. So a game needs no code for a phone that somebody turns.
- A sensor empties the battery until `w.cancel`, so end it when its page closes. While nobody sees the app it rests by itself.
- **Safari on an iPhone asks the person**, and only when the call comes from a tap, so begin with a button there. No is `.Err(.Dismissed)`. Android, Chrome and an app on an iPhone do not ask.
- A website gets sensors only with `https`, or on `localhost`. A device without the sensor, as nearly every computer, answers `.Err(.Missing)`, in a browser after 1.5 seconds.
  Linux, macOS and terminals answer `.Err(.Refused)`.
- The step `reply Sensors.accelerometer "0 0 9807"` of `flodd run` and of a test gives a reading, in whole thousandths.
- `examples/tilt` has a spirit level, a compass and the speed of a turn. The sensors cost it 3.8 KB of an APK and 2.3 KB of a compressed website, with the way to call code of a platform.
- **Tried** on a Nothing Phone 3 that lay on a table, in an app and in Chrome: both agree with what Android itself tells, within one degree. Turning and tilting were only tried with Android's own classes on a
  computer and with sensors that a test moves in Chromium. **Not tried yet** on a real iPhone, and so in Safari. The simulator has no sensors, and the app says so there.

## Links that open the app

In a browser every address of an app is a link. On the other systems `flodd.json` says which links are for it:

```json
"links": ["greenhouse://", "https://example.org/app/"]
```

`greenhouse://notes/5`, `https://example.org/app/notes/5` and `https://example.org/app/#notes/5` then all open the app, and `w.visit` answers `notes/5`,
the same as in a browser. An app that is open already goes there, when it asked for the next address with `w.visit` as below.

- Android takes both kinds. For `https` it first asks the website whether it knows the app, in the file `/.well-known/assetlinks.json` with the app's id and
  the fingerprint of its key. Until then a person can allow it in the settings of the app.
- iPhones, iPads, macOS and Linux take the links with a word of the app, once it is installed. `https` stays with the browser there.
- Anybody can write such a link, and another app can take the same word. So a link may lead somewhere, but must not change or send anything by itself,
  and no secret belongs in it. Signing in is `w.sign_in`.

## Websites

`out/APP/` holds a website for any server that sends files. `out/APP.html` is the same in one file, to pass on; it loads slower.

```blood
.Start => w.visit(.Went)                             // asks for the address that the page was opened with
.Went => { if w.reply() is .Ok(r) { s.go(r.text()) }; w.visit(.Went) }
.More => w.open("https://example.org")               // a new tab, the same one within a website, or the browser on a phone
}
w.address("notes/${s.open}", "Note ${s.open}")       // at the end of `on`: the URL behind # and the name of the tab
```

- The server should compress `.wasm` and send `.wasm` as `application/wasm`; then the module compiles while it arrives.
  All names but `index.html`, `manifest.json` and `sw.js` contain a hash, so browsers may keep those files for good (`Cache-Control: max-age=31536000, immutable`).
- The script, the shaders and the styles are in `index.html`. It starts the other downloads at once. The core draws the first frames itself. The GPU takes over as soon as the browser has prepared it, or never on a computer without one, where the core is faster than a browser that imitates a GPU.
  What hears and answers somebody, such as the keyboard and the elements for screen readers, is made after the first frame. A tap before that is not lost.
  Pictures come after the first frame and fade in, as do shaders that the browser still had to prepare. Nothing fades for people who want less motion.
  A page loads the pictures of its first window at once, those further down right after the first picture has gone, and those of other screens once the app shows them.
  Give a picture both sides in its style, or what is around it moves when it comes.
  Fonts come for `words.js` only when a word needs the system.
- With addresses, Back, Forward, reload, bookmarks and shared links lead to the right screen. `examples/tasks` has them. From a screen that was opened by its address,
  Back leads to where the person came from, such as a search, and only the app's own button leads to the screens below it. Google counts anything else as spam.
- Wheel, arrow keys, Space, Page Up and Down, Home and End scroll smoothly. Ctrl with the wheel or two fingers zoom the page.
  A phone that is asked for the desktop site gets a window of 980 pixels and zooms out. The app then draws as many pixels as the screen has, and up to one and a half times
  as many each way once somebody zooms in.
- With node, the build also runs the app and writes what it shows at first into the page. `platform/first` does this, and the app does
  not carry it:
  - The first frame for all usual windows, 0.5 to 5 KB compressed. Charts are in it, too. It shows before the app is there, and a tap on it reaches
    the app. A font with just its letters comes along, 2 to 5 KB, so it looks right from the start. It is the app of a first visit, so it stays away once the app has saved something, and the first frame
    then waits for that, at most 0.2 seconds: an app with a saved dark look begins in it. It also stays away from people whose system asks for less movement, more
    contrast or a dark look if the app shows them something else than other colours. Grain and turned parts come
    with the app. `FIRST=0 build.sh APP` leaves it out. Where it stays away, the page has the colour of the app until that draws, by day and in a dark system.
  - Photos and shaders in it, so that nothing pops up. A photo is there as its own file and fades in when it has arrived. The app
    then has it from the cache, unless the server says `no-store`. For a shader, a Lottie animation or a space the build draws its first moment as a few blurred colours, 0.1 to 0.3 KB, or as none when it looks like what lies under it.
    Those that begin more than 800 pixels down are left out. A first picture with some lies over the app and fades out within 0.2 seconds once the app shows the same, after at
    most 2 seconds, or at once when someone taps, scrolls or types. One without them goes with the first frame of the app.
  - The texts with their headings and links, for search engines and people without JavaScript, 1 KB for an entry of the blog, and the title and
    a description. They come from what a screen reader is told, and only links with `ui.url` or `Rich.link_to` are links here.
    `TEXT=0` leaves them out.
  - What each page is about, as JSON-LD for search engines and assistants, if the app has a file `about.blood` with a function
    `about(s: State) -> flodd.about.Page`: an article, a product, an event, a plain page, or JSON of your own. The build adds the
    title, description and language, and the address of the website. It is 0.1 to 0.2 KB for each page and nothing in
    the app, on any platform. `examples/blog` has it.
  - The module in two halves, one behind the other in its file: the browser draws the first frame while the second half is still on its way. The build starts the
    app on small and wide windows, notes which functions run, and puts these into the first half, about half of the code. That costs 1 to 3 KB. The app may call every function
    at any time; if one is not there yet, the page waits for it, as it does for a screen whose address stands behind the `#`. An app with a space, an effect or glass, with solids that fall or with `w.compute` keeps
    one piece, and so does `out/APP.html`. `HALVES=0 build.sh APP` leaves it out. `packages/command/small/halves.blood` cuts, and `platform/first/used.mjs` finds the functions.
- An app with a file `web/paths` has real paths as addresses, `/notes/5/` instead of `/#notes/5`. The build follows the links to
  `"#notes/5"` and writes a folder with a page for each. The file names addresses that no link leads to, one per line, and may be
  empty. It needs no special server and works in any folder. Addresses without a page, such as those of new data, and
  the single file keep the `#`, and old links with `#` still work. So does the address of a section on the start, which shows the same texts under
  the same title: `/#prices` stays one, unless the file names it. `examples/blog` has paths, and `examples/walks` a section.
- The browser fills in saved logins and offers to save new ones, if fields say what they are for with `ui.entry`. On Android the
  password manager of the phone does, and a code from a message is offered on every phone: `.Code`.
- The keyboard of a phone makes the page smaller, so that nothing lies behind it, in Chrome and Firefox on Android and in Safari from
  iOS 27.3 on. The field that is typed in stays in sight.
- Find in page marks each word on its letters. It finds what is on the screen, not the rows of a list that are further away.
- Texts can be selected and copied as on any website, by mouse and by a finger that rests on them, and nothing has to be switched on. Controls take the mouse for themselves, and
  what lies in a `ui.selection` has the app's own selection.
- When the browser translates the page, the app draws the translation and lays itself out again, also for texts that come later.
  What a person typed stays. With `translate: false` in `PARTS` the app stays as it is, and the page takes `translate="no"` once somebody tries.
- Printing gives the texts of the whole screen on as many pages as they take, up to 16,000 pixels of the app, without pictures and
  most buttons.
- Checked in Chrome, Firefox 162 and WebKitGTK 2.52: start, also without a network, first picture, addresses, links, typing, the wheel,
  selection, find in page and a simulated translation. Saved logins and printing in Chrome and Firefox only, and selecting by finger only in Chrome that plays a phone. Safari itself is not tested yet.

### Found by search engines

The build makes all of this out of the app. The app itself does not grow by it, and `index.html` by about 0.15 KB. `examples/walks` has everything here.

```json
"site": "https://example.com/",
"language": "en",
"languages": ["en", "de"],
"unlisted": ["account"]
```

- `"site"` in `flodd.json` is where the website will be, or `SITE=https://example.com/` for one build. Search engines and messengers want whole addresses,
  so without it all that needs one is left out: the right address of each page (`canonical`), what a shared link shows, `sitemap.xml` with all pages, and
  `robots.txt`, which leads to that list. Hand the address of `sitemap.xml` to the Google Search Console and to Bing Webmaster Tools.
- A search lists addresses, so only an app with a file `web/paths` has more than one page there, see above.
- The title of a page is the one that `w.address("", "Shop: tea by post")` gives, or else that of the app. Its description comes from its first texts, that of the
  start from `"description"` in `flodd.json`, and `description` in `about.blood` goes before both. Search engines show about 60 letters of a title and 155 of a description.
- A shared link shows the page itself: the build draws a picture of 1200 by 630 pixels for each. `web/preview.jpg` or `web/preview.png` is one of your own for all pages,
  and `image` in `about.blood` one for a single page. `flodd run 'size 1200x630' 'shot web/preview.png'` takes one of the app to start from.
- `web/icon.svg` or `web/icon.png` is the icon in the tab and beside a result of a search. Google asks for a square of more than 48 pixels.
- `ui.label("A valley in the evening")` before `ui.image` describes a picture. A screen reader says it, a search for pictures finds it, and without it the picture is not in the
  texts of the page. Before a drawing or an icon it becomes a text there.
- `"languages"` names all that the app can show, if there are several. Each has its own pages, those of `"language"` at the root and the others in folders such as `/de/`, and
  `sitemap.xml` says which belong together. There the address decides what `ui.language()` answers, not the browser. A link to another language has it at the beginning of the address:
  `ui.url("#de/notes/5")`, and `w.address("de/notes/5", "")` goes there. `w.language()` is the language in `on`. An app that is no website follows the system.
- `"unlisted"` names pages that no search should show, such as an account. `account` means that page and all below it, `account/*` only those below, and `*` the whole website.
  They can still be opened by everybody who knows the address, so this is no protection.
- An address that does not exist gets `404.html`. GitHub Pages, Netlify, Cloudflare Pages and `flodd serve` send it by themselves, and nginx with `error_page 404 /404.html;`. An app that calls `w.address("404", "Nothing is here")` when it
  does not know an address has its own screen there, and the URL stays as it was typed. Any other app shows its start. New data has addresses without a page, and those still open this way.

### Install as an app

Every website can be installed from the browser's menu. It then has its own icon and opens without the browser's bars. The build makes `manifest.json`
for that out of what `flodd.json` says already, and an app that should also start without a network, even if it was only visited, asks for it:

```json
"title": "Two walks",
"launch": ["#ffffff", "#111113"],
"offline": true
```

- `"title"` is its name. `"launch"` is the colour of the window until the first picture and of the bar with the clock, by day and in a dark system. Without it that bar
  has the colour that the app shows at its upper edge.
- The icon is `web/icon.png`, a square of 512 pixels without transparent parts. Launchers may cut away all but its middle 80 %. Without that file the build
  draws `web/icon.svg` in the middle of the first colour of `"launch"`, if it has no texts, filters or patterns. One that fills its square, such as a round or rounded plate, fills
  the icon. Of any other SVG `flodd build` says that it needs the PNG. An app without an icon gets Flodd's, as on Android.
- With several `"languages"` it starts in the one of the page that it was installed from, and `"site"` makes them one app instead of one for each.
- `web/manifest.json` can say more, such as `"short_name"`, `"shortcuts"` or `"orientation"`, and what it says goes before what the build knows. `"display": "browser"` there makes
  a website that no browser offers to install. `examples/tasks` has such a file.
- `index.html` grows by about 20 bytes, and the browser loads the manifest and the icon after the page.
- `"offline"` adds `sw.js`, the service worker. That is 0.8 KB compressed, loaded after the first frame, and 0.1 KB in the page. The browser then stores all files of the website
  at the first visit, so think of how large they are. A website with a `web/manifest.json` has it unless `"offline"` is `false`.
- It needs https. `localhost` works too, see `flodd serve`.
- The network decides which version starts, so a new one shows at the next start. Only when the server does not answer within half
  a second the stored version shows, and the new one then loads meanwhile, for the start after. An open window keeps its version.
- A new version loads only the files that changed. An interrupted or half-finished update leaves the stored version whole.
- With real paths only the first page is stored, once for each language, and it opens the others.
- Several apps can share a server in different folders. What the app loads with `w.fetch` is not stored; it keeps that itself.
- `sw.js` consists of the parts that an app needs, see `worker` in `packages/command/tools/page.blood`. A website has only one service worker.
- To take `"offline"` away again, put a `sw.js` online that only calls `registration.unregister()`. Without the file, browsers keep the old
  one, which does no harm, because the network goes first.

## Bare windows

On Linux a window of GTK takes its time and memory before the app does anything. A small tool that has to be there at once does without:
`"window": { "bare": true }` in `flodd.json`, or `BARE=1 platform/linux/build.sh APP` for one build. Its code stays as it is.

| `hello` for Linux | window of GTK | bare |
|---|---|---|
| Program | 230 KB | 182 KB |
| Complete on the screen after | 54 ms | 4 ms |
| Memory | 31 MB | 1.3 MB |

- The program speaks the protocol of X11 itself and sends the pixels that the core draws. It needs nothing but the C library, so it runs on every distribution
  that is as new as the one that built it. On Wayland it runs through XWayland, which the usual desktops have.
- Mouse, wheel, keyboard, letters with accents, the clipboard, dense screens, another size, timers, storage, links and dialogs work.
- Who uses a screen reader cannot read such a window, and there is no input method for languages such as Chinese. So it is for tools that do not need them.
- It has the letters of the app's own fonts and no others, so no emoji. Name further languages with `letters` in `flodd.json`.
- It has no requests, pictures, databases, sound or other things of the device. The build stops for an app that uses them.
- A window that rests gives back the memory of all places that have one colour.

`platform/linux/bare.c` is the whole of it. `flodd dev` still shows the app in the browser or in a window of GTK.

## Large text

A box with text in it says how high it is at least, and grows with its text:

```blood
ui.tappable(flodd.Style { h: .Least(flodd.TOUCH), cross: .Center }, .Open(id)) { mut ui => ui.text(title, font) }
```

- All ready-made controls do so, for any `text_size` of the theme. Buttons and menu items go on in a second line; tabs, segments,
  chips and bars end with an ellipsis. A word longer than its line breaks.
- `.Px(44.0)` stays exact, and what is too large for it lies over its neighbours. While you develop with `flodd dev`, a
  dithered red edge marks such a place with the number of pixels, and the console of the browser, or the log on Android, names it:
  `"Buy milk" is 14 px too tall for its box`. A released app has neither the marks nor their code.
- `app.overflows()` finds the same in a test. Try the largest text on a narrow window, as `examples/tasks/app_tests.blood` does.
- Rows of `ui.list` are all as high as you say, so work their height out from the size of the text.

## Look

Flodd looks like the `ui` library of Blood itself, with its greys and fine edges, but has a red of its own, sizes for a finger, and a dithered grain on
filled buttons that rises when they are pressed. An app can override all of it.

- `flodd.Theme.light()` and `dark()` return plain structs. Change a colour with `flodd.Theme { accent: .., ..flodd.Theme.light() }`.
- `flodd.Theme.drops(dark)` is Flodd's first look: warm reds, all controls round, and what is on filled with the accent and grain. An app without it holds
  nothing of its colours.
- `accent` is for grounds that `on_accent` stands on. Words and icons in that colour take `th.accent_text()`, which is lighter at night, so that it can be read.
- Shapes and sizes are fields too: `height` and `radius` of controls, `panel_radius` and `panel_border` of cards, dialogs and sheets, `text_size`, `border`.
  `Theme { radius: 0.0, panel_radius: 0.0, grain: flodd.CLEAR, ..Theme.light() }` is angular and plain, and `radius: flodd.PILL` is round.
- `filled: true` fills what is on with the accent. Otherwise chips and places in a bar are only tinted, and the current segment is grey.
- A box of your own looks like a card with `flodd.Style { w: .Fill, pad: flodd.Insets.all(8.0), ..th.panel() }`.
- `Style.ring` lets a border show that somebody types in the field, or in a field right inside the box. It takes the colour `mark` of the text.
- A control of your own takes `radius: th.round(h)`, which is that of the theme, and never more than a pill.
- `style.grain` darkens a box towards its lower edge in an ordered pixel pattern. The colour's opacity is the
  strength. `Theme { grain: flodd.CLEAR, .. }` switches it off. Parts below about 30 pixels stay plain, where it would look like dirt.
- Grain needs no texture. `grain.blood` holds the formula, and both renderers and the three shaders repeat it.
- `ui.mark` draws the logo, and `flodd.MARK` is its shape as an icon. `assets/logo.svg` has it with grain.

## The looks of Material and of iPhones

An app that should look as if it came with the phone takes a `flodd.Kit`. Both looks have the same calls, so a screen is written once:

```blood
let dark = ui.is_dark()
let look = (if s.phone { flodd.Kit.apple(dark) } else { flodd.Kit.material(dark) }).with_text(ui.text_scale())
look.page(mut ui, "Settings", .None) { mut ui =>
    look.heading(mut ui, "Messages")
    look.group(mut ui) { mut ui =>
        look.switch_row(mut ui, "Sounds", s.sounds, .Sounds)
        look.divider(mut ui)
        look.tile(mut ui, flodd.Tile { title: "Account" }, .Open) { mut _ui => }
    }
}
```

- `flodd api Kit` lists the calls: buttons, switch, checkbox, chips, segments, tabs, slider, progress, spinner, field, bars, rows, dialog, sheet and page.
- Every other block takes the theme inside: `ui.date_picker(s.dates, words, look.th) { .. }`, `ui.menu(s.menu, look.th, ..) { .. }`.
- `flodd.Kit.material_from(color, dark)` and `flodd.Kit.apple_from(color, dark)` make the colours from one of the app. All texts stay readable.
- The numbers are those of Material 3 and of iOS 26. The glass of iPhones covers what lies behind it, and does not bend it. Their blue is the darker one of
  "Increase Contrast", because white can be read on it. The letters stay those of the app; `ui.system_font(true)` takes those of the system.
- An app without a `flodd.Kit` holds nothing of it. In place of Flodd's own look, `examples/looks` grows by 1 KB with the look of iPhones, by 2 KB with that of
  Material and by 4 KB with both. Shadows are in it, so an app with `Parts.none()` names `shadows`.

## Things that come and go

```blood
ui.animated_list(ids, flodd.Style { w: .Fill, gap: 8.0 }) { mut ui, i => row(s.notes[i], mut ui) }     // `ids`: a number for each row that stays its own
ui.cross_fade(s.step, flodd.Style { w: .Fill }) { mut ui => step(s, mut ui) }                          // another number, and the old one fades into the new one
let w = ui.animate("bar", if s.open { 240.0 } else { 80.0 }, 200.0)                                    // a number that moves
```

- In an `animated_list` a new row fades in, one that is gone fades out before the gap closes, and one that changes its place glides there, also when the
  order changes again on the way. What follows the list glides along. A row that is gone is not built again, so `on` can drop its data at once.
- It builds all its rows, so it suits up to some hundred. `ui.list` and `ui.feed` build only what is seen, and do not move their rows.
- A person who asked for less movement sees each change at once. A list adds 1.9 KB to an app, a cross fade 1 KB.
- `ui.hero(card.id, style) { .. }` marks a picture that is on two screens, with the same number on both. `ui.flight { mut ui, name => cover(name, mut ui) }`
  right after `ui.screens` then moves it from one place to the other when the screen changes, forwards and back. What `ui.flight` builds fills the box it gets.
- Screens, dialogs, sheets and menus move by themselves, see "Screens and dialogs".

## Looks from a design tool

What Figma and its like draw, on any block. `ui.look` stands right after the block that wears it:

```blood
ui.stack(flodd.Style { w: .Fill, h: .Px(170.0) }) { mut ui => .. }
ui.look(flodd.Look {
    corners: .Some(flodd.Corners { tl: 48.0, tr: 14.0, br: 48.0, bl: 14.0 })
    fill: .Some(flodd.Gradient.line(135.0, [(0.0, AMBER), (0.35, ROSE), (1.0, SKY)]))
    shadows: [flodd.Shadow { color: ROSE.alpha(120), y: 18.0, blur: 40.0, spread: -6.0 }]
    edges: .Some(flodd.Edges { width: flodd.Insets.all(2.0), color: PLUM, dash: 10.0, gap: 6.0 })
})

ui.box(card)
ui.look(flodd.Look { }.frosted(16.0))                                      // frosted glass over what is behind it

ui.clip(.Oval, style) { mut ui => .. }                                     // or .Corners(..), or .Path { d, w, h } with an SVG path
ui.blend(.Multiply, style) { mut ui => .. }                                // mixes all inside with what is behind it

ui.text("Aurora", flodd.TextStyle { size: 48.0, weight: 300, spacing: -0.5 }.family("Lora"))
```

- A gradient has any number of colours and runs along a line at any angle, between two points, or `.Round`, `.Diamond` and `Gradient.sweep` around a
  middle. `flodd.evenly([..])` spreads the colours. `Edges.paint` puts one on a border.
- There can be several shadows, the first on top, and `inside: true` lets one fall inwards. The numbers are those of Figma and CSS.
- Each side has its own border width. `dash` and `gap` are fitted, so that a dash begins and ends each side.
- `frosted(blur)` takes the number of "Background blur" in Figma. A half clear `Style.bg` tints the glass. It costs the graphics chip a copy of what
  is behind the block, so a list should not have a sheet of glass in every row.
- `Blend` has the ways to mix that Figma and CSS know, and `.Plus`.
- `ui.clip` and `ui.blend` keep pixels of their own, as `ui.turn` does, also for a while out of sight, and cut off what reaches beyond their box. Round corners of a block or a picture
  need no `ui.clip`: `Style.radius` and `Look.corners` cost less. In an app with `ui.blend` or glass the graphics chip draws these parts on Android, Linux and the web, so a change costs little there. It needs
  a block without see-through colours at the bottom of a part that has mixing inside, such as an `ui.image` with a `bg`; the core draws any other. A look on a `ui.turn` does nothing; put it on the block inside.
- `weight` goes from 100 to 900, and `spacing` is in pixels. "The app's font" below says how an app gets its families. In an app that calls
  `ui.system_font`, words that the system draws have it too, except between letters that join, as in Arabic, Hindi or Thai. Elsewhere such words have none.
- An app that uses none of this carries none of it. `ui.look` costs 12 KB of a compressed web app, glass 4 KB more, `ui.clip`
  10 KB more with what it shares with `ui.turn`, and `ui.blend` 3 KB on top of that.
- `examples/design` shows them all.

## Shadows and maps

```blood
ui.raised(4.0, flodd.Style { bg: th.surface, radius: 16.0, pad: Insets.all(16.0) }) { mut ui => .. }    // floats above the page

ui.shaded(flodd.Shade { to: th.surface }, flodd.Style { w: .Fill, h: .Px(200.0), bg: th.accent }) { mut ui => .. } // from `bg` to another colour

ui.map(s.map, flodd.MapTiles { }, th, flodd.Style { w: .Fill, h: .Fill }, { m => Msg.Moved(m) }) { mut ui =>
    ui.pin(s.map, 48.137, 11.575) { mut ui => ui.icon(flodd.icons.HOME, 32.0, th.accent) }              // its lower end is at the place
}
```

- `s.map` is a `flodd.MapView`, at first `flodd.MapView.at(48.137, 11.575, 13.0)`, and `.Moved(m) => s.map = m` keeps it. A button that leads
  somewhere sets it, too. `s.map.position()` says which place is in the middle.
- One finger moves the map, two fingers and the wheel bring it closer, and two buttons are for everybody else.
- `ui.map3d` with `ui.pin3d` is the same map, but it also turns and tilts: two fingers turn it, and pushed up side by side they tilt it. `MapView.turn` and
  `MapView.tilt` are degrees. It has one more function before the last one, for solids on the ground. One unit is a metre there:
  `{ mut g => g.on_map(s.map, 48.1386, 11.5733) { mut g => g.block(flodd.Solid { at: flodd.V3.of(0.0, 49.0, 0.0), size: flodd.V3.of(14.0, 98.0, 14.0) }) } }`.
- `w.keep_pictures(tiles.around(s.map, 1600.0, 2), .Kept)` keeps the map around a place on the device, here 1600 pixels wide and two steps closer. Both maps and
  `ui.web_image` then find it without a connection. `.Kept` comes at the end, and `w.reply()` says whether all is there. `w.drop_pictures` deletes it.
  The server has to allow that. OpenStreetMap's own does not, so `examples/tour` has the button only with another server: `#https://example.org/{z}/{x}/{y}.png`.
- `flodd.MapTiles` names the server. Its default is OpenStreetMap, which is fine to begin with; its rules ask apps with many users to use another one.
- `ui.shaded` runs downwards, or to the right with `across: true`, and has a shadow with `height`.
- `ui.raised` and `ui.shaded` cost 1 KB together and `ui.map` 20 KB, of which 17 KB are for pictures from the internet and for zooming.
- `examples/tour` has a map in three dimensions, a chat with `ui.feed`, a board with `ui.draggable`, and a sheet to draw on with `ui.touch`.

## Things in three dimensions

```blood
let t = ui.seconds(!s.paused)                                  // for what moves on its own
ui.space(flodd.Camera { mist: 20.0 }, flodd.Style { w: .Fill, h: .Fill }) { mut g =>
    g.block(flodd.Solid { at: flodd.V3.of(-1.5, 0.0, 0.0), turn: flodd.V3.of(0.0, t * 40.0, 0.0), color: th.accent })
    g.tappable("Ball", .Caught) { mut g => g.ball(flodd.Solid { at: flodd.V3.of(1.5, 0.0, 0.0), size: flodd.V3.all(1.4), color: th.muted }) }
    g.model(SHIP, flodd.Solid { size: flodd.V3.all(3.0) })     // from `flodd model ship.glb`
}
```

- x goes to the right, y up and z towards the eye. A block, a ball and a model are 1 wide before `size`, and `turn` is in degrees. The camera is 8 in front of
  the middle unless `at` and `to` say something else. `g.group(solid) { mut g => .. }` moves several as one.
- It is a box like any other: in a `ui.stack` it lies behind a page or in front of it, and corners, clips and fading work. Where there is no solid, one sees what is behind it.
- `view` says where everything is right now, for each picture anew. `ui.animate` brings a thing from one place to another, and `ui.seconds` keeps it going. A
  space in which nothing moves is not drawn again. For someone who wants no movement `ui.seconds` stays at 0, so things should look good there, too.
- `g.tappable` is a button with a name for a finger, a mouse, a screen reader and a test. A tap meets what is seen in front, by its shape and not by the box around it. Give
  a name to what matters, because each is a stop for a screen reader; the space as a whole takes `ui.label` like a picture.
- `flodd model FILE.glb` writes `file.blood` with a constant in capital letters. Colours of materials and corners come along, what glows and what is metal, and pictures on the
  surface, which become files in `assets/`. So eyes that glow belong to the same shape as the head. A file with movements becomes a figure, see below. Mirrors, bumps and holes of a surface and faces that speak are left out, and the
  command says so. 1,000 faces are about 7 KB of a compressed web app, and 9 KB with places in a picture and bones.
- With `flodd model ship.glb --to assets` the shape is the file `assets/ship.model`, and the code has the function `ship_from` in place of the constant, so a game with fifty
  models starts as fast as one with two. Movements and bones stay constants:

  ```blood
  .Start => { let _ = w.asset("ship.model", .Ship) }
  .Ship => if w.reply() is .Ok(r) { s.ship = .Some(ship_from(r.text())) }     // `ship: Option<flodd.Model> = .None` in the state
  if s.ship is .Some(ship) { g.model(ship, flodd.Solid { }) }                 // in `view`
  ```

- The light comes from `sun`, seen from the camera, and `sky` is the light in the shade. A `color` with an alpha lets one see through.
- Shadows, pictures on surfaces and figures that move are one line each:

  ```blood
  g.shadows(0.8)                                                          // how much of the sun a shadow takes away
  g.picture("meadow.jpg", 4.0) { mut g => g.block(flodd.Solid { size: flodd.V3.of(9.0, 0.5, 9.0) }) }     // four times along each side
  g.figure(FOX, [FOX_WALK.at(t)], flodd.Solid { size: flodd.V3.all(1.25) })                               // from `flodd model fox.glb`
  ```

- `g.shadows` lets all solids of the space cast shadows on each other, also those of a swarm and figures as they stand right now. What one can see through casts none. The
  shadows are as sharp as the scene is small: a floor that reaches far beyond what stands on it makes them soft. In a large world say how far they reach, `g.shadows(0.7, 60.0)`:
  up to there from the eye they are as sharp as in a small one, they stay still while the eye turns, and the light does not look at what lies beyond, which saves the chip up to
  half of its work.
- `g.picture` covers blocks, balls and models with a picture from `assets/`, on all sides, and `color` dyes it. In a swarm it is `w.picture`. Until the file has been read the solid
  has its colour alone. JPEG and PNG work as for `ui.image`, but what is clear in a PNG is not here. A model from a file with pictures shows them without a word.
- `FOX_WALK` is a movement of the file, and `.at(t)` says how many seconds after its start the figure is. It begins anew at its end, and `.at(t, 1.0, true)` stays there. Two
  movements at once pass one over into the other: `[FOX_WALK.at(t, 1.0 - run), FOX_RUN.at(t, run)]` with `let run = ui.animate("run", if s.fast { 1.0 } else { 0.0 }, 300.0)`.
  Up to four bones hold a corner and up to 255 a figure. The figure stays where `Solid.at` says, so the app moves it forward.
- A sword in a hand or a hat on a head is `g.on_bone(FOX, [FOX_WALK.at(t)], solid, FOX_B_HEAD_05) { mut g => .. }` beside the figure, with the same movements and the same solid. What is in it goes
  along with the bone, which begins at 0 there, and 1 is as long as the figure. `flodd model` writes a constant for each bone that has a name in the file. `examples/fox` has a fox with a hat.
- A thousand figures in a space are fine. Those that stand alike share their bones, and from the 65th on a figure takes the stance of one that is less than a 120th of a second ahead of it or behind
  in the same movement, which nobody sees. So give each of a crowd a start of its own, `FOX_RUN.at(t + k * 0.37)`, and the processor works out some 130 stances for a picture instead of a thousand.
- What makes a scene look real is one line each, too, and `examples/lake` has all of it:

  ```blood
  g.sky(flodd.Sky { above: NIGHT, around: DUSK, sun: flodd.Color.hex(0x2c3650) })     // colours the shade, and what has gloss mirrors it
  g.ball(flodd.Solid { gloss: flodd.METAL, color: GOLD })                             // metal, which shows the sky in its own colour
  g.mirror(flodd.Mirror { clear: 0.12, waves: 0.05, t })                              // what is flat at the height 0 mirrors: water, a floor, a table
  g.lamp(flodd.Lamp { at: flodd.V3.of(0.0, 2.0, 0.0), reach: 4.0 })                   // shines on what is near it
  g.bloom(1.0)                                                                        // light around all that has `glow`
  ```

- `g.sky` is not seen itself: a `ui.shaded` behind the space with the same colours shows it, as in the example. A dark `sun` makes it night.
- `g.mirror` takes blocks and models that are flat on top at the height `at`, and only one height in a space. It draws all solids once more at half the size, so it costs the
  most of these, and less with `waves`: a browser then leaves its edges unsmoothed, as nobody sees them. A lamp casts no shadow and cannot be seen, so put a ball with `glow: 1.0` at its place. A space has up to `flodd.MOST_LAMPS`,
  which is 1,024. Each face asks only those that reach it, and from the ninth on, where they lie in a grid, each place does: hundreds with a small `reach` cost little more than a few, and ten that light
  everything cost ten times as much as one. So a game with blasts or candles sets a number of its own, such as the twelve nearest, and does not fill up what there is room for. Grains take light only from the first eight. `examples/lanterns` has hundreds, in a forest with hundreds of foxes.
- Dust, smoke, sparks, fire and snow are a `g.spray`. One line describes thousands of small soft things, and where each is follows from the time, so the state holds only when
  it began:

  ```blood
  g.spray(flodd.Spray { at: hit, t: now - s.hit_at, once: true, from: flodd.V3.of(2.0, 0.0, 2.0), way: flodd.V3.of(0.0, 0.8, 0.0), spread: 2.0, slow: 3.0, lasts: 2.0, size: 0.6, grows: 3.0, ground: .Some(0.0) })  // dust
  g.spray(flodd.Spray { at: hit, t: now - s.hit_at, once: true, bright: true, way: flodd.V3.of(0.0, 3.0, 0.0), spread: 1.0, fall: 9.8, size: 0.04, color: flodd.Color.hex(0xffc060) })          // sparks
  g.spray(flodd.Spray { t, lasts: 4.0, way: flodd.V3.of(0.0, 0.8, 0.0), fall: -0.1, size: 0.4, grows: 4.0, color: flodd.Color.hex(0x60606a).alpha(90) })                                    // smoke
  ```

- With `once` all start at `t` 0, and before that and after `lasts` there is nothing. Without it new ones come all the time. What is `bright` adds its light, and `g.bloom`
  makes it glow. `ground: .Some(0.0)` is the height of a floor, over which a cloud fades so that no
  edge shows. The processor passes 40 numbers for a spray, no matter how many there are. The chip pays for the area they cover, so make few large ones or many small ones.
- A sky or lamps add 2 KB to a compressed web app, a mirror 4 KB, `g.bloom` 5 KB and `g.spray` 6 KB, less beside the others.
- The graphics chip draws, with four samples a pixel, and it looks the same on all platforms. Without one the core draws the same picture,
  coarser while something moves. On Linux an app with a space starts with the graphics driver, which takes more time and memory than one without.
  A terminal shows spaces too: there the core draws them with all processor cores, up to 60 pictures a second.
- A space is drawn at full size, always. An app that wants pictures in time on weak chips as well sets `Camera { coarse_if_slow: true }`: a chip that needs
  longer than a sixtieth of a second then draws the space at 3/4 or half of its size while it moves, and in full once it rests. Texts and controls stay sharp.
  It works on Android, on Linux and in browsers, see `platform/gpu/share.h`. Safari on phones does not tell the chip's time. There a picture counts as too slow if the next
  one comes late and the chip still works on it. Apps for Macs, iPhones and iPads always draw in full.
- On a Nothing A024 the chip needs 2.6 ms for a picture of `examples/space` with its 36 solids over the whole screen, and the APK has 131 KB.
- Thousands of solids that all move are a swarm. The app says once how each of them moves, and the graphics chip works out where it is in each picture:

  ```blood
  g.swarm(s.level, t) { mut w =>      // runs again only when s.level is another number
      for k in s.stars { w.ball(flodd.Solid { at: k.at, size: flodd.V3.all(0.2) }, flodd.Drift { orbit: k.speed, spin: flodd.V3.of(50.0, 0.0, 0.0) }) }
  }
  ```

  A `flodd.Drift` has a `spin` about itself, an `orbit` around the upright axis of the swarm, both in degrees a second, and up to three `waves`, each with a way, a speed and a phase.
  With `grows` the waves move only the far side, as with a column that stands on the ground. `g.group` moves the whole swarm. Solids of a swarm are opaque and cannot be tapped.
- Thousands of solids that a simulation moves, such as stones that fall, are a crowd. `g.crowd(c)` takes a `flodd.Crowd` with how they look and where they stood after its last two
  steps, and `blend` says how far the picture is from one to the other. The simulation can run at 60 steps a second, and pictures between them cost the processor one number.
- Shapes that no file has, because the app works them out while it runs, are a `g.mesh`: a piece of a world of blocks, a hill, a road.

  ```blood
  for c in s.chunks {
      g.mesh(c.id, c.changes, flodd.Solid { at: c.at, gloss: 0.0 }) { mut m =>      // runs again only when c.changes is another number
          for q in c.sides { m.quad(q.a, q.b, q.c, q.d, q.color) }                  // a flat side; its corners go round counterclockwise, seen from outside
          let a = m.corner(at, normal, color)                                       // or corners that faces share: between them their normals and colours
          m.face(a, b, c)                                                           // pass over into each other, so a hill looks round
      }
  }
  ```

  `g.picture("soil.webp", 0.125) { mut g => g.mesh(..) }` puts a picture on it, here once for 8 units: from above on all that is flat or a slope, upright on walls, and on across
  from one piece of a world to the next. `m.spots([(0.0, 1.0), (0.5, 1.0), (0.5, 0.0), (0.0, 0.0)])` after a `quad` says it itself, here with the left half of the picture, for a road
  or for many small pictures in one file. The colours of the corners dye it. A shape has one picture at a time, and it takes 8 bytes more for each corner.

  The first number is a name of its own in the space, and the same one again in a picture shows the same shape in one more place. `w.mesh` is the same in a swarm, for a wood of
  thousands of trees. Name all shapes that are in reach in each picture: one that is not named any more is forgotten, and comes back only by being built again. Cut a world into
  pieces of a few thousand faces each, 16 by 16 blocks or 32 by 32 metres, because a change builds and sends one piece anew. A corner takes 16 bytes and a face 6. None can be tapped,
  and without a graphics chip each face has one colour, that of its first corner. `examples/delve` is a world of blocks that one digs in, with 1,257 pieces within sight.
  A piece takes as long to build as all else in a picture, so let new ones take turns, two for each picture and the nearest ones first, as its `State.grow` does. Twenty at once are
  a picture that comes late.
  Far away a piece can be coarser under another number: `examples/switchback` is a race through a landscape of 2 by 2 kilometres, whose pieces have a known height every 2 metres near
  the eye and every 16 at the horizon.
- What the eye does not see is left out before it is described to the chip: each solid, each built shape and each swarm as a whole. With `g.shadows` what throws a shadow into the
  picture stays, without a reach that is all on the side of the sun, with `g.mirror` everything does, and `Camera.mist` ends the world where nothing can be told apart any more. So name what is around the eye and let the space sort it out,
  and cut a large swarm that stands still into several, one for each part of the world.
- `g.skip_hidden()` lets the chip find out first which solids lie in front, and light only those. The picture stays the same. It pays where solids hide each other in many layers
  and light costs a lot: a game with 2,260 foes in shadows and lamps went from 73 to 110 pictures a second in Chrome on a MacBook Air M4 with 2560 by 1440 pixels, and from 67 to 99 in
  the engine of Safari. In the same game it was even with 80 to 190 foes, faster from about 300 on, and up to 5 % slower with fewer. Where little is hidden every solid is described twice for nothing. There a picture took longer, in `examples/storm` by 30 %, in `examples/switchback` by 18 %, in
  `examples/delve` by 8 % and in four others by about 1 %, so measure it in your scene before you keep it. In `examples/lanterns` the key H switches it. It works in browsers and in apps
  for Linux. Apps for macOS and iOS need none of it, as their chips leave out what is hidden by themselves, which they do not for a browser that smooths edges. On Android it does nothing:
  the makers of those chips say that they look for it on their own. It costs 0.15 KB of a compressed web app.
- A space with square corners and without a mirror or a glow, on Android also without sprays, is drawn right into the window on Android and the web, and one with `mist` as well if it lies straight on an
  opaque page of one colour or on `ui.shaded` that runs from the top down, as a sky does. That saves the chip a copy of all its pixels in each picture. Under
  sprays of light that page has to be almost black, no channel above 31, as at night. What else the page shows, turned or not, may change at any time.
- Stones that fall, hit each other, pile up and come to rest need no simulation of the app's own, only their list:

  ```blood
  let stir = g.matter(s.round, s.throws) { mut m =>      // runs again only when s.round is another number, which starts anew
      for k in s.bricks { m.block(flodd.Solid { at: k, size: BRICK, color: th.accent }) }        // and m.ball(solid, density)
  }
  // in `on`, for a tap that `ui.touch(style, { f => .Aim(f) })` around the space reports: a ball flies to where the finger is
  .Aim(f) => if f.phase is .Down { s.throws.push(.Ball { solid: flodd.Solid { at: EYE.at }, speed: flodd.V3 { }.plus(EYE.ray(f.x, f.y, f.w, f.h), 40.0), density: 5.0 }) }
  ```

  The ground is at `y` 0, and the app draws it. `density: 0.0` is for what never moves, such as a wall. Each new item at the end of `throws` happens once: a `.Ball`, a `.Block` or a
  `.Blast`. `flodd.Rules` has the gravity, the friction, how far the ground reaches, and a pause. `stir` says how many solids there are, how many move, and with `pace` whether the
  device keeps up: below 1.0 it did not, and showed everything slower. A tower that stands in the first picture stands until something hits it, and what lies still costs nothing.
- The same throws at the same times end the same way, on any number of cores, so a test can say what is left standing. All solids are opaque blocks and balls, none can be tapped, and nothing holds two of them together.
- Released apps for Android, iOS, Linux and macOS work the steps out beside the page, on up to four processor cores. The page never waits for them.
  In a browser a worker does them on one core. It has a copy of the app's memory, and where a website's rules allow no `blob:` worker each picture does its part instead.
  `examples/tumble` is a tower of up to 40,960 stones that balls bring down. On a Nothing A024 at 120 pictures a second, 5,760 stones fall at the real speed, 10,240 at 99 % of it
  and 23,040 at 76 % in the slowest second. For that, the Android build of an app with `g.matter` is compiled for speed, which makes it about 30 KB larger.
- Up to a million small balls that hit each other and bounce off are grains. The graphics chip moves them on its own, so the processor needs as long for a million of them as for ten.
  The app writes in GLSL how one of them begins, moves and looks:

  ```blood
  const RULES: str = """
  void come(uint i, inout uint dice, out vec3 at, out vec3 way, out float size) {        // where grain i begins, how fast it is, and how large from 0 to 1
      at = vec3(roll(dice) * 8.0 - 4.0, roll(dice) * 2.0, roll(dice) * 8.0 - 4.0); way = vec3(0.0); size = roll(dice);
  }
  void grain(inout vec3 at, inout vec3 way, inout float heat, float size, float hit, float dt, vec4 mean, out vec4 said) {        // a step of dt seconds
      way += (vec3(u_in[0], u_in[1], u_in[2]) - at) * dt; at += way * dt; heat = max(heat - dt, min(hit, 1.0)); said = vec4(0.0);
  }
  vec3 ink(vec3 at, float heat, out float glow) { glow = heat; return mix(vec3(0.3, 0.5, 0.8), vec3(1.0), heat); }        // its colour
  """
  g.grains(RULES, flodd.Grains { count: 200000, radius: 0.005, largest: 1.5, reach: 5.0, numbers: [s.to.x, s.to.y, s.to.z] })        // in the space
  ```

  `Grains.numbers` are the way for the state to reach the rules, up to 16 of them, such as a finger. `hit` is how fast a grain bounced off another one, and what all of them say in `said`
  comes back as its mean in the next step. Nothing leads back to the app: it cannot ask where a grain is. More grains than before join the others, and with fewer all start anew.
  The space of grains reaches 16 far across and 8 up and down, and `g.group` makes it larger. Two that touch bounce off, however many there are, so leave them room: when they cover a third
  of their ground, each has a few others to look at. Grains that are only a few pixels wide are points of light, and wider ones balls.
- Grains need OpenGL ES 3.1, which most Android phones since 2015 and Linux have. A browser and Apple's devices cannot move them, and `flodd run` shows none. Where
  `ui.has_grains() ?? false` is not true, the app shows something else, such as a `g.crowd` of its own simulation. A mistake in the rules stands in the log, and no grain is there.
  A step is a sixtieth of a second, and at 120 pictures a second each picture has half of it to do. A Nothing A024
  shows a million at 120 pictures a second for as long as it was measured, six minutes, and its chip works about 7 ms on each. Mesa on four processor cores needs 26 ms for a step of a million.
  `examples/dust` is a bowl of up to a million grains that a finger stirs.
- What moves in a way of its own is described anew in each picture. `flodd.quick_sin` and `quick_cos` take a fifth of the time of the exact ones there. A ball far away gets fewer
  faces, always so many that its edge is right to a quarter of a pixel on a phone.
- `examples/storm` shows 57,634 solids that all move. On a Nothing A024 at 120 pictures a second the processor needs 1.9 million cycles for each with a swarm, and
  8.6 million when each solid is described anew. The chip needs 2.5 million with a swarm, 6.8 ms at a low clock, and 2.2 million without, as it also works out the places. How near
  the nearest solid is counts for it too: an eye close to one tells less exactly what is hidden, and up to a sixth more is drawn for nothing.
- Without a finger on the screen that phone goes to 60 pictures a second after 3 seconds, whatever an app asks for. Measure with a finger that rests on it.
- It costs 23 KB of a compressed web app, shadows 4 KB more, pictures on surfaces 1 KB more than `ui.image`, which they need as well, and figures 7 KB. An app has only what it
  uses, and one without `ui.space` has none of it. `examples/space` is a small game, `examples/fox` shows shadows, pictures and figures, and `examples/lake` light and mirrors.

## Games

`examples/yard` is a small one with all of this: a figure walks through a yard, climbs, jumps, pushes crates over and shoots out the lamps, with a keyboard and a mouse, a gamepad or two thumbs.

```blood
.Start => { s.walls.block(GROUND); for b in HOUSES { s.walls.block(b) }; s.held = w.hold(.Held) }    // the same solids that `g.block` draws
.Held => {                                                                   // comes with each key or button that goes down or up
    s.held.hear(mut w, .Held)                                                // call it once for each `.Held`
    if s.held.hit("Space") || s.held.hit("Pad A") { s.hero.jump(1.3) }       // `hit` once when it goes down, `has` as long as it is down
}
.Click => s.mouse = w.catch_mouse(.Mouse)                                    // it is gone from the screen until Escape or `s.mouse.free(mut w)`
.Mouse => {                                                                  // comes when it has it, moves, clicks, turns its wheel or is free again
    s.mouse.hear(mut w, .Mouse)                                              // call it once for each `.Mouse`
    s.turn -= s.mouse.x * 0.15                                               // how far it went since the last one, without an edge
    if s.mouse.hit(.Left) { s.shoot() }
}
.Stick(a) => s.stick = a
.Tick(seconds) => s.walls.walk(mut s.hero, s.stick.plus(s.held.way()).over_ground(s.turn, 5.0), seconds)    // 5 metres a second
.Shoot => if s.walls.ray(s.eye(), s.ahead(), 60.0) is .Some(hit) { s.mark = hit.at }                 // also `hit.solid`, `hit.normal`, `hit.far`

ui.every_frame(!s.paused) { seconds => .Tick(seconds) }                      // once for each picture, and nothing while it is false
ui.touches(style, { finger, f => .Look(finger, f) }) { mut ui => .. }        // every step of each finger, with a number that it keeps
ui.stick(s.stick, 132.0, th) { a => .Stick(a) }                              // for a thumb
ui.trigger(style, .Shoot) { mut ui => ui.text("Shoot", th.body()) }          // answers when a finger comes down, also while others are elsewhere
```

- Keys have the names of their places on an American keyboard, so `W A S D` lie together on every one. Until `w.cancel(s.held.id)` they do nothing else, such as scroll, except for `Tab`, `Enter`, `Escape`,
  `F1` to `F12` and those with Command, Control or Alt. An app with other pages asks when the game opens and cancels when it closes. A field with the cursor keeps its keys.
  All keys are up when the window is no longer in front. On a Mac, iPhone and iPad they also are while Command is down, because the system does not say then when a key goes up.
- `held.way()` is `W A S D`, the arrows, the left stick and the cross in one, and `held.look()` the right stick. Every button is there as `Pad A`, and `held.pads` has each gamepad by itself.
  `p.has("A")` and `p.hit("A")` of one of them are for games in which several people play, each with their own, and `p.id` stays the same while it is connected.
  The middle 15 % of a stick count as rest, and 95 % as all the way, because not every one gets farther. A browser shows a gamepad only after a button was pressed on it, and of one that it does not know
  only the left stick and the buttons count, because nobody can say what the rest is. On Linux they come from `/dev/input/js*`.
- `w.rumble(p.id, 1.0, 0.4, 200)` lets a gamepad tremble for 200 ms, here with all of its heavy motor and a little of its light one. A browser that cannot, such as Firefox, and a gamepad without motors stay quiet.
- `w.catch_mouse` is for a game in which the mouse looks around. Ask for it on a tap or a key, because a browser gives it only then, and only when `ui.has_mouse()`. While the game has it nothing else on the
  screen can be pressed: `s.mouse.x` and `y` are pixels to the right and down since the last message, `wheel` is about 100 for a notch, and `has` and `hit` know `.Left`, `.Right`, `.Middle`, `.Back` and
  `.Forward`. Escape and another window take it away, which comes as a `.Mouse` with `is_caught()` false. Say on the screen that Escape does it, show a menu then, and free it yourself before one comes.
  Right after Escape a browser waits for about a second before it gives the mouse again. `s.mouse.refused` is true where it never does, such as on a phone, so keep another way to look around.
- A figure is an upright pillar with round ends, `tall` and `wide`. It slides along walls, goes up steps of `step` and ramps of up to 50 degrees, stands on edges, and falls. Each step of stairs must be at least half as deep as
  the figure is wide. `hero.stands` says whether it does, and `hero.at` is the place of its feet. However few pictures a device shows, it never goes through a wall.
- Move the game by the `seconds` of each picture, once for each. Steps of a fixed length, such as `while s.behind >= 0.016`, show the same picture twice on a screen with 120 a second, and a game looks half as smooth as it could.
  They are for what has to come out the same each time, such as a benchmark or a simulation that several computers share.
- A name, a bar of health or a sign over a figure is `ui.over(camera, hero.at.plus(flodd.V3 { y: 2.1 }), 70.0) { mut ui => .. }` after the space, in the same stack and with the same camera. What
  is in it are blocks as everywhere, as sharp and as large near by as far away, up to 70 metres here. It lies over the whole picture, also where a wall hides the figure; ask `walls.ray` when that
  matters. `camera.spot(at, w, h)` is only the place in the box, and `camera.ray(x, y, w, h)` the way back, from the mouse or a finger into the space. `examples/switchback` names its drivers so.
- There can be thousands of walls: in a town of 14,400 a figure takes 2 µs for each picture and a shot as well, as in one of 3,600, because only what is close is looked at. To add one takes 1 µs.
- `walls.ball` is a round obstacle, and `hero.ray(from, way)` says whether a shot meets a figure. `walls.move_block(i, solid)` moves a block, such as a door or a lift, also when it turns,
  and who stands on it goes along.
- Things with a weight are `flodd.Bodies`, the same physics as `g.matter` but in the state of the game, which asks where each one is and pushes it:

  ```blood
  .Start => { let _ = s.things.wall(GROUND); s.lift = s.things.block(LIFT); for c in CRATES { let _ = s.things.block(c, 0.3) } }    // a wall never moves; each has a number
  .Tick(seconds) => {
      s.things.lead(s.lift, lift_at(s.time))                                 // what the game moves itself: nothing stops it, and it takes along what lies on it
      s.things.step(seconds)                                                 // the same on every screen: steps of a 60th of a second, and `place` says what lies between two
      s.things.stand_in(mut s.walls)                                         // now figures stand on all of them, and shots hit them
      s.walls.walk(mut s.hero, way, seconds)
      s.things.push(s.hero, way, 400.0, seconds)                             // and who walks against one pushes it, with up to 400 newtons
  }
  .Shoot => if s.walls.ray(s.eye(), s.ahead()) is .Some(hit) { if s.things.find(hit) is .Some(i) { s.things.knock(i, hit.at, flodd.V3 { }.plus(s.ahead(), 50.0)) } }
  g.bodies(s.things)                                                         // shows all of them, or `g.block(s.things.place(i))` one
  ```

  `throw`, `blast` and `remove` are there too, `hits` says what hit something in the last step and how hard, and a saved game has all of them where they were. They are blocks and balls: a hill or
  a model is no wall for them, and nothing holds two of them together. 1,000 that fall on a heap and lie on each other take about 1 ms for each picture on one core, and what came to rest next to nothing.
  A heap stays a heap, also when each crate lies half beside the one below.
  It is 40 KB of a compressed web app, of which `g.matter` in the same app uses most.
- Hills, roads and houses of any shape: `walls.mesh(solid) { mut m => hill(mut m) }` with the same body as `g.mesh`, or `walls.model(HOUSE, solid)` with a shape from a file. Each face is a wall then, which
  holds on the side from which it is seen. Hills of 20,000 faces take 20 ms to build, 0.5 µs for each picture of a figure, and 0.3 µs for a shot. Solids are quicker where they do, and hold from all sides.
- How fast it is: `flodd build release --platforms web` and `flodd serve build/release/web --pace`. Then each page that shows the game says every five seconds how long its pictures take, also on a phone at the cable:

  ```
  60.0 pictures a second, 0 late | script 1.92 ms, slowest 1 % 2.60 ms | chip 6.51 ms | 97 calls with 1,041,300 faces and 463 KB | 2560 x 1440
  ```

  `script` is the work of the processor for a picture, and has to stay well below 16 ms at 60 pictures a second, or 8 at 120. `chip` is there in Chrome for a game with a space, and a picture is late when it took half as long again
  as usual. Measure the release and never `flodd dev`, whose code is not made for speed, and the busiest place of the game rather than its first.
- For tests and agents: `flodd run yard 'press W' 'wait 500' 'press F' 'release W'`, `'stick left 0 1'`, `'key Pad X'`, `'finger 1 Walk'`, `'finger 1 Walk 0,-60'`, `'finger 2 Shoot'`, `'lift 1'`. `'system mouse'` gives
  the app a mouse, and once the game has caught it there are `'mouse by 40,-10'`, `'mouse wheel 100'`, `'press Mouse Left'`, `'release Mouse Left'` and `'key Escape'`. Time only
  passes with `wait`. In the running app, `flodd use` has the fingers but not `press`, `release`, `stick` and `mouse by`.
- Compressed WebAssembly: the held keys and gamepads take 2.3 KB and 1.5 KB of script, a caught mouse 0.2 KB and 1.4 KB of script, `ui.touches`, `ui.trigger` and `ui.stick` together 1.9 KB, a figure among walls 4.5 KB and a shot at them 1.8 KB, and `ui.every_frame` 0.4 KB. An app without them has none of it.
- What is missing: the stones of `g.matter` are no walls, for which there is `flodd.Bodies`; two figures walk through each other, until the app moves them apart with `near.apart` of a `flodd.Near`; on Android a mouse is not caught.
- A terminal knows no gamepads. Ghostty and kitty say when a key goes up. Others only repeat the last key that is down, so there a figure cannot walk and turn at once.
- Tried with made-up keys, gamepads and fingers in Chrome and on a Mac, and with a made-up mouse in Chrome, on a Mac and on Linux with X11 and Wayland. Not tried: a real gamepad, two fingers on a phone, iPhones,
  and a caught mouse in Firefox and Safari.

### Sprites

`examples/moths` is a game on a plane: a figure with a lantern among thousands of moths, shots and sparks.

```blood
ui.sprites("moths.svg", flodd.SpriteSheet { scale: 2.0 }, flodd.Style { w: .Fill, h: .Fill }) { mut d =>
    d.look(s.hero.x, s.hero.y, 2.0)                          // that place of the world is in the middle, and everything 2 times as large
    for b in s.bats { d.sprite(flodd.Sprite { patch: BAT[s.beat % 4], x: b.x, y: b.y, w: 32.0, h: 32.0, turn: b.turn }) }
    for k in s.sparks { d.sprite(flodd.Sprite { patch: SPARK, x: k.x, y: k.y, w: 44.0, h: 18.0, turn: k.turn, color: GOLD, glow: 1.0 }) }
}

s.near.fill(s.bats.len(), 24.0) { i => (s.bats[i].x, s.bats[i].y) }                 // `flodd.Near` in the state, filled in each step
s.near.each(k.x, k.y, 14.0) { i, _, _ => s.bats[i].hurt = true }                    // whom a spark meets
s.near.apart(24.0, mut s.xs, mut s.ys)                                              // how far each should go so that all keep 24 from each other
s.near.pairs(24.0) { i, k, dx, dy => s.meet(i, k) }                                 // all who are that close to each other, each two once
if s.near.nearest(s.hero.x, s.hero.y, 400.0, { _ => true }) is .Some(i) { .. }      // whom to aim at
```

- All pictures of a game lie in one file in `assets/`, a sheet, and a `flodd.Patch` says which part of it a sprite shows, in pixels of the file. The graphics chip draws all of a box in one call, those that come
  later on top. Each can be turned, mirrored, dyed with `color`, whose opacity makes it clear, and lit with `glow: 1.0`, which adds its light to what is behind it.
- An SVG is a good sheet: it is small, and `scale` says how large it is drawn, so its sprites are sharp on every screen. Take the zoom for it, rounded to halves, so that it is not drawn anew all the time.
  For pixel art take a PNG and `sharp: true`. Leave a clear pixel around each part.
- A sheet is loaded when a box asks for it for the first time, and its sprites are missing until it is here. So let the level before ask for the one of the next level, with a box of one pixel that has no sprites and the same
  `scale`: `ui.sprites("ice.svg", flodd.SpriteSheet { scale: 2.0 }, flodd.Style { w: .Px(1.0), h: .Px(1.0) }) { _ => () }`.
- `d.look(x, y, zoom)` counts from the box anew, so a wood that is far away moves slower with `d.look(x * 0.3, y * 0.3, 1.0)`. `d.look_away()` is for what stays where it is, and `d.seen()` the part of the world that is seen.
- A sprite outside of the box never reaches the chip. 29,000 of them take about 2.5 ms of script in Chrome on a slow computer, and 32 bytes each. Count what `on` does with them first: there, `flodd.Near` finds neighbours in
  a fraction of the time that looking at all takes. It is for spaces too, with `x` and `z` of the ground.
- A screen reader hears what `ui.label` says before the box. A test sees none of the sprites, so let it ask for the state: `'expect state.world.caught is 3'`.
- They cost 4.7 KB of a compressed web app more than `ui.image`, and work on every platform; a terminal and a computer without a graphics chip draw them with the processor.

### Worlds of tiles

`examples/rivet` is a game that runs and jumps: three levels with lifts, springs and spikes, and a benchmark with 12,000 creatures on a map of 288,000 squares.

```blood
const MEADOW: [str; 4] = [".....cc...", "....----..", ".H......m.", "######..##"]     // a level is text, and a dot is a gap

s.level = flodd.TileMap.of(MEADOW, 32.0, "#", "-")                                  // `#` stops everybody; on `-` one stands, and jumps through it from below
s.hero.vy += 2000.0 * t                                                             // a `flodd.Runner`: a box with a speed
s.level.go(mut s.hero, t)                                                           // moves it, and stops it at walls
if s.hero.stands && s.held.hit("Space") { s.hero.vy = -650.0 }
s.level.within(s.hero.rect()) { letter, column, row => .. }                         // the squares that it touches: cogs, spikes, a door

d.tiles(s.level) { letter, _, _ => if letter == '#' { .Some(EARTH) } else { .None } }   // in `ui.sprites`
```

- `go` never lets anybody through a wall, however fast they are, and slides along it. `hero.stands`, `hero.bumps` and `hero.wall` say what it met, and `hero.drops` lets it fall through ledges.
- `map.ray(x, y, way_x, way_y, most)` says how far a shot or a look gets. `map.set(column, row, letter)` changes a square, such as when a cog is taken. `map.each('m') { x, y => .. }` and `map.first('H')` find who is where.
- `d.tiles` draws only what is seen, without seams, however large the map is.
- Move in short steps of 1/120 of a second, as `Works.step` does there: then a jump is as high on a slow phone as on a fast screen. Let a jump count that comes a moment too early or too late.
- `go` takes about 0.1 µs for each who moves, the map 2 bytes for each square, and none of it is in an app that does not use it.

### Ways for a crowd

`examples/hedgerow` is a game in which ants march to a cabbage, around every hedge that the player plants, and its benchmark has 20,000 of them. They all ask one
`flodd.FlowField`, which knows the shortest way to the goal from each square of a map.

```blood
s.field.fill(s.level.wide, s.level.tall, [(20, 6)]) { c, r => if s.level.stops(c, r) { 0 } else { 1 } }       // when the goal moved or something was built
let (x, y) = s.field.towards(ant.x / 32.0, ant.y / 32.0)                            // in each step: where to go from here, on squares of 32
if s.field.far(c, r) is .None { .. }                                                // no way leads there any more
while s.field.next(at.0, at.1) is .Some(next) { at = next }                         // the way of one figure, square by square
```

- `cost` is 0 for a closed square, 1 for good ground and up to 255 for one that is as many times as slow: then they go around mud when that is shorter. There can be several goals, and each
  figure goes to the nearest. Any grid does, not only a `flodd.TileMap`.
- `towards` never leads through a wall or between two that touch at a corner. Add to it what else moves a figure, such as `near.apart` that keeps a crowd apart, and stop it where the map does.
- To fill 65,000 squares takes 3 ms on a slow server and as long for one figure as for 20,000, who then ask in 0.7 ms. Those who hunt different goals need a field each.
- For a map of a million squares, which takes 56 ms, `begin` reads the map, and `go_on(20000)` in each step finds the ways in pieces of about 1 ms; until it says that all is done, those
  before count. To read it takes 20 ns for each square. An app with a `FlowField` takes 1.8 KB more, and one without it nothing.

### Crates that fall

Blocks and balls that fall, hit each other, pile up and come to rest are `flodd.FlatBodies`, in pixels and degrees as `ui.sprites` has them. It is the simulation behind `g.matter`, for a game that is seen from the side:

```blood
let _ = s.bodies.wall(400.0, 580.0, 800.0, 40.0)                                    // never moves: the ground, a wall, a slope with a turn as its last number
s.crates.push(s.bodies.block(600.0, 540.0, 40.0, 40.0))                             // its number; a density and a turn can follow
s.bodies.step(seconds)                                                              // in each `.Tick(seconds)`
let (x, y, turn) = s.bodies.place(crate)                                            // for its sprite
s.bodies.throw(s.bodies.ball(40.0, 300.0, 12.0, 4.0), 900.0, -200.0)                // a ball four times as heavy as a crate of its size, to the right and a little up
for (who, hard) in s.bodies.hits { if hard > 300.0 { s.crack(who) } }               // what something hit in this step: for sounds, and for what breaks
if s.bodies.find(f.x, f.y) is .Some(who) { s.bodies.remove(who) }                   // what is under a finger; what lay on it falls
```

`examples/jarbreak` is such a game: a mole slings turnips at jars on stacked crates, and its benchmark throws them into 5,000 crates.

- What is stacked before the first step stands until something hits it, and what rests costs nothing. 1,000 crates of which all move take 0.5 ms a step on a slow server, and 5,000 take 5 ms.
- It always goes on in steps of a 60th of a second, and `place` says where things are in this very picture. So a game is no easier on a faster screen, and one with 120 pictures a second still shows a new one each time. Below 20 pictures a second it goes on slower.
- Nothing gets through a wall, however fast it is. `blast(x, y, reach, speed)` throws all around a place away from it. `gravity` and `friction` can change at any time, and a `gravity` of 0 is a table seen from above.
- A state with one in it can be saved like any other. An app with it takes 28 KB more, and one without it nothing.
- What is missing: shapes other than blocks and balls, and anything that holds two of them together, such as a hinge or a rope. What `wall` makes cannot be moved. What is more than a thousand times as heavy as what it hits can throw it much too far. A `flodd.Runner` does not see the crates.

## Animations and effects from files

```blood
ui.lottie(HEART, flodd.Play { once: true }, flodd.Style { w: .Px(220.0) })             // from `flodd lottie heart.json`
ui.effect(GLOW, [ui.seconds(true), warmth], flodd.Style { w: .Fill, h: .Fill, bg: NIGHT }) { mut ui =>   // from `flodd effect glow.frag`
    ui.heading("In front of it", th.title())
}
```

- `flodd lottie FILE` takes a Lottie animation, as After Effects and LottieFiles write it, as `.json` or `.lottie`. It writes `file.blood` with a constant
  in capital letters, a fraction of the file's size, and names what it leaves out: pictures, expressions, effects such as a blur, and texts that are not saved as shapes.
- `Play` says whether it `runs`, whether it plays `once`, how fast, and which part of it: `from: 1.0, to: 0.0` is backwards. `ui.key(n)` in front of it starts it anew
  whenever `n` changes. For someone who wants no movement it stands still, at its end when it plays `once` and else in its middle. Name it with `ui.label`, like a picture.
- An animation is drawn when its file has a new frame and not more often, and one that is out of sight is not drawn at all.
- `flodd effect FILE.frag` takes a shader as Flutter has it: GLSL with `#include <flutter/runtime_effect.glsl>`, `FlutterFragCoord()` and an `out vec4` whose colour is multiplied
  with its alpha. Write it once: the same constant draws with WebGL, OpenGL ES and Metal, and the core draws it where there is no chip. A mistake is reported with its line.
- The inputs are the uniforms in their order, a number for each `float` and two for a `vec2`. `ui.seconds` and `ui.animate` for them need a container around them; at the top of
  `view` they stand still. Flodd fills a `vec2` named `uSize`, `uResolution` or `iResolution` with
  the size of the box itself. The constant has the list above it.
- A shader is drawn anew only when an input changes, so without the time in it a page rests. The software renderer, which a terminal has, takes fewer pixels while it moves
  or its inputs change, so that it looks blurred there. Leave what stands still to a picture or a shader without the time, and lay the one that moves over it, clear where nothing moves.
- Give an effect a `bg` that is about as dark as it is. The status bar of a phone takes its black or white from that.
- A shader that reads pictures says `uniform sampler2D uPhoto;` for each, up to four, and `texture(uPhoto, place)`, where 0 and 1 are the edges of the picture:
  `ui.picture_effect(WATER, [t, 1.5], ["valley.jpg"], style) { _ => }` names them in the order of the file, from `assets/` or from `w.add_picture`. Until all are there, the box shows its `bg`.
  One that is far larger than its box is halved until it fits better, and one of up to 512 pixels never, as it can be a table or noise. It costs about 1 KB more than `ui.effect`.
- `ui.space_effect(PEN, [], flodd.Camera { }, style) { mut g => g.ball(gloss: 0.0) }` shows a space through a shader, so that it looks like a drawing, a print or an old screen.
  The file has one `sampler2D`, and `texture(uScene, FlutterFragCoord().xy / uSize)` is what the space shows there, without colour and alpha where no solid is. The app chooses
  the colours of the solids for the shader, so they can also say what is what: with `glow: 1.0` a solid has just its colour, whatever the light. `examples/effects/pen.frag`
  draws lines around things and strokes in their shadows. Taps, swarms and all else work as in `ui.space`, only `coarse_if_slow` does nothing.
- `struct`, `dFdx`, `textureSize` and `texelFetch` are not known; give the size of a picture as an input. `fract(sin(x) * 43758.5)`, a usual way to make noise, looks different on each chip, and the command warns of it.
  `hash` in `examples/effects/glow.frag` is one that is the same everywhere.
- A terminal draws both, a shader with all processor cores. An app without them has none of their code. There is no player for Rive files: it alone would be twice as large as a whole app.

## Videos, moving pictures and web pages

```blood
ui.video("https://example.org/a.mp4", flodd.Style { w: .Fill, h: .Px(220.0), bg: flodd.Color { } }, flodd.VideoStyle { plays: s.plays, muted: true })
ui.moving_image("https://example.org/cat.gif", flodd.Style { w: .Fill, h: .Px(160.0) })
ui.web_page("https://example.org/form", flodd.Style { w: .Fill, h: .Px(400.0) })
```

- The player and the browser are those of the device, so an app grows by 2 to 3 KB for them. `examples/cinema` shows all.
- They lie over everything that the app draws. Nothing covers a part of them, and while a dialog or a sheet is open they are hidden. They
  move and are cut with the page around them, but not inside `ui.turn` and `ui.zoom`.
- MP4 with H.264 plays everywhere. A video starts by itself only when it is `muted`. On Linux it needs the packages of GStreamer.
- Many websites refuse to be shown inside another page in a browser. On Linux a web page is a link.
- A page made for the app can talk with it. It says `(window.flodd ?? parent).postMessage("paid", "*")`, which comes as the message of
  `w.page_says(.Said)` with `r.text()` and the website in `r.header("From")`. `w.tell_page(url, "text")` arrives there as a `message` event. Ask again
  for the next message only after an `.Ok`. A page may say anything, so check `From` before you believe it, and let your server confirm a payment.
  On Android `From` is the website of the page itself, even when a frame of another website inside it speaks.
- A picture of `flodd run` has an empty place for them, and its output names them.

## Native feel

An app has one look and one behaviour everywhere. What brings it closer to the system around it is a wish, one line each at the top
of `view`. None of these is on by itself, each can change while the app runs, and `false` is the same as leaving the line out.
`examples/native` has a switch for each.

```blood
ui.bounce(true)                                       // pages give way at their ends and spring back
ui.swipe_back(true)                                   // the top screen follows two fingers, or one from the edge
ui.system_font(true)                                  // the letters of the system in place of the app's
ui.hold_still(s.calm)                                 // .Some(true) is no movement, for a switch in the app itself, and .None as the system says
let th = flodd.Theme.light().with_accent(ui.system_accent())    // the colour chosen for the system, or the theme's own
if ui.has_mouse() { th = th.compact() }               // smaller controls on a computer
ui.scroll(flodd.Style { bg: ui.glass(th.surface) }) { .. }      // the desktop shines through, or the colour itself
```

```blood
let th = ui.theme()                                   // light or dark, large texts and strong contrast: as the person set the system
let hello = if ui.language() == "de" { "Hallo" } else { "Hello" }
ui.text(s.day.written(ui.region()), body)             // 29.12.2026, 12/29/2026, ..; also `Time.written` and `flodd.number_text`
```

A whole theme comes from one colour, readable for each: `flodd.Theme.from(flodd.Color.hex(0x0b6e4f), ui.is_dark())`. Page, cards, texts and
lines carry a little of it. `flodd.contrast(a, b)` tells how well two colours tell apart. `with_accent` changes only the accent.

`ui.theme()` is `ui.fitted(..)` of the theme for light or dark, and `ui.fitted(th)` does the same for one of your own: texts and controls
as large as `ui.text_scale()`, and more contrast when `ui.wants_contrast()`. That is "Increase contrast" of Android 14, iOS and macOS, the text
with high contrast of older Androids, a contrast theme of Windows in the browser, and high contrast of GNOME. `th.with_contrast(true)` turns
any theme into black and white with its own accent, whose texts reach a contrast of 7, and doubles the edges. `flodd.Kit` has it too.

Without movement, a setting of every system, `ui.animate` jumps to its goal in every app. `ui.is_still()` tells an app that draws movement
of its own. Few people know that setting, so an app that moves a lot should have a switch, too: WCAG asks for one where something moves for more than five
seconds. `ui.hold_still(s.calm)` at the top of `view` is all it takes, with an `Option<bool>` that is `.None` until somebody touches the switch. `flodd run APP 'system dark contrast text 1.5 de-AT'` shows an app under other settings.

Two wishes are for the window, which is there before the app, so they stand in `flodd.json`. Other systems ignore them. `flodd create`
turns the first one on, and `false` brings the usual title bar of a Mac back:

```json
"window": { "under_title_bar": true, "glass": true }
```

| | macOS | Linux | Web | Android | iPhone and iPad |
|---|---|---|---|---|---|
| `bounce` | touchpad | touchpad | finger, touchpad | finger | finger, touchpad |
| `swipe_back` | touchpad | touchpad | finger from the edge | the Back gesture of the system, from Android 14 | finger from the edge |
| `system_font` | yes | yes | yes | yes | yes |
| `system_accent` | yes, unless it is "Multicolour" | no | where the browser tells it | Android 12 or newer | no |
| `is_dark`, `is_still`, `language` | yes | yes | yes, also in the first picture | yes | yes |
| `text_scale` | no, macOS has no such setting | yes | the text size of the browser | yes | yes |
| `has_mouse` | yes | yes | with a mouse or touchpad | no | no |
| `under_title_bar`, `glass` | yes | no | no | no | no |

- On Android a finger that starts on a `ui.slider` near the side of the screen moves the slider and does not go back. The app does nothing for it.
- Where a system lacks something the app looks and works as without the wish. `view` needs no question for the platform.
- Only `system_font` gives texts other widths on each system. The app still carries its own font, for the height of lines and for hosts that
  cannot draw words.
- Below the title bar `ui.insets.t` is its height, as with the status bar of a phone. An app that keeps clear of the insets needs nothing more.
  Bare places of the title bar move the window. Buttons and rows there still take their clicks.
- Glass shows only where nothing opaque lies below it, so the row or stack around the sidebar has no colour. With less transparency
  in the settings of the system it is the colour itself.
- With `Parts.none()` an app names `bounce` and `swipe`. Without them their code is not in the program.
- A wheel and the keys stop at the end of a page, as they do in other apps.

## Pictures and icons

```blood
let size = w.add_picture("cat.jpg", r.body)?      // in `on`, such as after w.fetch; PNG, JPEG, WebP, GIF, BMP
ui.web_image(item.photo, flodd.Style { w: .Fill, h: .Px(190.0), bg: th.line })    // loads it from its address
ui.image("cat.jpg", flodd.ImageStyle { fit: .Cover }, flodd.Style { w: .Fill, h: .Px(190.0), radius: 14.0 })
ui.image("logo.svg", flodd.ImageStyle { fit: .Contain }, flodd.Style { w: .Px(96.0), h: .Px(96.0) })    // sharp in every size
ui.icon(flodd.icons.FAVORITE, 24.0, th.text)
ui.icon_button(flodd.icons.DELETE, th.muted, .Remove(id))
```

- `ui.web_image` needs nothing in the state. It loads its picture when it first comes on the screen, up to six at a time, and all places with the
  same address share one. It fades in when it comes. Give it both sides, or what is around it moves then.
- `ui.web_state(url)` tells `.Loading`, `.Here` and `.Failed`, for another look meanwhile. Without a connection the app tries again after 2, 4, 8 and up to 60
  seconds. What cannot be loaded, such as after a 404, is tried again on the next screen that shows it. `w.remove_picture(url)` loads a new one.
- The files stay while the app runs. Above 64 MB, the oldest that nothing shows go. On the web the other site has to allow the page (CORS), as for
  `w.fetch`. For a picture that needs a header, such as a login, use `w.fetch` and `w.add_picture`.
- `fl_picture` adds files that the host brings, and `w.remove_picture` frees one.
- Every build packs the PNG, JPEG, WebP, GIF and SVG files of `assets/` whose full name stands in the app's source, but none from a folder inside it.
  `flodd run`, `check` and `build` name each `ui.image("..")` that has no file. Linux shows a WebP
  only where GdkPixbuf has a loader for it. A name put together at run time, such as
  `"photo$n.jpg"`, packs nothing, so write the names out, for example in a list.
- A release for the web, Android and terminals makes pictures smaller without changing a pixel, and says for each what it did. A PNG becomes a lossless
  WebP, often half as large, and a picture of one colour, such as a red one of 1000 x 1000 pixels, only that colour and its size, 34 bytes that stand in the
  page of a website. The build opens each again and compares all pixels; if one differs, or nothing is saved, the file stays. The app calls a picture by its
  old name and has no more code. Other JPEGs and SVGs stay as they are, and so do files with a colour profile or 16 bits. On Android pictures with half see-through
  pixels stay too, because it rounds those of a WebP otherwise. Development builds, iOS, Linux and macOS keep all files. The code is in
  `packages/command/tools/pictures.blood` and `packages/command/webp`.
- The app keeps encoded files by name. A renderer asks for the pixels when a picture is first visible, halved as
  often as its size on screen allows, and forgets the longest unseen ones above 96 MB. On the graphics chip a window larger than a phone's keeps eight times its own pixels.
- No frame waits for a picture. `style.bg`, or another size of the same picture, shows until the host has decoded it.
- An SVG file is a picture like any other, for `ui.image`, `ui.web_image`, `g.picture` and `ui.picture_effect`. It is drawn with just the pixels that it is shown with, and again
  when its size changes, so it is always sharp. Until then its last size shows. Without `w` and `h` its box has the size that the file says.
- In a box of other proportions an SVG lies as its `preserveAspectRatio` says, also with `fit: .Stretch`, which bends only one with `preserveAspectRatio="none"`.
- In a browser the browser draws it, on its own thread, with all it knows but scripts and files from elsewhere. An app with an SVG is 3 KB larger there. On phones, desktops
  and in terminals Flodd draws it, for 33 KB more: shapes, paths, groups, `<use>` and symbols, gradients, dashes, clip paths, masks, opacity, blend modes and style sheets.
  Texts, filters, patterns, markers, animations and pictures inside are left out there. `flodd run`, `check` and `build` name what a file of yours has of that. Turn texts into paths
  in the drawing program, as their font may be missing elsewhere too.
- `w.add_svg("chart.svg", bytes)` adds one that the app got or made. An app has the code for SVGs when `.svg` stands in its source or it calls `w.add_svg`. For one that comes only from the
  internet, under an address without `.svg`, write `.svg` in a comment.
- An SVG with hundreds of kilobytes of paths takes longer to draw than a WebP of the same size takes to decode. For photos and paintings use WebP, and for logos and drawings SVG.
- Photos are turned upright by their EXIF orientation. Of an animated GIF or WebP only the first frame shows.
- The browser and Android decode the files, beside the app. A host without decoders links `packages/decoder`, which costs
  about 290 KB compressed; the GPU test does so.
- The GPU is the way to draw photos. On the CPU a full screen of 1080 x 2338 pixels takes 34 ms on the same server.
- An icon is the `d` attribute of a filled SVG path, so any other fits into a `flodd.Icon`. It is drawn like a glyph.

## Controls

`examples/gallery` shows them all; `platform/web/build.sh gallery` builds it for the browser. [docs/flutter.md](flutter.md)
says which Flutter widget each one stands for, and what is missing. An app contains only those it calls.

```blood
ui.app_bar("Notes", .Some(.Back), th) { mut ui => ui.label("Menu"); ui.icon_button(flodd.icons.MORE_VERT, th.text, .Menu(true)) }
ui.tile(flodd.Tile { title: "Photos", detail: "128 pictures" }, th, .Open) { mut ui => ui.badge(s.new, th) }
ui.nav_bar(stops, s.page, th) { i => Msg.Page(i) }
ui.corner(16.0) { mut ui => ui.fab(flodd.icons.ADD, "New note", th, .New) }
ui.menu(s.menu, th, .Menu(false)) { mut ui => ui.menu_item("Delete", .Some(flodd.icons.DELETE), th, .Delete) }
ui.snackbar(s.gone, "Deleted", 0.0, th) { mut ui => ui.snackbar_action("Undo", th, .Undo) }
```

- `ui.feed(rows, flodd.Feed { }, style) { mut ui, i => .. }` is a list whose rows are as high as what is in them. Only those in sight exist, so its
  length costs nothing. `Feed { end: true }` begins at the last row and stays there while others come, as a chat does. `older` says how many rows
  were put before the first one, and the reader stays where they are. A new `turn` moves it to the row `at`.
- `ui.section_feed(rows, flodd.Feed { }, style, { i => s.rows[i].head }) { mut ui, i => .. }` is a feed in sections, such as names by their first letter. The head of the
  topmost one stays at the upper edge until the next one pushes it away. Give a head the colour of the page.
- `ui.on_show(msg)` in one of the last rows of a `ui.list` or `ui.feed` sends `msg` when that comes into sight, which is when to load more.
- `ui.show(turn)` right after a widget scrolls the page to it, and `ui.focus(turn)` right after a field puts the cursor there, whenever `turn` is another number.
- `ui.touch(style, { f => .. })` hears every step of a finger, with its place in pixels: to draw, to sign. Several fingers at once are in "Games".
  It keeps the finger, so a page around it does not scroll from there. `ui.touch_across` leaves a finger that goes up or down to the page: for a large area that people swipe over.
- Carrying things from one place to another takes four parts and a `flodd.Drag` in the state: `ui.draggable` around the thing, `ui.drop_zone` around each place, `ui.carried`
  last in the window, and `.Drag(d) => s.drag = d` in `on`. A finger rests first, so that the page can still scroll; a mouse picks it up at once.
- `ui.wrap`, `ui.grid`, `ui.grid_list`, `ui.side_scroll`, `ui.ratio` and `ui.at_most` arrange what rows and columns cannot.
- `ui.room(style) { mut ui, w, h => .. }` tells a part of the page how much room it has, so that it chooses its layout by its own place: `if w >= 480.0 { .. }`, or
  `flodd.columns(w, 160.0)` for a grid. The same part then fits beside a sidebar, in a dialog and on a phone. When the room changes, the screen is built once more before it is
  drawn, so nobody sees the wrong layout; while it stays, it costs nothing. In a page that scrolls, `h` is `flodd.UNBOUNDED`. For the whole screen take `ui.window()`.
- `TextStyle { lines: 2, align: .Center }` limits a text to two lines with an ellipsis and centres them.
- `font.italic()`, `font.underlined()` and `font.crossed()` change a `TextStyle`, for a whole text or a part of `ui.rich`. The letters are slanted from
  the upright ones, unless the app has a slanted font of that family.
- `font.justified()` makes both edges of a paragraph straight. It wants a wide column: about 40 letters a line, or the gaps get large.
- `TextStyle { size: 18.0, lead: 9.0 }` adds space between the lines of a long text. `examples/blog` is a website made of such texts.
- `ui.holdable` has a second message for a resting finger, `ui.swipe_row` hides actions behind its right edge, `ui.pager` turns
  pages, and `ui.refresh` lets a finger pull a list down to load it again.
- `ui.tall_bar` has a large title that makes room when the page scrolls. The page takes the number it gets as `pad.t`.
- `ui.drawer` with `ui.stops` shows the places of an app at the left edge.
- `ui.reorder` gives rows a handle to change places: by finger, by arrow key or through a screen reader. `move_item` does it in the data.
- `ui.search_field` with `ui.suggestions(matches(words, typed, 5), ..)` offers words while typing. They lie over the page below the field. `ui.checked_field` says below
  the field what is wrong with it, and `ui.on_enter(msg)` after a field sends `msg` for Enter.
- `ui.selection(style) { .. }` is a column whose texts are selected as one, across paragraphs, headings and links, and copied with
  their line breaks: by mouse, by finger with handles, or all with Ctrl and A. `ui.selectable` is a single text on its own.
  A right click offers the menu of the browser to copy it. A website needs neither, as the browser selects all other texts itself.
- What can be tapped takes a light tint under the mouse, and the pointer becomes a hand, or a bar on text. A finger never sees it.
  The browser and Android have it, for a mouse on a tablet or a Chromebook, whose wheel scrolls too.
  `ui.hover = th.accent.alpha(30)` changes the tint for all that is built after it, and `flodd.CLEAR` removes it.
- `ui.hoverable(style, { on => .Over(on) }) { .. }` is a row that tells the app when the mouse comes and goes. `ui.float(shown, style) { .. }` right after something
  lies beside it over the page, and takes no space: below it, or above where there is more room, and always inside the window. It scrolls along, and the rest of the page
  stays in use. Both together are a hover card: `ui.hoverable(row, { on => .Over(on) }) { mut ui => ui.text("Ada", th.body()); ui.float(s.over, card) { .. } }`. The mouse can go
  from one to the other. A finger does not hover, so let a tap show it as well.
- `ui.tip("Delete", th) { mut ui => ui.icon_button(..) }` names an icon for a mouse that rests on it, in the look of the app, and for a screen reader.
- A mouse gets a bar at the side of what scrolls up and down under it, and can pull it. A finger never sees it.
- `ui.rich` shows one paragraph in several colours, sizes and weights, with links: fill a `Rich` with `add` and `link`.
- `Rich.link_to` and `ui.url` give a link its web address. In a browser it is a real link then: a new tab with Ctrl or the middle
  mouse button, and its menu to copy the address. A plain tap still sends its message.
- `ui.entry(.Password)` before a field says what it is for, and the phone opens a fitting keyboard: `.Address`, `.Mail`, `.Number`, `.Phone`, `.User` for the name of a login, `.NewPassword`, `.Code` for the digits from a message. `.Search` turns off what corrects words, and `ui.search_field` says it by itself. A password shows as dots, cannot be copied, and a screen reader does not hear it; `.Shown` is for "show password". A `flodd.Secret` in the state keeps it out of snapshots.
- A field may show something else than was typed: `on` puts the digits of a card number in groups of four, or makes every letter large, and
  the caret stays behind what was typed, also in the middle of the text. A unit such as kg stands beside the field, not in it.
- `ui.table` shares the width between columns; in a browser a button named with `ui.label` shows that name to a resting mouse.
- `ui.markdown(text, th) { url => Msg.Open(url.clone()) }` shows Markdown: headings, lists, check lists, quotes, code, tables, links and strong
  words. It takes half a text as well, so an answer can appear while it arrives.
- `ui.chart(chart, s.at, th, style) { i => Msg.At(i) }` shows a `flodd.Chart` of `.Bars`, `.Stacked`, `.Lines` or `.Areas` with its scale; a tap shows the
  numbers at one place, and a screen reader hears all of them. `ui.chart_key` names the series, `ui.ring_chart` shows shares. `examples/report` has them all.
- `ui.steps(names, s.step, th) { i => Msg.Step(i) }` shows how far someone is in an order or a setup, and leads back.
- `ui.draw(w, h) { mut d => .. }` draws by hand: `d.line(points, width, color)`, `d.area`, `d.circle`, and `d.fill` and
  `d.stroke` for SVG paths. `d.text(text, x, y, style)` writes: `style.align` says whether the text starts at `x`, has its middle
  there or ends there, and `y` is the middle of its height. Later parts lie above earlier ones.
  A screen reader hears the texts, or only the name that `ui.label` gives the whole drawing.
- Every shape takes a fade at the end: `d.area(points, th.accent, flodd.Fade.line(0.0, 0.0, 0.0, 90.0, flodd.CLEAR))` runs from the
  accent colour at the top to nothing 90 lower, and `flodd.Fade.round(x, y, radius, color)` from a middle to all sides.
  The chart in `examples/tasks/shapes.blood` has all of this.
- `ui.turn(flodd.Pose { degrees: 30.0 }, style)` turns, slants, scales and moves what is inside. It keeps its place in the
  layout, and touches and screen readers meet it where it is seen. Turned parts keep their pixels until something on them changes.
  `turn_x: 20.0` leans its upper edge away from the reader and `turn_y` its right one, as seen by an eye `eye` pixels before the page. What stands together takes the same `eye`.
- `ui.passing(style) { mut ui, x, y => .. }` tells a part where its middle stands in the window: 0 is the middle, -1 the left or upper edge, 1 the right or lower one.
  It is built again while the page scrolls, so a card can turn to the reader: `ui.turn(flodd.Pose { turn_x: if ui.is_still() { 0.0 } else { y * 20.0 } }, ..)`. It keeps
  its size while it does. `examples/showcase` has one.
- `ui.particles(flodd.Particles { once: true, count: 150, way: (0.0, -420.0), spread: 0.9, fall: 420.0, slow: 1.8, paper: true, seed: s.wins }, [GOLD, ROSE])` throws confetti once, and
  again for another `seed`. Without `once` new ones come all the time: snow has `at: (0.5, 0.0), from: (1.0, 0.0), way: (8.0, 34.0)`, sparks have `fades`. Put it into a `ui.stack` after what they fly
  over; touch goes through. The view is not built again while they fly, out of sight they rest, and each is one box more for the graphics chip, up to 2,000. In a `ui.space` it is `g.spray`.
- `ui.mouse()` tells where the mouse is, seen from the container around it: `let m = ui.mouse()` has `m.here`, `m.x` and `m.y` from its upper left corner, its size `m.w` and `m.h`,
  and `m.over()`. For what lights up around the mouse, a line in a chart, a card that leans to it or eyes that follow it, wherever in the window it is. A finger has no place until it
  touches, so show the same in another way as well. While that container is in sight, each step of the mouse builds the page. `examples/showcase` has a pair of eyes, and
  `flodd run showcase 'tap Animation' 'mouse Eyes for the mouse'` puts the mouse there.
- `ui.zoom(s.zoom, 6.0, style, { z => Msg.Zoom(z) })` brings its content closer with two fingers, or with Ctrl and the wheel. Give it
  buttons with `s.zoom.step(2.0, 6.0)` as well, for people who cannot use two fingers.
  In a browser two fingers elsewhere still zoom the whole page.
- `ui.date_picker` and `ui.time_picker` go into a dialog. `DateWords` holds the names of months and days. Where `flodd.twelve_hours(ui.region())` says so, take `ui.time_picker_12`.
- `ui.range_slider(s.low, s.high, ("From", "To"), th) { a, b => Msg.Prices(a, b) }` chooses a stretch. Round in `on` to rest at steps.
  `"$low €", "$high €"` after the message is what a screen reader says of the two in place of a percentage; before a `ui.slider` that is `ui.amount("$low €")`.
- `ui.sort_heads(names, shares, s.sorted, th) { to => Msg.Sort(to) }` are the heads of a table; the rows below are a `ui.cells` each, which the app puts in order.
- A menu opens beside the control that was tapped last. End a `snackbar` with `w.linger(4000.0, ..)`, which gives people with a screen reader more time.
- A row, column or stack without a colour lets touch through beside its children, so it can place something over a list.

## Emoji and all scripts

An app needs to do nothing for them. The app's font draws what it has glyphs for, and the system draws the rest: emoji,
Arabic, Hindi, Chinese and everything else that the browser or the phone knows. So an app ships neither fonts nor shaping
tables for them. A paragraph takes its direction from its first letter; `TextStyle.align` follows it, and so do the arrow
keys. Caret, selection and Backspace treat an emoji or a letter with its marks as one.

`script.blood` splits a text into parts for either font and finds their directions, `words.blood` keeps what the system
measured and drew, and `runs.blood` lays out and paints such lines. Text in the app's font never gets past a check of its
bytes. A frame with new words answers `AGAIN`; the host measures and draws them and asks for the frame again, so nobody
sees gaps. `embed_words.blood` documents the bytes; `platform/web/words.js` and `Words.java` do the work. A host that never sends
`SYSTEM_TEXT` shows empty boxes instead.

The Unicode rules for brackets around text of the other direction and for invisible marks come with `ui.right_to_left`. An app that keeps its layout
from left to right but shows texts of both directions calls `ui.right_to_left(false)`. A name that a person typed keeps to itself between U+2068 and
U+2069: `"\u{2068}$name\u{2069} - 3 stars"`. The older marks for embeddings and overrides count as such isolates.

Missing: selecting a single word where a script has no spaces.

## Right to left

One call at the top of `view` lays an app out for Arabic, Hebrew or Persian. The rest of its code stays the same:

```blood
ui.right_to_left(s.language.is_rtl())                   // your own function; Flodd does not guess the language
let safe = ui.insets                                    // read them after it
```

- Rows, grids, tables, bars and sideways lists start on the right, sliders and switches fill from there, swipes and arrow keys go
  the other way, screens and drawers come from their new side, and menus open there.
- `main: .Start` and `align: .Start` mean the side where a layout starts, and so does `Insets.l`: it is on the right then.
- The four arrows and chevrons in `flodd.icons` point the other way. Give an icon of your own that points along the text its
  second path: `Icon { path: "..", turned: ".." }`.
- A Latin paragraph on such a page still reads from left to right but starts on the right. One without letters, such as `3 / 5`,
  takes the direction of the page. Put U+200E, an invisible mark, in front of a phone number or `-5` to keep its order.
- A part that keeps its order in every language, such as a keypad, stands between `ui.right_to_left(false)` and `ui.right_to_left(true)`.
- Pictures, `ui.draw` and `ui.turn` stay as they are. So does the order of the words in the menu to cut, copy and paste.
- When an open app changes its direction, its screens start at their top again.
- "Right to left" in the menu of `examples/gallery` shows it. It costs every app about 0.3 KB, compressed.

## Screen readers and keyboard

The widgets tell a screen reader what they are, and everything can be reached with Tab. Most of it needs no word from an app:

- A switch, checkbox, slider, field or progress bar without a name is called like the words beside it, as the eye reads them: those before it in its row or column,
  or behind a checkbox. On a phone these words are then not read a second time.
- A text in the style `th.title()` or `th.heading()` is a heading, and one from `flodd.icons` in a `ui.icon_button` has an English name: "Delete", "Back", "More".
- A page, dialog, menu or list says its name when it opens, a reader goes back to where it was when it closes, and it goes on with the next row when one is deleted.
- Large text, bold text, more contrast and less movement come from the settings of the system. `flodd run APP 'system bold contrast text 2'` shows them.
- A phone hears in which language the texts are, so a German phone reads an English app with an English voice. A website says it with `"language"` in `flodd.json`.
- `ui.markdown` tells headings, and a table with its rows and columns. A date picker says the month that one goes on to.
- What goes by itself, such as a `snackbar`, stays six times as long with `w.linger(4000.0, ..)` for people who listen to the screen or asked Android for more time.
- A finger that just misses a control smaller than 44 pixels still hits it, unless something else lies there.
- After a link to a section of a page, which calls `ui.show`, the keyboard and a reader go on there. That is on the web, where such links are usual.
- A button that changes its words when it is pressed, such as "Copy" to "Copied", says the new ones.
- `flodd check` warns of what is left: a control without a name, a picture without one, rows of texts that only the eye takes for a table, faint texts, small controls, and
  texts in another language than `flodd.json` says.

An app adds names where no text says it, or a better one:

```blood
ui.label("Remove Milk")                                 // names the next widget, here better than "Delete"
ui.icon_button(flodd.icons.DELETE, th.text, .Remove(id))
ui.meaning(flodd.Meaning { role: .Hidden })           // nobody needs to hear this
ui.text("* * *", small)
ui.heading("Tasks", big)                                // for a style of your own
ui.meaning(flodd.Meaning { role: .Heading })          // before a box: its texts are the heading. Around a button or a link that is said once, as both
ui.meaning(flodd.Meaning { role: .Status })           // read out when it changes
ui.text("$done of $all done", small)
ui.meaning(flodd.Meaning { role: .Choice, on })       // a control of your own
ui.tappable(style, .Pick(row)) { mut ui => .. }
```

What a form, a menu or a warning has to say beyond its name goes before it in the same way:

```blood
ui.needed()                                             // this field must be filled in
ui.checked_field(s.mail, "Email", wrong, th) { t => .Mail(t.clone()) }       // is told as wrong, and why
ui.label("Choose a day")                                // the name of a `ui.dialog` or `ui.drawer` without a heading
ui.opens(s.menu)                                        // this button opens something, which is open or not
ui.icon_button(flodd.icons.MORE_VERT, th.text, .Menu(true))
ui.amount("5 €")                                        // the next slider or progress bar stands for this, not for 50 %
ui.meaning(flodd.Meaning { role: .Alert })            // said at once, in the middle of a sentence
ui.snackbar(s.offline, "No connection", 0.0, th) { mut _ui => () }
```

A role before a box tells what it holds. The ready blocks say theirs, so this is only for boxes of your own:

| Role | What it is | Said already by |
| :-- | :-- | :-- |
| `.Tabs`, `.Choices` | exactly one of the `.Choice` controls in it is on | `ui.tabs`; any box that starts and ends with a choice is `.Choices`, and `ui.label` before it is what they choose |
| `.Menu` | lies over the rest until something in it is picked | `ui.menu` |
| `.Navigation`, `.Main` | parts of the screen that a reader jumps to | `ui.nav_bar`, `ui.nav_rail`, `ui.stops`; `ui.page`. A web page without a `.Main` is one as a whole |
| `.Table`, `.Row`, `.Cell`, `.Head` | a column of rows of cells, whose column a reader says | `ui.table`; `ui.cells` and `ui.sort_heads` in a column with `.Table`. A `.Head` with `on` is the one that the rows are sorted by, down with `value: 1.0` |
| `.Status`, `.Alert` | a text that is read out when it comes or changes, after the current sentence or at once | `ui.snackbar`, the reason under `ui.checked_field` |
| `.Actions` | buttons that belong to what is before them, such as those behind a swiped row: a reader also lists them as its actions | `ui.swipe_row` |

- A tappable without a label takes the texts inside it as its name. Pictures and icons without a label are left out, and `flodd check`
  warns of such a picture.
- `ui.wrong()` before a field of your own tells that what it holds is wrong. A `.Status` right after it says why.
- Begin a page with `ui.heading`, or `ui.page`, which has one. A reader says it when the page opens, and goes back to where it was when the page or a dialog closes.
  When what it is on goes away, such as a deleted row, it goes on with what came after it. The keyboard does the same.
- `ui.labels = flodd.Labels { tab: "Reiter", back: "Zurück", .. }` are the words that Flodd says itself, for an app in another language. It also names its icon buttons itself.
- Arrow keys go from choice to choice in tabs, choices and menus, where Tab stops once. In tabs and choices this also picks.
- `App.semantics` makes the list of what is on the screen. `Semantics.unnamed` counts controls without a name; expect 0
  in a test, as `examples/tasks/app_tests.blood` does.
- An open dialog hides what lies below it, and lists tell their number of rows.
- An app holds only the roles that it uses, in its program and in the script of its page.
- On an iPhone VoiceOver goes on to what is below the edge, which then comes into sight, says the name of a group and the number of a tab, and jumps from one group, list or
  heading to the next with its rotor. Two fingers that draw a Z go back.
- The list is made only when a host asks for it. On the web `reader.js` keeps invisible elements over the canvas, so
  the browser does focus, keys and names. Their words lie letter on letter over those of the picture, in the fonts of the app, so the browser selects and marks them, too. The first ones are those near the window, and a second later come those of the whole page, for the Tab key, the list of headings and
  the search of the browser. Rows of a `ui.list` come as somebody gets there. On Android `Reader.java` answers TalkBack, and does nothing without it.
- In a field TalkBack offers to select, cut, copy and paste, and its gestures move the caret by letters, words and paragraphs, but not by lines.
  Texts are read in the same steps. A password is never read out or copied.

## UI tests

Maestro, Playwright, Selenium and UI Automator find widgets by the names above, by role, and by a fixed id:

```blood
ui.test_id("delete-$id")                                // in a list with something of the row
ui.icon_button(flodd.icons.DELETE, th.muted, .Remove(id))
```

- Nothing has to be switched on. On the web the elements are always in the page: buttons hold their name as text, fields are
  real `<input>` and `<textarea>` elements, and an id is both `id` and `data-testid`. On Android it is the resource id.
- `examples/tasks/maestro` has one flow for both platforms.
- A control is one element with all its texts, `Row 60, 490` for a row with two, so Maestro needs `text: "Row 60, .*"`.
- A test tool finds the words of an element right in it, as Maestro needs them. Only for it they are not laid on the letters of the picture, so look at what
  the browser selects and its search marks without one.
- A list has elements only for the rows in sight. `scrollUntilVisible` finds the others; add `speed: 80`, because at its usual
  speed Maestro scrolls further than most lists are high.
- The elements lie in one named `flutter-view`: Maestro turns the wheel only over that and else scrolls the page itself.
- Find in page and the translation of the browser work with these texts too, and so does printing.

## Tools for agents

`flodd run`, `flodd use`, `flodd test`, `flodd check` and `flodd api` are made for agents and work as well for people; [AGENTS.md](../AGENTS.md) explains them and how to write an app.
They live in `packages/command/agent`, and nothing of them is in an app.

- `host.blood` is one more host. It loads a development build of the app into its own process, with a clock and a storage of its own, so the same
  steps always give the same screen. A run takes half a second, or a few after a change.
- `run.blood` prints what a screen reader is told and compares it before and after each step. `boxes.blood` reads the laid out tree through `App.inspect`: `why` and the warnings come from it.
  `state.blood` reads the state by the names in it, as `flodd.Keep` writes them.
- A development build is a copy of the sources (`packages/command/tools/overlay.blood`) in which each block knows its line in the app, so a finding can name it. Nothing of it is in the
  sources or in a release.
- `hints.blood` adds to a compiler error how the calls of Flodd on that line look, and names all calls, fields and icons at once that do not exist.
- `check.blood` uses every control it finds in three windows, two of them with large text, and `api.blood` reads the `///` comments.
- Emoji and scripts that the fonts of the app lack are empty boxes in a picture, and sharing, photos and notifications answer `.Err(.Refused)`.
- `use.blood` plays the steps of `run.blood` in the app that `flodd dev` shows, in a browser, a window, a terminal or on a phone, and `live.blood` brings them
  there. A request is a file in the folder that the app watches for new code anyway. The app carries it out before its next frame, and
  answers with the screen after it (`packages/flodd/dev/drive.blood`). On Android the files go through adb into the app's own folder, and on the web `flodd dev`
  hands them to the page that was opened last.
- `mcp.blood` is the server behind `flodd mcp`: each of its tools calls a command of `flodd`, and it reads and writes only below the folder that it was given. Pictures come as images.
- `mocks.blood` reads prepared answers and hands them to the app, which gives them to itself (`packages/flodd/dev/mocks.blood`), without a window as well as in a running app.
- `test.blood` plays files with the steps of `run.blood`, and saves them. `use.blood` writes down each step that worked, in `out/dev/APP-PLATFORM/steps`, so that they can
  become a test later. With `--on`, `flodd dev` opens the app with a storage for tests: another folder on a computer, other names in the browser (`/test/` in place of
  `/app/`), and on Android the files of the person lie in `flodd-kept` meanwhile.
- So nothing has to be installed on a phone, no permission is needed, and no port is open. The steps do not pass through the mouse, the keyboard or
  the clipboard of the system. What only the system does, such as its share sheet or its keyboard, they cannot reach; that is for Maestro.
- A released app has none of this, like hot reload: only a development build has the calls.
- What large text means here is a `Theme.text_size` of 24. A size that an app writes as a number stays as it is.

## How a frame works

The files are in `packages/flodd`, below `core`, apart from `widgets.blood` in `extras/controls` and `reader.blood` in `host`.

| Stage | File | What it does |
|---|---|---|
| Event | `app.blood`, `selection.blood`, `range.blood`, `hover.blood`, `edit.blood`, `history.blood` | Finds the node under the finger, decides tap, scroll, slider or fling, and sends messages to `on` |
| Build | `build.blood`, `widgets.blood` | Runs `view` and matches each call to the retained tree, marking only differences |
| Layers | `layers.blood` | Screens, dialogs and sheets: which ones are shown, how far they have moved, what Back does |
| Layout | `layout.blood` | Constraints down, sizes up; unchanged subtrees answer from their last result |
| Paint | `paint.blood` | Writes a display list and the rectangle that changed |
| Semantics | `semantics.blood`, `reader.blood` | On request: controls, names and states for screen readers, and what they ask for |
| Render on the GPU | `gpu.blood`, `platform/gpu` | Turns the list into one box per rectangle, glyph or picture; the platform draws them in one call, plus one per change of picture |
| or on the CPU | `raster.blood` | Draws the changed rectangle into RGBA pixels |

`gpu.blood` is shared by all platforms: it cuts clips, places glyphs and fills the glyph atlas. What a
platform adds is small: `gl.c` with `android.c`, `metal.m` for Metal, and `platform/web/screen.js`
for WebGL 2. The shaders `box.vert`, `box.frag` and `box.metal` must draw the same and match `raster.blood`,
which stays the reference picture and the fallback without a GPU.

Decisions that differ from Flutter:

- **One tree instead of three.** Elements, layout and paint state share one array of nodes.
- **Padding, alignment, size and decoration are fields**, not nodes of their own.
- **State lives in one place.** `on` is the only code that changes it. Animation, scroll and focus state stay in the tree.
- **Undo belongs to the focused field.** It holds what changed, not copies of the text, and ends when the app replaces the text.
- **One selection in the app.** The focused text, its selection and the keyboard's preview are one value in `Ui`; other texts
  in the same `ui.selection` only note which of their bytes belong to it. The
  handles and the menu are painted on top, not built as widgets.
- **Pages move by whole pixels of the screen**, and so do sliding layers, so that a box and the text in it go on in the same frame. What it took
  to tell a scroll from a tap is left out, so a page starts without a jump.
- **Idle costs nothing.** Without input or animation no frame is requested, and an idle frame allocates nothing (tested).

### The core and its extras

The folders of `packages/flodd` lie over each other. `core` knows only itself. The `extras`, such as spaces, maps, effects and Lottie, know the core, and of
each other only what they build on. `host` and `dev` know all of them. `tools/borders.mjs` asks the compiler who uses whom and fails when a border is crossed.

What the core asks for stands in one file, `core/extras.blood`, the switchboard. To add an extra that the core has to call, for a kind of block that draws
itself:

1. Make a folder below `extras`. A block that only puts others together is a file in `extras/controls` and is done here.
2. Give it a part in `Parts` and a function `needs_NAME`, so that an app without it stays as small as before.
3. Add a list for what it keeps to `Extras`, and one to `DrawnExtras` for what a picture shows of it.
4. Add its line, behind its part, to the functions it takes part in: `paint_extras`, `drop_extras`, `lay_extra` for the processor, `place_extra` for the chip.
5. Add a test beside it, an example, and a line in `tools/costs.txt`.

An extra that builds on another one gets a line in `BESIDE` of `tools/borders.mjs`. What several need belongs into the core. That command also counts the
files of the core that need each other in a circle, and that number may only go down.

## Platforms

A host owns the loop and the pixel buffer. It sends events, asks for a frame and sleeps when the
answer has no `ANIMATING` bit. `packages/flodd/host/numbers.blood` has every number that both sides agree on, with what it means: events, keys, answers, orders,
roles and so on. `flodd tool numbers` writes them down for C, Java and JavaScript, with the same names: `EVENT_DOWN`, `Event.DOWN` and `EVENT.down`.
`examples/tasks/embed.blood` exports the calls:

| Export | Purpose |
|---|---|
| `fl_open(w, h, scale, fonts)` | Opens the app with a file of [packed fonts](#size), answers a handle |
| `fl_open_plain(w, h, scale, fonts)` | The same with plain fonts. The host calls one of the two, and the program has only the code of that one |
| `fl_event(handle, kind, id, a, b, c, time)` | Touch, mouse, wheel, key, resize, insets, pause, use of the system's fonts. Answers `USED`, `COPY`, `PASTE`, and `HAND` or `BEAM` for `HOVER` |
| `fl_text(handle, utf8)` | Text from a simple keyboard or the clipboard, for the place of the selection. A word in preview stays |
| `fl_field(handle, utf8, at)` | The focused field: text, selection, preview, place of the caret, number of the field, one or several lines |
| `fl_edit(handle, utf8, at)` | A change that an input method made to the host's copy of the field |
| `fl_copied(handle, utf8)` | Text for the clipboard after `COPY` |
| `fl_size(handle)` | Pixel width and height, to allocate the buffer after a resize |
| `fl_frame(handle, now, pixels, damage)` | Draws into the host's buffer, answers `CHANGED`, `ANIMATING`, `KEYBOARD`, `EDITED`, `AGAIN` when it first needs words, and from bit 8 how many Back presses the app can use |
| `fl_rows(handle, top, pixels)` | Draws rows of the last frame from `top` on, as many as `pixels` holds, for a host without room for a whole window. Pass empty `pixels` to `fl_frame` first |
| `fl_boxes(handle, boxes, atlas, side, fresh, info)` | The last frame for the GPU. Pass empty `pixels` to `fl_frame` to skip the CPU renderer |
| `fl_work(handle, order)` | The next order of the app as bytes, 0 without one. Ask until 0 after every call that can run the app, also after `fl_boxes` |
| `fl_answer(handle, id, code, head, body)` | The result of an order, on the thread that drives the app |
| `fl_picture(handle, name, bytes)` | Stores an encoded picture for `ui.image` |
| `fl_file(handle, id, bytes)`, `fl_pixels(handle, id, pixels)` | For a `DECODE` order: the file, and its pixels, made by the platform or by `fl_decode` of `packages/decoder` |
| `fl_loaded(handle, id)` | Instead of `fl_pixels`, from a host that put the pixels into a texture itself, unless the third number of the order is 1: answers the texture's number in `fl_steps` plus 1, or 0 when nobody needs it |
| `fl_font(handle, face, bytes)` | A font of the app as a TrueType file, for a host that lays its own text over the picture. Answers its length, also for empty `bytes` |
| `fl_steps(handle, steps)`, `fl_load(handle, texture, pixels)` | After `fl_boxes`: which picture textures to free, fill and bind |

An input method works on a copy of the field that the host keeps (`Editable` on Android, a hidden `<textarea>` on the
web). The host sends each difference with `fl_edit` and reads `fl_field` again after every event and on `EDITED`.
`platform/web/typing.js` is a complete example, `FloddText.java` the one for Android.

`platform/android` is the Android host: Android 9 or newer on arm64. `FloddView` owns the window, input and frames,
draws into the window itself instead of a layer above it, and starts the GPU and reads the fonts on other threads while Android opens the window;
`host.c` passes them to the core and picks the renderer. The build needs a JDK, `zip`, and `ANDROID_HOME` with an NDK (27 or newer),
build-tools and a platform. `adb shell am start -n dev.flodd.tasks/dev.flodd.FloddActivity --ez cpu true` tests the CPU renderer.

While something moves, `Pace.java` tells Android how long each picture took, so that the processor runs faster in time (Android 13 or newer).
If two pictures in a row still need more than the time that is left, all of them come one turn of the display later until the app has
rested, which keeps them even. `examples/stress` is made to measure this: an endless feed whose Storm changes numbers, bars and a chart in every frame.

`fl_semantics` and `fl_action` serve screen readers; `packages/flodd/host/reader.blood` documents them. Read the list again
after a frame that answers `CHANGED` or `REWORDED`.

`packages/flodd/host/embed_work.blood` documents how an order crosses, `platform/android/device.txt` what an order adds to the manifest, `embed_pictures.blood` the order for a picture. `platform/web/jobs.js` with `fetch.js` and `keep.js` carries them out in the browser,
`platform/android/java/dev/flodd/Jobs.java` with `jobs.c` on Android.

Native hosts do not call `fl_boxes`, `fl_steps` and `fl_load` themselves; `platform/gpu/flodd_gpu.h` has open, draw and close.

### What each platform can do

The calls of `w` and `ui` that are not in this table work everywhere. `flodd tool abilities` writes it from the code of the platforms, and `flodd api NAME` says
the same with each call. Where a platform lacks something it does nothing or answers `.Err(.Refused)`, so `update` needs no question for the platform.

| | Web | Android | macOS | iPhone and iPad | Linux | Terminal |
|---|---|---|---|---|---|---|
| `w.rumble` | yes | yes | yes | yes | yes | no |
| `ui.video`, `ui.web_page`, `ui.moving_image` | yes | yes | yes | yes | yes | no |
| `ui.native_view` | yes | yes | no | no | no | no |
| `w.find_bluetooth`, `w.read_bluetooth`, `w.write_bluetooth`, `w.follow_bluetooth` | yes | yes | no | no | no | no |
| `w.call`, `w.call_bytes`, `w.called` | yes | yes | no | yes | no | no |
| `w.catch_mouse` | yes | no | yes | no | yes | no |
| `w.compute` | yes | yes | yes | yes | yes | no |
| `w.share`, `w.share_file`, `w.photo`, `w.notify`, `w.remind`, `w.withdraw`, `w.locate`, `w.locate_exactly`, `w.scan` | yes | yes | yes | yes | yes | no |
| `w.pick_file`, `w.asset`, `w.copy_text` | yes | yes | yes | yes | yes | no |
| `w.buzz` | yes | yes | yes | yes | no | no |
| `w.stay_awake`, `w.full_screen`, `w.play`, `w.tune` | yes | yes | yes | yes | yes | no |
| `w.products`, `w.buy`, `w.purchases`, `w.finish_purchase` | no | yes | no | no | no | no |
| `w.push_on`, `w.push_off`, `w.hear_pushes` | yes | yes | no | no | no | no |
| `w.record`, `w.finish_recording` | yes | yes | yes | yes | yes | no |
| `w.keep_secret`, `w.secret`, `w.forget_secret` | yes | yes | yes | yes | yes | no |
| `w.confirm_person` | no | yes | yes | yes | no | no |
| `w.sign_in` | yes | yes | yes | yes | yes | no |
| `w.connect`, `w.hear`, `w.say`, `w.say_bytes` | yes | yes | yes | yes | yes | no |
| `w.page_says`, `w.tell_page` | yes | yes | yes | yes | no | no |

### Linux and macOS

`platform/linux/build.sh [APP]` and `platform/macos/build.sh [APP]` make programs with a window of their own, without a browser inside.
The app does not change. `platform/desktop` is what both share: orders, timers, storage, Tab, scrolling by key and the copy of the
field for input methods. Each system adds its window, its words and pictures, and its screen reader. `platform/flodd_core.h`
names the exports of the core for every host in C.

| | Linux | macOS |
|---|---|---|
| Window, input, clipboard | GTK 4.10 or newer, on Wayland and X11 | AppKit, macOS 15 or newer, Apple chips |
| Drawing | the CPU, and OpenGL ES for spaces, effects and a screen with more pixels a second than 1920 x 1080 at 120 Hz | Metal |
| Network | libsoup 3 | NSURLSession, only `https` |
| Screen reader | AT-SPI, through GTK | NSAccessibility |
| Result, in `out/linux/APP` or `out/macos/APP` | the program `APP`, and `APP.deb` with icon and menu entry | `TITLE.app`, and `APP.zip` to pass on |

- The program holds the fonts and all pictures the app names. The title comes from `flodd.json` or
  `web/manifest.json`, the icon from `web/icon.png`.
- What an app saves lies in the same folder as that of the terminal program, so both show the same data.
- On macOS the build signs only for the Mac it runs on. `SIGN="Developer ID Application: .."` signs for others, which Apple must
  also notarize.
- A released app for a Mac brings its shaders compiled where the build finds Metal's toolchain, see [iPhone and iPad](#iphone-and-ipad). It has 15 KB more
  for that, and the first start on each Mac is faster.
- On a Mac the window comes before the system says that the start is finished, which saves 20 ms. An app with links of its own waits for that word, because
  the link that starts it comes with it.
- On Linux the graphics driver would take most of the start and of the memory, so the program leaves it out where the core draws fast
  enough. X11 gets half the pixels. `FLODD_GPU=1 APP` starts a program with the GPU on any screen. An app with a space or an effect always
  starts with it, and so do `flodd dev` and debug builds, whatever the app shows.
- On Linux a screen reader hears what is typed and where the caret is with GTK 4.14 or newer. `ui.test_id` reaches no UI test, because GTK does not pass ids on.
- `device.c` and `device.m`, for sharing, photos and notifications, are only in an app that uses them. They add about 7 KB. So are `gear.c` and `gear.m`, for files, sounds and lines, `views.c` and `views.m`, for videos and web pages, and the files for places, codes, secrets, signing in and the microphone.
- `DEV=1` builds with checks that say where a trap happened.

### iPhone and iPad

`flodd build debug --platforms ios` makes an app for the simulator, `flodd build release --platforms ios` the small one for a phone. Both
need a Mac with Xcode and its iOS platform, and make an app for iOS 17.4 or newer. `flodd create` knows the platform as `ios`.

```sh
xcrun simctl boot 'iPhone 18 Pro'; open -a DeviceHub   # before Xcode 27 its window is `Simulator`
xcrun simctl install booted build/debug/ios/*.app
xcrun simctl launch booted com.example.shop          # the id in flodd.json
```

A phone takes only a signed app. Apple gives the certificate and a profile, which names the app and the phones it is for:

```sh
export SIGN="Apple Development: .." PROFILE=/full/path/to/shop.mobileprovision
flodd build release --platforms ios
xcrun devicectl device install app --device NAME build/release/ios/*.app
```

- `platform/ios` is the host with UIKit and Metal. `platform/apple` is what it shares with macOS, `platform/desktop` what all windows share.
  `FOR=phone|simulator|mac platform/ios/build.sh APP` builds an example of this workspace. `mac` runs the same code on a Mac without Xcode, with Mac Catalyst.
- `flodd build` finds Xcode in `/Applications` also where only the command line tools are chosen (`xcode-select -p`), and prints commands that do. Your own calls
  of `xcrun simctl` find it after `export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.
- The icon is `web/icon.png`, as everywhere. `"launch": ["#ffffff", "#111113"]` in `flodd.json` is the colour of the window until the first picture,
  in the light and the dark look. One colour is for both, and without any it is that of Flodd's own theme.
- Shaders are compiled by the build where Xcode has Apple's Metal toolchain, a download of 840 MB: `xcodebuild -downloadComponent MetalToolchain`.
  Without it the app does that when it runs for the first time after it was installed, and nothing else differs. The first picture in the simulator, and the `.ipa`:

  | App | First start without | First start with | Later starts | `.ipa` |
  |---|---|---|---|---|
  | the demo, with 3D and glass | 1.74 s | 1.37 s | 0.87 s | 1062 KB, now 1104 KB |
  | `examples/tasks` | 0.92 s | 0.35 s | not measured | 444 KB, now 452 KB |

  Effects of an app, `ui.effect`, are still compiled when they are first shown.
- `booted` is any simulator that is open. With several, `xcrun simctl list devices` has the id to write in its place.
- Test tools such as XCUITest find and tap everything by its name, and type into text fields. `ui.test_id` is the identifier.
- `flodd dev` cannot show an app on iOS yet, so there is no hot reload. `flodd run` and `flodd dev web` stand in while you write.
- **Not tried yet:** a real iPhone, and so speed, signing, camera, codes, microphone, Face ID and vibration; VoiceOver, large text and gamepads; Maestro.
  The demo was used by hand and by XCUITest in the simulators of an iPhone 18 Pro and an iPad (A16) with iOS 27.3, upright and on their side.

### Terminal

`platform/terminal/build.sh [APP]` makes one program that shows an app in a terminal, on macOS and Linux. The app does not change and
cannot ask where it runs: a terminal is a third renderer of the display list, `packages/console/paint.blood`. Texts and known icons
become characters, and the software renderer draws the rest at 2 x 4 dots per cell. An own "font" gives each character the width
of its cells, so the core measures and breaks texts as the terminal shows them.

- The build sets the size of a cell in its copy of `packages/flodd/core/layout/cells.blood`, 8 x 16 points. From then on paddings, gaps and
  controls take whole cells, and all letters have one size. In other builds the size is 0, and none of this is left.
- Tab, the arrows, Enter and Space work with what the app says to screen readers. The mouse works like on the web. Ctrl+C copies, and
  without a selection it ends the program, as Ctrl+Q does.
- Requests go through `curl`, and what an app saves lies in `~/Library/Application Support/flodd` or `~/.local/share/flodd`.
- An address as the first argument opens the app there, like a link on the web.
- Spaces and shaders are drawn with all processor cores, and the screen changes up to 60 times a second. `packages/flodd/extras/space/space_crew.blood` shares the work out.
- An app follows the terminal: it is dark where the background is, and has the language of the shell (`LANG`). `w.shortcuts`, `w.when_back` and `w.hold` work.
- What a terminal cannot do answers `.Err(.Refused)`: sound, photos, files, sharing, notifications, web sockets, the place, codes, secrets, sign-in, the microphone, `w.compute` and `w.call`. A video stays black.
- Terminals with octants (Ghostty, kitty, WezTerm) show finer shapes; others get quarters of a cell. `BLOOD_TERM_GLYPHS=octant` forces them.
- Letters of several sizes, small shadows, and film grain are lost. Text in a turned part stays upright.

## Size

An app contains only what its `view` reaches. `examples/hello`, a text and a button, is what every app carries; `flodd build release` finds out what
yours has and leaves the rest out. The examples say it in their `PARTS`.

| | Before | Now |
|---|---|---|
| Android APK of `tasks`, without its two pictures | 1,555 KB | 209 KB |
| Android APK of `hello` | | 120 KB |
| Linux package of `hello` | | 114 KB |
| Both fonts | 39 KB | 20 KB |
| Web: `tasks`, compressed, without fonts and pictures | 200 KB, and 287 KB for the first picture | 130 KB, and 29 KB for the script and the ready-made first picture |
| Web: `hello`, compressed, without them | | 53 KB, and 19 KB for the script and the ready-made first picture |

- Say in `embed.blood` what the app has, and it does not carry the rest: `const PARTS: flodd.Parts = flodd.Parts { icons: true,
  ..flodd.Parts.none() }`. Writing and selecting text is 13 KB of a compressed web app, icons 3 KB, `ui.draw` 3 KB more, pictures 7 KB, `ui.web_image` 3 KB more, `ui.turn` 8 KB, `passing` for `ui.passing` 0.9 KB, `mouse` for `ui.mouse` 1 KB, `particles` for `ui.particles` 2 KB, `sprites` for `ui.sprites` 5 KB,
  `ui.zoom` 4 KB, `ui.space` 23 KB, `ui.lottie` 18 KB, `ui.effect` 13 KB, `ui.look` 12 KB, `translate` for the translation by a browser 1 KB, `scrollbars` 0.6 KB, `floats` for `ui.float`, `ui.hoverable` and `ui.tip` 1.6 KB. `flodd.Parts { }` is everything. The web and Android
  builds stop with a message when the app shows a part it left out; `tools/flodd parts APP` also names the parts it never shows.
- A release for Android or Linux is linked by `packages/command/small/link.blood`: the app and its host become one library, and a heap of 150 lines takes
  the place of the one in Blood's runtime, which has caches for many threads, guards and a profiler, 45 KB of machine code. The app
  runs exactly the same; `platform/small/tests/run.sh` proves it with random use. With a Blood that it does not know, the app
  keeps the old heap and the build says so. `FLODD_SMALL=0` does the same, to find out whether a crash comes from there.
  The options for LLVM in it, and those in `wasm.blood`, are chosen for the compressed size, so a file can be larger than without them.
  `out/android/libflodd_host.so` has the names for a crash report. The APK holds the library compressed and Android unpacks it once.
- Blood gives an app that is open to its host as a handle and looks at each call who owns it, whether it is still there and what type it has, with hashes and
  locks. `packages/command/small/boxes.blood` puts a list of the open apps in its place, as only one thread calls them: 3 KB. A closed app still answers nothing.
  An app that scans, that has `w.compute` or in which solids fall has more threads and keeps Blood's table.
- What nobody calls on the other side is left out as well. The Android library exports the native methods that R8 left in the dex, and the web's
  module the `fl_*` that the scripts of the page name (`tools/flodd calls APP`), so all that only the others reach goes too. A native method needs
  no list, and the build stops when its C code is missing.
- Functions that are alike stand next to each other in the web's module and in the library of Android and Linux, because what compresses a file finds
  a repetition only where it is near: 1.5 %. `packages/command/small/order.blood` finds the order from the finished machine code, and the library is
  linked a second time with it. Nothing else about the functions changes. An app with a `ui.space` keeps the order of the calls on Android.
- Emoji and all scripts are 12 KB of each web app and 35 KB of each APK, because any text can contain them.
- `tools/size.sh` compares the working tree with `main`. Run it before a merge. A new widget must not change `hello`.
- `tools/limits.txt` has limits for both that do not move with `main`, so that many small steps do not add up. `tools/test.mjs limits` fails above one. After a change that makes
  something smaller or faster, `tools/limits.mjs --write` lowers them. To raise one takes `RAISE=1` and a reason in the commit.
- `tools/speed.sh` does the same for the work that frames take, with the cases in `examples/bench`. Run it before a merge that changes how things are built, laid out or drawn. It fails when a case takes over 2 % more. `tools/speed.sh origin/main solids swarm soft-3d` runs only the spaces. It counts what the processor does, not the graphics chip.
- A control written over the primitives costs nothing until a view calls it. A new `Kind` or `Cmd`, an `fl_*` export, and
  anything named in a table of all widgets are in every app.
- `tools/flodd costs` builds one app per block and shows what each adds to `hello`: a divider or a card 0.1 KB, most controls 0.3 to
  1.4 KB and the part they need, such as icons. `tools/flodd costs NAME` does one. A new block gets a line in `tools/costs.txt`.
- What every app reaches keeps to an [`Index`](../packages/flodd/core/tree/index.blood) or a [`Table`](../packages/flodd/core/tree/table.blood) instead
  of `Map`, and looks for single bytes with a loop: `str.replace`, `find`, `lines` and `contains` bring 14 KB of code with
  them (uncompressed), `std.text.fold_char` 14 KB, `sin_cos` and `atan2` 9 KB. An app may use them freely.
- Released builds use `--opt z --lto full --strip-blame`. Such a build does not unroll, vectorise or inline by itself, so
  the few loops over pixels in `raster.blood` are written for that. The GPU's frame takes 1 to 3 µs longer than with `--release`,
  a build of 1,000 rows about 15 µs; the CPU renderer is as fast as it was before.
  An app with a `ui.space` is built for speed: `--opt s` on the web, iOS, Linux and macOS, and on Android with small functions put into those that call them. That costs about 13 KB of the app there.
  On macOS it is `--lto off` with a clang that gives bitcode, and the last link optimises the app and the host's code together: `hello` has 313 KB, 170 KB zipped.
- `platform/small/web.sh` builds the module for the web. `packages/command/small/wasm.blood` stands before `wasm-ld` there and takes out what a released app
  cannot use: the notes about traps, the variables of threads, and what Blood repeats at every change of a `Vec`. Long functions of the app stay apart, so the
  browser compiles for the first frame only what that shows: in a planner for meals with three pages 17 % less. It needs `llvm-link`, `llvm-dis` and `llvm-as`, which come with LLVM. `FLODD_SMALL=0` leaves it out.
- With the npm packages `binaryen` and `esbuild` on the path, the web build also shrinks the module by an eighth and the
  script by a third. Both are optional, and `flodd build` says when one is missing.
- The script of a page has only what the app's `PARTS` need: without `texts` no input for keyboards, 4 KB.
- `--strip-blame` leaves out where a trap happened. To find one, build without it. On Android, `out/android/mapping.txt`
  translates the Java names in a crash report.
- `assets/WorkSans.fonts` has the regular and the bold font in 20 KB, instead of 39 KB for two compressed TrueType files. It loses
  nothing: every outline, width and kerning pair is the same. `tools/flodd font REGULAR.ttf BOLD.ttf OUT.fonts` makes such a file, `packages/command/fonts/model.blood` explains the
  format, and `packages/flodd/core/text/unpack.blood` reads it, faster than the TrueType files before: `hello` opens in 3.3 ms instead of 8.0. Every further font of a
  family is kept as what differs from the one before it.
- An app for Android and a bare window carry plain fonts instead, which `packages/flodd/core/text/plain.blood` reads: the same glyphs in 38 KB, or 24 KB inside of an APK. Unpacking took most of
  the time in which a small app starts: `hello` in a bare window is complete after 4 ms instead of 7. `tools/flodd plain FILE.fonts OUT` makes such a file, and the builds do it by themselves.
- `"fonts": ["assets/Inter-Regular.ttf", "assets/Inter-Bold.ttf", "assets/Lora-Regular.ttf"]` in `flodd.json` gives an app fonts of its own, as many families,
  weights and slants as it names. The files say their family and weight themselves, and the first one's family is what a text has without `.family(..)`.
  Only the letters that the app's languages need are packed: a font costs 3 to 10 KB. Take TrueType files (.ttf) with one weight each; the build says so if a
  file is of another kind, and when the code asks for a family that no file has.
- `"letters": ["de", "en"]` in an app's `flodd.json` leaves the fonts only the letters of these languages: 12 KB for those two instead of 20. A word
  with another letter, such as a Polish name, then comes from the fonts of the system. `packages/command/fonts/letters.blood` knows the languages.
- A website loads only 11 KB of the 20 at first: ASCII, the common signs and each letter that stands in the code of the app. The browser gets the rest, a file of 10 KB with
  what the first one does not have, after the first frame when it has nothing else to do. Should a word need one of the others before, the next frame waits for them, up to a second, so no text is ever shown in one font and then in
  another. Without a network the system draws the word. `first_of` in `packages/command/fonts/letters.blood` chooses, and an app whose `letters` are few already gets one file.
- `tools/flodd font` takes fonts as their makers give them. It leaves out hinting and glyphs that no
  character reaches, because Flodd reads neither. With `european` behind the file's name it keeps the letters of the European languages
  that write in Latin ones, as `assets/WorkSans.fonts` has them, so a word with any other
  letter comes from the system's fonts, as a whole. An app for Vietnam, say, makes its fonts without `european`.

## Measured

`out/bench`, release build, one core of a 2.1 GHz Xeon server, 1080 x 2338 pixels, the median of nine runs of 300 frames.
The server's clock varies, so single runs differ by up to a quarter. A host uses the GPU or the CPU column:

| Case | Build, layout, paint | Boxes for the GPU | Pixels on the CPU |
|---|---|---|---|
| Idle, 1,000 rows (6,001 nodes) | under 0.1 µs | 0 | 0 |
| Rebuild, nothing changed | 185 µs | 0 | 0 |
| One checkbox changes among 1,000 rows | 205 µs | 5 µs | 89 µs |
| The same with `ui.memo` | 43 µs | 5 µs | 83 µs |
| Scroll a list of 100,000 rows | 6 µs | 6 µs | 2,947 µs |
| Every pixel changes | 10 µs | 6 µs | 2,906 µs |

The GPU column leaves out the graphics driver and the GPU's own time; the server has no GPU to measure them.
Compared with Flutter for CPU rendering on Linux, Flodd needed less time to build, lay out and paint, and about the same time for the pixels
of a scrolling list.
The list for screen readers takes 10 µs for a scrolling list (77 entries) and 27 µs for the page with 1,000 rows (100 entries).
In the browser, updating the elements while a list scrolls takes about 6 ms with the processor slowed to a quarter. It happens
between frames and for the first time after the first picture. While a finger or a wheel moves the page they wait until it rests, so that
they hold up no frame; while something else moves they follow at most twice a second.
The table is from before pictures and text selection; on the CPU, a small change such as a checkbox now takes about a quarter longer.

### On a phone, next to Flutter

One app, a planner for meals, written in Flodd and in Flutter 3.50.4. Times and memory are from a Nothing Phone 3 with Android 16 on 28 December 2026,
with a Flodd app of 0.49 MB. The sizes are from the next day, after Flodd got smaller; that app was not on the phone. One phone and one app,
so take it as a hint:

| Median | Flodd | Flutter |
|---|---|---|
| APK for arm64 | 0.23 MB | 17.8 MB |
| Website, first visit, compressed with Brotli, Flutter with `--wasm` | 0.18 MB | 2.0 MB |
| Cold start, `TotalTime` of `am start -W`, 10 runs | 131 ms | 168 ms |
| Start command to the first frame, 10 runs; the runs overlap | 186 ms | 199 ms |
| Memory (PSS) after the start | 41 MB | 101 MB |
| Memory (PSS) after scrolling through 25 photos | 75 MB | 109 MB |

Both scroll smoothly. Flutter has far more widgets, packages, tools and years of use.

## Not there yet

Microsoft Windows, and hot reload on iPhone and iPad. [docs/flutter.md](flutter.md#missing) lists the widgets that are missing.
Of phones, only one Android phone was tried. iPhone and iPad ran in the simulator only, and Safari was not tried.
