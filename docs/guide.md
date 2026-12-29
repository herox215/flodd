# The guide to Flodd

Everything in detail, by heading. [README.md](../README.md) says what Flodd is and how to start, and [AGENTS.md](../AGENTS.md) is the short
guide to write an app. All commands run in the main folder of the repository.

## Work on Flodd

`flodd` stands for `./flodd` here. Not every line needs to work on your computer: `flodd` names what is missing for a platform.

```sh
blood test
blood build tasks.main -o out/draw                   # native, writes PNG files
out/draw assets/WorkSans-Regular.ttf assets/WorkSans-Bold.ttf out assets
examples/tasks/web/build.sh                          # WebAssembly, writes the website out/tasks/ and the single file out/tasks.html
platform/android/build.sh                            # Android, writes out/android/flodd.apk
platform/terminal/build.sh                           # one file for a terminal, out/terminal/tasks
platform/linux/build.sh                              # a window on Linux, in out/linux/tasks
platform/macos/build.sh                              # a double-clickable app for the Mac, in out/macos/tasks
flodd run tasks 'tap Zeilen'                         # uses an app without a window and prints its screen as text
flodd test tasks                                     # plays the tests in examples/tasks/tests, which `flodd run --save` makes
flodd check                                          # compiler, lint, tests, layout, names and size, with a place and a fix for each finding
python3 platform/agent/tests/run.py                  # tests these three and `flodd api`
python3 platform/agent/tests/use.py                  # tests `flodd use` and `flodd test --on` in a window of Linux, a terminal and a browser
python3 platform/dev/dev.py                          # hot reload in the browser, with --android on a device
tools/size.sh                                        # how much apps grew since main
platform/gpu/tests/run.sh                            # compares the OpenGL with the software renderer
platform/android/tests/run.sh                        # tests what TalkBack is told and how Android draws words, on a desktop JVM
python3 platform/dev/program_test.py                 # hot reload in a terminal, and the choice between several phones; needs tmux
platform/android/dev/tests/run.sh                    # changes the code of a running app, as hot reload on Android and in windows does
NODE_PATH=$(npm root -g) node platform/dev/dev_test.mjs            # changes the code of a new app in the browser, with `flodd dev`
NODE_PATH=$(npm root -g) node examples/tasks/web/decoder_test.mjs  # decodes pictures in a browser
NODE_PATH=$(npm root -g) node examples/tasks/web/reader_test.mjs   # uses the web example with the keyboard and like a UI test
maestro -p web test --headless -e URL=.. examples/tasks/maestro/web.yaml   # the same with Maestro, see the file
examples/tasks/web/build.sh device && NODE_PATH=$(npm root -g) node examples/tasks/web/device_test.mjs  # shares, takes photos, notifies, locates and scans
examples/tasks/web/build.sh notes && NODE_PATH=$(npm root -g) node examples/tasks/web/database_test.mjs  # keeps notes, in several tabs and on a full disk
platform/database/tests/run.sh                       # tests the SQLite of the native hosts
NODE_PATH=$(npm root -g) node examples/tasks/web/site_test.mjs     # uses the website: addresses, Back, zoom, wheel, links
NODE_PATH=$(npm root -g) node examples/tasks/web/install_test.mjs  # installs the website, starts it without a network and brings new versions out
python3 examples/tasks/web/serve.py out/tasks        # opens the website here and on a phone at the USB cable
examples/tasks/web/build.sh scripts && NODE_PATH=$(npm root -g) node examples/tasks/web/words_test.mjs  # writes in many scripts
blood build bench.main -o out/bench
out/bench assets/WorkSans-Regular.ttf assets/WorkSans-Bold.ttf
```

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
  On Android it installs beside the released app, because its id ends in `.dev`.
- Every question has an option, `flodd help` lists them. Without a terminal `flodd` asks nothing and shows no animation.
- `flodd run`, `use`, `test`, `check` and `api` are for people and agents who write an app, see [AGENTS.md](../AGENTS.md).
- An app with an `embed.blood` of its own keeps it. Without one, the build makes it and fills in `PARTS`.
- Before a build, `flodd` names every program that is missing and how to get it: lld for the web and for each release, the Android SDK
  with an NDK and a JDK for Android, the files of GTK for Linux. `packages/command/needs.blood` holds the list, also for a new platform.
- A new platform is a script `platform/NAME/build.sh APP`, with `DEV=1` for a debug build, and one entry in
  `packages/command/platforms.blood`. `examples/starter` is what a new app begins with.

## An app

```blood
@derive(Copy, Eq) enum Msg { Add }
struct State { count: u64 = 0 }

fn view(s: State, mut ui: flodd.Ui<Msg>) {
    ui.column(flodd.Style { w: .Fill, h: .Fill, gap: 12.0, pad: flodd.Insets.all(24.0) }) { mut ui =>
        ui.text("Count: ${s.count}", flodd.TextStyle { size: 24.0 })
        ui.button("Add one", flodd.Theme.light(), .Add)
    }
}

fn on(mut s: State, move m: Msg, mut _w: flodd.Work<Msg>) { match m { .Add => s.count += 1 } }
```

## Screens and dialogs

The app keeps the open screens in its state, and `ui.screens` shows the top one. Opening one is a
`push` in `on`, going back a `pop`; the slide between them follows from that.

```blood
@derive(Copy, Eq) enum Route { Home, Task(u64) }
struct State { routes: flodd.Routes<Route> = flodd.Routes.new<Route>(.Home), asking: bool = false }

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
- Back closes the keyboard, then the dialog on top, then the screen, then leaves the app. `ui.on_back` adds a step of your own.

## Hot reload

`python3 platform/dev/dev.py [APP]` shows the app in the browser and builds it after every saved change. The new code goes
on where the old one was, about 0.8 s after saving. `--android` does the same on a phone or an emulator, `--window` in a window of
Linux or macOS and `--terminal` in the terminal. A change that does not compile leaves the app as it was: the browser and the terminal
show the error over it, a window says the place in its title, and all but the terminal print it where they were started. The app's state
and messages derive `flodd.Keep`, and so does every type inside them:

```blood
@derive(flodd.Keep) pub struct State { page: Page = .Tasks, draft: str = "" }
```

- Kept: the state, open screens, scroll positions, the focus with its selection, orders that still run, and pictures the app added.
- Fields and cases are found by name. A new field gets its default, a removed one is dropped, and one whose type
  changed goes back to its default and is reported.
- Not kept: the undo history, the keyboard's preview, touches and movements under way. A scroll position or the focus is lost
  when the code around it moves in the tree, unless `ui.key` names the place.
- A new default for a field that the state already has shows after "Restart", or after starting the app again on Android.
- In the browser, running requests answer `.Offline` and timers end at once, because each version has a page of its own.
- Code that does not compile, or fails in its first frame, changes nothing: the old code goes on. After a later failure the next change
  goes on from the state at the last one.
- On Android, only changes to Blood files reach the running app. It is a second app beside the released one.

A released build has none of this: `platform/overlay.py` adds the exports only to development builds.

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
- In a browser, other sites must allow the page (CORS). Android allows only `https` unless the manifest says otherwise.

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
| Terminal, Linux, macOS | of the system | 6 KB, not compressed |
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
- macOS has a share sheet, and the system keeps reminders while the app is closed. On Linux a text is copied and a file is saved, as
  in those browsers, and a reminder comes only while the program runs. `.Camera` takes a photo on a Mac with a camera, and opens a choice of files on Linux.
- In a terminal all of these but `w.now` answer `.Err(.Refused)`. `w.locate`, `w.locate_exactly` and `w.scan` answer that in the windows of Linux and macOS, too.
- `packages/flodd/scan.blood` reads the codes, because Android and most browsers bring nothing for it. Where a browser does, as
  Chrome on Android, that is used and the 19 KB stay on the server. It reads QR codes, also light on dark, tilted or partly
  damaged, and EAN-13, EAN-8 and UPC-A; other bar codes, and QR codes in the Japanese short form, are not read.
- `w.now` answers on every platform. `flodd run` and `flodd check` always start on Wednesday, 7 January 2026 at 9:00.
- `w.locate` answers once. An app that follows a walk asks again after each answer.
- Browsers give the place and the camera only to pages with https, and to `localhost`.
- Photos come in their full size, often 3 to 10 MB. If Android ends the app while the camera is open, the photo is lost.

## Websites

`out/APP/` holds a website for any server that sends files. `out/APP.html` is the same in one file, to pass on; it loads slower.

```blood
.Start => w.visit(.Went)                             // asks for the address that the page was opened with
.Went => { if w.reply() is .Ok(r) { s.go(r.text()) }; w.visit(.Went) }
.More => w.open("https://example.org")               // a new tab, or the browser on a phone
}
w.address("notes/${s.open}", "Note ${s.open}")       // at the end of `on`: the URL behind # and the name of the tab
```

- The server should compress `.wasm` and `.ttf` and send `.wasm` as `application/wasm`; then the module compiles while it arrives.
  All names but `index.html`, `manifest.json` and `sw.js` contain a hash, so browsers may keep those files for good (`Cache-Control: max-age=31536000, immutable`).
- The script, the shaders and the styles are in `index.html`. It starts the other downloads at once and prepares the GPU meanwhile.
  Pictures come after the first frame, and fonts for `words.js` only when a word needs the system.
- With addresses, Back, Forward, reload, bookmarks and shared links lead to the right screen. `examples/tasks` has them.
- Wheel, arrow keys, Space, Page Up and Down, Home and End scroll smoothly. Ctrl with the wheel or two fingers zoom the page.
- With node, the build also runs the app and writes what it shows at first into the page. `platform/first` does this, and the app does
  not carry it:
  - The first frame for all usual window widths, 0.5 to 5 KB compressed. It shows before the app is there, and a tap on it reaches
    the app. It is the app of a first visit, so it stays away once the app has saved something. Pictures, grain and turned parts come
    with the app. `FIRST=0 build.sh APP` leaves it out.
  - The texts with their headings and links, for search engines and people without JavaScript, 1 KB for an entry of the blog, and the title and
    a description. They come from what a screen reader is told, and only links with `ui.url` or `Rich.link_to` are links here.
    `TEXT=0` leaves them out.
  - What each page is about, as JSON-LD for search engines and assistants, if the app has a file `about.blood` with a function
    `about(s: State) -> flodd.about.Page`: an article, a product, an event, a plain page, or JSON of your own. The build adds the
    title, description and language, and the address with `SITE=https://example.com/`. It is 0.1 to 0.2 KB for each page and nothing in
    the app, on any platform. `examples/blog` has it.
- An app with a file `web/paths` has real paths as addresses, `/notes/5/` instead of `/#notes/5`. The build follows the links to
  `"#notes/5"` and writes a folder with a page for each. The file names addresses that no link leads to, one per line, and may be
  empty. It needs no special server and works in any folder. Addresses without a page, such as those of new data, and
  the single file keep the `#`, and old links with `#` still work. `examples/blog` has paths.
- The browser fills in saved logins and offers to save new ones, if fields say what they are for with `ui.entry`.
- Find in page finds what is on the screen, not the rows of a list that are further away.
- When the browser translates the page, the app draws the translation and lays itself out again, also for texts that come later.
  What a person typed stays. With `translate: false` in `PARTS` the app stays as it is, and the page takes `translate="no"` once somebody tries.
- Printing gives the texts of the whole screen on as many pages as they take, up to 16,000 pixels of the app, without pictures and
  most buttons.
- Checked in Chrome, Firefox 153 and WebKitGTK 2.52: start, first picture, addresses, links, typing, the wheel, selection, find in page and
  a simulated translation. Saved logins and printing in Chrome and Firefox only. Safari itself is not tested yet.

### Install as an app

A website with a file `web/manifest.json` can be installed from the browser's menu. It then has its own icon, opens without the
browser's bars and starts without a network, also if it was only visited. `examples/tasks` has one:

```json
{ "name": "Aufgaben", "display": "standalone", "background_color": "#fbf6f5", "theme_color": "#fbf6f5" }
```

- `web/icon.png` beside it is a square of 512 pixels without transparent parts. Launchers may cut away all but its middle 80 %.
- The build adds the address and the icon to the manifest and writes `sw.js`, the service worker. That is 0.8 KB compressed, loaded after
  the first frame, and 0.1 KB in the page. An app without the file gets nothing of it.
- It needs https. `localhost` works too, see `serve.py`.
- The network decides which version starts, so a new one shows at the next start. Only when the server does not answer within half
  a second the stored version shows, and the new one then loads meanwhile, for the start after. An open window keeps its version.
- A new version loads only the files that changed. An interrupted or half-finished update leaves the stored version whole.
- With real paths only the first page is stored, and it opens the others.
- Several apps can share a server in different folders. What the app loads with `w.fetch` is not stored; it keeps that itself.
- `sw.js` consists of the parts that an app needs, see `worker` in `page.py`. A website has only one service worker.
- To take it away again, put a `sw.js` online that only calls `registration.unregister()`. Without the file, browsers keep the old
  one, which does no harm, because the network goes first.

## Large text

A box with text in it says how high it is at least, and grows with its text:

```blood
ui.tappable(flodd.Style { h: .Least(flodd.TOUCH), cross: .Center }, .Open(id)) { mut ui => ui.text(title, font) }
```

- All ready-made controls do so, for any `text_size` of the theme. Buttons and menu items go on in a second line; tabs, segments,
  chips and bars end with an ellipsis. A word longer than its line breaks.
- `.Px(44.0)` stays exact, and what is too large for it lies over its neighbours. While you develop with `platform/dev/dev.py`, a
  dithered red edge marks such a place with the number of pixels, and the bar above the page, or the log on Android, names it:
  `"Buy milk" is 14 px too tall for its box`. A released app has neither the marks nor their code.
- `app.overflows()` finds the same in a test. Try the largest text on a narrow window, as `examples/tasks/app_tests.blood` does.
- Rows of `ui.list` are all as high as you say, so work their height out from the size of the text.

## Look

The default theme is "Tropfen", and an app can override all of it: blood red, round, and with a dithered grain on buttons and switches that rises when they are pressed.

- `flodd.Theme.light()` and `dark()` return plain structs. Change a colour with `flodd.Theme { accent: .., ..flodd.Theme.light() }`.
- Shapes and sizes are fields too: `height` and `radius` of controls, `panel_radius` of cards, menus and dialogs, `text_size`, `border`.
  `Theme { radius: 6.0, panel_radius: 8.0, grain: flodd.CLEAR, ..Theme.light() }` is angular and plain.
- A control of your own takes `radius: th.round(h)`, which is a pill for any height unless the theme says otherwise.
- `style.grain` darkens a box towards its lower edge in an ordered pixel pattern. The colour's opacity is the
  strength. `Theme { grain: flodd.CLEAR, .. }` switches it off. Parts below about 30 pixels stay plain, where it would look like dirt.
- Grain needs no texture. `grain.blood` holds the formula, and both renderers and the three shaders repeat it.
- `ui.mark` draws the logo, and `flodd.MARK` is its shape as an icon. `assets/logo.svg` has it with grain.

## Native feel

An app has one look and one behaviour everywhere. What brings it closer to the system around it is a wish, one line each at the top
of `view`. Nothing is on by itself, each can change while the app runs, and `false` is the same as leaving the line out.
`examples/native` has a switch for each.

```blood
ui.bounce(true)                                       // pages give way at their ends and spring back
ui.swipe_back(true)                                   // the top screen follows two fingers, or one from the edge
ui.system_font(true)                                  // the letters of the system in place of the app's
let th = flodd.Theme.light().with_accent(ui.system_accent())    // the colour chosen for the system, or the theme's own
if ui.has_mouse() { th = th.compact() }               // smaller controls on a computer
ui.scroll(flodd.Style { bg: ui.glass(th.surface) }) { .. }      // the desktop shines through, or the colour itself
```

Two wishes are for the window, which is there before the app, so they stand in `flodd.json`. Other systems ignore them:

```json
"window": { "under_title_bar": true, "glass": true }
```

| | macOS | Linux | Web | Android |
|---|---|---|---|---|
| `bounce` | touchpad | touchpad | finger, touchpad | finger |
| `swipe_back` | touchpad | touchpad | finger from the edge | the Back gesture of the system, from Android 14 |
| `system_font` | yes | yes | yes | yes |
| `system_accent` | yes, unless it is "Multicolour" | no | where the browser tells it | Android 12 or newer |
| `has_mouse` | yes | yes | with a mouse or touchpad | no |
| `under_title_bar`, `glass` | yes | no | no | no |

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
ui.icon(flodd.icons.FAVORITE, 24.0, th.text)
ui.icon_button(flodd.icons.DELETE, th.muted, .Remove(id))
```

- `ui.web_image` needs nothing in the state. It loads its picture when it first comes on the screen, up to six at a time, and all places with the
  same address share one. Give it both sides, or what is around it moves when the picture comes.
- `ui.web_state(url)` tells `.Loading`, `.Here` and `.Failed`, for another look meanwhile. Without a connection the app tries again after 2, 4, 8 and up to 60
  seconds. What cannot be loaded, such as after a 404, is tried again on the next screen that shows it. `w.remove_picture(url)` loads a new one.
- The files stay while the app runs. Above 64 MB, the oldest that nothing shows go. On the web the other site has to allow the page (CORS), as for
  `w.fetch`. For a picture that needs a header, such as a login, use `w.fetch` and `w.add_picture`.
- `fl_picture` adds files that the host brings, and `w.remove_picture` frees one.
- The Android build packs the files of `assets/` whose full name stands in the app's source. A name put together at run time, such as
  `"photo$n.jpg"`, packs nothing, so write the names out, for example in a list.
- The app keeps encoded files by name. A renderer asks for the pixels when a picture is first visible, halved as
  often as its size on screen allows, and forgets the longest unseen ones above 96 MB.
- No frame waits for a picture. `style.bg`, or another size of the same picture, shows until the host has decoded it.
- Photos are turned upright by their EXIF orientation. Of an animated GIF or WebP only the first frame shows.
- The browser and Android decode the files, beside the app. A host without decoders links `packages/decoder`, which costs
  about 290 KB compressed; the GPU test does so.
- The GPU is the way to draw photos. On the CPU a full screen of 1080 x 2338 pixels takes 34 ms on the same server.
- An icon is the `d` attribute of a filled SVG path, so any other fits into a `flodd.Icon`. It is drawn like a glyph.

## Controls

`examples/gallery` shows them all; `examples/tasks/web/build.sh gallery` builds it for the browser. [docs/flutter.md](flutter.md)
says which Flutter widget each one stands for, and what is missing. An app contains only those it calls.

```blood
ui.app_bar("Notes", .Some(.Back), th) { mut ui => ui.label("Menu"); ui.icon_button(flodd.icons.MORE_VERT, th.text, .Menu(true)) }
ui.tile(flodd.Tile { title: "Photos", detail: "128 pictures" }, th, .Open) { mut ui => ui.badge(s.new, th) }
ui.nav_bar(stops, s.page, th) { i => Msg.Page(i) }
ui.corner(16.0) { mut ui => ui.fab(flodd.icons.ADD, "New note", th, .New) }
ui.menu(s.menu, th, .Menu(false)) { mut ui => ui.menu_item("Delete", .Some(flodd.icons.DELETE), th, .Delete) }
ui.snackbar(s.gone, "Deleted", 0.0, th) { mut ui => ui.snackbar_action("Undo", th, .Undo) }
```

- `ui.wrap`, `ui.grid`, `ui.grid_list`, `ui.side_scroll`, `ui.ratio` and `ui.at_most` arrange what rows and columns cannot.
- `TextStyle { lines: 2, align: .Center }` limits a text to two lines with an ellipsis and centres them.
- `TextStyle { size: 18.0, lead: 9.0 }` adds space between the lines of a long text. `examples/blog` is a website made of such texts.
- `ui.holdable` has a second message for a resting finger, `ui.swipe_row` hides actions behind its right edge, `ui.pager` turns
  pages, and `ui.refresh` lets a finger pull a list down to load it again.
- `ui.tall_bar` has a large title that makes room when the page scrolls. The page takes the number it gets as `pad.t`.
- `ui.drawer` with `ui.stops` shows the places of an app at the left edge.
- `ui.reorder` gives rows a handle to change places: by finger, by arrow key or through a screen reader. `move_item` does it in the data.
- `ui.search_field` with `ui.suggestions(matches(words, typed, 5), ..)` offers words while typing. `ui.checked_field` says below
  the field what is wrong with it, and `ui.on_enter(msg)` after a field sends `msg` for Enter.
- `ui.selection(style) { .. }` is a column whose texts are selected as one, across paragraphs, headings and links, and copied with
  their line breaks: by mouse, by finger with handles, or all with Ctrl and A. `ui.selectable` is a single text on its own.
  A right click offers the menu of the browser to copy it.
- What can be tapped takes a light tint under the mouse, and the pointer becomes a hand, or a bar on text. A finger never sees it.
  The browser and Android have it, for a mouse on a tablet or a Chromebook, whose wheel scrolls too.
  `ui.hover = th.accent.alpha(30)` changes the tint for all that is built after it, and `flodd.CLEAR` removes it.
- `ui.rich` shows one paragraph in several colours, sizes and weights, with links: fill a `Rich` with `add` and `link`.
- `Rich.link_to` and `ui.url` give a link its web address. In a browser it is a real link then: a new tab with Ctrl or the middle
  mouse button, and its menu to copy the address. A plain tap still sends its message.
- `ui.entry(.Password)` before a field says what it is for, and the phone opens a fitting keyboard: `.Address`, `.Mail`, `.Number`, `.Phone`, `.User` for the name of a login, `.NewPassword`. `.Search` turns off what corrects words, and `ui.search_field` says it by itself. A password shows as dots, cannot be copied, and a screen reader does not hear it; `.Shown` is for "show password". A `flodd.Secret` in the state keeps it out of snapshots.
- `ui.table` shares the width between columns; in a browser a button named with `ui.label` shows that name to a resting mouse.
- `ui.draw(w, h) { mut d => .. }` draws by hand: `d.line(points, width, color)`, `d.area`, `d.circle`, and `d.fill` and
  `d.stroke` for SVG paths. `d.text(text, x, y, style)` writes: `style.align` says whether the text starts at `x`, has its middle
  there or ends there, and `y` is the middle of its height. Later parts lie above earlier ones.
  A screen reader hears the texts, or only the name that `ui.label` gives the whole drawing.
- Every shape takes a fade at the end: `d.area(points, th.accent, flodd.Fade.line(0.0, 0.0, 0.0, 90.0, flodd.CLEAR))` runs from the
  accent colour at the top to nothing 90 lower, and `flodd.Fade.round(x, y, radius, color)` from a middle to all sides.
  The chart in `examples/tasks/shapes.blood` has all of this.
- `ui.turn(flodd.Pose { degrees: 30.0 }, style)` turns, slants, scales and moves what is inside. It keeps its place in the
  layout, and touches and screen readers meet it where it is seen. Turned parts keep their pixels until something on them changes.
- `ui.zoom(s.zoom, 6.0, style, { z => Msg.Zoom(z) })` brings its content closer with two fingers, or with Ctrl and the wheel. Give it
  buttons with `s.zoom.step(2.0, 6.0)` as well, for people who cannot use two fingers.
  In a browser two fingers elsewhere still zoom the whole page.
- `ui.date_picker` and `ui.time_picker` go into a dialog. `DateWords` holds the names of months and days.
- A menu opens beside the control that was tapped last. End a `snackbar` with `w.after(4000.0, ..)`.
- A row, column or stack without a colour lets touch through beside its children, so it can place something over a list.

## Emoji and all scripts

An app needs to do nothing for them. The app's font draws what it has glyphs for, and the system draws the rest: emoji,
Arabic, Hindi, Chinese and everything else that the browser or the phone knows. So an app ships neither fonts nor shaping
tables for them. A paragraph takes its direction from its first letter; `TextStyle.align` follows it, and so do the arrow
keys. Caret, selection and Backspace treat an emoji or a letter with its marks as one.

`script.blood` splits a text into parts for either font and finds their directions, `words.blood` keeps what the system
measured and drew, and `runs.blood` lays out and paints such lines. Text in the app's font never gets past a check of its
bytes. A frame with new words answers `AGAIN`; the host measures and draws them and asks for the frame again, so nobody
sees gaps. `embed_words.blood` documents the bytes; `web/words.js` and `Words.java` do the work. A host that never sends
`SYSTEM_TEXT` shows empty boxes instead.

Missing: the Unicode rule for brackets around text of the other direction, invisible embedding marks, justified lines, and
selecting a single word where a script has no spaces.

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

The widgets tell a screen reader what they are, and the web host makes everything reachable with Tab. An app adds names
where no text says it:

```blood
ui.label("Dark mode")                                   // names the next widget
ui.switch(s.dark, th, .Dark)
ui.meaning(flodd.Meaning { role: .Hidden })           // the label says it already
ui.text("Dark", small)
ui.heading("Tasks", big)
ui.meaning(flodd.Meaning { role: .Status })           // read out when it changes
ui.text("$done of $all done", small)
ui.meaning(flodd.Meaning { role: .Choice, on })       // a control of your own
ui.tappable(style, .Pick(row)) { mut ui => .. }
```

- A tappable without a label takes the texts inside it as its name. Pictures and icons without a label are left out.
- `App.semantics` makes the list of what is on the screen. `Semantics.unnamed` counts controls without a name; expect 0
  in a test, as `examples/tasks/app_tests.blood` does.
- An open dialog hides what lies below it, and lists tell their number of rows.
- The list is made only when a host asks for it. On the web `reader.js` keeps invisible elements over the canvas, so
  the browser does focus, keys and names. On Android `Reader.java` answers TalkBack, and does nothing without it.
- Not there yet: the menu to cut, copy and paste, and moving the caret by TalkBack gestures.

## UI tests

Maestro, Playwright, Selenium and UI Automator find widgets by the names above, by role, and by a fixed id:

```blood
ui.test_id("delete-$id")                                // in a list with something of the row
ui.icon_button(flodd.icons.DELETE, th.muted, .Remove(id))
```

- Nothing has to be switched on. On the web the elements are always in the page: buttons hold their name as text, fields are
  real `<input>` and `<textarea>` elements, and an id is both `id` and `data-testid`. On Android it is the resource id.
- `examples/tasks/maestro` has one flow for both platforms.
- A control is one element with all its texts, `Zeile 60, 490` for a row with two, so Maestro needs `text: "Zeile 60, .*"`.
- A list has elements only for the rows in sight. `scrollUntilVisible` finds the others; add `speed: 80`, because at its usual
  speed Maestro scrolls further than most lists are high.
- The elements lie in one named `flutter-view`: Maestro turns the wheel only over that and else scrolls the page itself.
- Find in page and the translation of the browser work with these texts too, and so does printing.

## Tools for agents

`flodd run`, `flodd use`, `flodd test`, `flodd check` and `flodd api` are made for agents and work as well for people; [AGENTS.md](../AGENTS.md) explains them and how to write an app.
They live in `platform/agent`, and nothing of them is in an app.

- `host.py` is one more host. It loads a development build of the app into its own process, with a clock and a storage of its own, so the same
  steps always give the same screen. A run takes half a second, or a few after a change.
- `run.py` prints what a screen reader is told, `check.py` uses every control it finds in three windows, two of them with large text, and `api.py` reads the `///` comments.
- Emoji and scripts that the fonts of the app lack are empty boxes in a picture, and sharing, photos and notifications answer `.Err(.Refused)`.
- `use.py` plays the steps of `run.py` in the app that `flodd dev` shows, in a browser, a window, a terminal or on a phone, and `live.py` brings them
  there. A request is a file in the folder that the app watches for new code anyway. The app carries it out before its next frame, and
  answers with the screen after it (`packages/flodd/drive.blood`). On Android the files go through adb into the app's own folder, and on the web `dev.py`
  hands them to the page that was opened last.
- `test.py` plays files with the steps of `run.py`, and saves them. `use.py` writes down each step that worked, in `out/dev/APP-PLATFORM/steps`, so that they can
  become a test later. With `--on`, `dev.py` opens the app with a storage for tests: another folder on a computer, other names in the browser (`/test/` in place of
  `/app/`), and on Android the files of the person lie in `flodd-kept` meanwhile.
- So nothing has to be installed on a phone, no permission is needed, and no port is open. The steps do not pass through the mouse, the keyboard or
  the clipboard of the system. What only the system does, such as its share sheet or its keyboard, they cannot reach; that is for Maestro.
- A released app has none of this, like hot reload: only a development build has the calls.
- What large text means here is a `Theme.text_size` of 24. A size that an app writes as a number stays as it is.

## How a frame works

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
platform adds is small: `gl.c` with `android.c`, `metal.m` for Metal, and `examples/tasks/web/screen.js`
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
- **Idle costs nothing.** Without input or animation no frame is requested, and an idle frame allocates nothing (tested).

## Platforms

A host owns the loop and the pixel buffer. It sends events, asks for a frame and sleeps when the
answer has no `ANIMATING` bit. `packages/flodd/embed.blood` documents event kinds and answer bits;
`examples/tasks/embed.blood` exports them:

| Export | Purpose |
|---|---|
| `fl_open(w, h, scale, regular, bold)` | Opens the app with two TrueType fonts, answers a handle |
| `fl_event(handle, kind, id, a, b, c, time)` | Touch, mouse, wheel, key, resize, insets, pause, use of the system's fonts. Answers `USED`, `COPY`, `PASTE`, and `HAND` or `BEAM` for `HOVER` |
| `fl_text(handle, utf8)` | Text from a simple keyboard or the clipboard, for the place of the selection. A word in preview stays |
| `fl_field(handle, utf8, at)` | The focused field: text, selection, preview, place of the caret, number of the field, one or several lines |
| `fl_edit(handle, utf8, at)` | A change that an input method made to the host's copy of the field |
| `fl_copied(handle, utf8)` | Text for the clipboard after `COPY` |
| `fl_size(handle)` | Pixel width and height, to allocate the buffer after a resize |
| `fl_frame(handle, now, pixels, damage)` | Draws into the host's buffer, answers `CHANGED`, `ANIMATING`, `KEYBOARD`, `EDITED`, `AGAIN` when it first needs words, and from bit 8 how many Back presses the app can use |
| `fl_boxes(handle, boxes, atlas, side, fresh, info)` | The last frame for the GPU. Pass empty `pixels` to `fl_frame` to skip the CPU renderer |
| `fl_work(handle, order)` | The next order of the app as bytes, 0 without one. Ask until 0 after every call that can run the app, also after `fl_boxes` |
| `fl_answer(handle, id, code, head, body)` | The result of an order, on the thread that drives the app |
| `fl_picture(handle, name, bytes)` | Stores an encoded picture for `ui.image` |
| `fl_file(handle, id, bytes)`, `fl_pixels(handle, id, pixels)` | For a `DECODE` order: the file, and its pixels, made by the platform or by `fl_decode` of `packages/decoder` |
| `fl_loaded(handle, id)` | Instead of `fl_pixels`, from a host that put the pixels into a texture itself: answers the texture's number in `fl_steps` plus 1, or 0 when nobody needs it |
| `fl_steps(handle, steps)`, `fl_load(handle, texture, pixels)` | After `fl_boxes`: which picture textures to free, fill and bind |

An input method works on a copy of the field that the host keeps (`Editable` on Android, a hidden `<textarea>` on the
web). The host sends each difference with `fl_edit` and reads `fl_field` again after every event and on `EDITED`.
`examples/tasks/web/typing.js` is a complete example, `FloddText.java` the one for Android.

`platform/android` is the Android host: Android 9 or newer on arm64. `FloddView` owns the window, input and frames,
`host.c` passes them to the core and picks the renderer. The build needs a JDK, `zip`, and `ANDROID_HOME` with an NDK,
build-tools and a platform. `adb shell am start -n dev.flodd.tasks/dev.flodd.FloddActivity --ez cpu true` tests the CPU renderer.

`fl_semantics` and `fl_action` serve screen readers; `packages/flodd/reader.blood` documents them. Read the list again
after a frame that answers `CHANGED` or `REWORDED`.

`packages/flodd/embed_work.blood` documents orders and codes, `platform/android/device.txt` what an order adds to the manifest, `embed_pictures.blood` the order for a picture. `examples/tasks/web/jobs.js` carries them out in the browser,
`platform/android/java/dev/flodd/Jobs.java` with `jobs.c` on Android.

Native hosts do not call `fl_boxes`, `fl_steps` and `fl_load` themselves; `platform/gpu/flodd_gpu.h` has open, draw and close.

### Linux and macOS

`platform/linux/build.sh [APP]` and `platform/macos/build.sh [APP]` make programs with a window of their own, without a browser inside.
The app does not change. `platform/desktop` is what both share: orders, timers, storage, Tab, scrolling by key and the copy of the
field for input methods. Each system adds its window, its words and pictures, and its screen reader. `platform/flodd_core.h`
names the exports of the core for every host in C.

| | Linux | macOS |
|---|---|---|
| Window, input, clipboard | GTK 4.10 or newer, on Wayland and X11 | AppKit, macOS 15 or newer, Apple chips |
| Drawing | OpenGL ES, or the CPU without it | Metal |
| Network | libsoup 3 | NSURLSession, only `https` |
| Screen reader | AT-SPI, through GTK | NSAccessibility |
| Result, in `out/linux/APP` or `out/macos/APP` | the program `APP`, and `APP.deb` with icon and menu entry | `TITLE.app`, and `APP.zip` to pass on |

- The program holds the fonts and all pictures the app names. The title comes from `flodd.json` or
  `web/manifest.json`, the icon from `web/icon.png`.
- What an app saves lies in the same folder as that of the terminal program, so both show the same data.
- On macOS the build signs only for the Mac it runs on. `SIGN="Developer ID Application: .."` signs for others, which Apple must
  also notarize.
- On Linux a screen reader does not hear what is typed yet, and `ui.test_id` reaches no UI test, because GTK does not pass ids on.
- `device.c` and `device.m`, for sharing, photos and notifications, are only in an app that uses them. They add about 7 KB.
- `DEV=1` builds with checks that say where a trap happened.

### Terminal

`platform/terminal/build.sh [APP]` makes one program that shows an app in a terminal, on macOS and Linux. The app does not change and
cannot ask where it runs: a terminal is a third renderer of the display list, `packages/console/paint.blood`. Texts and known icons
become characters, and the software renderer draws the rest at 2 x 4 dots per cell. An own "font" gives each character the width
of its cells, so the core measures and breaks texts as the terminal shows them.

- The build sets the size of a cell in its copy of `packages/flodd/cells.blood`, 8 x 16 points. From then on paddings, gaps and
  controls take whole cells, and all letters have one size. In other builds the size is 0, and none of this is left.
- Tab, the arrows, Enter and Space work with what the app says to screen readers. The mouse works like on the web. Ctrl+C copies, and
  without a selection it ends the program, as Ctrl+Q does.
- Requests go through `curl`, and what an app saves lies in `~/Library/Application Support/flodd` or `~/.local/share/flodd`.
- An address as the first argument opens the app there, like a link on the web.
- Terminals with octants (Ghostty, kitty, WezTerm) show finer shapes; others get quarters of a cell. `BLOOD_TERM_GLYPHS=octant` forces them.
- Letters of several sizes, small shadows, and film grain are lost. Text in a turned part stays upright.

## Size

An app contains only what its `view` reaches. `examples/hello`, a text and a button, is what every app carries; `flodd build release` finds out what
yours has and leaves the rest out. The examples say it in their `PARTS`.

| | Before | Now |
|---|---|---|
| Android APK of `tasks`, without its two pictures | 1,555 KB | 425 KB |
| Android APK of `hello` | | 283 KB |
| Web: `tasks`, compressed, without fonts and pictures | 200 KB, and 287 KB for the first picture | 132 KB, and 22 KB for the script and the ready-made first picture |
| Web: `hello`, compressed, without them | | 60 KB, and 20 KB for the script and the ready-made first picture |

- Say in `embed.blood` what the app has, and it does not carry the rest: `const PARTS: flodd.Parts = flodd.Parts { icons: true,
  ..flodd.Parts.none() }`. Writing and selecting text is 13 KB of a compressed web app, icons 3 KB, `ui.draw` 3 KB more, pictures 7 KB, `ui.web_image` 3 KB more, `ui.turn` 7 KB,
  `ui.zoom` 4 KB, `translate` for the translation by a browser 1 KB. `flodd.Parts { }` is everything. The web and Android
  builds stop with a message when the app shows a part it left out; `tools/parts.py APP` also names the parts it never shows.
- Emoji and all scripts are 12 KB of each web app and 35 KB of each APK, because any text can contain them.
- `tools/size.sh` compares the working tree with `main`. Run it before a merge. A new widget must not change `hello`.
- A control written over the primitives costs nothing until a view calls it. A new `Kind` or `Cmd`, an `fl_*` export, and
  anything named in a table of all widgets are in every app.
- `tools/costs.py` builds one app per block and shows what each adds to `hello`: a divider or a card 0.1 KB, most controls 0.3 to
  1.4 KB and the part they need, such as icons. `tools/costs.py NAME` does one. A new block gets a line in it.
- What every app reaches keeps to an [`Index`](../packages/flodd/index.blood) or a [`Table`](../packages/flodd/table.blood) instead
  of `Map`, and looks for single bytes with a loop: `str.replace`, `find`, `lines` and `contains` bring 14 KB of code with
  them (uncompressed), `std.text.fold_char` 14 KB, `sin_cos` and `atan2` 9 KB. An app may use them freely.
- Released builds use `--opt z --lto full --strip-blame`. Such a build does not unroll, vectorise or inline by itself, so
  the few loops over pixels in `raster.blood` are written for that. The GPU's frame takes 1 to 3 µs longer than with `--release`,
  a build of 1,000 rows about 15 µs; the CPU renderer is as fast as it was before.
- With the npm packages `binaryen` and `esbuild` on the path, the web build also shrinks the module by an eighth and the
  script by a third. Both are optional.
- `--strip-blame` leaves out where a trap happened. To find one, build without it. On Android, `out/android/mapping.txt`
  translates the Java names in a crash report.
- `tools/font.py FONT.ttf OUT.ttf` makes a font small and made those in `assets/`. It leaves out hinting and glyphs that no
  character reaches, because Flodd reads neither, and stores the same kerning in a third of the space. Those in
  `assets/` have the letters of the European languages that write in Latin ones, 39 KB compressed for both. A word with any other
  letter comes from the system's fonts. An app for Vietnam, say, makes its fonts without `european`, 62 KB.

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
between frames, at most twice a second while something moves, and for the first time after the first picture.
The table is from before pictures and text selection; on the CPU, a small change such as a checkbox now takes about a quarter longer.

### On a phone, next to Flutter

One app, a planner for meals, written in Flodd and in Flutter 3.50.4, on a Nothing Phone 3 with Android 16 in December 2026. One phone and one app,
so take it as a hint:

| Median | Flodd | Flutter |
|---|---|---|
| APK for arm64 | 0.49 MB | 17.8 MB |
| Cold start, `TotalTime` of `am start -W`, 10 runs | 131 ms | 168 ms |
| Start command to the first frame, 10 runs; the runs overlap | 186 ms | 199 ms |
| Memory (PSS) after the start | 41 MB | 101 MB |
| Memory (PSS) after scrolling through 25 photos | 75 MB | 109 MB |

Both scroll smoothly. Flutter has far more widgets, packages, tools and years of use.

## Not there yet

Microsoft Windows, iPhone and iPad, animated pictures. [docs/flutter.md](flutter.md) lists the widgets that are missing.
Of phones, only one Android phone was tried. Safari was not.
