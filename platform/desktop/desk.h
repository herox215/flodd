// What an app needs on every computer, iPhone and iPad beside its core: orders, timers, storage, the keyboard's way from control to
// control, and smooth scrolling. desk.c has it once. A system adds its window with the face_* functions below:
// platform/linux for GTK, platform/macos for AppKit, platform/ios for UIKit. There is one app and one window, and everything runs on the main thread.
#pragma once
#include "../flodd_core.h"
#include "../orders.h"
#include <stdbool.h>

// The place of a key in KEYS of packages/flodd/embed.blood, and behind them the keys that only desk.c knows.
enum { KEY_BACKSPACE, KEY_DELETE, KEY_LEFT, KEY_RIGHT, KEY_HOME, KEY_END, KEY_ENTER, KEY_ESCAPE, KEY_BACK, KEY_ALL, KEY_COPY,
       KEY_CUT, KEY_PASTE, KEY_WORD_LEFT, KEY_WORD_RIGHT, KEY_UP, KEY_DOWN, KEY_TOP, KEY_BOTTOM, KEY_UNDO, KEY_REDO,
       KEY_TAB, KEY_SPACE, KEY_PAGE_UP, KEY_PAGE_DOWN };

// A file inside the program. The build writes the list: both fonts, then the pictures, then one without a name.
typedef struct { const char *name; const uint8_t *from, *to; } DeskFile;
extern const DeskFile desk_files[];

// Bytes that grow.
typedef struct { uint8_t *at; size_t len, room; } Bytes;
void add_bytes(Bytes *b, const void *from, size_t len);
void add_number(Bytes *b, uint32_t n); // the lowest byte first
void add_length(Bytes *b, float n);
uint32_t take_number(const uint8_t **from);
float take_length(const uint8_t **from);

// An entry of the list for screen readers, as packages/flodd/reader.blood describes it.
typedef struct {
    uint32_t id[2], role, flags, parent;
    float x, y, w, h, value, reach;
    uint32_t label, label_len, text, text_len, row, test_id, test_id_len;
} Sense;
enum { ROLE_HIDDEN = 1, ROLE_TEXT, ROLE_HEADING, ROLE_STATUS, ROLE_BUTTON, ROLE_CHECKBOX, ROLE_SWITCH, ROLE_CHOICE, ROLE_SLIDER, ROLE_PROGRESS,
       ROLE_FIELD, ROLE_IMAGE, ROLE_GROUP, ROLE_SCROLL, ROLE_LIST, ROLE_ROW, ROLE_DIALOG, ROLE_LINK, ROLE_TABS, ROLE_MENU,
       ROLE_CHOICES, ROLE_TABLE, ROLE_CELL, ROLE_HEAD, ROLE_NAVIGATION, ROLE_MAIN, ROLE_ALERT };
enum { IS_ON = 1, TAPS = 2, IS_FOCUSED = 4, IS_AWAY = 8, HAS_LINES = 16, IS_TURNED = 128, IS_SHUT = 256, IS_OPEN = 512, IS_WRONG = 1024, IS_NEEDED = 2048, IS_ASIDE = 4096 };
enum { ACT_TAP = 1, ACT_SET, ACT_SCROLL, ACT_SHOW, ACT_FOCUS };

// The focused field. Positions count UTF-16 units, and the caret is in physical pixels. `id` is 0 without a field.
typedef struct {
    const char *text;
    size_t len;
    int32_t anchor, caret, from, to, x, y, h, id, lines, purpose;
} Field;
enum { PURPOSE_PASSWORD = 5, PURPOSE_NEW_PASSWORD = 8 };

#ifndef BARE
#define BARE 0 // 1 for a window without a toolkit, which has no letters but those of the app
#endif

extern uint64_t desk_app; // for fl_* and the renderer
extern float desk_scale;  // physical pixels per logical one

// Opens the app at an address, or at its start for "".
bool desk_open(float w, float h, float scale, const char *address);
// The window has another size. Without a `scale` that is new, nothing is measured again.
void desk_resize(float w, float h, float scale);
// One frame, with the bits of fl_frame. Without `pixels` a GPU draws it.
uint32_t desk_frame(double now, uint32_t *pixels, size_t count, int32_t damage[4]);
// Carries out what the app ordered. A window calls it after the GPU drew a frame, which can ask for pictures.
void desk_work(void);

// `kind` is FL_DOWN, FL_MOVE, FL_UP or FL_CANCEL.
void desk_pointer(uint32_t kind, uint32_t id, float x, float y, bool mouse);
// The mouse without a pressed button, or (-1, -1) once it left.
void desk_hover(float x, float y);
// Space at the edges that the system draws over, such as a title bar.
void desk_insets(float left, float top, float right, float bottom);
// Another app comes to the front, so what a finger began here is over.
void desk_pause(void);
// The Back gesture of a phone, see BACK_SWIPE in packages/flodd/embed.blood. False when no screen follows it.
bool desk_back_swipe(uint32_t step, float far);
// The accent colour of the system as 0xRRGGBB, or -1 without one. `is` is a sum of FL_GLASS, when the desktop shines through where nothing
// is painted, FL_MOUSE, FL_DARK, FL_STILL and FL_CONTRAST. `text` is how much larger texts should be, and `language` looks like "de-AT" or "de_AT.UTF-8".
void desk_around(int32_t accent, uint32_t is, float text, const char *language);
// A wheel or touchpad, `side` for sideways. `pad` is FL_PAD_HELD or FL_PAD_ROLLS from a system that tells what the fingers do, or 0.
// The way takes about `ms` to arrive, 0 for at once.
void desk_wheel(bool side, uint32_t pad, float x, float y, float way, float ms);
// Two fingers on a touchpad, or Ctrl and the wheel. Positive makes it smaller.
void desk_zoom(float x, float y, float way);
// Whether that did something. A text that the arrows move in answers yes at its ends too.
bool desk_key(int key, bool shift);
// Erases what is selected, or else up to where the key KEY_WORD_LEFT, KEY_WORD_RIGHT, KEY_HOME or KEY_END leads.
void desk_erase(int key);

// The input method. `from` and `to` are the part of the field to replace, or -1 for what is selected or in preview.
void desk_type(const char *text, size_t len, int32_t from, int32_t to);
void desk_preview(const char *text, size_t len, int32_t anchor, int32_t caret, int32_t from, int32_t to);
void desk_paste(const char *text, size_t len);
const Field *desk_field(void);
uint32_t units_of(const char *text, size_t len);          // UTF-16 units in UTF-8
size_t bytes_of(const char *text, size_t len, int32_t units); // and back

// Results of face_fetch, face_wake, face_soon and face_decode.
void desk_answer(uint32_t id, uint32_t code, const void *head, size_t head_len, const void *body, size_t body_len);
void desk_wake(void);
void desk_stored(void);
void desk_visit(const char *address); // a person opened this address, such as with a notification
void desk_pixels(uint32_t id, const uint32_t *pixels, size_t count);

// The list for screen readers, brought up to date. The answer is true when it changed since the last call.
bool desk_senses(const Sense **list, uint32_t *count, const char **text);
// The role of the nearest tabs, menu, choices or table that an entry is in, or 0. What a control is called depends on it.
uint32_t desk_box(const Sense *list, const Sense *s);
// The name of the column that a cell of a table is in, as an entry with that label, or NULL.
const Sense *desk_column(const Sense *list, uint32_t count, const Sense *cell);
// Calls `say` with what to tell a person at once since the last call: a status or an alert that came or says something else. What
// comes with another screen or by scrolling is no news. For a reader, after each change of the list.
void desk_heard(void (*say)(const char *text, size_t len, bool urgent));
uint64_t desk_ring(void); // the id of the control that the keys are on, 0 for none
void desk_go(uint64_t id); // takes the keys along when a screen reader goes on, if they are in use
// If they are not, notes what a screen reader is on, without a ring. Tab goes on from there, until a click.
void desk_note(uint64_t id);
#ifdef GEAR
// A key by its name in packages/flodd/gear.blood, such as `K`, `?` or `Up`. Answers whether it is a shortcut of the app. `mod` is the
// key of the system for shortcuts.
bool desk_shortcut(bool mod, bool alt, bool shift, const char *key);
void desk_back(void); // the window has the keys again after it lost them
#endif
#ifdef HOLDS // held.c, for packages/flodd/held.blood
// A key by its name there goes down or up, without the key for shortcuts. Answers whether it is for the app alone, so that it does nothing else.
bool desk_hold(const char *key, bool down);
void desk_drop(void); // all are up, such as when another window has the keys
// The gamepads as lines behind the keys, see CONTROLS in packages/flodd/embed_work.blood.
void desk_pads(const char *lines);
void desk_controls(uint32_t id);
bool forget_controls(uint32_t id);
// Two numbers for a stick, each from -1 to 1 and ahead above 0. One that nobody touches trembles a little, which is left out.
void add_stick(char **at, const char *end, float x, float y);
void face_controls(bool on); // calls desk_pads, soon and then with each change, until it is `false`
#endif
void desk_act(const Sense *s, uint32_t kind, float value);

#ifdef RELOAD // hot reload, see dev.c
void dev_start(void);
void dev_look(void);              // after a change
void dev_title(const char *text); // the app's own title
void face_frame(void);            // a frame right now, also when nobody sees the window
bool face_shot(const char *path); // saves the picture of the app as a PNG
#else
#define dev_title face_title
#endif

// The window's side.

double face_now(void); // milliseconds, on the clock of the frames
void face_ask(void);   // calls desk_frame soon; asking twice is one frame
void face_wake(double ms); // calls desk_wake once, instead of an earlier wish
void face_soon(void);      // calls desk_stored on the main thread; any thread may ask
void face_ring(float x, float y, float w, float h); // marks the control that the keys are on; none without a width
void face_look(uint32_t bits); // FL_HAND or FL_BEAM under the mouse
void face_field(bool other);   // the field changed, not by the input method; `other`: it is a different one
void face_title(const char *title);
void face_copy(const char *text, size_t len);
void face_paste(void); // calls desk_paste, now or later
void face_open(const char *url);
void face_fetch(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len); // `head`: the method, and a header on each further line
void face_stream(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len); // answers the status, then each piece as PIECE and at last DONE; `ms`: how long nothing may come
void face_hang_up(uint32_t id);
void face_decode(uint32_t id, uint32_t w, uint32_t h, uint8_t *file, size_t len); // owns `file`, which malloc made
// Only in an app that uses them, which the build finds out: `device.c` of a system has these, and DEVICE is defined.
// They answer when the person is done. `text` and what else is handed in is gone after the call.
void face_share(uint32_t id, const char *title, const char *url, const char *text);
void face_share_file(uint32_t id, const char *name, const char *type, const uint8_t *body, size_t len);
void face_photo(uint32_t id, bool camera); // or one that the person has
// `at` is in seconds since 1970, 0 for now. It replaces an earlier one of its tag.
void face_note(uint32_t id, const char *tag, double at, const char *title, const char *text, const char *address);
void face_withdraw(const char *tag);
// Of an app that asks for them. Three doubles: latitude, longitude and the possible error in metres.
void face_place(uint32_t id, bool exact);
// The camera until it sees a code, whose text is the answer. `close` is on the button that ends it.
void face_scan(uint32_t id, const char *close, const char *hint);
// Reads (0), keeps (1) or forgets (2) a secret in the place that the system has for them.
void face_secret(uint32_t id, uint32_t what, const char *key, const uint8_t *secret, size_t len);
// Whether it is the person. `why` is what they read.
void face_prove(uint32_t id, const char *why);
bool prove_hang_up(uint32_t id);
// Opens a page to sign in and answers with the address that it leads back to, see ENTER in packages/flodd/embed_work.blood.
void face_enter(uint32_t id, const char *url, const char *done);
bool enter_hang_up(uint32_t id);
// The microphone for at most `longest` milliseconds, or until the second one.
void face_record(uint32_t id, uint32_t longest);
void face_recorded(uint32_t id);
bool record_hang_up(uint32_t id);
// Runs code of the app's own, see packages/flodd/call.blood. Only with CALLS.
void face_call(uint32_t id, const char *name, const uint8_t *body, size_t len);
bool call_hang_up(uint32_t id);
// The same for `gear.c`, with GEAR. The second one answers whether there was something to stop.
void gear_order(uint32_t kind, uint32_t id, uint32_t ms, const char *name, const char *head, const uint8_t *body, size_t len);
bool gear_hang_up(uint32_t id);
// The same for `views.c`, with VIEW: shows exactly the videos and web pages of the order.
void views_order(const uint8_t *body, size_t len);
void compute_order(uint32_t id, const uint8_t *body, size_t len);
// The messages of packages/flodd/talk.blood.
void talk_order(uint32_t id, uint32_t says, const char *url, const char *text, size_t len);
bool talk_hang_up(uint32_t id);
// Measures or draws a word, see packages/flodd/embed_words.blood. `left` and `right` are the columns to draw.
enum { WORD_BOLD = 1, WORD_BACK = 2, WORD_OPEN_LEFT = 4, WORD_OPEN_RIGHT = 8, WORD_SYSTEM = 16 };
#define WORD_CUT 0x80000000u
void face_measure(Bytes *out, float size, uint32_t look, const char *text, size_t len);
void face_draw_word(Bytes *out, float size, uint32_t look, const char *text, size_t len, int32_t left, int32_t right);
