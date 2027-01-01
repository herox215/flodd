// Catches the mouse on Linux, for packages/flodd/extras/device/caught.blood. GTK has no call for it, so this asks X11 and Wayland themselves.
#include "desk.h"
#include "window.h"
#include <gdk/gdk.h>
#ifdef GDK_WINDOWING_X11
#include <gdk/x11/gdkx.h>
#include <glib-unix.h>
#endif
#ifdef GDK_WINDOWING_WAYLAND
#include <gdk/wayland/gdkwayland.h>
#endif

enum { NOTCH = 100 }; // as in window.c

static GtkEventController *ears; // hears the buttons, the wheel and Escape while the mouse is caught

static uint32_t bit_of(unsigned button) {
    switch (button) { case 1: return 1; case 2: return 4; case 3: return 2; case 8: return 8; case 9: return 16; default: return 0; }
}

// X11: another connection grabs the mouse, so GTK hears nothing of it. The mouse goes back to the middle of the window again and again,
// so that it never comes to an edge.
#ifdef GDK_WINDOWING_X11
enum { PATIENCE = 50, AGAIN = 10, FAR = 100 };

static struct {
    Display *to; // NULL while it is not caught
    guint source, later;
    int tries;
    int from_x, from_y, x, y; // where it was caught, and where it is
    int mid_x, mid_y;
    unsigned long warp; // the number of the request that brought it to the middle, 0 once that is done
} x11;

static void center(void) {
    x11.warp = NextRequest(x11.to);
    XWarpPointer(x11.to, None, DefaultRootWindow(x11.to), 0, 0, 0, 0, x11.mid_x, x11.mid_y);
    XFlush(x11.to);
}

static gboolean hear_x11(int file, GIOCondition what, gpointer none) {
    (void)file; (void)what; (void)none;
    float scale = (float)gtk_widget_get_scale_factor(window_view());
    while (x11.to && XPending(x11.to)) {
        XEvent e;
        XNextEvent(x11.to, &e);
        if (e.type == MotionNotify) {
            // From this request on the places are seen from the middle.
            if (x11.warp && e.xmotion.serial >= x11.warp) { x11.x = x11.mid_x; x11.y = x11.mid_y; x11.warp = 0; }
            int dx = e.xmotion.x_root - x11.x, dy = e.xmotion.y_root - x11.y;
            x11.x += dx;
            x11.y += dy;
            if (dx || dy) desk_mouse((float)dx / scale, (float)dy / scale, 0);
            if (!x11.warp && (abs(x11.x - x11.mid_x) > FAR || abs(x11.y - x11.mid_y) > FAR)) center();
        } else if (e.type == ButtonPress || e.type == ButtonRelease) {
            unsigned button = e.xbutton.button;
            if (button == 4 || button == 5) { if (e.type == ButtonPress) desk_mouse(0, 0, button == 4 ? -NOTCH : NOTCH); }
            else desk_button(bit_of(button), e.type == ButtonPress);
        }
    }
    return G_SOURCE_CONTINUE;
}

static void free_x11(void) {
    if (x11.later) g_source_remove(x11.later);
    if (x11.source) {
        g_source_remove(x11.source);
        XWarpPointer(x11.to, None, DefaultRootWindow(x11.to), 0, 0, 0, 0, x11.from_x, x11.from_y);
    }
    if (x11.to) XCloseDisplay(x11.to); // which ends the grab
    memset(&x11, 0, sizeof x11);
}

static gboolean grab_x11(gpointer none) {
    (void)none;
    Window window = gdk_x11_surface_get_xid(gtk_native_get_surface(gtk_widget_get_native(window_view()))), root = DefaultRootWindow(x11.to), child;
    static const char empty[1];
    XColor black = {0};
    Pixmap dot = XCreateBitmapFromData(x11.to, window, empty, 1, 1);
    Cursor nothing = XCreatePixmapCursor(x11.to, dot, dot, &black, &black, 0, 0);
    XFreePixmap(x11.to, dot);
    int got = XGrabPointer(x11.to, window, False, ButtonPressMask | ButtonReleaseMask | PointerMotionMask, GrabModeAsync, GrabModeAsync, None, nothing, CurrentTime);
    XFreeCursor(x11.to, nothing);
    // A button that is still down belongs to GTK.
    if (got == AlreadyGrabbed && x11.tries++ < PATIENCE) return G_SOURCE_CONTINUE;
    x11.later = 0;
    if (got != GrabSuccess) { desk_freed(RESULT_DISMISSED); return G_SOURCE_REMOVE; }
    int x, y;
    unsigned mask, width, height, border, depth;
    XQueryPointer(x11.to, root, &root, &child, &x11.from_x, &x11.from_y, &x, &y, &mask);
    XGetGeometry(x11.to, window, &root, &x, &y, &width, &height, &border, &depth);
    XTranslateCoordinates(x11.to, window, root, (int)width / 2, (int)height / 2, &x11.mid_x, &x11.mid_y, &child);
    x11.x = x11.from_x;
    x11.y = x11.from_y;
    center();
    x11.source = g_unix_fd_add(ConnectionNumber(x11.to), G_IO_IN, hear_x11, NULL);
    desk_caught();
    if (x11.to) hear_x11(0, G_IO_IN, NULL); // what came with the answers above
    return G_SOURCE_REMOVE;
}

static bool catch_x11(GdkDisplay *display) {
    if (!GDK_IS_X11_DISPLAY(display)) return false;
    x11.to = XOpenDisplay(gdk_display_get_name(display));
    if (!x11.to) return false;
    x11.later = g_timeout_add(AGAIN, grab_x11, NULL);
    return true;
}
#else
#define free_x11()
#define catch_x11(display) false
#endif

// Wayland: the protocols pointer-constraints and relative-pointer, as wayland-scanner would write them down, but only what is needed.
#ifdef GDK_WINDOWING_WAYLAND
typedef struct wl_message Message;
enum { LOCK = 1, RELATIVE = 1, ONCE = 1 };
static const struct wl_interface *nothing[6];
static const struct wl_interface locked_type = {"zwp_locked_pointer_v1", 1, 3, (const Message[]){{"destroy", "", nothing}, {"set_cursor_position_hint", "ff", nothing}, {"set_region", "?o", nothing}},
    2, (const Message[]){{"locked", "", nothing}, {"unlocked", "", nothing}}};
static const struct wl_interface moves_type = {"zwp_relative_pointer_v1", 1, 1, (const Message[]){{"destroy", "", nothing}}, 1, (const Message[]){{"relative_motion", "uuffff", nothing}}};
static const struct wl_interface *locks[] = {&locked_type, &wl_surface_interface, &wl_pointer_interface, &wl_region_interface, NULL}, *relates[] = {&moves_type, &wl_pointer_interface};
static const struct wl_interface constraints_type = {"zwp_pointer_constraints_v1", 1, 3, (const Message[]){{"destroy", "", nothing}, {"lock_pointer", "noo?ou", locks}, {"confine_pointer", "noo?ou", nothing}}, 0, NULL};
static const struct wl_interface relative_type = {"zwp_relative_pointer_manager_v1", 1, 2, (const Message[]){{"destroy", "", nothing}, {"get_relative_pointer", "no", relates}}, 0, NULL};

static struct { struct wl_proxy *constraints, *relative, *lock, *moves; bool looked; } way;

static void found(void *none, struct wl_registry *all, uint32_t name, const char *type, uint32_t version) {
    (void)none; (void)version;
    if (!strcmp(type, constraints_type.name)) way.constraints = wl_registry_bind(all, name, &constraints_type, 1);
    if (!strcmp(type, relative_type.name)) way.relative = wl_registry_bind(all, name, &relative_type, 1);
}
static void lost(void *none, struct wl_registry *all, uint32_t name) { (void)none; (void)all; (void)name; }

// Asks for both protocols once, apart from what GTK waits for.
static void look(struct wl_display *display) {
    static const struct wl_registry_listener hears = {found, lost};
    way.looked = true;
    struct wl_event_queue *queue = wl_display_create_queue(display);
    struct wl_display *apart = wl_proxy_create_wrapper(display);
    wl_proxy_set_queue((struct wl_proxy *)apart, queue);
    struct wl_registry *all = wl_display_get_registry(apart);
    wl_proxy_wrapper_destroy(apart);
    wl_registry_add_listener(all, &hears, NULL);
    wl_display_roundtrip_queue(display, queue);
    wl_registry_destroy(all);
    // From here on GTK hands out what they say.
    if (way.constraints) wl_proxy_set_queue(way.constraints, NULL);
    if (way.relative) wl_proxy_set_queue(way.relative, NULL);
    wl_event_queue_destroy(queue);
}

static void locked(void *none, struct wl_proxy *lock) { (void)none; (void)lock; desk_caught(); }
static void unlocked(void *none, struct wl_proxy *lock) { (void)none; (void)lock; desk_freed(RESULT_DISMISSED); }
static void went(void *none, struct wl_proxy *moves, uint32_t high, uint32_t low, wl_fixed_t dx, wl_fixed_t dy, wl_fixed_t raw_x, wl_fixed_t raw_y) {
    (void)none; (void)moves; (void)high; (void)low; (void)raw_x; (void)raw_y;
    desk_mouse((float)wl_fixed_to_double(dx), (float)wl_fixed_to_double(dy), 0);
}

static void end_proxy(struct wl_proxy **p) {
    if (*p) wl_proxy_marshal_flags(*p, 0, NULL, 1, WL_MARSHAL_FLAG_DESTROY);
    *p = NULL;
}

static void free_wayland(void) { end_proxy(&way.moves); end_proxy(&way.lock); }

static bool catch_wayland(GdkDisplay *display) {
    static void (*const locks_say[])(void) = {(void (*)(void))locked, (void (*)(void))unlocked}, (*const moves_say[])(void) = {(void (*)(void))went};
    if (!GDK_IS_WAYLAND_DISPLAY(display)) return false;
    if (!way.looked) look(gdk_wayland_display_get_wl_display(display));
    struct wl_pointer *mouse = gdk_wayland_device_get_wl_pointer(gdk_seat_get_pointer(gdk_display_get_default_seat(display)));
    if (!way.constraints || !way.relative || !mouse) return false;
    struct wl_surface *surface = gdk_wayland_surface_get_wl_surface(gtk_native_get_surface(gtk_widget_get_native(window_view())));
    way.lock = wl_proxy_marshal_flags(way.constraints, LOCK, &locked_type, 1, 0, NULL, surface, mouse, NULL, ONCE);
    way.moves = wl_proxy_marshal_flags(way.relative, RELATIVE, &moves_type, 1, 0, NULL, mouse);
    wl_proxy_add_listener(way.lock, (void (**)(void))locks_say, NULL);
    wl_proxy_add_listener(way.moves, (void (**)(void))moves_say, NULL);
    // Some hold it only after the next picture.
    gtk_widget_queue_draw(window_view());
    return true;
}
#else
#define free_wayland()
#define catch_wayland(display) false
#endif

static gboolean hear(GtkEventControllerLegacy *controller, GdkEvent *event, gpointer none) {
    (void)controller; (void)none;
    switch ((int)gdk_event_get_event_type(event)) {
    case GDK_KEY_PRESS:
        if (gdk_key_event_get_keyval(event) != GDK_KEY_Escape) return FALSE;
        desk_freed(RESULT_DISMISSED);
        return TRUE;
    case GDK_BUTTON_PRESS: desk_button(bit_of(gdk_button_event_get_button(event)), true); return TRUE;
    case GDK_BUTTON_RELEASE: desk_button(bit_of(gdk_button_event_get_button(event)), false); return TRUE;
    case GDK_SCROLL: {
        double dx, dy;
        gdk_scroll_event_get_deltas(event, &dx, &dy);
        desk_mouse(0, 0, (float)(dy * (gdk_scroll_event_get_unit(event) == GDK_SCROLL_UNIT_WHEEL ? NOTCH : 1)));
        return TRUE;
    }
    case GDK_MOTION_NOTIFY: return TRUE;
    default: return FALSE;
    }
}

static void turned(GtkWindow *window, GParamSpec *what, gpointer none) {
    (void)what; (void)none;
    if (!gtk_window_is_active(window)) desk_freed(RESULT_DISMISSED);
}

void face_catch(bool on) {
    GtkWidget *window = GTK_WIDGET(gtk_widget_get_root(window_view()));
    GdkDisplay *display = gtk_widget_get_display(window);
    free_x11();
    free_wayland();
    if (ears) {
        g_signal_handlers_disconnect_by_func(window, turned, NULL);
        gtk_widget_remove_controller(window, ears);
        gtk_widget_set_cursor(window_view(), NULL);
        ears = NULL;
    }
    if (!on) return;
    if (!catch_x11(display) && !catch_wayland(display)) { desk_freed(RESULT_REFUSED); return; }
    ears = gtk_event_controller_legacy_new();
    gtk_event_controller_set_propagation_phase(ears, GTK_PHASE_CAPTURE);
    g_signal_connect(ears, "event", G_CALLBACK(hear), NULL);
    gtk_widget_add_controller(window, ears);
    g_signal_connect(window, "notify::is-active", G_CALLBACK(turned), NULL);
}
