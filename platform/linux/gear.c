// The orders of packages/flodd/extras/device/gear.blood, in an app that uses one of them: any file, the clipboard, sounds, lines to a server and more.
#include "../desktop/desk.h"
#include "window.h"
#include <libsoup/soup.h>
#include <string.h>

static void answer(uint32_t id, uint32_t code) { desk_answer(id, code, NULL, 0, NULL, 0); }

// What goes on until it ends or the app stops it: a sound, a line, or waiting for the network.
typedef struct { uint32_t id; GtkMediaStream *sound; SoupWebsocketConnection *line; GCancellable *stop; gulong online; GFile *made; } Lasting;

static GList *lasting;

static Lasting *begin(uint32_t id) {
    Lasting *l = g_new0(Lasting, 1);
    l->id = id;
    lasting = g_list_prepend(lasting, l);
    return l;
}

static Lasting *find(uint32_t id) {
    for (GList *l = lasting; l; l = l->next) if (((Lasting *)l->data)->id == id) return l->data;
    return NULL;
}

// Nothing is heard of it after this.
static void end(Lasting *l) {
    lasting = g_list_remove(lasting, l);
    if (l->sound) {
        g_signal_handlers_disconnect_by_data(l->sound, l);
        gtk_media_stream_pause(l->sound);
        g_object_unref(l->sound);
    }
    if (l->line) {
        g_signal_handlers_disconnect_by_data(l->line, l);
        if (soup_websocket_connection_get_state(l->line) == SOUP_WEBSOCKET_STATE_OPEN) soup_websocket_connection_close(l->line, SOUP_WEBSOCKET_CLOSE_NORMAL, NULL);
        g_object_unref(l->line);
    }
    if (l->stop) { g_cancellable_cancel(l->stop); g_object_unref(l->stop); }
    if (l->made) { g_file_delete(l->made, NULL, NULL); g_object_unref(l->made); }
    if (l->online) g_signal_handler_disconnect(g_network_monitor_get_default(), l->online);
    g_free(l);
}

static void over(Lasting *l, uint32_t code) {
    uint32_t id = l->id;
    end(l);
    answer(id, code);
}

bool gear_hang_up(uint32_t id) {
    Lasting *l = find(id);
    if (l) end(l);
    return l != NULL;
}

// Any file

typedef struct { uint32_t id; GFile *file; } Picked;

static void picked(GObject *source, GAsyncResult *result, gpointer raw) {
    Picked *p = raw;
    char *bytes = NULL;
    gsize len = 0;
    if (g_file_load_contents_finish(G_FILE(source), result, &bytes, &len, NULL, NULL)) {
        char *name = g_file_get_basename(p->file);
        char *kind = g_content_type_guess(name, (const guchar *)bytes, len, NULL), *type = g_content_type_get_mime_type(kind);
        char *head = g_strdup_printf("Name: %s\nType: %s", g_strdelimit(name, "\n", ' '), type ? type : "");
        desk_answer(p->id, RESULT_DONE, head, strlen(head), bytes, len);
        g_free(head); g_free(type); g_free(kind); g_free(name);
    } else answer(p->id, RESULT_STORAGE);
    g_free(bytes);
    g_object_unref(p->file);
    g_free(p);
}

static void chosen(GObject *dialog, GAsyncResult *result, gpointer raw) {
    GFile *file = gtk_file_dialog_open_finish(GTK_FILE_DIALOG(dialog), result, NULL);
    if (!file) { answer(GPOINTER_TO_UINT(raw), RESULT_DISMISSED); return; }
    Picked *p = g_new(Picked, 1);
    *p = (Picked){GPOINTER_TO_UINT(raw), file};
    g_file_load_contents_async(file, NULL, picked, p);
}

static void pick(uint32_t id, const char *kinds) {
    GtkFileDialog *dialog = gtk_file_dialog_new();
    if (*kinds) {
        GtkFileFilter *filter = gtk_file_filter_new();
        char **all = g_strsplit(kinds, ",", -1);
        for (int i = 0; all[i]; i++) {
            const char *kind = g_strstrip(all[i]);
            if (*kind == '.') gtk_file_filter_add_suffix(filter, kind + 1);
            else gtk_file_filter_add_mime_type(filter, kind);
        }
        g_strfreev(all);
        gtk_file_dialog_set_default_filter(dialog, filter);
        g_object_unref(filter);
    }
    gtk_file_dialog_open(dialog, GTK_WINDOW(gtk_widget_get_root(window_view())), NULL, chosen, GUINT_TO_POINTER(id));
    g_object_unref(dialog);
}

// Sounds

static void sound_moved(GObject *sound, GParamSpec *what, gpointer raw) {
    (void)what;
    if (gtk_media_stream_get_error(GTK_MEDIA_STREAM(sound))) over(raw, RESULT_REFUSED);
    else if (gtk_media_stream_get_ended(GTK_MEDIA_STREAM(sound))) over(raw, RESULT_DONE);
}

static void sound_ready(GObject *sound, GParamSpec *what, gpointer from) {
    (void)what;
    if (gtk_media_stream_is_prepared(GTK_MEDIA_STREAM(sound)) && GPOINTER_TO_UINT(from)) gtk_media_stream_seek(GTK_MEDIA_STREAM(sound), (gint64)GPOINTER_TO_UINT(from) * 1000);
}

// How much faster, for a WAV, which says itself how many samples a second has. GTK knows no speed and no sides.
static void hurry(const uint8_t *body, size_t len, int speed, uint8_t to[32]) {
    memcpy(to, body, 32);
    if (len < 44 || speed == 1000 || memcmp(body, "RIFF", 4) || memcmp(body + 12, "fmt ", 4)) return;
    for (int at = 24; at < 32; at += 4) {
        uint32_t a_second;
        memcpy(&a_second, body + at, 4);
        a_second = GUINT32_TO_LE((uint32_t)((uint64_t)GUINT32_FROM_LE(a_second) * speed / 1000));
        memcpy(to + at, &a_second, 4);
    }
}

static void play(uint32_t id, const char *url, const char *head, const uint8_t *body, size_t len) {
    if (!media_here()) { answer(id, RESULT_REFUSED); return; }
    char **how = g_strsplit(head, "\n", 5);
    Lasting *l = begin(id);
    if (len) {
        // GStreamer plays files only, so the bytes are one for as long as the sound lasts.
        GFileIOStream *open = NULL;
        l->made = g_file_new_tmp(NULL, &open, NULL);
        if (l->made) {
            uint8_t start[32];
            const size_t first = len < 32 ? 0 : 32;
            if (first) hurry(body, len, atoi(how[3]), start);
            g_output_stream_write_all(g_io_stream_get_output_stream(G_IO_STREAM(open)), start, first, NULL, NULL, NULL);
            g_output_stream_write_all(g_io_stream_get_output_stream(G_IO_STREAM(open)), body + first, len - first, NULL, NULL, NULL);
            g_object_unref(open);
            l->sound = gtk_media_file_new_for_file(l->made);
        }
    } else {
        GFile *file = g_file_new_for_uri(url);
        l->sound = gtk_media_file_new_for_file(file);
        g_object_unref(file);
    }
    if (!l->sound) { g_strfreev(how); over(l, RESULT_STORAGE); return; }
    gtk_media_stream_set_volume(l->sound, atof(how[0]) / 100);
    gtk_media_stream_set_loop(l->sound, *how[2] == '1');
    g_signal_connect(l->sound, "notify::prepared", G_CALLBACK(sound_ready), GUINT_TO_POINTER((guint)atoi(how[1])));
    g_strfreev(how);
    g_signal_connect(l->sound, "notify::ended", G_CALLBACK(sound_moved), l);
    g_signal_connect(l->sound, "notify::error", G_CALLBACK(sound_moved), l);
    gtk_media_stream_play(l->sound);
    // A system without the parts to play it says so at once, before the signals.
    if (gtk_media_stream_get_error(l->sound)) over(l, RESULT_REFUSED);
}

// Lines

static void line_heard(SoupWebsocketConnection *line, gint type, GBytes *message, gpointer raw) {
    (void)line;
    gsize len;
    const void *bytes = g_bytes_get_data(message, &len);
    desk_answer(((Lasting *)raw)->id, type == SOUP_WEBSOCKET_DATA_TEXT ? 200 : 202, NULL, 0, bytes, len);
}

static void line_closed(SoupWebsocketConnection *line, gpointer raw) { (void)line; over(raw, RESULT_OFFLINE); }

static void line_open(GObject *session, GAsyncResult *result, gpointer raw) {
    GError *error = NULL;
    SoupWebsocketConnection *line = soup_session_websocket_connect_finish(SOUP_SESSION(session), result, &error);
    Lasting *l = find(GPOINTER_TO_UINT(raw));
    if (!l) { g_clear_object(&line); g_clear_error(&error); return; } // the app does not want it any more
    if (!line) {
        bool refused = g_error_matches(error, G_TLS_ERROR, G_TLS_ERROR_BAD_CERTIFICATE);
        g_error_free(error);
        over(l, refused ? RESULT_REFUSED : RESULT_OFFLINE);
        return;
    }
    l->line = line;
    soup_websocket_connection_set_max_incoming_payload_size(line, 64 << 20);
    g_signal_connect(line, "message", G_CALLBACK(line_heard), l);
    g_signal_connect(line, "closed", G_CALLBACK(line_closed), l);
    answer(l->id, 101);
}

static void call(uint32_t id, const char *url) {
    static SoupSession *session;
    if (!session) session = soup_session_new();
    SoupMessage *message = strncmp(url, "wss://", 6) && strncmp(url, "ws://", 5) ? NULL : soup_message_new("GET", url);
    if (!message) { answer(id, RESULT_REFUSED); return; }
    Lasting *l = begin(id);
    l->stop = g_cancellable_new();
    soup_session_websocket_connect_async(session, message, NULL, NULL, G_PRIORITY_DEFAULT, l->stop, line_open, GUINT_TO_POINTER(id));
    g_object_unref(message);
}

static void say(uint32_t id, bool text, const uint8_t *body, size_t len) {
    Lasting *l = find(id);
    if (l && l->line && soup_websocket_connection_get_state(l->line) == SOUP_WEBSOCKET_STATE_OPEN)
        soup_websocket_connection_send_message(l->line, text ? SOUP_WEBSOCKET_DATA_TEXT : SOUP_WEBSOCKET_DATA_BINARY, g_bytes_new(body, len));
}

// The screen and the network

static void awake(bool on) {
    static guint held;
    GtkApplication *app = GTK_APPLICATION(g_application_get_default());
    if (held) gtk_application_uninhibit(app, held);
    held = on ? gtk_application_inhibit(app, GTK_WINDOW(gtk_widget_get_root(window_view())), GTK_APPLICATION_INHIBIT_IDLE, "Something is read or watched") : 0;
}

static void full(bool on) {
    GtkWindow *window = GTK_WINDOW(gtk_widget_get_root(window_view()));
    if (on) gtk_window_fullscreen(window); else gtk_window_unfullscreen(window);
}

static void network(GNetworkMonitor *monitor, gboolean there, gpointer raw) { (void)monitor; if (there) over(raw, RESULT_DONE); }

static void online(uint32_t id) {
    GNetworkMonitor *monitor = g_network_monitor_get_default();
    if (g_network_monitor_get_network_available(monitor)) { answer(id, RESULT_DONE); return; }
    Lasting *l = begin(id);
    l->online = g_signal_connect(monitor, "network-changed", G_CALLBACK(network), l);
}

void gear_order(uint32_t kind, uint32_t id, uint32_t ms, const char *name, const char *head, const uint8_t *body, size_t len) {
    switch (kind) {
    case ORDER_PICK: pick(id, name); break;
    case ORDER_CLIP: face_copy((const char *)body, len); break;
    case ORDER_AWAKE: awake(ms); break;
    case ORDER_FULL: full(ms); break;
    case ORDER_SOUND:
        if (!ms) play(id, name, head, body, len);
        else if (find(ms) && find(ms)->sound) gtk_media_stream_set_volume(find(ms)->sound, atof(head) / 100);
        break;
    case ORDER_SOCKET: call(id, name); break;
    case ORDER_TELL: say(ms, !*head, body, len); break;
    case ORDER_ONLINE: online(id); break;
    default: break; // a computer does not tremble
    }
}
