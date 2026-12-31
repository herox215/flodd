// The window of an app on Linux, with GTK 4: what desk.c wants from a system, but for work.c and reader.c.
#include "../desktop/desk.h"
#include "../gpu/gl.h"
#ifdef SPACE
#include "../gpu/share.h"
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#endif
#include "window.h"
#include <gtk/gtk.h>
#include <malloc.h>
#include <math.h>
#include <unistd.h>

// So many rows of the core's pixels go to GTK at a time, and only those that changed.
enum { ROWS = 64 };

// The pixels a second that a screen may ask for and the core still draws, a bit more than those of 1920 x 1080 at 120 Hz. X11 needs
// twice the time for them, because they go to it as a copy.
#define LIGHT 255e6

// What a notch of the wheel moves and how long it glides, and how long a touchpad's page rolls on.
enum { NOTCH = 100, GLIDE = 45, ROLL = 325 };

typedef struct { GtkWidget parent; } View;
typedef struct { GtkWidgetClass parent; } ViewClass;
G_DEFINE_TYPE(View, view, GTK_TYPE_WIDGET)

static struct {
    GtkWidget *window, *view, *area, *menu;
    GtkEventController *keys;
    GtkIMContext *input;
    bool input_on; // the input method hears the keys
    FloddGl *gl;
    // Without OpenGL ES the core draws into these pixels. `rows` holds their textures, or NULL where they changed.
    uint32_t *pixels;
    int width, height, scale;
    GPtrArray *rows;
    guint tick, alarm;
    double x, y; // the mouse
    double pinch;
    uint32_t look;
    int dark;
    graphene_rect_t ring;
    const char *address;
    char **words;
    GSettings *desktop, *eyes; // the look of the desktop, and what helps people to see it
} win = {.dark = -1};

GtkWidget *window_view(void) { return win.view; }

// Frames

double face_now(void) { return (double)g_get_monotonic_time() / 1000; }

static void renew(int top, int bottom) {
    for (int at = top / (ROWS * win.scale); at * ROWS * win.scale < bottom; at++) g_clear_object(&win.rows->pdata[at]);
}

#ifdef SPACE
// How long the GPU works on a picture, as the rule in platform/gpu/share.h asks. One is measured at a time.
static struct { FloddShare share; GLuint query; bool times, asked; int64_t busy; } pace;

static void open_pace(void) {
    const char *can = (const char *)glGetString(GL_EXTENSIONS);
    pace.times = can && strstr(can, "GL_EXT_disjoint_timer_query");
    pace.asked = false;
    if (pace.times) glGenQueries(1, &pace.query);
}

// Answers whether the picture that follows is measured, and `end_pace` is due after it.
static bool start_pace(void) {
    GLuint done = !pace.asked, busy = 0;
    if (!pace.times) return false;
    if (pace.asked) glGetQueryObjectuiv(pace.query, GL_QUERY_RESULT_AVAILABLE, &done);
    if (!done) return false;
    if (pace.asked) {
        GLint disjoint = 0;
        glGetIntegerv(GL_GPU_DISJOINT_EXT, &disjoint);
        glGetQueryObjectuiv(pace.query, GL_QUERY_RESULT, &busy);
        if (!disjoint) pace.busy = busy;
    }
    glBeginQuery(GL_TIME_ELAPSED_EXT, pace.query);
    return pace.asked = true;
}

static void end_pace(void) { glEndQuery(GL_TIME_ELAPSED_EXT); }

// Answers whether the last picture was coarser and has to be drawn again, as nothing moves any more.
static bool settles(bool moves) {
    if (moves) flodd_share_tell(&pace.share, pace.busy);
    return win.gl && flodd_gl_share(win.gl, moves ? flodd_share(&pace.share) : 1) && !moves;
}
#else
static void open_pace(void) {}
static bool start_pace(void) { return false; }
static void end_pace(void) {}
static bool settles(bool moves) { (void)moves; return false; }
#endif

static void frame(double now) {
    if (!desk_app) return;
    int32_t damage[4] = {0};
    uint32_t bits = win.pixels ? desk_frame(now, win.pixels, (size_t)win.width * (size_t)win.height, damage) : desk_frame(now, NULL, 0, NULL);
    if (bits & FL_AGAIN) return;
    if (win.pixels && bits & FL_CHANGED) renew(damage[1], damage[1] + damage[3]);
    if (settles(bits & FL_ANIMATING) || bits & FL_CHANGED) {
        if (win.gl) gtk_gl_area_queue_render(GTK_GL_AREA(win.area));
        gtk_widget_queue_draw(win.view);
    }
    if (bits & (FL_CHANGED | FL_REWORDED)) reader_changed();
    int dark = (bits & FL_DARK_TOP) != 0;
    if (dark == win.dark) return;
    // The frame of the window goes with the app.
    win.dark = dark;
    g_object_set(gtk_settings_get_default(), "gtk-application-prefer-dark-theme", dark, NULL);
}

#ifdef RELOAD
void face_frame(void) { frame(face_now()); }

bool face_shot(const char *path) {
    int width = gtk_widget_get_width(win.view), height = gtk_widget_get_height(win.view), scale = gtk_widget_get_scale_factor(win.view);
    GskRenderer *renderer = gtk_native_get_renderer(gtk_widget_get_native(win.view));
    GtkSnapshot *snapshot = gtk_snapshot_new();
    gtk_snapshot_scale(snapshot, (float)scale, (float)scale);
    GdkPaintable *picture = gtk_widget_paintable_new(win.view);
    gdk_paintable_snapshot(picture, snapshot, width, height);
    g_object_unref(picture);
    GskRenderNode *node = gtk_snapshot_free_to_node(snapshot);
    if (!node) return false;
    GdkTexture *texture = gsk_renderer_render_texture(renderer, node, &GRAPHENE_RECT_INIT(0, 0, (float)(width * scale), (float)(height * scale)));
    bool saved = gdk_texture_save_to_png(texture, path);
    g_object_unref(texture);
    gsk_render_node_unref(node);
    return saved;
}
#endif

static gboolean tick(GtkWidget *view, GdkFrameClock *clock, gpointer none) {
    (void)view; (void)none;
    win.tick = 0;
    frame((double)gdk_frame_clock_get_frame_time(clock) / 1000);
    return G_SOURCE_REMOVE;
}

void face_ask(void) { if (!win.tick && win.view) win.tick = gtk_widget_add_tick_callback(win.view, tick, NULL, NULL); }

static gboolean ring_alarm(gpointer none) {
    (void)none;
    win.alarm = 0;
    desk_wake();
    return G_SOURCE_REMOVE;
}

void face_wake(double ms) {
    if (win.alarm) g_source_remove(win.alarm);
    // As urgent as drawing, which would never come beside an app that orders the next timer at once.
    win.alarm = g_timeout_add_full(GDK_PRIORITY_REDRAW, (guint)ceil(ms), ring_alarm, NULL, NULL);
}

static gboolean stored(gpointer none) { (void)none; desk_stored(); return G_SOURCE_REMOVE; }

void face_soon(void) { g_idle_add_full(G_PRIORITY_DEFAULT, stored, NULL, NULL); }

static gboolean draw(GtkGLArea *area, GdkGLContext *context, gpointer none) {
    (void)context; (void)none;
    int scale = gtk_widget_get_scale_factor(GTK_WIDGET(area));
    if (win.gl) {
        bool timed = start_pace();
        if (!flodd_gl_draw(win.gl, desk_app, gtk_widget_get_width(GTK_WIDGET(area)) * scale, gtk_widget_get_height(GTK_WIDGET(area)) * scale, NULL))
            g_warning("the GPU could not draw a frame");
        if (timed) end_pace();
    }
    desk_work();
    return TRUE;
}

static void open_gl(GtkGLArea *area, gpointer none) {
    (void)none;
    gtk_gl_area_make_current(area);
    if (!gtk_gl_area_get_error(area) && gdk_gl_context_get_use_es(gtk_gl_area_get_context(area))) win.gl = flodd_gl_open();
    if (win.gl) open_pace();
    if (!win.gl) gtk_widget_set_child_visible(GTK_WIDGET(area), FALSE);
}

static void close_gl(GtkGLArea *area, gpointer none) {
    (void)none;
    gtk_gl_area_make_current(area);
    flodd_gl_close(win.gl);
    win.gl = NULL;
}

// GNOME keeps the wish for a dark look here. Other desktops have only GTK's settings.
static void open_settings(void) {
    GSettingsSchemaSource *all = g_settings_schema_source_get_default();
    GSettingsSchema *known = all ? g_settings_schema_source_lookup(all, "org.gnome.desktop.interface", TRUE) : NULL;
    if (known && g_settings_schema_has_key(known, "color-scheme")) win.desktop = g_settings_new("org.gnome.desktop.interface");
    if (known) g_settings_schema_unref(known);
    known = all ? g_settings_schema_source_lookup(all, "org.gnome.desktop.a11y.interface", TRUE) : NULL;
    if (known && g_settings_schema_has_key(known, "high-contrast")) win.eyes = g_settings_new("org.gnome.desktop.a11y.interface");
    if (known) g_settings_schema_unref(known);
}

// What the person chose for the desktop. `gtk-application-prefer-dark-theme` is what `frame` made of the app's own look, so it tells nothing.
static void tell_around(void) {
    GtkSettings *settings = gtk_settings_get_default();
    gboolean dark = FALSE, moves = TRUE;
    int dpi = 0;
    char *theme = NULL;
    g_object_get(settings, "gtk-enable-animations", &moves, "gtk-xft-dpi", &dpi, "gtk-theme-name", &theme, NULL);
    // 96 dots to an inch, in 1024ths, are the usual size.
    float text = dpi > 0 ? (float)dpi / (96 * 1024) : 1;
    const char *language = *pango_language_to_string(pango_language_get_default()) ? pango_language_to_string(pango_language_get_default()) : "";
    if (theme && g_str_has_suffix(theme, "-dark")) dark = TRUE;
    gboolean sharp = theme && g_str_has_prefix(theme, "HighContrast");
    g_free(theme);
    if (win.desktop) {
        if (g_settings_get_enum(win.desktop, "color-scheme") == 1) dark = TRUE;
        text = (float)g_settings_get_double(win.desktop, "text-scaling-factor");
    }
    if (win.eyes && g_settings_get_boolean(win.eyes, "high-contrast")) sharp = TRUE;
    desk_around(-1, FL_MOUSE | (dark ? FL_DARK : 0) | (moves ? 0 : FL_STILL) | (sharp ? FL_CONTRAST : 0), text, language);
}

static void view_size_allocate(GtkWidget *view, int width, int height, int baseline) {
    if (win.area) gtk_widget_allocate(win.area, width, height, baseline, NULL);
    reader_place();
    if (win.menu) gtk_popover_present(GTK_POPOVER(win.menu));
    int scale = gtk_widget_get_scale_factor(view);
    if (width < 1 || height < 1) return;
    if (!desk_app) {
        if (!desk_open((float)width, (float)height, (float)scale, win.address)) g_error("the app did not open");
        open_settings();
        tell_around();
        if (win.desktop) g_signal_connect(win.desktop, "changed", G_CALLBACK(tell_around), NULL);
        if (win.eyes) g_signal_connect(win.eyes, "changed", G_CALLBACK(tell_around), NULL);
        for (const char *const *name = (const char *[]){"notify::gtk-theme-name", "notify::gtk-enable-animations", "notify::gtk-xft-dpi", NULL}; *name; name++)
            g_signal_connect(gtk_settings_get_default(), *name, G_CALLBACK(tell_around), NULL);
    } else desk_resize((float)width, (float)height, (float)scale);
    if (!win.gl && (width * scale != win.width || height * scale != win.height)) {
        win.width = width * scale;
        win.height = height * scale;
        win.scale = scale;
        win.pixels = g_realloc_n(win.pixels, (size_t)win.width * (size_t)win.height, 4);
        g_ptr_array_set_size(win.rows, 0);
        g_ptr_array_set_size(win.rows, (height + ROWS - 1) / ROWS);
    }
    // The new size shows with the right content at once.
    frame(face_now());
}

// A copy of `n` of the core's pixels with red and blue swapped, the order that GTK draws without a second pass.
static GBytes *picture(const uint32_t *from, size_t n) {
    #define SWAPPED(p) (((p) & 0xff00ff00u) | ((p) >> 16 & 0xffu) | ((p) & 0xffu) << 16)
    typedef uint32_t Eight __attribute__((vector_size(32), aligned(4), may_alias));
    size_t i = 0;
    uint32_t *to = g_malloc_n(n, 4);
    for (; i + 8 <= n; i += 8) *(Eight *)(to + i) = SWAPPED(*(const Eight *)(from + i));
    for (; i < n; i++) to[i] = SWAPPED(from[i]);
    return g_bytes_new_take(to, n * 4);
}

static void view_snapshot(GtkWidget *view, GtkSnapshot *snapshot) {
    if (win.gl) gtk_widget_snapshot_child(view, win.area, snapshot);
    else if (win.pixels) {
        for (guint at = 0; at < win.rows->len; at++) {
            int top = (int)at * ROWS * win.scale, high = MIN(ROWS * win.scale, win.height - top);
            if (!win.rows->pdata[at]) {
                size_t line = (size_t)win.width;
                GBytes *bytes = picture(win.pixels + (size_t)top * line, (size_t)high * line);
                win.rows->pdata[at] = gdk_memory_texture_new(win.width, high, GDK_MEMORY_B8G8R8A8_PREMULTIPLIED, bytes, line * 4);
                g_bytes_unref(bytes);
            }
            float scale = (float)win.scale;
            gtk_snapshot_append_texture(snapshot, win.rows->pdata[at], &GRAPHENE_RECT_INIT(0, (float)top / scale, (float)win.width / scale, (float)high / scale));
        }
    }
    if (win.ring.size.width <= 0) return;
    GskRoundedRect box;
    graphene_rect_t around = win.ring;
    graphene_rect_inset(&around, -3, -3);
    gsk_rounded_rect_init_from_rect(&box, &around, 8);
    static const GdkRGBA blue = {0.21f, 0.52f, 0.89f, 1};
    gtk_snapshot_append_border(snapshot, &box, (float[4]){2, 2, 2, 2}, (GdkRGBA[4]){blue, blue, blue, blue});
}

void face_ring(float x, float y, float w, float h) {
    win.ring = GRAPHENE_RECT_INIT(x, y, w, h);
    reader_focus();
    gtk_widget_queue_draw(win.view);
}

// Mouse, touch and wheel

static void place(GdkEvent *event, double *x, double *y) {
    GtkNative *native = gtk_widget_get_native(win.view);
    double left, top;
    graphene_point_t at;
    gtk_native_get_surface_transform(native, &left, &top);
    gdk_event_get_position(event, x, y);
    if (!gtk_widget_compute_point(GTK_WIDGET(native), win.view, &GRAPHENE_POINT_INIT((float)(*x - left), (float)(*y - top)), &at)) return;
    *x = at.x;
    *y = at.y;
}

static void show_menu(void) {
    if (!win.menu) {
        GMenu *menu = g_menu_new();
        g_menu_append(menu, "Cut", "text.cut");
        g_menu_append(menu, "Copy", "text.copy");
        g_menu_append(menu, "Paste", "text.paste");
        g_menu_append(menu, "Select All", "text.all");
        win.menu = gtk_popover_menu_new_from_model(G_MENU_MODEL(menu));
        g_object_unref(menu);
        gtk_widget_set_parent(win.menu, win.view);
        gtk_popover_set_has_arrow(GTK_POPOVER(win.menu), FALSE);
        gtk_widget_set_halign(win.menu, GTK_ALIGN_START);
    }
    bool field = desk_field()->id != 0;
    gtk_widget_action_set_enabled(win.view, "text.cut", field);
    gtk_widget_action_set_enabled(win.view, "text.paste", field);
    gtk_popover_set_pointing_to(GTK_POPOVER(win.menu), &(GdkRectangle){(int)win.x, (int)win.y, 1, 1});
    gtk_popover_popup(GTK_POPOVER(win.menu));
}

static void menu_action(GtkWidget *view, const char *name, GVariant *none) {
    (void)view; (void)none;
    desk_key(!strcmp(name, "text.cut") ? KEY_CUT : !strcmp(name, "text.copy") ? KEY_COPY : !strcmp(name, "text.paste") ? KEY_PASTE : KEY_ALL, false);
}

static gboolean pointer(GtkEventControllerLegacy *controller, GdkEvent *event, gpointer none) {
    (void)controller; (void)none;
    if (!desk_app) return FALSE;
    double x, y;
    uint32_t finger = GPOINTER_TO_UINT(gdk_event_get_event_sequence(event));
    switch ((int)gdk_event_get_event_type(event)) {
    case GDK_BUTTON_PRESS:
        place(event, &x, &y);
        if (gdk_button_event_get_button(event) == GDK_BUTTON_SECONDARY && (win.look & FL_BEAM || desk_field()->id)) show_menu();
        if (gdk_button_event_get_button(event) != GDK_BUTTON_PRIMARY) return FALSE;
        desk_pointer(FL_DOWN, 0, (float)x, (float)y, true);
        return TRUE;
    case GDK_BUTTON_RELEASE:
        if (gdk_button_event_get_button(event) != GDK_BUTTON_PRIMARY) return FALSE;
        place(event, &x, &y);
        desk_pointer(FL_UP, 0, (float)x, (float)y, true);
        return TRUE;
    case GDK_MOTION_NOTIFY:
        place(event, &win.x, &win.y);
        if (gdk_event_get_modifier_state(event) & GDK_BUTTON1_MASK) desk_pointer(FL_MOVE, 0, (float)win.x, (float)win.y, true);
        else desk_hover((float)win.x, (float)win.y);
        return FALSE;
    case GDK_TOUCH_BEGIN: case GDK_TOUCH_UPDATE: case GDK_TOUCH_END: case GDK_TOUCH_CANCEL: {
        GdkEventType type = gdk_event_get_event_type(event);
        place(event, &x, &y);
        desk_pointer(type == GDK_TOUCH_BEGIN ? FL_DOWN : type == GDK_TOUCH_UPDATE ? FL_MOVE : type == GDK_TOUCH_END ? FL_UP : FL_CANCEL, finger, (float)x, (float)y, false);
        return TRUE;
    }
    case GDK_TOUCHPAD_PINCH: {
        double size = gdk_touchpad_event_get_pinch_scale(event);
        if (gdk_touchpad_event_get_gesture_phase(event) == GDK_TOUCHPAD_GESTURE_PHASE_UPDATE && win.pinch > 0 && size > 0)
            desk_zoom((float)win.x, (float)win.y, (float)(-100 * log(size / win.pinch)));
        win.pinch = size;
        return TRUE;
    }
    default: return FALSE;
    }
}

static void left(GtkEventControllerMotion *controller, gpointer none) {
    (void)controller; (void)none;
    if (desk_app) desk_hover(-1, -1);
}

static gboolean wheel(GtkEventControllerScroll *controller, double dx, double dy, gpointer none) {
    (void)none;
    GdkModifierType held = gtk_event_controller_get_current_event_state(GTK_EVENT_CONTROLLER(controller));
    bool notches = gtk_event_controller_scroll_get_unit(controller) == GDK_SCROLL_UNIT_WHEEL;
    double unit = notches ? NOTCH : 1;
    if (held & GDK_SHIFT_MASK && !dx) { dx = dy; dy = 0; }
    float x = (float)win.x, y = (float)win.y;
    if (held & GDK_CONTROL_MASK) desk_zoom(x, y, (float)(dy * unit));
    else {
        uint32_t pad = notches ? 0 : FL_PAD_HELD;
        if (dx) desk_wheel(true, pad, x, y, (float)(dx * unit), 0);
        if (dy) desk_wheel(false, pad, x, y, (float)(dy * unit), notches ? GLIDE : 0);
    }
    return TRUE;
}

// Two fingers came to the touchpad or left it.
static void fingers(GtkEventControllerScroll *controller, gpointer pad) {
    (void)controller;
    desk_wheel(false, GPOINTER_TO_UINT(pad), (float)win.x, (float)win.y, 0, 0);
}

// They left it while the page moved, at pixels per millisecond.
static void roll_on(GtkEventControllerScroll *controller, double vx, double vy, gpointer none) {
    (void)controller; (void)vx; (void)none;
    if (fabs(vy) > 0.05) desk_wheel(false, FL_PAD_ROLLS, (float)win.x, (float)win.y, (float)(vy * ROLL), ROLL);
}

void face_look(uint32_t bits) {
    if (bits == win.look) return;
    win.look = bits;
    gtk_widget_set_cursor_from_name(win.view, bits & FL_HAND ? "pointer" : bits & FL_BEAM ? "text" : NULL);
}

// Keys and input methods

#ifdef HOLDS
const char *held_key(unsigned code);
void held_front(bool front);

static void turned_front(GtkWindow *window, GParamSpec *what, gpointer none) {
    (void)what; (void)none;
    held_front(gtk_window_is_active(window));
}

// GDK counts the keys from 8.
static void key_up(GtkEventControllerKey *controller, guint value, guint code, GdkModifierType held, gpointer none) {
    (void)controller; (void)value; (void)held; (void)none;
    desk_hold(held_key(code - 8), false);
}
#endif

#ifdef GEAR
static void turned_active(GtkWindow *window, GParamSpec *what, gpointer none) {
    (void)what; (void)none;
    if (gtk_window_is_active(window) && desk_app) desk_back();
}
#endif

// What a key gives in another of the person's layouts, when this one has no Latin letters. Ctrl and C copy on a Russian keyboard too.
static guint latin(guint value, guint code) {
    GdkKeymapKey *keys;
    guint *values;
    int count;
    if (gdk_keyval_to_unicode(value) < 0x370 || !gdk_display_map_keycode(gdk_display_get_default(), code, &keys, &values, &count)) return value;
    for (int i = count - 1; i >= 0; i--) if (!keys[i].level && gdk_keyval_to_unicode(values[i]) - 1 < 0x7f) value = values[i];
    g_free(keys);
    g_free(values);
    return value;
}

static gboolean key(GtkEventControllerKey *controller, guint value, guint code, GdkModifierType held, gpointer none) {
    (void)controller; (void)none;
    bool shift = held & GDK_SHIFT_MASK, ctrl = held & GDK_CONTROL_MASK;
    int k = -1;
    if (ctrl || held & GDK_ALT_MASK) value = latin(value, code);
#ifdef GEAR
    static const struct { guint value; const char *name; } named[] = {{GDK_KEY_Return, "Enter"}, {GDK_KEY_Delete, "Delete"}, {GDK_KEY_space, "Space"},
        {GDK_KEY_Up, "Up"}, {GDK_KEY_Down, "Down"}, {GDK_KEY_Left, "Left"}, {GDK_KEY_Right, "Right"}};
    char name[8] = "";
    gunichar letter = gdk_keyval_to_unicode(gdk_keyval_to_upper(value));
    if (letter > ' ') name[g_unichar_to_utf8(letter, name)] = 0;
    else if (value >= GDK_KEY_F1 && value <= GDK_KEY_F12) snprintf(name, sizeof name, "F%u", value - GDK_KEY_F1 + 1);
    for (size_t i = 0; i < G_N_ELEMENTS(named); i++) if (named[i].value == value) g_strlcpy(name, named[i].name, sizeof name);
    if (desk_shortcut(ctrl, held & GDK_ALT_MASK, shift, name)) return TRUE;
#endif
#ifdef HOLDS
    if (desk_hold(held_key(code - 8), true) && !ctrl && !(held & GDK_ALT_MASK)) return TRUE;
#endif
    if (ctrl && (value == GDK_KEY_BackSpace || value == GDK_KEY_Delete)) {
        desk_erase(value == GDK_KEY_Delete ? KEY_WORD_RIGHT : KEY_WORD_LEFT);
        return TRUE;
    }
    switch (value) {
    case GDK_KEY_Tab: case GDK_KEY_ISO_Left_Tab: k = KEY_TAB; break;
    case GDK_KEY_BackSpace: k = KEY_BACKSPACE; break;
    case GDK_KEY_Delete: case GDK_KEY_KP_Delete: k = shift ? KEY_CUT : KEY_DELETE; break;
    case GDK_KEY_Insert: case GDK_KEY_KP_Insert: k = shift ? KEY_PASTE : ctrl ? KEY_COPY : -1; break;
    case GDK_KEY_Left: case GDK_KEY_KP_Left: k = held & GDK_ALT_MASK ? KEY_BACK : ctrl ? KEY_WORD_LEFT : KEY_LEFT; break;
    case GDK_KEY_Right: case GDK_KEY_KP_Right: k = ctrl ? KEY_WORD_RIGHT : KEY_RIGHT; break;
    case GDK_KEY_Up: case GDK_KEY_KP_Up: k = KEY_UP; break;
    case GDK_KEY_Down: case GDK_KEY_KP_Down: k = KEY_DOWN; break;
    case GDK_KEY_Home: case GDK_KEY_KP_Home: k = ctrl ? KEY_TOP : KEY_HOME; break;
    case GDK_KEY_End: case GDK_KEY_KP_End: k = ctrl ? KEY_BOTTOM : KEY_END; break;
    case GDK_KEY_Page_Up: case GDK_KEY_KP_Page_Up: k = KEY_PAGE_UP; break;
    case GDK_KEY_Page_Down: case GDK_KEY_KP_Page_Down: k = KEY_PAGE_DOWN; break;
    case GDK_KEY_Return: case GDK_KEY_KP_Enter: case GDK_KEY_ISO_Enter: k = KEY_ENTER; break;
    case GDK_KEY_Escape: k = KEY_ESCAPE; break;
    case GDK_KEY_space: if (!win.input_on && !ctrl) k = KEY_SPACE; break;
    default:
        if (!ctrl) return FALSE;
        switch (gdk_keyval_to_lower(value)) {
        case GDK_KEY_a: k = KEY_ALL; break;
        case GDK_KEY_c: k = KEY_COPY; break;
        case GDK_KEY_x: k = KEY_CUT; break;
        case GDK_KEY_v: k = KEY_PASTE; break;
        case GDK_KEY_z: k = shift ? KEY_REDO : KEY_UNDO; break;
        case GDK_KEY_y: k = KEY_REDO; break;
        case GDK_KEY_q: case GDK_KEY_w: gtk_window_close(GTK_WINDOW(win.window)); return TRUE;
        default: return FALSE;
        }
        shift = false;
    }
    if (k < 0) return FALSE;
    desk_key(k, shift && k != KEY_CUT && k != KEY_PASTE);
    return TRUE;
}

static void commit(GtkIMContext *input, const char *text, gpointer none) {
    (void)input; (void)none;
    desk_type(text, strlen(text), -1, -1);
}

static void preview(GtkIMContext *input, gpointer none) {
    (void)none;
    char *text;
    int letters;
    gtk_im_context_get_preedit_string(input, &text, NULL, &letters);
    const Field *f = desk_field();
    // An empty one that ends no preview must not replace what is selected.
    if (*text || f->from != f->to) {
        int32_t caret = (int32_t)units_of(text, (size_t)(g_utf8_offset_to_pointer(text, letters) - text));
        desk_preview(text, strlen(text), caret, caret, -1, -1);
    }
    g_free(text);
}

static gboolean surrounding(GtkIMContext *input, gpointer none) {
    (void)none;
    const Field *f = desk_field();
    if (!f->id || f->purpose == PURPOSE_PASSWORD || f->purpose == PURPOSE_NEW_PASSWORD) return FALSE;
    gtk_im_context_set_surrounding_with_selection(input, f->text, (int)f->len, (int)bytes_of(f->text, f->len, f->caret), (int)bytes_of(f->text, f->len, f->anchor));
    return TRUE;
}

// `offset` and `count` are characters, from the caret on.
static gboolean delete_near(GtkIMContext *input, int offset, int count, gpointer none) {
    (void)input; (void)none;
    const Field *f = desk_field();
    if (!f->id) return FALSE;
    const char *end = f->text + f->len, *at = f->text + bytes_of(f->text, f->len, f->caret);
    for (; offset < 0 && at > f->text; offset++) at = g_utf8_prev_char(at);
    for (; offset > 0 && at < end; offset--) at = g_utf8_next_char(at);
    const char *to = at;
    for (; count > 0 && to < end; count--) to = g_utf8_next_char(to);
    int32_t from = (int32_t)units_of(f->text, (size_t)(at - f->text));
    desk_type("", 0, from, from + (int32_t)units_of(at, (size_t)(to - at)));
    return TRUE;
}

void face_field(bool other) {
    static const GtkInputPurpose purposes[] = {GTK_INPUT_PURPOSE_FREE_FORM, GTK_INPUT_PURPOSE_URL, GTK_INPUT_PURPOSE_EMAIL, GTK_INPUT_PURPOSE_NUMBER,
        GTK_INPUT_PURPOSE_PHONE, GTK_INPUT_PURPOSE_PASSWORD, GTK_INPUT_PURPOSE_FREE_FORM, GTK_INPUT_PURPOSE_NAME, GTK_INPUT_PURPOSE_PASSWORD,
        GTK_INPUT_PURPOSE_FREE_FORM, GTK_INPUT_PURPOSE_DIGITS};
    const Field *f = desk_field();
    // Without a preview it has nothing to forget, and it must not lose a dead key.
    if (other || f->from == f->to) gtk_im_context_reset(win.input);
    if (f->id) {
        int s = gtk_widget_get_scale_factor(win.view);
        gtk_im_context_set_cursor_location(win.input, &(GdkRectangle){f->x / s, f->y / s, 1, f->h / s});
    }
    if (!other) return;
    win.input_on = f->id != 0;
    if (f->id) g_object_set(win.input, "input-purpose", purposes[f->purpose >= 0 && f->purpose < (int)G_N_ELEMENTS(purposes) ? f->purpose : 0], NULL);
    gtk_event_controller_key_set_im_context(GTK_EVENT_CONTROLLER_KEY(win.keys), f->id ? win.input : NULL);
    if (f->id) gtk_im_context_focus_in(win.input);
    else gtk_im_context_focus_out(win.input);
}

// The rest of the desk

void face_title(const char *title) { gtk_window_set_title(GTK_WINDOW(win.window), title); }

void face_copy(const char *text, size_t len) {
    char *s = g_strndup(text, len);
    gdk_clipboard_set_text(gtk_widget_get_clipboard(win.view), s);
    g_free(s);
}

static void pasted(GObject *clipboard, GAsyncResult *result, gpointer none) {
    (void)none;
    char *text = gdk_clipboard_read_text_finish(GDK_CLIPBOARD(clipboard), result, NULL);
    if (text) desk_paste(text, strlen(text));
    g_free(text);
}

void face_paste(void) { gdk_clipboard_read_text_async(gtk_widget_get_clipboard(win.view), NULL, pasted, NULL); }

void face_open(const char *url) { g_app_info_launch_default_for_uri_async(url, NULL, NULL, NULL, NULL); }

static void view_dispose(GObject *view) {
    for (GtkWidget *child; (child = gtk_widget_get_first_child(GTK_WIDGET(view))); ) gtk_widget_unparent(child);
    G_OBJECT_CLASS(view_parent_class)->dispose(view);
}

static void view_class_init(ViewClass *type) {
    GtkWidgetClass *widget = GTK_WIDGET_CLASS(type);
    widget->size_allocate = view_size_allocate;
    widget->snapshot = view_snapshot;
    G_OBJECT_CLASS(type)->dispose = view_dispose;
    static const char *const actions[] = {"text.cut", "text.copy", "text.paste", "text.all"};
    for (size_t i = 0; i < G_N_ELEMENTS(actions); i++) gtk_widget_class_install_action(widget, actions[i], NULL, menu_action);
}

static void rescaled(GObject *view, GParamSpec *what, gpointer none) {
    (void)what; (void)none;
    gtk_widget_queue_allocate(GTK_WIDGET(view));
}

// Loading the graphics driver takes ten times as long as the rest of the start, and most of the memory. So the core draws, and
// GTK without a GPU too, unless a screen asks for more than that. GTK decides before it knows the screens, so the program starts
// again for the GPU, with FLODD_GPU. Set by a person, it does the same. An app with `Ui.space` has much to draw and starts with the GPU.
static const char *const SLIM[][2] = {{"GSK_RENDERER", "cairo"}, {"GDK_DEBUG", "gl-disable"}, {"GDK_DISABLE", "gl"}};
static bool slim;

static void go_slim(void) {
#ifndef GPU
    slim = !g_getenv("FLODD_GPU") && !g_getenv("GSK_RENDERER");
#endif
    if (!slim) return;
    for (size_t i = 0; i < G_N_ELEMENTS(SLIM); i++) g_setenv(SLIM[i][0], SLIM[i][1], TRUE);
    // Pictures come and go with each frame. Their memory stays here in between, which spares a fifth of the time.
    mallopt(M_MMAP_THRESHOLD, 1 << 25);
    mallopt(M_TRIM_THRESHOLD, 1 << 25);
}

// Not for the programs that this one starts.
static void forget_slim(void) { for (size_t i = 0; slim && i < G_N_ELEMENTS(SLIM); i++) g_unsetenv(SLIM[i][0]); }

static bool light(void) {
    GdkDisplay *display = gdk_display_get_default();
    GListModel *all = gdk_display_get_monitors(display);
    double most = 0, limit = strstr(G_OBJECT_TYPE_NAME(display), "X11") ? LIGHT / 2 : LIGHT;
    for (guint at = 0; at < g_list_model_get_n_items(all); at++) {
        GdkMonitor *screen = g_list_model_get_item(all, at);
        GdkRectangle box;
        gdk_monitor_get_geometry(screen, &box);
        double scale = gdk_monitor_get_scale_factor(screen), rate = MAX(gdk_monitor_get_refresh_rate(screen), 60000) / 1000.0;
        most = MAX(most, box.width * scale * box.height * scale * rate);
        g_object_unref(screen);
    }
    return most <= limit;
}

static void add_area(GtkWidget *view) {
    win.area = gtk_gl_area_new();
G_GNUC_BEGIN_IGNORE_DEPRECATIONS // its successor needs GTK 4.12
    gtk_gl_area_set_use_es(GTK_GL_AREA(win.area), TRUE);
G_GNUC_END_IGNORE_DEPRECATIONS
    gtk_gl_area_set_auto_render(GTK_GL_AREA(win.area), FALSE);
    gtk_widget_set_can_target(win.area, FALSE);
    gtk_widget_set_parent(win.area, view);
    g_signal_connect(win.area, "realize", G_CALLBACK(open_gl), NULL);
    g_signal_connect(win.area, "unrealize", G_CALLBACK(close_gl), NULL);
    g_signal_connect(win.area, "render", G_CALLBACK(draw), NULL);
}

static void drop(gpointer texture) { if (texture) g_object_unref(texture); }

static void view_init(View *self) {
    GtkWidget *view = win.view = GTK_WIDGET(self);
    win.rows = g_ptr_array_new_with_free_func(drop);
    g_signal_connect(view, "notify::scale-factor", G_CALLBACK(rescaled), NULL);

    GtkEventController *all = gtk_event_controller_legacy_new(), *motion = gtk_event_controller_motion_new();
    GtkEventController *scroll = gtk_event_controller_scroll_new(GTK_EVENT_CONTROLLER_SCROLL_BOTH_AXES | GTK_EVENT_CONTROLLER_SCROLL_KINETIC);
    g_signal_connect(all, "event", G_CALLBACK(pointer), NULL);
    g_signal_connect(motion, "leave", G_CALLBACK(left), NULL);
    g_signal_connect(scroll, "scroll-begin", G_CALLBACK(fingers), GUINT_TO_POINTER(FL_PAD_HELD));
    g_signal_connect(scroll, "scroll-end", G_CALLBACK(fingers), GUINT_TO_POINTER(FL_PAD_ROLLS));
    g_signal_connect(scroll, "scroll", G_CALLBACK(wheel), NULL);
    g_signal_connect(scroll, "decelerate", G_CALLBACK(roll_on), NULL);
    gtk_widget_add_controller(view, all);
    gtk_widget_add_controller(view, motion);
    gtk_widget_add_controller(view, scroll);

    win.input = gtk_im_multicontext_new();
    gtk_im_context_set_client_widget(win.input, view);
    g_signal_connect(win.input, "commit", G_CALLBACK(commit), NULL);
    g_signal_connect(win.input, "preedit-changed", G_CALLBACK(preview), NULL);
    g_signal_connect(win.input, "retrieve-surrounding", G_CALLBACK(surrounding), NULL);
    g_signal_connect(win.input, "delete-surrounding", G_CALLBACK(delete_near), NULL);
}

#if defined DEVICE || defined LINKS
// An address from a notification, or from a link that started the program again.
static void visit(GSimpleAction *action, GVariant *address, gpointer none) {
    (void)action; (void)none;
    gtk_window_present(GTK_WINDOW(win.window));
    if (*g_variant_get_string(address, NULL)) desk_visit(g_variant_get_string(address, NULL));
}

static void hear_visits(void) {
    GSimpleAction *action = g_simple_action_new("visit", G_VARIANT_TYPE_STRING);
    g_signal_connect(action, "activate", G_CALLBACK(visit), NULL);
    g_action_map_add_action(G_ACTION_MAP(g_application_get_default()), G_ACTION(action));
    g_object_unref(action);
}
#endif

static void activate(GApplication *app, gpointer none) {
    (void)none;
    // A second start brings the window to the front.
    if (win.window) { gtk_window_present(GTK_WINDOW(win.window)); return; }
#if defined DEVICE || defined LINKS
    hear_visits();
#endif
    if (slim && !light()) {
        forget_slim();
        g_setenv("FLODD_GPU", "1", TRUE);
        execv("/proc/self/exe", win.words);
        slim = false;
    }
    win.window = gtk_application_window_new(GTK_APPLICATION(app));
    gtk_window_set_default_size(GTK_WINDOW(win.window), 960, 720);
    gtk_widget_set_size_request(win.window, 320, 320);
    face_title(TITLE);
#ifdef GEAR
    g_signal_connect(win.window, "notify::is-active", G_CALLBACK(turned_active), NULL);
#endif
#ifdef HOLDS
    g_signal_connect(win.window, "notify::is-active", G_CALLBACK(turned_front), NULL);
#endif
    // Before the window's own keys, which would move GTK's focus.
    win.keys = gtk_event_controller_key_new();
    gtk_event_controller_set_propagation_phase(win.keys, GTK_PHASE_CAPTURE);
    g_signal_connect(win.keys, "key-pressed", G_CALLBACK(key), NULL);
#ifdef HOLDS
    g_signal_connect(win.keys, "key-released", G_CALLBACK(key_up), NULL);
#endif
    gtk_widget_add_controller(win.window, win.keys);
    GtkWidget *view = g_object_new(view_get_type(), NULL);
    if (!slim) add_area(view);
#ifdef VIEW
    GtkWidget *over = gtk_overlay_new();
    gtk_overlay_set_child(GTK_OVERLAY(over), view);
    gtk_window_set_child(GTK_WINDOW(win.window), over);
#else
    gtk_window_set_child(GTK_WINDOW(win.window), view);
#endif
    gtk_window_present(GTK_WINDOW(win.window));
    forget_slim();
}

int main(int count, char **words) {
    win.address = count > 1 ? words[1] : "";
    win.words = words;
    go_slim();
#ifdef RELOAD
    GApplicationFlags flags = G_APPLICATION_NON_UNIQUE; // beside the installed app
#else
    GApplicationFlags flags = G_APPLICATION_DEFAULT_FLAGS;
#endif
    GtkApplication *app = gtk_application_new(APP_ID, flags);
    g_signal_connect(app, "activate", G_CALLBACK(activate), NULL);
#ifdef LINKS
    // The window that is open already takes the link.
    if (*win.address && g_application_register(G_APPLICATION(app), NULL, NULL) && g_application_get_is_remote(G_APPLICATION(app)))
        g_action_group_activate_action(G_ACTION_GROUP(app), "visit", g_variant_new_string(win.address));
#endif
    int code = g_application_run(G_APPLICATION(app), 1, words);
    g_object_unref(app);
    return code;
}
