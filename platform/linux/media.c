// Whether the system can play sounds and videos. GTK hands them to GStreamer, which ends the whole program when its player is missing,
// as on a system without the package gstreamer1.0-plugins-base. So the app asks before.
#include "window.h"
#include <dlfcn.h>

bool media_here(void) {
    static int here = -1;
    if (here >= 0) return here;
    here = 0;
    void *gst = dlopen("libgstreamer-1.0.so.0", RTLD_LAZY);
    if (!gst) return false;
    gboolean (*start)(int *, char ***, GError **) = (gboolean (*)(int *, char ***, GError **))dlsym(gst, "gst_init_check");
    void *(*find)(const char *) = (void *(*)(const char *))dlsym(gst, "gst_element_factory_find");
    if (start && find && start(NULL, NULL, NULL)) here = find("playbin") != NULL;
    if (!here) g_printerr("sounds and videos need the package gstreamer1.0-plugins-base\n");
    return here;
}
