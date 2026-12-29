<img src="docs/art/banner.webp" alt="Flodd. The idea of Flutter, in a fraction of the size." width="100%">

# Flodd

One code for Android, the web, macOS, Linux and the terminal. Flodd is Flutter's idea, built anew in
[Blood](https://github.com/anomalyco/blood). An app carries only the parts that it shows.

<img src="docs/art/versus.png" alt="Flodd next to Flutter: Android app 0.23 MB and 17.8 MB, website 0.18 MB and 2.0 MB, memory 41 MB and 101 MB, cold start 131 ms and 168 ms." width="100%">

<sub>The same app in Flodd and in Flutter 3.50.4, December 2026. Memory and start are from one Nothing Phone 3. [How this was measured](docs/guide.md#on-a-phone-next-to-flutter)</sub>

## Save, and see it

<img src="docs/art/dev.webp" alt="A recording: flodd create makes an app, flodd dev shows it in the browser. Two saved changes show in under a second, and the count stays." width="100%">

<sub>A real recording. The wait for the first build, 17 seconds here, is cut out.</sub>

<img src="docs/art/apps.webp" alt="A planner for meals, made with Flodd: a search with pictures, a recipe and the plan of a week." width="100%">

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

## Start

You need Python 3, lld and Blood 0.0.25, which `tools/install/install.sh` in [Blood's repository](https://github.com/anomalyco/blood) installs. Then, in
this folder:

```sh
export PATH="$PWD:$PATH"
mkdir ../my_app && cd ../my_app
flodd create          # asks for the name and the platforms
flodd dev             # opens the app in the browser and shows every change that you save
flodd build           # makes the app for its platforms
```

`flodd` says what is missing for a platform, such as the Android SDK.

## Read on

- [examples/showcase](examples/showcase): everything that Flodd has, in one app to try by hand
- [The guide](docs/guide.md): screens, network, databases, pictures, controls, platforms, size and measurements
- [Flodd and Flutter](docs/flutter.md): what is called what, and what is missing
- [AGENTS.md](AGENTS.md): the short guide to write an app, for agents and people

## How far it is

Flodd is early. Its interface still changes, and Blood itself is a pre-alpha. iPhone and Windows are missing, only one Android phone was tried,
and Safari was not. Flutter has far more widgets, packages and years of use.

## Licence

[MIT](LICENSE). Parts of others keep theirs: the fonts are Work Sans under the [SIL Open Font License](assets/WorkSans-OFL.txt), the icons are
Google's Material Icons under the [Apache License 2.0](assets/MaterialIcons-LICENSE.txt), and SQLite is in the public domain.
