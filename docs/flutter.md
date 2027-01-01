# Flodd and Flutter

What Flutter 3.50 offers in its [widget catalog](https://docs.flutter.dev/ui/widgets) and what Flodd has for it. `flodd api NAME` finds
the line of a name in these tables, such as `flodd api GridView.builder`.

## There

| Flutter | Flodd |
|---|---|
| Row, Column, Stack, Expanded, Spacer | `ui.row`, `ui.column`, `ui.stack`, `Style.grow` |
| Container, Padding, Center, Align, SizedBox, DecoratedBox | fields of `Style` |
| Positioned, FloatingActionButton's place | a `ui.stack` that fills its parent, or `ui.corner` |
| SingleChildScrollView, ListView, ListView.builder | `ui.scroll`, `ui.list` |
| ListView.builder with rows of any height, `reverse`, ScrollController, infinite_scroll_pagination, scrollable_positioned_list | `ui.feed`, `ui.on_show` |
| `Scrollable.ensureVisible`, FocusNode's `requestFocus` | `ui.show`, `ui.focus` |
| Flow, `Scrollable.of(context).position` for a parallax | `ui.passing`, which tells a part where it stands in the window |
| Scrollbar | Automatic for a mouse |
| GestureDetector's `onPanStart` and the like, Listener | `ui.touch` |
| Draggable, LongPressDraggable, DragTarget | `ui.draggable`, `ui.drop_zone`, `ui.carried` |
| SliverPersistentHeader, the package sticky_headers | `ui.section_feed` |
| Horizontal ListView, Wrap | `ui.side_scroll`, `ui.wrap` |
| GridView.count, GridView.builder | `ui.grid`, `ui.grid_list` |
| Table | `ui.table`, `ui.cells` |
| DataTable with `sortColumnIndex` | `ui.sort_heads` above `ui.cells`, with a `flodd.Sorted` |
| RangeSlider | `ui.range_slider` |
| `http.MultipartRequest` | `flodd.Upload` |
| Tooltip | `ui.tip`; for a button in a browser `ui.label` is enough |
| MouseRegion | `ui.hoverable` for coming and going, `ui.mouse` for where it is |
| OverlayPortal, CompositedTransformFollower | `ui.float` |
| Transform, RotatedBox, `Matrix4.setEntry` for depth | `ui.turn` with a `Pose`: angle, scale, slant, distance, and `turn_x`, `turn_y` with `eye` for depth |
| The packages flutter_scene, model_viewer_plus and three_js | `ui.space` with blocks, balls, models and figures that move from .glb files, shadows, pictures on surfaces, a sky, metal, lamps, a mirror, a glow, dust and sparks; without bumps |
| Packages for confetti and particles | `ui.particles`, in a `ui.space` `g.spray` |
| The package lottie | `ui.lottie`, from `flodd lottie FILE` |
| FragmentProgram, FragmentShader, the package flutter_shaders | `ui.effect`, from `flodd effect FILE.frag`; with a `sampler2D` (`setImageSampler`) `ui.picture_effect` |
| InteractiveViewer | `ui.zoom` with a `Zoom` that the app keeps |
| KeyboardListener, HardwareKeyboard, Ticker, gamepads, the package flame | `w.hold` for held keys and gamepads, `ui.every_frame`, `ui.touches`, `ui.stick`, `ui.trigger`, `Walls`, see "Games" in the guide |
| The package pointer_lock | `w.catch_mouse` |
| CustomPaint | `ui.draw`: lines, areas, circles, SVG paths and texts |
| LinearGradient, RadialGradient | `Fade.line`, `Fade.round` for the shapes of `ui.draw`, between two colours |
| `BorderRadius.only`, `Border` with four sides, SweepGradient, `BoxShadow` with colour and spread | `ui.look` with `Corners`, `Edges`, `Gradient` and `Shadow`; dashed borders and shadows inside as well |
| BackdropFilter with a blur | `Look.frosted` |
| ClipOval, ClipRRect, ClipPath | `ui.clip` |
| BlendMode, ShaderMask, ColorFiltered | `ui.blend`, with the 16 ways of Figma and CSS and `.Plus` |
| `fontFamily`, `fontWeight`, `letterSpacing`, the fonts in pubspec.yaml | `font.family(..)`, `TextStyle.weight`, `TextStyle.spacing`, `"fonts"` in `flodd.json`; no variable fonts |
| AspectRatio, ConstrainedBox | `ui.ratio`, `ui.at_most` |
| Scaffold, CustomScrollView | `ui.page` |
| TextTheme | `th.title()`, `th.heading()`, `th.body()`, `th.note()` |
| SafeArea, MediaQuery | `ui.safe(pad)`, `ui.insets`, `ui.window()` |
| LayoutBuilder | `ui.room`; its body gets the width and height it has room for |
| `textAlign`, `TextAlign.justify`, `maxLines`, `TextOverflow.ellipsis` | `TextStyle.align`, `font.justified()`, `TextStyle.lines` |
| Text, SelectableText, SelectionArea, TextField | `ui.text`, `ui.selectable`, `ui.selection`, `ui.text_field`, `ui.text_area`; `ui.entry` for the keyboard and passwords |
| `inputFormatters`, TextInputFormatter | `on` writes the text as it shall look; the caret stays behind what was typed |
| AutofillGroup, `autofillHints` | `ui.entry` with `.User`, `.Mail`, `.Password`, `.NewPassword`, `.Phone` or `.Code` |
| Emoji and all scripts | Automatic: the system draws what the font of the app lacks, and each paragraph takes its direction from its first letter |
| `Directionality`, EdgeInsetsDirectional, AlignmentDirectional | `ui.right_to_left` turns the whole layout, or a part of it. `Insets.l` and `.Start` are always the side where it starts |
| SearchBar, Autocomplete, TextFormField's `validator` | `ui.search_field`, `ui.suggestions` with `matches`, `ui.checked_field` |
| Hover of buttons and InkWell, mouse cursors | Automatic for everything that can be tapped; `ui.hover` is its colour |
| TextField's `onSubmitted` | `ui.on_enter` |
| `FontStyle.italic`, `TextDecoration.underline`, `TextDecoration.lineThrough` | `font.italic()`, `font.underlined()`, `font.crossed()` |
| RichText, `Text.rich`, links | `ui.rich` with `Rich` |
| Image, Icon | `ui.image`, `ui.icon` |
| `Image.network`, the package cached_network_image | `ui.web_image` |
| The packages flutter_svg and vector_graphics | `ui.image("logo.svg", ..)`, `w.add_svg` |
| FilledButton, ElevatedButton, FilledButton.tonal, OutlinedButton, TextButton, disabled | `ui.button`, `ui.tonal_button`, `ui.outlined_button`, `ui.text_button`, `ui.disabled_button` |
| IconButton, FloatingActionButton | `ui.icon_button`, `ui.fab` |
| Checkbox, Switch, Slider, Radio, RadioListTile, SegmentedButton, FilterChip | `ui.checkbox`, `ui.switch`, `ui.slider`, `ui.radio`, `ui.tile` with `ui.radio_mark`, `ui.segments`, `ui.chip` |
| LinearProgressIndicator, CircularProgressIndicator | `ui.progress`, `ui.spinner` |
| Card, Divider, ListTile, ExpansionTile, Badge | `ui.card`, `ui.divider`, `ui.tile`, `ui.expander`, `ui.badge` |
| AppBar, SliverAppBar.large, NavigationBar, BottomNavigationBar, NavigationRail, TabBar | `ui.app_bar`, `ui.tall_bar`, `ui.nav_bar`, `ui.nav_rail`, `ui.tabs` |
| NavigationDrawer, Drawer | `ui.drawer` with `ui.stops` |
| ReorderableListView | `ui.reorder` with `move_item` |
| AlertDialog, SimpleDialog, BottomSheet, SnackBar | `ui.dialog`, `ui.sheet`, `ui.snackbar` |
| MenuAnchor, PopupMenuButton, DropdownButton, DropdownMenu | `ui.menu` with `ui.menu_item`, and `ui.menu_choice` for one of several choices |
| GestureDetector's `onLongPress`, Dismissible, RefreshIndicator, PageView | `ui.holdable`, `ui.swipe_row`, `ui.refresh`, `ui.pager` with `ui.dots` |
| DatePicker, TimePicker | `ui.date_picker`, `ui.time_picker`, `ui.time_picker_12` |
| Navigator, PopScope | `Routes`, `ui.screens`, `ui.on_back` |
| AnimatedContainer, TweenAnimationBuilder | `ui.animate` |
| AnimatedList, AnimatedSwitcher, AnimatedSize | `ui.animated_list`, `ui.cross_fade` |
| `SystemChrome.setEnabledSystemUIMode` and `setPreferredOrientations` | `w.full_screen` |
| Hero | `ui.hero` with `ui.flight` |
| `ThemeMode.system`, `MediaQuery.platformBrightnessOf`, `textScalerOf`, `highContrastOf`, `disableAnimationsOf`, `Localizations.localeOf` | `ui.theme`, `ui.is_dark`, `ui.text_scale`, `ui.wants_contrast`, `ui.is_still`, `ui.language`, `ui.region` |
| The package intl's DateFormat and NumberFormat, `DateTime.add` and `difference`, `Uri.encodeComponent` | `Day.written`, `Time.written`, `number_text`, `Day.plus`, `Day.plus_months`, `Day.since`, `url_part` |
| ThemeData, Semantics | `Theme`, `ui.label`, `ui.meaning`, `ui.needed`, `ui.wrong`, `ui.opens` |
| `SemanticsRole`, `SemanticsService.announce`, `customSemanticsActions` | the roles of `ui.meaning`: `.Tabs`, `.Menu`, `.Choices`, `.Table`, `.Main`, `.Navigation`, `.Alert`, `.Actions` |
| `ThemeData.highContrastTheme` of MaterialApp | `th.with_contrast(on)`, which `ui.theme` and `ui.fitted` do |
| FutureBuilder, StreamBuilder, Timer, http, shared_preferences | `Work` |
| The package url_launcher | `w.open` |
| `compute`, `Isolate.run` | `w.compute`, on the web too: a worker of the browser runs it |
| sqflite, drift, sqlite3 | `w.query` and `w.change` with a `flodd.Database`, see [Databases](guide.md#databases) |
| The packages share_plus, image_picker, flutter_local_notifications, geolocator, mobile_scanner | `w.share`, `w.share_file`, `w.photo`, `w.notify`, `w.remind`, `w.locate`, `w.locate_exactly`, `w.scan` |
| Cupertino widgets, CupertinoButton, CupertinoSwitch, CupertinoSlider, CupertinoTabBar, CupertinoNavigationBar, CupertinoAlertDialog, Material 3 | `flodd.Kit.apple` and `flodd.Kit.material` have the same calls, such as `look.switch`; `flodd.Kit.material_from` and `flodd.Kit.apple_from` take a colour |
| The packages flutter_map and google_maps_flutter | `ui.map` with `ui.pin`, from any server of tiles; `ui.map3d` turns and tilts and has buildings, and `w.keep_pictures` keeps a map for offline |
| Material elevation | `ui.raised(height, style)`; any other BoxShadow is `ui.look` |
| `BoxDecoration.gradient` | `ui.shaded(flodd.Shade { to: color }, style)`, downwards or across; any other is `ui.look` |
| `Image.network` with a GIF | `ui.moving_image` |
| The packages video_player and webview_flutter | `ui.video`, `ui.web_page`, with `w.page_says` and `w.tell_page` for JavaScriptChannel |
| The packages flutter_markdown and fl_chart, Stepper | `ui.markdown`; `ui.chart`, `ui.chart_key`, `ui.ring_chart`; `ui.steps` |
| `http.Client.send` with a StreamedResponse, server-sent events | `w.stream` with `Stream.hear`, `flodd.Events` |
| Deep links, the package app_links | `"links"` in `flodd.json`, with `w.visit` |
| ColorScheme.fromSeed | `Theme.from(color, ui.is_dark())`, or `flodd.Kit.material_from` for the look of Material |
| Clipboard, HapticFeedback, Shortcuts and CallbackShortcuts, AppLifecycleListener | `w.copy_text`, `w.buzz`, `w.shortcuts`, `w.when_back` |
| `usePathUrlStrategy`, the packages meta_seo and seo | `web/paths` for real paths, and `"site"`, `"languages"` and `"unlisted"` in `flodd.json`, see "Found by search engines" in the guide |
| `web/manifest.json`, `flutter_service_worker.js` and the package pwa_install | Made by the build; `"offline": true` in `flodd.json` for a start without a network, see "Install as an app" in the guide |
| AndroidView, PlatformViewLink, HtmlElementView | `ui.native_view` on Android and the web, see "Code of your own for a platform" in the guide |
| Platform channels, plugins and their libraries from Maven | `w.call`, with Java or Kotlin in `android/`, JavaScript in `web/` and Objective-C in `ios/`, see "Code of your own for a platform" in the guide |
| The packages sensors_plus (`gyroscopeEventStream`, `accelerometerEventStream`) and flutter_compass (`FlutterCompass`) | `sensors.gyroscope` in degrees a second instead of radians, `sensors.accelerometer`, `sensors.compass`, with Flodd's package `sensors` |
| pub.dev, `flutter pub add` | A line in `package.blood` for a package of Flodd, a folder in `packages/` for any other, see "Packages" in the guide; there is no place yet that lists them |
| The package flutter_blue_plus | `w.find_bluetooth`, `w.read_bluetooth`, `w.write_bluetooth`, `w.follow_bluetooth`, on Android and in Chrome |
| The packages firebase_messaging and in_app_purchase | `w.push_on`, `w.hear_pushes`, without Firebase; `w.products`, `w.buy`, `w.purchases`, `w.finish_purchase`, on Android |
| The packages file_picker, audioplayers, web_socket_channel, wakelock_plus, connectivity_plus | `w.pick_file`, `w.play`, `w.connect` with `w.hear` and `w.say`, `w.stay_awake`, `w.when_online` |
| The packages flutter_secure_storage, local_auth, flutter_web_auth_2, record | `w.keep_secret` with `w.secret` and `w.forget_secret`, `w.confirm_person`, `w.sign_in`, `w.record` with `w.finish_recording` |

## Tools

| Flutter | Flodd |
|---|---|
| Hot reload, `flutter run` | `flodd dev`, in the browser, on Android, macOS, Linux and in a terminal; not on iPhone and iPad yet |
| flutter_test, integration_test, `flutter test` | `flodd run` tries steps out and keeps them as a test, `flodd test` plays them, also in the running app, see "Tests" in [AGENTS.md](../AGENTS.md) |
| RestorationMixin, `restorationId` | The whole state comes back after Android ended the app, when it is built with `STATE=1`, see [Hot reload](guide.md#hot-reload) |

## Missing

Of the platforms, Microsoft Windows. iPhone and iPad are there, but only the simulator was tried. What Flodd has elsewhere and not yet on them is
hot reload, `ui.native_view`, messages from a server, purchases and Bluetooth; [the guide](guide.md#iphone-and-ipad) has the details.

Of the widgets and packages, about in the order in which apps need them:

| Flutter | What there is so far |
|---|---|
| Opacity, AnimatedOpacity, FadeTransition | No opacity for a whole part. Each colour has its own, and `ui.cross_fade` and `ui.animated_list` fade what comes and goes |
| `TextInputAction.next`, `onEditingComplete`, `FocusNode.addListener` | The key of the keyboard says Done or Search. `ui.on_enter` hears it, and `ui.focus` leads to the next field. An app does not hear that a field lost the cursor |
| DraggableScrollableSheet, `showDragHandle` | `ui.sheet` is open or shut, and a finger does not pull it |
| gen_l10n, `Intl.plural`, files with translations | `ui.language()` says which language the system has, and the app chooses its texts itself |
| WidgetSpan | `Rich` has texts and links, no blocks between the words |
| `Curves`, CurvedAnimation, AnimationController | `ui.animate` slows down towards its goal, always in the same way. `ui.seconds` gives the time for a movement of one's own |
| FilePicker's `allowMultiple`, the package desktop_drop | `w.pick_file` brings one file, and none can be dropped into the window |
| `onSendProgress` of the package dio | `w.fetch` says when an upload is done, not how far it is |
| CupertinoPicker, ListWheelScrollView | `ui.date_picker`, `ui.time_picker` and `ui.menu` choose without a wheel |
| The package flutter_quill | Fields hold plain text. `ui.markdown` shows formatted text |
| FontVariation | One file for each weight; a variable font is refused by the build |

## Left out on purpose

| Flutter | Why |
|---|---|
| InheritedWidget, Provider, StatefulWidget, GlobalKey | One state and one `on` function replace them. |
| Offstage, Visibility, IndexedStack and other single-purpose widgets | `Style`, `Routes` and an `if` in the view do the same. |
| CarouselView | An app builds it from `ui.pager`. |
