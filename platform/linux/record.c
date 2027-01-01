// The microphone, for packages/flodd/extras/device/record.blood. As in scan.c, GStreamer is looked for at run time.
#include "../desktop/desk.h"
#include "window.h"
#include <dlfcn.h>
#include <glib/gstdio.h>
#include <string.h>

enum { STOPPED = 1, PLAYS = 4 }; // GST_STATE_NULL, GST_STATE_PLAYING
enum { FAILED = 1 << 1, ENDED = 1 << 0 }; // GST_MESSAGE_ERROR, GST_MESSAGE_EOS

static struct {
    void *(*parse)(const char *, GError **);
    int (*state)(void *, int), (*send)(void *, void *);
    void *(*bus)(void *), *(*news)(void *, int64_t, int), *(*eos)(void);
    void (*free_message)(void *);
} gst;

typedef struct { uint32_t id; void *line; char *file; guint clock; gint64 stop; bool ending; } Take;

static GList *takes;

static bool find_all(void) {
    if (gst.free_message) return true;
    int (*start)(int *, char ***, GError **);
    void *lib = dlopen("libgstreamer-1.0.so.0", RTLD_LAZY);
    if (!lib) return false;
    const struct { void *to; const char *name; } all[] = {
        {&start, "gst_init_check"}, {&gst.parse, "gst_parse_launch"}, {&gst.state, "gst_element_set_state"}, {&gst.send, "gst_element_send_event"},
        {&gst.bus, "gst_element_get_bus"}, {&gst.news, "gst_bus_timed_pop_filtered"}, {&gst.eos, "gst_event_new_eos"}, {&gst.free_message, "gst_mini_object_unref"}};
    for (size_t i = 0; i < G_N_ELEMENTS(all); i++) {
        void *f = dlsym(lib, all[i].name);
        if (!f) return false;
        memcpy(all[i].to, &f, sizeof f);
    }
    return start(NULL, NULL, NULL);
}

static Take *find(uint32_t id) {
    for (GList *l = takes; l; l = l->next) if (((Take *)l->data)->id == id) return l->data;
    return NULL;
}

static void drop(Take *t) {
    takes = g_list_remove(takes, t);
    g_source_remove(t->clock);
    gst.state(t->line, STOPPED);
    g_object_unref(t->line);
    g_unlink(t->file);
    g_free(t->file);
    g_free(t);
}

static gboolean look(gpointer raw) {
    Take *t = raw;
    void *bus = gst.bus(t->line), *news = gst.news(bus, 0, FAILED | ENDED);
    g_object_unref(bus);
    if (!news) {
        // The rest of the sound and the end of the file still have to be written.
        if (!t->ending && g_get_monotonic_time() >= t->stop) { t->ending = true; gst.send(t->line, gst.eos()); }
        return G_SOURCE_CONTINUE;
    }
    gst.free_message(news);
    // A microphone never ends by itself, so before that it can only have failed.
    char *sound = NULL;
    gsize len = 0;
    uint32_t id = t->id;
    bool whole = t->ending && g_file_get_contents(t->file, &sound, &len, NULL) && len;
    if (!whole) g_printerr("no recording: the microphone does not start\n");
    drop(t);
    static const char head[] = "Type: audio/ogg";
    if (whole) desk_answer(id, RESULT_DONE, head, sizeof head - 1, sound, len); else desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0);
    g_free(sound);
    return G_SOURCE_CONTINUE; // `drop` took the clock
}

void face_record(uint32_t id, uint32_t longest) {
    // Tests give a tone instead of a microphone.
    const char *from = g_getenv("FLODD_MICROPHONE");
    char *file = NULL;
    int open = g_file_open_tmp("flodd-XXXXXX.ogg", &file, NULL);
    if (open >= 0) g_close(open, NULL);
    char *line = g_strconcat(from ? from : "autoaudiosrc", " ! audioconvert ! audioresample ! opusenc ! oggmux ! filesink location=\"", file, "\"", NULL);
    GError *error = NULL;
    void *made = open >= 0 && find_all() ? gst.parse(line, &error) : NULL;
    g_free(line);
    if (!made || error) { // it can also be a line with a part missing
        if (error) { g_printerr("no recording: %s\n", error->message); g_error_free(error); }
        if (made) g_object_unref(g_object_ref_sink(made));
        if (file) g_unlink(file);
        g_free(file);
        desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0);
        return;
    }
    Take *t = g_new0(Take, 1);
    *t = (Take){.id = id, .line = g_object_ref_sink(made), .file = file, .stop = g_get_monotonic_time() + (gint64)longest * 1000};
    takes = g_list_prepend(takes, t);
    gst.state(t->line, PLAYS);
    t->clock = g_timeout_add(50, look, t);
}

void face_recorded(uint32_t id) {
    Take *t = find(id);
    if (t) t->stop = 0;
}

bool record_hang_up(uint32_t id) {
    Take *t = find(id);
    if (t) drop(t);
    return t != NULL;
}
