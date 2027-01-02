// Keys by their place and gamepads on Linux, for packages/flodd/core/input/held.blood.
#include "desk.h"
#include <errno.h>
#include <fcntl.h>
#include <gio/gio.h>
#include <glib-unix.h>
#include <linux/input.h>
#include <linux/joystick.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

// By the number of a key in Linux, which is its place and not its letter.
const char *held_key(unsigned code) {
    static const char *const names[KEY_DELETE + 1] = {NULL, "Escape", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", "Backspace", "Tab",
        "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]", "Enter", "Control", "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "`", "Shift", "\\",
        "Z", "X", "C", "V", "B", "N", "M", ",", ".", "/", "Shift", NULL, "Alt", "Space", NULL, "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10",
        [KEY_KP7] = "7", "8", "9", [KEY_KP4] = "4", "5", "6", [KEY_KP1] = "1", "2", "3", "0", [KEY_F11] = "F11", "F12", [KEY_KPENTER] = "Enter", "Control",
        [KEY_RIGHTALT] = "Alt", [KEY_UP] = "Up", [KEY_LEFT] = "Left", [KEY_RIGHT] = "Right", [KEY_DOWN] = "Down", [KEY_DELETE] = "Delete"};
    return code <= KEY_DELETE ? names[code] : NULL;
}

enum { PADS = 8, AXES = 256 }; // an axis has a number of 8 bits
typedef struct {
    int file; // 0 without a gamepad
    guint source;
#ifdef RUMBLES
    int motors; // 0 without, and one more than its file, because that can be 0
    struct ff_effect shake;
#endif
    bool xbox;
    uint8_t axes[ABS_CNT];
    uint16_t buttons[KEY_MAX - BTN_MISC + 1];
    float ways[AXES]; // from -1 to 1
    bool has[AXES], down[KEY_MAX + 1];
} Pad;

static Pad pads[PADS];
static GFileMonitor *watch;
static bool behind;

static int pulled(const Pad *p, int axis) { return p->has[axis] ? (int)lroundf((p->ways[axis] + 1) * 50) : 0; }

static void tell(void) {
    char lines[1024] = "", *at = lines, *end = lines + sizeof lines;
    for (int i = 0; i < PADS && !behind && at < end - 160; i++) {
        const Pad *p = &pads[i];
        if (!p->file) continue;
        // Most have the right stick at RX and RY. Some, such as an Xbox one without a cable, have it where those have what is pulled.
        bool usual = p->has[ABS_RX];
        at += snprintf(at, (size_t)(end - at), "%s%d", at > lines ? "\n" : "", i);
        add_stick(&at, end, p->ways[ABS_X], -p->ways[ABS_Y]);
        add_stick(&at, end, p->ways[usual ? ABS_RX : ABS_Z], -p->ways[usual ? ABS_RY : ABS_RZ]);
        int l2 = pulled(p, usual ? ABS_Z : ABS_BRAKE), r2 = pulled(p, usual ? ABS_RZ : ABS_GAS);
        // A plain button is pulled all the way.
        if (p->down[BTN_TL2] && !l2) l2 = 100;
        if (p->down[BTN_TR2] && !r2) r2 = 100;
        at += snprintf(at, (size_t)(end - at), " %d %d", l2, r2);
        const float x = p->ways[ABS_HAT0X], y = p->ways[ABS_HAT0Y];
        // The drivers for Xbox name X and Y the other way round.
        const struct { bool down; const char *name; } buttons[] = {{p->down[BTN_SOUTH], "A"}, {p->down[BTN_EAST], "B"},
            {p->down[p->xbox ? BTN_NORTH : BTN_WEST], "X"}, {p->down[p->xbox ? BTN_WEST : BTN_NORTH], "Y"}, {p->down[BTN_TL], "L"}, {p->down[BTN_TR], "R"},
            {l2 >= 50, "L2"}, {r2 >= 50, "R2"}, {p->down[BTN_SELECT], "Select"}, {p->down[BTN_START], "Start"}, {p->down[BTN_THUMBL], "L3"}, {p->down[BTN_THUMBR], "R3"},
            {p->down[BTN_DPAD_UP] || y < -0.5f, "Up"}, {p->down[BTN_DPAD_DOWN] || y > 0.5f, "Down"}, {p->down[BTN_DPAD_LEFT] || x < -0.5f, "Left"},
            {p->down[BTN_DPAD_RIGHT] || x > 0.5f, "Right"}, {p->down[BTN_MODE], "Home"}};
        for (size_t b = 0; b < G_N_ELEMENTS(buttons); b++) if (buttons[b].down) at += snprintf(at, (size_t)(end - at), " %s", buttons[b].name);
    }
    desk_pads(lines);
}

static void unplug(Pad *p) {
    close(p->file);
#ifdef RUMBLES
    if (p->motors) close(p->motors - 1);
#endif
    memset(p, 0, sizeof *p);
}

static gboolean moved(int file, GIOCondition what, gpointer pad) {
    (void)what;
    Pad *p = pad;
    struct js_event e;
    ssize_t n;
    while ((n = read(file, &e, sizeof e)) == sizeof e) {
        int kind = e.type & ~JS_EVENT_INIT;
        if (kind == JS_EVENT_AXIS && e.number < G_N_ELEMENTS(p->axes)) {
            p->ways[p->axes[e.number]] = (float)e.value / 32767;
            p->has[p->axes[e.number]] = true;
        } else if (kind == JS_EVENT_BUTTON && (size_t)e.number < G_N_ELEMENTS(p->buttons) && p->buttons[e.number] <= KEY_MAX) p->down[p->buttons[e.number]] = e.value;
    }
    bool gone = n >= 0 || (errno != EAGAIN && errno != EINTR);
    if (gone) unplug(p); // returning false takes its source away
    tell();
    return !gone;
}

#ifdef RUMBLES
// The motors of a gamepad are at its other file, such as /dev/input/event7 for js0. Opened when it trembles for the first time.
static bool find_motors(Pad *p, int number) {
    if (p->motors) return true;
    char path[300], name[64];
    snprintf(path, sizeof path, "/sys/class/input/js%d/device", number);
    GDir *folder = g_dir_open(path, 0, NULL);
    if (!folder) return false;
    const char *one;
    while ((one = g_dir_read_name(folder)) && strncmp(one, "event", 5)) { }
    snprintf(name, sizeof name, "%s", one ? one : "");
    g_dir_close(folder);
    if (!*name) return false;
    snprintf(path, sizeof path, "/dev/input/%s", name);
    int file = open(path, O_RDWR | O_NONBLOCK | O_CLOEXEC);
    if (file < 0) return false;
    p->motors = file + 1;
    p->shake = (struct ff_effect){.type = FF_RUMBLE, .id = -1};
    return true;
}

void face_rumble(uint32_t pad, float strong, float light, uint32_t ms) {
    Pad *p = &pads[pad % PADS];
    if (!p->file || behind || !find_motors(p, (int)(pad % PADS))) return;
    p->shake.replay.length = (uint16_t)ms;
    p->shake.u.rumble.strong_magnitude = (uint16_t)(strong * 65535);
    p->shake.u.rumble.weak_magnitude = (uint16_t)(light * 65535);
    // The first time this gives it a number, and later ones change it while it plays.
    if (ioctl(p->motors - 1, EVIOCSFF, &p->shake) < 0) return;
    const struct input_event play = {.type = EV_FF, .code = (uint16_t)p->shake.id, .value = 1};
    if (write(p->motors - 1, &play, sizeof play) < 0) fprintf(stderr, "a gamepad does not tremble: %s\n", strerror(errno));
}
#endif

static void find(void) {
    for (int i = 0; i < PADS; i++) {
        Pad *p = &pads[i];
        char path[32], name[128] = "";
        if (p->file) continue;
        snprintf(path, sizeof path, "/dev/input/js%d", i);
        int file = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
        if (file < 0) continue;
        p->file = file;
        ioctl(file, JSIOCGNAME(sizeof name - 1), name);
        p->xbox = strcasestr(name, "x-box") || strcasestr(name, "xbox") || strcasestr(name, "microsoft");
        if (ioctl(file, JSIOCGAXMAP, p->axes) < 0 || ioctl(file, JSIOCGBTNMAP, p->buttons) < 0) { unplug(p); continue; }
        p->source = g_unix_fd_add(file, G_IO_IN | G_IO_HUP | G_IO_ERR, moved, p);
    }
}

// The system lets the person read a new one only after a moment, which is a change too.
static void plugged(GFileMonitor *monitor, GFile *file, GFile *other, GFileMonitorEvent what, gpointer none) {
    (void)monitor; (void)file; (void)other; (void)what; (void)none;
    find();
}

void face_controls(bool on) {
    if (on && !watch) {
        GFile *folder = g_file_new_for_path("/dev/input");
        watch = g_file_monitor_directory(folder, G_FILE_MONITOR_NONE, NULL, NULL);
        g_object_unref(folder);
        if (watch) g_signal_connect(watch, "changed", G_CALLBACK(plugged), NULL);
        find();
    } else if (!on) {
        g_clear_object(&watch);
        for (int i = 0; i < PADS; i++) if (pads[i].file) { g_source_remove(pads[i].source); unplug(&pads[i]); }
    }
}

// Gamepads speak to every program, so one behind another window does not listen.
void held_front(bool front) {
#ifdef RUMBLES
    if (!front) for (int i = 0; i < PADS; i++) if (pads[i].motors) face_rumble((uint32_t)i, 0, 0, 0);
#endif
    behind = !front;
    if (behind) desk_drop();
    tell();
}
