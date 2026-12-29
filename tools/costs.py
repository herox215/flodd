#!/usr/bin/env python3
"""Shows what each building block adds to the smallest app: tools/costs.py [NAME...]

Each line is the example `hello` with one more block: bytes of compressed WebAssembly beyond `hello`
itself, and then before compression. Blocks share code, so an app with several pays less than their
sum. A new block gets a line in BLOCKS."""
import concurrent.futures
import gzip
import os
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "out" / "costs"
STYLE = "flodd.Style { w: .Fill, h: .Px(90.0) }"
FONT = "flodd.TextStyle { color: th.text }"
EMPTY = "{ mut _ui => () }"
WORDS = '{ mut ui => ui.text("Text", ' + FONT + ") }"
CELL = '{ mut ui, _i => ui.text("Text", ' + FONT + ") }"
STOPS = 'let stops = [flodd.Stop { icon: flodd.icons.ADD, label: "One" }, flodd.Stop { icon: flodd.icons.HOME, label: "Two", count: 3 }]\n'
BLOCKS = {
    "stack": f"ui.stack({STYLE}) {WORDS}",
    "scroll": f"ui.scroll({STYLE}) {WORDS}",
    "side_scroll": f"ui.side_scroll({STYLE}) {WORDS}",
    "memo": f"ui.memo(1, {STYLE}) {WORDS}",
    "list": f"ui.list(1000, 40.0, {STYLE}) {CELL}",
    "feed": f"ui.feed(1000, flodd.Feed {{ }}, {STYLE}) {CELL}",
    "theme_from": 'ui.stack(flodd.Style { bg: flodd.Theme.from(flodd.Color.hex(0x0b6e4f), false).page }) { mut _ui => () }',
    "raised": f"ui.raised(4.0, {STYLE}) {WORDS}",
    "shaded": f"ui.shaded(flodd.Shade {{ to: flodd.CLEAR }}, {STYLE}) {WORDS}",
    "map": f"ui.map(flodd.MapView {{ }}, flodd.MapTiles {{ }}, th, {STYLE}, {{ _ => .Start }}) {{ mut ui => ui.pin(flodd.MapView {{ }}, 48.0, 11.0) {WORDS} }}",
    "moving_image": f'ui.moving_image("https://a.b/c.gif", {STYLE})',
    "video": f'ui.video("https://a.b/c.mp4", {STYLE})',
    "markdown": 'ui.markdown("# Text", th) { _ => .Start }',
    "chart": f'ui.chart(flodd.Chart {{ names: ["One", "Two"], series: [flodd.Series {{ name: "Text", values: [1.0, 2.0] }}] }}, .None, th, {STYLE}) {{ i => Msg.At(i) }}',
    "ring_chart": f"ui.ring_chart([(1.0, th.accent), (2.0, th.muted)], 90.0) {WORDS}",
    "steps": 'ui.steps(["One", "Two"], 0, th) { i => Msg.At(i) }',
    "animated_list": f"ui.animated_list([1, 2], {STYLE}) {CELL}",
    "cross_fade": f"ui.cross_fade(s.count, {STYLE}) {WORDS}",
    "hero": f"ui.hero(1, {STYLE}) {WORDS}; ui.flight {{ mut ui, _i => ui.text(\"Text\", flodd.TextStyle {{ }}) }}",
    "italic": f'ui.text("Text", {FONT}.italic())',
    "underlined": f'ui.text("Text", {FONT}.underlined())',
    "on_show": "ui.on_show(.Start)",
    "show": "ui.show(1)",
    "touch": f"ui.touch({STYLE}, {{ f => Msg.Part(f.x) }}) {WORDS}",
    "draggable": f"ui.draggable(flodd.Drag {{ }}, 1, {STYLE}, .Add, {{ d => Msg.Part(d.x) }}) {WORDS}",
    "drop_zone": f"ui.drop_zone(flodd.Drag {{ }}, {STYLE}, {{ i => Msg.At(i) }}) {CELL}",
    "carried": f"ui.carried(flodd.Drag {{ }}) {CELL}",
    "system_look": "if ui.is_dark() { ui.text(ui.language(), flodd.TextStyle { size: 9.0 * ui.text_scale() }) }",
    "dates": 'ui.text(flodd.Day { year: 2026, month: 12, day: 28 }.plus(7).written("DE"), flodd.TextStyle { })',
    "number_text": 'ui.text(flodd.number_text(1234.5, 2, "DE"), flodd.TextStyle { })',
    "selectable": f'ui.selectable("Text", {FONT}, {STYLE})',
    "selection": f"ui.selection({STYLE}) {WORDS}",
    "rich": f'let rich = flodd.Rich.new(); rich.add("Text", {FONT}); rich.link("Text", {FONT}, 1); ui.rich(rich, {FONT}, {STYLE}) {{ i => Msg.At(i) }}',
    "draw": 'ui.draw(90.0, 90.0) { mut d => d.line([(5.0, 80.0), (45.0, 9.0), (85.0, 80.0)], 3.0, th.accent) }',
    "draw_text": 'ui.draw(90.0, 90.0) { mut d => d.text("Text", 45.0, 45.0, flodd.TextStyle { color: th.text }) }',
    "draw_fade": 'ui.draw(90.0, 90.0) { mut d => d.circle(45.0, 45.0, 40.0, th.accent, flodd.Fade.round(45.0, 45.0, 40.0, flodd.CLEAR)) }',
    "turn": f"ui.turn(flodd.Pose {{ degrees: 30.0 }}, {STYLE}) {WORDS}",
    "zoom": f"ui.zoom(flodd.Zoom {{ }}, 4.0, {STYLE}, {{ z => Msg.Part(z.scale) }}) {WORDS}",
    "wrap": f"ui.wrap({STYLE}) {WORDS}",
    "ratio": f"ui.ratio(1.5, {STYLE}) {WORDS}",
    "at_most": f"ui.at_most(300.0) {WORDS}",
    "grid": f"ui.grid(9, 3, 4.0) {CELL}",
    "grid_list": f"ui.grid_list(900, 3, 40.0, 4.0, {STYLE}) {CELL}",
    "section_feed": f'ui.section_feed(9, flodd.Feed {{ }}, {STYLE}, {{ i => i / 3 * 3 }}) {CELL.replace("_i", "_i")}',
    "table": 'ui.table(["One", "Two"], [1.0, 2.0], 3, th) ' + CELL.replace("_i", "_row, _col"),
    "page": f'ui.page("Text", .Some(.Add), th) {WORDS}',
    "card": f"ui.card(th) {WORDS}",
    "divider": "ui.divider(th)",
    "image": f'ui.image("photo.jpg", flodd.ImageStyle {{ }}, {STYLE})',
    "icon": "ui.icon(flodd.icons.ADD, 24.0, th.text)",
    "icon_button": "ui.icon_button(flodd.icons.ADD, th.text, .Add)",
    "mark": "ui.mark(48.0, th)",
    "tonal_button": 'ui.tonal_button("Text", th, .Add)',
    "outlined_button": 'ui.outlined_button("Text", th, .Add)',
    "text_button": 'ui.text_button("Text", th, .Add)',
    "disabled_button": 'ui.disabled_button("Text", th)',
    "fab": 'ui.corner(16.0) { mut ui => ui.fab(flodd.icons.ADD, "Text", th, .Add) }',
    "switch": "ui.switch(s.on, th, .Add)",
    "checkbox": "ui.checkbox(s.on, th, .Add)",
    "radio": "ui.radio(s.on, th, .Add)",
    "chip": 'ui.chip("Text", s.on, th, .Add)',
    "segment": 'ui.segment("Text", s.on, th, .Add)',
    "badge": "ui.badge(s.count, th)",
    "slider": "ui.slider(0.5, th) { v => Msg.Part(v) }",
    "range_slider": 'ui.range_slider(0.2, 0.5, ("One", "Two"), th) { _a, b => Msg.Part(b) }',
    "sort_heads": 'ui.sort_heads(["One", "Two"], [1.0, 2.0], flodd.Sorted { down: s.on }, th) { _to => Msg.Add }',
    "progress": "ui.progress(0.5, th)",
    "spinner": "ui.spinner(th)",
    "animate": 'let _ = ui.animate("a", if s.on { 1.0 } else { 0.0 }, 200.0)',
    "text_field": 'ui.text_field(s.text, "Hint", th) { t => Msg.Text(t.clone()) }',
    "text_area": 'ui.text_area(s.text, "Hint", th, 2, 5) { t => Msg.Text(t.clone()) }',
    "search_field": 'ui.search_field(s.text, "Hint", "Clear", th) { t => Msg.Text(t.clone()) }',
    "suggestions": 'ui.suggestions(flodd.matches(["One", "Two"], s.text, 4), th) { i => Msg.At(i) }',
    "checked_field": 'ui.checked_field(s.text, "Hint", "Wrong", th) { t => Msg.Text(t.clone()) }',
    "tile": f'ui.tile(flodd.Tile {{ title: "Text", detail: "More" }}, th, .Add) {EMPTY}',
    "expander": f'ui.expander("Text", s.on, th, .Add) {WORDS}',
    "app_bar": f'ui.app_bar("Text", .Some(.Add), th) {EMPTY}',
    "tall_bar": f'ui.tall_bar("Text", .Some(.Add), th, {EMPTY}) {{ mut ui, top => ui.scroll(flodd.Style {{ w: .Fill, h: .Fill, pad: flodd.Insets {{ l: 0.0, t: top, r: 0.0, b: 0.0 }} }}) {WORDS} }}',
    "nav_bar": STOPS + "ui.nav_bar(stops, 0, th) { i => Msg.At(i) }",
    "nav_rail": STOPS + "ui.nav_rail(stops, 0, th) { i => Msg.At(i) }",
    "tabs": 'ui.tabs(["One", "Two"], 0, th) { i => Msg.At(i) }',
    "holdable": f"ui.holdable({STYLE}, .Add, .Start) {WORDS}",
    "swipe_row": f"ui.swipe_row({WORDS}) {WORDS}",
    "pager": f"ui.pager(3, s.count, {STYLE}, {{ i => Msg.At(i) }}) {CELL}",
    "dots": "ui.dots(3, s.count, th)",
    "refresh": f"ui.refresh(s.on, th, .Add) {WORDS}",
    "reorder": 'ui.reorder(3, 40.0, th, { i => i }, { _i => "Move" }, { a, _b => Msg.At(a) }) ' + CELL,
    "screens": f"ui.screens(flodd.Routes.new(s.count), th.page, .Add) {CELL}",
    "dialog": f"ui.dialog(s.on, th, .Add) {WORDS}",
    "sheet": f"ui.sheet(s.on, th, .Add) {WORDS}",
    "drawer": f"ui.drawer(s.on, th, .Add) {WORDS}",
    "menu": 'ui.menu(s.on, th, .Add) { mut ui => ui.menu_item("Text", .None, th, .Add) }',
    "snackbar": f'ui.snackbar(s.on, "Text", 0.0, th) {EMPTY}',
    "date_picker": "ui.date_picker(flodd.Dates { shown: flodd.Day { year: 2026, month: 12, day: 28 } }, flodd.DateWords.english(), th) { _d => Msg.Add }",
    "time_picker": 'ui.time_picker(flodd.Time { hour: 9 }, 5, "Hour", "Minute", th) { _t => Msg.Add }',
}
# Orders of packages/flodd/device.blood, which stand in `on` instead. Their part of the host is not in these numbers.
NOTE = 'flodd.Note { tag: "a", title: "Text", text: "More", address: "b" }'
ORDERS = {
    "share": 'w.share(flodd.Share { text: "Text", url: "https://a.b" }, .Start)',
    "share_file": 'w.share_file("a.txt", "text/plain", std.bytes.of_str("Text"), .Start)',
    "photo": "w.photo(.Camera, .Start)",
    "notify": f"w.notify({NOTE}, .Start)",
    "remind": f"w.remind({NOTE}, .At(flodd.Day {{ year: 2026, month: 12, day: 28 }}, flodd.Time {{ hour: 9 }}), .Start)",
    "locate": "w.locate(.Start)",
    "locate_exactly": "w.locate_exactly(.Start)",
    "scan": "w.scan(flodd.Scan { }, .Start)",
    "pick_file": 'w.pick_file(".csv", .Start)',
    "copy_text": 'w.copy_text("Text")',
    "buzz": "w.buzz(.Tick)",
    "full_screen": "w.full_screen(.On)",
    "stay_awake": "w.stay_awake(true)",
    "play": 'w.play(flodd.Sound { url: "a.mp3" }, .Start)',
    "shortcuts": 'w.shortcuts(["Mod+K"], .Start)',
    "when_back": "w.when_back(.Start)",
    "when_online": "w.when_online(.Start)",
    "keep_secret": 'w.keep_secret("a", s.text, .Start)',
    "secret": 'w.secret("a", .Start)',
    "confirm_person": 'w.confirm_person("Text", .Start)',
    "sign_in": 'w.sign_in(flodd.SignIn { url: "https://a.b?r={back}" }, .Start)',
    "param": 'match move w.reply() { .Ok(r) => if r.param("code") is .Some(_) { 1u32 } else { 0u32 }, .Err(_) => 0 }',
    "text": 'match move w.reply() { .Ok(r) => r.text().len(), .Err(_) => 0 }',
    "page_says": "w.page_says(.Start)",
    "tell_page": 'w.tell_page("https://a.b", "Text")',
    "record": "w.record(1000.0, .Start)",
    "stream": '{ let one = w.stream(flodd.Request { url: "https://a.b" }, .Start); match one.hear(mut w, .Start) { .Text(t) => t.len(), _ => 0 } }',
    "upload": '{ let all = flodd.Upload { }; all.text("a", s.text); all.file("b", "c.jpg", "image/jpeg", [1]); w.fetch(move all.request("https://a.b"), .Start) }',
    "events": '{ let all = flodd.Events { }; all.take(s.text).len() }',
    "connect": 'match move w.hear(w.connect("wss://a.b", .Start), .Start) { .Text(t) => t.len(), _ => 0 }',
}
# What a block needs from `flodd.Parts`, tried from the first to the last. An app says it in its embed.blood.
PARTS = {name: "icons" for name in """icon icon_button mark tonal_button fab checkbox app_bar tall_bar nav_bar nav_rail
    search_field expander date_picker reorder refresh chip""".split()}
PARTS |= {name: "icons drawing" for name in "draw draw_text draw_fade".split()}
PARTS |= {name: "texts" for name in "text_field text_area suggestions checked_field selectable selection".split()}
PARTS |= {"search_field": "icons texts", "image": "pictures", "turn": "turn", "zoom": "zoom", "draggable": "carry", "raised": "shadows", "shaded": "shadows", "video": "views", "map": "zoom web pictures icons"}
APP = """namespace hello

@derive(Eq, flodd.Keep) enum Msg { Start, Add, At(u64), Part(f32), Text(str) }

@derive(flodd.Keep) struct State { count: u64 = 0, on: bool = false, text: str = "" }

fn on(mut s: State, move m: Msg, mut w: flodd.Work<Msg>) {
    match move m { .Start => { }, .Add => { s.on = !s.on; ORDER }, .At(i) => s.count = i, .Part(v) => s.on = v > 0.5, .Text(t) => s.text = t }
}

fn view(s: State, mut ui: flodd.Ui<Msg>) {
    let th = flodd.Theme.light()
    ui.column(flodd.Style { w: .Fill, h: .Fill, gap: 12.0, pad: flodd.Insets.all(24.0), bg: th.page }) { mut ui =>
        ui.text("Count: ${s.count}", flodd.TextStyle { size: 24.0, color: th.text })
        ui.button("Add one", th, .Add)
BLOCK
    }
}
"""


def size(name):
    """Bytes of the app with this block, compressed and not."""
    space = OUT / (name or "hello")
    shutil.rmtree(space, ignore_errors=True)
    (space / "examples").mkdir(parents=True)
    shutil.copytree(ROOT / "packages", space / "packages")
    for file in ("workspace.blood", "package.lock"):
        shutil.copy(ROOT / file, space)
    shutil.copytree(ROOT / "examples" / "hello", space / "examples" / "hello")
    (space / "examples" / "hello" / "hello.blood").write_text(APP.replace("BLOCK", BLOCKS.get(name, "")).replace("ORDER", "let _ = " + ORDERS.get(name, "w.after(9.0, .Start)")))
    if name in PARTS:
        embed = space / "examples" / "hello" / "embed.blood"
        embed.write_text(embed.read_text().replace("Parts { ..", "Parts { " + "".join(p + ": true, " for p in PARTS[name].split()) + ".."))
    command = "blood build hello --opt z --lto full --strip-blame --target wasm32-unknown-unknown --emit cdylib -o app.wasm"
    built = subprocess.run(command.split(), cwd=space, capture_output=True, text=True)
    if built.returncode:
        sys.exit(f"{name}: {built.stdout}{built.stderr}")
    code = (space / "app.wasm").read_bytes()
    return len(gzip.compress(code, 9, mtime=0)), len(code)


def main(names):
    with concurrent.futures.ThreadPoolExecutor(os.cpu_count()) as pool:
        sizes = dict(zip(["", *names], pool.map(size, ["", *names])))
    small, raw = sizes.pop("")
    print(f"{'hello':16} {small:7} {raw:7}")
    for name, (a, b) in sorted(sizes.items(), key=lambda s: -s[1][0]):
        print(f"{name:16} {a - small:+7} {b - raw:+7}")


if __name__ == "__main__":
    unknown = set(sys.argv[1:]) - set(BLOCKS) - set(ORDERS)
    if unknown:
        sys.exit(f"No such block: {', '.join(sorted(unknown))}\n\n{__doc__}")
    main(sys.argv[1:] or [*BLOCKS, *ORDERS])
