<h1 align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/header-dark.webp">
  <img src="docs/art/header-light.webp" alt="Flodd. Apps written in Blood." width="100%">
</picture>
</h1>

<img src="docs/art/initial-o.webp" alt="O" align="left" width="72">ne code for Android, iPhone, the web, macOS, Linux and the terminal, written in
[Blood](https://github.com/anomalyco/blood). An app carries only the parts that it shows, so it stays small.
<br clear="left">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/facts-dark.webp">
  <img src="docs/art/facts-light.webp" alt="Flodd next to Flutter: 78 times smaller on Android, 0.23 MB and 17.8 MB. Website 11 times smaller, 0.18 MB and 2.0 MB. 2.5 times less memory, 41 MB and 101 MB." width="100%">
</picture>

<sub>One app, built with Flodd and with Flutter 3.50.4, December 2026. [How this was measured](docs/guide.md#on-a-phone-next-to-flutter)</sub>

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

## Start

You need Blood 0.0.28, clang and lld. `flodd setup` finds what is missing and offers to install it, also for Android. In this folder:

```sh
export PATH="$PWD:$PATH"
flodd setup           # once, leads through everything that is missing
mkdir ../my_app && cd ../my_app
flodd create          # asks for the name and the platforms
flodd dev             # opens the app and shows every change that you save
flodd build           # makes the app for its platforms
```

<img src="docs/art/dev.webp" alt="A recording: flodd create makes an app, flodd dev shows it in the browser. Two saved changes show in under a second, and the count stays." width="100%">

<sub>A real recording. The wait for the first build, 17 seconds here, is cut out.</sub>

## Read on

- [Showcase](examples/showcase): most of what Flodd has, in one app. 3D, games, effects and more are in [other examples](examples)
- [Guide](docs/guide.md): how each part works, and all measurements
- [Flodd and Flutter](docs/flutter.md): what is called what, and what is missing
- [AGENTS.md](AGENTS.md): how to write an app, for agents and people

## How far it is

Flodd is early. Its interface still changes, and Blood is a pre-alpha. Windows is missing. iPhone and iPad run in the simulator, but no real one
was tried, only one Android phone was, and Safari was not. Flutter has far more widgets, packages and years of use.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/tail-dark.webp">
  <img src="docs/art/tail-light.webp" alt="" width="260">
</picture>
</p>

<sub>[MIT](LICENSE). Parts of others keep theirs: Work Sans under the [SIL Open Font License](assets/WorkSans-OFL.txt), and so the old types in
the pictures, [IM Fell](docs/art/fonts/IMFell-OFL.txt) and [EB Garamond](docs/art/fonts/EBGaramond-OFL.txt). Google's Material Icons are under the
[Apache License 2.0](assets/MaterialIcons-LICENSE.txt), and SQLite is in the public domain.</sub>
