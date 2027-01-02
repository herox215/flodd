<h1 align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/header-dark.webp">
  <img src="docs/art/header-light.webp" alt="Flodd. A cross-platform framework for apps and games, written in Blood." width="640">
</picture>
</h1>

You write one app in [Blood](https://github.com/anomalyco/blood), and it runs on Android, iPhone, the web, macOS, Linux and in the terminal.
[flodd.dev](https://flodd.dev) is such an app.

- **Small**: an app carries only what its screens use. A planner for meals is an Android app of 0.23 MB.
- **Fast**: the build draws the first frame into the page, so a website shows before the app has arrived.
- **Efficient**: when nothing moves, nothing is drawn.
- **Open to agents**: they read the screen by name and role and play it from the command line, as tests do.

## An app

```blood
@derive(Copy, Eq, flodd.Keep) enum Msg { Start, Add }
@derive(flodd.Keep) struct State { count: u64 = 0 }

fn on(mut s: State, move m: Msg, mut _w: flodd.Work<Msg>) {
    match m { .Start => { }, .Add => s.count += 1 }
}

fn view(s: State, mut ui: flodd.Ui<Msg>) {
    ui.column(flodd.Style { gap: 12.0, pad: flodd.Insets.all(24.0) }) { mut ui =>
        ui.text("Count: ${s.count}", flodd.TextStyle { size: 24.0 })
        ui.button("Add one", flodd.Theme.light(), .Add)
    }
}
```

## Start

You need Blood 0.0.30, clang and lld. `flodd setup` finds what is missing and offers to install it.

```sh
git clone https://github.com/herox215/flodd
export PATH="$PWD/flodd:$PATH"
flodd setup
mkdir my_app && cd my_app
flodd create          # asks for the name and the platforms
flodd dev             # opens the app and shows every change that you save
flodd build           # makes the app for its platforms
```

## Read on

- [Guide](docs/guide.md): how each part works, and [measurements](docs/guide.md#on-a-phone-next-to-flutter)
- [Showcase](examples/showcase) and [other examples](examples)
- [Games](docs/guide.md#games) in two and three dimensions, such as [a race](examples/switchback), [a world of blocks](examples/delve) and [a night with 20,000 moths](examples/moths)
- [AGENTS.md](AGENTS.md): how to write an app, for agents and people
- [Coming from Flutter](docs/flutter.md): what is called what, and what is missing

## How far it is

Flodd is early: its interface still changes, and Blood is a pre-alpha. Windows is missing, and iPhone and iPad were tried in the simulator only.

## License

[MIT](LICENSE). Parts of others keep theirs: [Work Sans](assets/WorkSans-OFL.txt) and [EB Garamond](docs/art/fonts/EBGaramond-OFL.txt) the SIL Open Font
License, Google's Material Icons the [Apache License 2.0](assets/MaterialIcons-LICENSE.txt). SQLite is in the public domain.

[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)
