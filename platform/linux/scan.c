// The camera until it sees a code. GStreamer brings its pictures, and packages/flodd/extras/scan/scan.blood reads them. GTK loads GStreamer only when
// something plays, so this looks for it at run time too, and a program starts without it.
#include "../desktop/desk.h"
#include "window.h"
#include <dlfcn.h>
#include <string.h>

uint32_t fl_scan(const uint8_t *gray, size_t gray_len, uint32_t w, uint32_t h, uint8_t *out, size_t len);

enum { STOPPED = 1, PLAYS = 4 }; // GST_STATE_NULL, GST_STATE_PLAYING
enum { EVERY = 80, TEXT = 8192 };

static struct {
    void *(*parse)(const char *, GError **);
    void *(*part)(void *, const char *);
    int (*state)(void *, int);
    void *(*buffer)(void *), *(*caps)(void *), *(*first)(void *, unsigned);
    int (*number)(void *, const char *, int *);
    size_t (*copy)(void *, size_t, void *, size_t), (*size)(void *);
    void (*free_sample)(void *);
    void *(*bus)(void *), *(*news)(void *, int64_t, int);
} gst;

static struct {
    uint32_t id;
    GtkWindow *sheet;
    GtkPicture *picture;
    void *line, *out;
    guint clock;
} scan;

static bool find_all(void) {
    if (gst.news) return true;
    int (*start)(int *, char ***, GError **);
    void *lib = dlopen("libgstreamer-1.0.so.0", RTLD_LAZY);
    if (!lib) return false;
    const struct { void *to; const char *name; } all[] = {
        {&start, "gst_init_check"}, {&gst.parse, "gst_parse_launch"}, {&gst.part, "gst_bin_get_by_name"}, {&gst.state, "gst_element_set_state"},
        {&gst.buffer, "gst_sample_get_buffer"}, {&gst.caps, "gst_sample_get_caps"}, {&gst.first, "gst_caps_get_structure"},
        {&gst.number, "gst_structure_get_int"}, {&gst.copy, "gst_buffer_extract"}, {&gst.size, "gst_buffer_get_size"},
        {&gst.free_sample, "gst_mini_object_unref"}, {&gst.bus, "gst_element_get_bus"}, {&gst.news, "gst_bus_timed_pop_filtered"}};
    for (size_t i = 0; i < G_N_ELEMENTS(all); i++) {
        void *f = dlsym(lib, all[i].name);
        if (!f) return false;
        memcpy(all[i].to, &f, sizeof f);
    }
    return start(NULL, NULL, NULL);
}

static void end(uint32_t code, const void *text, size_t len) {
    if (!scan.line) return;
    g_source_remove(scan.clock);
    gst.state(scan.line, STOPPED);
    g_object_unref(scan.out);
    g_object_unref(scan.line);
    scan.line = NULL;
    gtk_window_destroy(scan.sheet);
    desk_answer(scan.id, code, NULL, 0, text, len);
}

static gboolean look(gpointer none) {
    (void)none;
    void *bus = gst.bus(scan.line), *bad = gst.news(bus, 0, 1 << 1); // GST_MESSAGE_ERROR
    g_object_unref(bus);
    if (bad) { // no camera, or another program has it
        gst.free_sample(bad);
        g_printerr("no scan: the camera does not start\n");
        end(RESULT_REFUSED, NULL, 0);
        return G_SOURCE_CONTINUE;
    }
    void *sample = NULL;
    g_signal_emit_by_name(scan.out, "try-pull-sample", (uint64_t)0, &sample);
    if (!sample) return G_SOURCE_CONTINUE;
    int w = 0, h = 0;
    void *about = gst.first(gst.caps(sample), 0), *buffer = gst.buffer(sample);
    gst.number(about, "width", &w);
    gst.number(about, "height", &h);
    size_t n = (size_t)w * (size_t)h;
    uint8_t text[TEXT];
    uint32_t len = 0;
    if (n && gst.size(buffer) == n * 4) {
        uint8_t *px = g_malloc(n * 4), *gray = g_malloc(n);
        gst.copy(buffer, 0, px, n * 4);
        for (size_t i = 0; i < n; i++) gray[i] = (uint8_t)((px[4 * i] + 2 * px[4 * i + 1] + px[4 * i + 2]) >> 2);
        len = fl_scan(gray, n, (uint32_t)w, (uint32_t)h, text, sizeof text);
        GBytes *all = g_bytes_new_take(px, n * 4);
        GdkTexture *seen = gdk_memory_texture_new(w, h, GDK_MEMORY_R8G8B8A8, all, (size_t)w * 4);
        gtk_picture_set_paintable(scan.picture, GDK_PAINTABLE(seen));
        g_object_unref(seen);
        g_bytes_unref(all);
        g_free(gray);
    }
    gst.free_sample(sample);
    if (len) end(RESULT_DONE, text, len);
    return G_SOURCE_CONTINUE;
}

static gboolean closed(GtkWindow *sheet, gpointer none) { (void)sheet; (void)none; end(RESULT_DISMISSED, NULL, 0); return TRUE; }
static void left(GtkButton *button, gpointer none) { (void)button; (void)none; end(RESULT_DISMISSED, NULL, 0); }
static gboolean key(GtkEventControllerKey *keys, guint k, guint code, GdkModifierType with, gpointer none) {
    (void)keys; (void)code; (void)with; (void)none;
    if (k != GDK_KEY_Escape) return FALSE;
    end(RESULT_DISMISSED, NULL, 0);
    return TRUE;
}

void face_scan(uint32_t id, const char *close, const char *hint) {
    // Tests give a picture instead of a camera.
    const char *from = g_getenv("FLODD_CAMERA");
    char *line = g_strconcat(from ? from : "autovideosrc", " ! videoconvert ! videoscale ! video/x-raw,format=RGBA,width=1280,pixel-aspect-ratio=1/1"
        " ! appsink name=out max-buffers=1 drop=true", NULL);
    GError *error = NULL;
    void *made = !scan.line && find_all() ? gst.parse(line, &error) : NULL;
    g_free(line);
    if (error) { // it can also be a line with a part missing
        g_printerr("no scan: %s\n", error->message);
        g_error_free(error);
        if (made) g_object_unref(g_object_ref_sink(made));
        made = NULL;
    }
    if (!made) { desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    scan.id = id;
    scan.line = g_object_ref_sink(made);
    scan.out = gst.part(made, "out");
    if (!scan.out) { g_object_unref(scan.line); scan.line = NULL; desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    scan.sheet = GTK_WINDOW(gtk_window_new());
    scan.picture = GTK_PICTURE(gtk_picture_new());
    GtkWidget *all = gtk_box_new(GTK_ORIENTATION_VERTICAL, 12), *words = gtk_label_new(hint), *button = gtk_button_new_with_label(close);
    gtk_widget_set_vexpand(GTK_WIDGET(scan.picture), TRUE);
    gtk_widget_set_halign(button, GTK_ALIGN_CENTER);
    gtk_widget_set_margin_bottom(button, 16);
    gtk_label_set_wrap(GTK_LABEL(words), TRUE);
    gtk_box_append(GTK_BOX(all), GTK_WIDGET(scan.picture));
    gtk_box_append(GTK_BOX(all), words);
    gtk_box_append(GTK_BOX(all), button);
    gtk_window_set_child(scan.sheet, all);
    gtk_window_set_title(scan.sheet, hint);
    gtk_window_set_default_size(scan.sheet, 640, 520);
    gtk_window_set_modal(scan.sheet, TRUE);
    gtk_window_set_transient_for(scan.sheet, GTK_WINDOW(gtk_widget_get_root(window_view())));
    GtkEventController *keys = gtk_event_controller_key_new();
    g_signal_connect(keys, "key-pressed", G_CALLBACK(key), NULL);
    gtk_widget_add_controller(GTK_WIDGET(scan.sheet), keys);
    g_signal_connect(button, "clicked", G_CALLBACK(left), NULL);
    g_signal_connect(scan.sheet, "close-request", G_CALLBACK(closed), NULL);
    gtk_window_present(scan.sheet);
    gst.state(scan.line, PLAYS);
    scan.clock = g_timeout_add(EVERY, look, NULL);
}
