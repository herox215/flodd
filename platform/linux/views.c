// The videos, moving pictures and web pages of packages/flodd/views.blood, in an app that shows one. They lie over the picture of the app.
// A web page is a link here: a browser inside a program would need WebKitGTK, which few systems have.
#include "../desktop/desk.h"
#include "window.h"
#include <libsoup/soup.h>
#include <string.h>

enum { PAGE = 1, CONTROLS = 2, PLAYS = 4, LOOPS = 8, MUTED = 16, COVERED = 32, PICTURE = 64, OWN = 128 };

// `cut` shows the part of `inside` that is in sight.
typedef struct { char *url; GtkWidget *cut, *inside; GtkMediaStream *film; bool controls, plays, kept; } View;

static GHashTable *views;

// A picture that moves. It holds on to its widget, which may be gone before the file is there.
typedef struct { GtkPicture *picture; GdkPixbufAnimationIter *step; } Moving;

static void moving_end(Moving *m) {
    if (m->step) g_object_unref(m->step);
    g_object_unref(m->picture);
    g_free(m);
}

static gboolean moving_next(gpointer raw) {
    Moving *m = raw;
    if (!gtk_widget_get_parent(GTK_WIDGET(m->picture))) { moving_end(m); return G_SOURCE_REMOVE; }
    gdk_pixbuf_animation_iter_advance(m->step, NULL);
    GdkPixbuf *px = gdk_pixbuf_animation_iter_get_pixbuf(m->step);
    GBytes *bytes = gdk_pixbuf_read_pixel_bytes(px);
    GdkTexture *seen = gdk_memory_texture_new(gdk_pixbuf_get_width(px), gdk_pixbuf_get_height(px),
        gdk_pixbuf_get_has_alpha(px) ? GDK_MEMORY_R8G8B8A8 : GDK_MEMORY_R8G8B8, bytes, (gsize)gdk_pixbuf_get_rowstride(px));
    gtk_picture_set_paintable(m->picture, GDK_PAINTABLE(seen));
    g_object_unref(seen);
    g_bytes_unref(bytes);
    int wait = gdk_pixbuf_animation_iter_get_delay_time(m->step); // -1 for the last one
    if (wait < 0) moving_end(m); else g_timeout_add((guint)MAX(wait, 20), moving_next, m);
    return G_SOURCE_REMOVE;
}

static void moving_read(GObject *source, GAsyncResult *result, gpointer raw) {
    Moving *m = raw;
    GError *error = NULL;
    GdkPixbufAnimation *all = gdk_pixbuf_animation_new_from_stream_finish(result, &error);
    (void)source;
    if (!all) { g_printerr("no moving picture: %s\n", error->message); g_error_free(error); moving_end(m); return; }
    m->step = gdk_pixbuf_animation_get_iter(all, NULL);
    g_object_unref(all);
    moving_next(m);
}

static void moving_came(GObject *session, GAsyncResult *result, gpointer raw) {
    GInputStream *file = soup_session_send_finish(SOUP_SESSION(session), result, NULL);
    if (!file) { moving_end(raw); return; }
    gdk_pixbuf_animation_new_from_stream_async(file, NULL, moving_read, raw);
    g_object_unref(file);
}

static GtkWidget *moving(const char *url) {
    static SoupSession *session;
    GtkWidget *picture = gtk_picture_new();
    SoupMessage *ask = soup_message_new("GET", url);
    if (!ask) return picture;
    if (!session) session = soup_session_new();
    Moving *m = g_new0(Moving, 1);
    m->picture = g_object_ref_sink(GTK_PICTURE(picture));
    soup_session_send_async(session, ask, G_PRIORITY_DEFAULT, NULL, moving_came, m);
    g_object_unref(ask);
    return picture;
}

static void drop(gpointer raw) {
    View *v = raw;
    if (v->film) { gtk_media_stream_pause(v->film); g_object_unref(v->film); }
    gtk_overlay_remove_overlay(GTK_OVERLAY(gtk_widget_get_parent(v->cut)), v->cut);
    g_free(v->url);
    g_free(v);
}

static View *make(const char *url, unsigned flags) {
    View *v = g_new0(View, 1);
    v->url = g_strdup(url);
    v->controls = flags & CONTROLS;
    bool web = g_ascii_strncasecmp(url, "http://", 7) == 0 || g_ascii_strncasecmp(url, "https://", 8) == 0;
    if (flags & PAGE) v->inside = web ? gtk_link_button_new(url) : gtk_label_new(url);
    else if (flags & PICTURE) v->inside = web ? moving(url) : gtk_picture_new();
    else {
        if (web && media_here()) {
            GFile *file = g_file_new_for_uri(url);
            v->film = gtk_media_file_new_for_file(file);
            g_object_unref(file);
        }
        if (v->controls) {
            v->inside = gtk_video_new();
            gtk_video_set_media_stream(GTK_VIDEO(v->inside), v->film);
        } else v->inside = gtk_picture_new_for_paintable(v->film ? GDK_PAINTABLE(v->film) : NULL);
    }
    v->cut = gtk_fixed_new();
    gtk_widget_set_overflow(v->cut, GTK_OVERFLOW_HIDDEN);
    gtk_widget_set_halign(v->cut, GTK_ALIGN_START);
    gtk_widget_set_valign(v->cut, GTK_ALIGN_START);
    gtk_fixed_put(GTK_FIXED(v->cut), v->inside, 0, 0);
    if (flags & PICTURE) gtk_widget_set_can_target(v->cut, FALSE); // the app gets the clicks
    gtk_overlay_add_overlay(GTK_OVERLAY(gtk_widget_get_parent(window_view())), v->cut);
    return v;
}

void views_order(const uint8_t *body, size_t len) {
    if (!views) views = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, drop);
    GHashTableIter all;
    gpointer raw;
    g_hash_table_iter_init(&all, views);
    while (g_hash_table_iter_next(&all, NULL, &raw)) ((View *)raw)->kept = false;
    char *text = g_strndup((const char *)body, len), **lines = g_strsplit(text, "\x1e", -1);
    for (char **line = lines; *line; line++) {
        char **part = g_strsplit(*line, "\x1f", 3);
        char id[24];
        unsigned flags;
        int x, y, w, h, left, top, right, bottom;
        if (g_strv_length(part) == 3 && sscanf(part[0], "%23s %u %d %d %d %d %d %d %d %d", id, &flags, &x, &y, &w, &h, &left, &top, &right, &bottom) == 10 && !(flags & OWN)) { // only Android and browsers have code of an app
            View *v = g_hash_table_lookup(views, id);
            if (!v || strcmp(v->url, part[1]) || v->controls != !!(flags & CONTROLS)) g_hash_table_insert(views, g_strdup(id), v = make(part[1], flags));
            v->kept = true;
            gtk_accessible_update_property(GTK_ACCESSIBLE(v->inside), GTK_ACCESSIBLE_PROPERTY_LABEL, part[2], -1);
            gtk_widget_set_visible(v->cut, !(flags & COVERED));
            gtk_widget_set_margin_start(v->cut, x + left);
            gtk_widget_set_margin_top(v->cut, y + top);
            gtk_widget_set_size_request(v->cut, MAX(w - left - right, 0), MAX(h - top - bottom, 0));
            gtk_widget_set_size_request(v->inside, w, h);
            gtk_fixed_move(GTK_FIXED(v->cut), v->inside, -left, -top);
            if (v->film) {
                gtk_media_stream_set_loop(v->film, !!(flags & LOOPS));
                gtk_media_stream_set_muted(v->film, !!(flags & MUTED));
                if (v->plays != !!(flags & PLAYS)) gtk_media_stream_set_playing(v->film, v->plays = !!(flags & PLAYS));
            }
        }
        g_strfreev(part);
    }
    g_strfreev(lines);
    g_free(text);
    g_hash_table_iter_init(&all, views);
    while (g_hash_table_iter_next(&all, NULL, &raw)) if (!((View *)raw)->kept) g_hash_table_iter_remove(&all);
}
