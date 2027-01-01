#pragma once
// Loading the graphics driver takes ten times as long as the rest of the start, and most of the memory. So the core draws, and
// GTK without a GPU too, unless a screen asks for more than that. GTK decides before it knows the screens, so the program starts
// again for the GPU, with FLODD_GPU. Set by a person, it does the same. An app with a space or an effect has much to draw and starts with
// the GPU, and so does a development build, which can show both.
#include <gtk/gtk.h>
#include <stdbool.h>
#include <string.h>
#include <unistd.h>

// The pixels a second that a screen may ask for and the core still draws, a bit more than those of 1920 x 1080 at 120 Hz. X11 needs
// twice the time for them, because they go to it as a copy.
#define LIGHT 255e6
static const char *const SLIM[][2] = {{"GSK_RENDERER", "cairo"}, {"GDK_DEBUG", "gl-disable"}, {"GDK_DISABLE", "gl"}};
static bool slim;

static void go_slim(void) {
#ifndef GPU
    slim = !g_getenv("FLODD_GPU") && !g_getenv("GSK_RENDERER");
#endif
    if (!slim) return;
    for (size_t i = 0; i < G_N_ELEMENTS(SLIM); i++) g_setenv(SLIM[i][0], SLIM[i][1], TRUE);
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

// Starts the program again for the GPU when a screen needs it. `words` are those it was started with.
static void want_gpu(char **words) {
    if (!slim || light()) return;
    forget_slim();
    g_setenv("FLODD_GPU", "1", TRUE);
    execv("/proc/self/exe", words);
    slim = false;
}
