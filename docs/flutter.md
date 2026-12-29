# Flodd and Flutter

What Flutter 3.50 offers in its [widget catalog](https://docs.flutter.dev/ui/widgets) and what Flodd has for it.
The order inside "Missing" is the order in which typical apps need it.

## There

| Flutter | Flodd |
|---|---|
| Row, Column, Stack, Expanded, Spacer | `ui.row`, `ui.column`, `ui.stack`, `Style.grow` |
| Container, Padding, Center, Align, SizedBox, DecoratedBox | fields of `Style` |
| Positioned, Scaffold's floating button place | a `ui.stack` that fills its parent, or `ui.corner` |
| SingleChildScrollView, ListView, ListView.builder | `ui.scroll`, `ui.list` |
| Horizontal ListView, Wrap | `ui.side_scroll`, `ui.wrap` |
| GridView.count, GridView.builder | `ui.grid`, `ui.grid_list` |
| Table | `ui.table`, `ui.cells` |
| Tooltip | `ui.label`; a browser shows the name of a button to a resting mouse |
| Transform, RotatedBox | `ui.turn` with a `Pose`: angle, scale, slant, distance |
| InteractiveViewer | `ui.zoom` with a `Zoom` that the app keeps |
| CustomPaint | `ui.draw`: lines, areas, circles, SVG paths and texts |
| LinearGradient, RadialGradient | `Fade.line`, `Fade.round` for the shapes of `ui.draw`, between two colours |
| AspectRatio, ConstrainedBox | `ui.ratio`, `ui.at_most` |
| SafeArea, MediaQuery | `ui.insets`, `ui.window()` |
| `textAlign`, `maxLines`, `TextOverflow.ellipsis` | `TextStyle.align`, `TextStyle.lines` |
| Text, SelectableText, SelectionArea, TextField | `ui.text`, `ui.selectable`, `ui.selection`, `ui.text_field`, `ui.text_area`; `ui.entry` for the keyboard and passwords |
| Emoji and all scripts | Automatic: the system draws what the font of the app lacks, and each paragraph takes its direction from its first letter |
| `Directionality`, EdgeInsetsDirectional, AlignmentDirectional | `ui.right_to_left` turns the whole layout, or a part of it. `Insets.l` and `.Start` are always the side where it starts |
| SearchBar, Autocomplete, TextFormField's `validator` | `ui.search_field`, `ui.suggestions` with `matches`, `ui.checked_field` |
| Hover of buttons and InkWell, mouse cursors | Automatic for everything that can be tapped; `ui.hover` is its colour |
| TextField's `onSubmitted` | `ui.on_enter` |
| RichText, `Text.rich`, links | `ui.rich` with `Rich` |
| Image, Icon | `ui.image`, `ui.icon` |
| FilledButton, FilledButton.tonal, OutlinedButton, TextButton, disabled | `ui.button`, `ui.tonal_button`, `ui.outlined_button`, `ui.text_button`, `ui.disabled_button` |
| IconButton, FloatingActionButton | `ui.icon_button`, `ui.fab` |
| Checkbox, Switch, Slider, Radio, RadioListTile, SegmentedButton, FilterChip | `ui.checkbox`, `ui.switch`, `ui.slider`, `ui.radio`, `ui.tile` with `ui.radio_mark`, `ui.segment`, `ui.chip` |
| LinearProgressIndicator, CircularProgressIndicator | `ui.progress`, `ui.spinner` |
| Card, Divider, ListTile, ExpansionTile, Badge | `ui.card`, `ui.divider`, `ui.tile`, `ui.expander`, `ui.badge` |
| AppBar, SliverAppBar.large, NavigationBar, NavigationRail, TabBar | `ui.app_bar`, `ui.tall_bar`, `ui.nav_bar`, `ui.nav_rail`, `ui.tabs` |
| NavigationDrawer | `ui.drawer` with `ui.stops` |
| ReorderableListView | `ui.reorder` with `move_item` |
| AlertDialog, BottomSheet, SnackBar, MenuAnchor, PopupMenuButton | `ui.dialog`, `ui.sheet`, `ui.snackbar`, `ui.menu` |
| GestureDetector's `onLongPress`, Dismissible, RefreshIndicator, PageView | `ui.holdable`, `ui.swipe_row`, `ui.refresh`, `ui.pager` with `ui.dots` |
| DatePicker, TimePicker (24 hours) | `ui.date_picker`, `ui.time_picker` |
| Navigator, PopScope | `Routes`, `ui.screens`, `ui.on_back` |
| AnimatedContainer, TweenAnimationBuilder | `ui.animate` |
| ThemeData, Semantics | `Theme`, `ui.label`, `ui.meaning` |
| FutureBuilder, Timer, http, shared_preferences | `Work` |
| sqflite, drift, sqlite3 | `w.query` and `w.change` with a `flodd.Database`, see [Databases](guide.md#databases) |
| The packages share_plus, image_picker, flutter_local_notifications, geolocator, mobile_scanner | `w.share`, `w.share_file`, `w.photo`, `w.notify`, `w.remind`, `w.locate`, `w.locate_exactly`, `w.scan` |

## Missing, in the order of work

Nothing at the moment.

## Topics of their own

| Topic | Recommendation |
|---|---|
| Hot reload | Being worked on. |
| Video, maps | Later, when an app needs them. |
| Keeping the whole state when Android ends the app | With hot reload, since both need the state in bytes. |

## Left out on purpose

| Flutter | Why |
|---|---|
| Cupertino widgets, Material's looks | There is one set of controls. An app changes colours, shapes and sizes in its `Theme`, or writes controls from the same primitives. |
| Elevation and shadows | The theme separates areas by colour and lines, and the renderers stay smaller. |
| InheritedWidget, Provider, StatefulWidget, GlobalKey | One state and one `on` function replace them. |
| Opacity, ClipRRect, Offstage, IndexedStack and other single-purpose widgets | `Style`, `Routes` and an `if` in the view do the same. |
| Stepper, DataTable, CarouselView | Rare, and an app builds them from rows and lists. |
