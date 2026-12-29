// Sharing, photos and notifications, in an app that uses them. Linux has no share sheet, so a text goes to the clipboard
// and a file to a folder, as in a browser without one.
#include "../desktop/desk.h"
#include "window.h"
#include <string.h>

static GtkWindow *window(void) { return GTK_WINDOW(gtk_widget_get_root(window_view())); }

static void answer(uint32_t id, uint32_t code, const char *said) { desk_answer(id, code, NULL, 0, said, strlen(said)); }

// Closing a dialog is an answer of its own.
static void failed(uint32_t id, GError *error, uint32_t code) {
    bool closed = g_error_matches(error, GTK_DIALOG_ERROR, GTK_DIALOG_ERROR_DISMISSED) || g_error_matches(error, GTK_DIALOG_ERROR, GTK_DIALOG_ERROR_CANCELLED);
    answer(id, closed ? DISMISSED : code, "");
    g_error_free(error);
}

void face_share(uint32_t id, const char *title, const char *url, const char *text) {
    (void)title;
    char *all = g_strconcat(text, *text && *url ? "\n" : "", url, NULL);
    face_copy(all, strlen(all));
    g_free(all);
    answer(id, DONE, "copied");
}

// A file to save

typedef struct { uint32_t id; GBytes *body; } Saving;

static void saved(GObject *file, GAsyncResult *result, gpointer raw) {
    uint32_t id = GPOINTER_TO_UINT(raw);
    GError *error = NULL;
    if (g_file_replace_contents_finish(G_FILE(file), result, NULL, &error)) answer(id, DONE, "saved");
    else failed(id, error, STORAGE);
}

static void place_chosen(GObject *dialog, GAsyncResult *result, gpointer raw) {
    Saving *s = raw;
    GError *error = NULL;
    GFile *file = gtk_file_dialog_save_finish(GTK_FILE_DIALOG(dialog), result, &error);
    if (file) {
        g_file_replace_contents_bytes_async(file, s->body, NULL, FALSE, G_FILE_CREATE_NONE, NULL, saved, GUINT_TO_POINTER(s->id));
        g_object_unref(file);
    } else failed(s->id, error, REFUSED);
    g_bytes_unref(s->body);
    g_free(s);
}

void face_share_file(uint32_t id, const char *name, const char *type, const uint8_t *body, size_t len) {
    (void)type;
    Saving *s = g_new(Saving, 1);
    *s = (Saving){id, g_bytes_new(body, len)};
    GtkFileDialog *dialog = gtk_file_dialog_new();
    char *plain = g_path_get_basename(name);
    gtk_file_dialog_set_initial_name(dialog, plain);
    gtk_file_dialog_save(dialog, window(), NULL, place_chosen, s);
    g_free(plain);
    g_object_unref(dialog);
}

// A photo, which the person picks as a file. Few computers have a camera that is meant for photos.

static void photo_read(GObject *file, GAsyncResult *result, gpointer raw) {
    uint32_t id = GPOINTER_TO_UINT(raw);
    GError *error = NULL;
    char *bytes;
    gsize len;
    if (!g_file_load_contents_finish(G_FILE(file), result, &bytes, &len, NULL, &error)) { failed(id, error, STORAGE); return; }
    desk_answer(id, DONE, NULL, 0, bytes, len);
    g_free(bytes);
}

static void photo_chosen(GObject *dialog, GAsyncResult *result, gpointer raw) {
    GError *error = NULL;
    GFile *file = gtk_file_dialog_open_finish(GTK_FILE_DIALOG(dialog), result, &error);
    if (!file) { failed(GPOINTER_TO_UINT(raw), error, REFUSED); return; }
    g_file_load_contents_async(file, NULL, photo_read, raw);
    g_object_unref(file);
}

void face_photo(uint32_t id, bool camera) {
    (void)camera;
    // Those that packages/flodd/picture.blood knows.
    static const char *const types[] = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", NULL};
    GtkFileFilter *filter = gtk_file_filter_new();
    for (int i = 0; types[i]; i++) gtk_file_filter_add_mime_type(filter, types[i]);
    GtkFileDialog *dialog = gtk_file_dialog_new();
    gtk_file_dialog_set_default_filter(dialog, filter);
    gtk_file_dialog_open(dialog, window(), NULL, photo_chosen, GUINT_TO_POINTER(id));
    g_object_unref(filter);
    g_object_unref(dialog);
}

// Notifications. A planned one comes only while the program runs, because the system keeps none.

typedef struct { char *tag; double at; GNotification *note; } Planned;

static GList *planned;

static void show(const char *tag, GNotification *note) { g_application_send_notification(g_application_get_default(), tag, note); }

static void forget(Planned *p) {
    planned = g_list_remove(planned, p);
    g_free(p->tag);
    g_object_unref(p->note);
    g_free(p);
}

static void drop(const char *tag) {
    for (GList *l = planned; l; l = l->next) {
        Planned *p = l->data;
        if (strcmp(p->tag, tag) != 0) continue;
        g_source_remove_by_user_data(p);
        forget(p);
        return;
    }
}

// The clock of a timer stands still while the computer sleeps, so it looks at the time once a minute.
static gboolean wait(gpointer raw) {
    Planned *p = raw;
    double left = p->at - (double)g_get_real_time() / 1e6;
    if (left > 0) g_timeout_add((guint)(MIN(left, 60) * 1000) + 1, wait, p);
    else { show(p->tag, p->note); forget(p); }
    return G_SOURCE_REMOVE;
}

void face_note(uint32_t id, const char *tag, double at, const char *title, const char *text, const char *address) {
    GNotification *note = g_notification_new(title);
    if (*text) g_notification_set_body(note, text);
    g_notification_set_default_action_and_target(note, "app.visit", "s", address);
    drop(tag);
    if (at) {
        Planned *p = g_new(Planned, 1);
        *p = (Planned){g_strdup(tag), at, note};
        planned = g_list_prepend(planned, p);
        wait(p);
    } else {
        show(tag, note);
        g_object_unref(note);
    }
    answer(id, DONE, "");
}

void face_withdraw(const char *tag) {
    drop(tag);
    g_application_withdraw_notification(g_application_get_default(), tag);
}

static void visit(GSimpleAction *action, GVariant *address, gpointer none) {
    (void)action; (void)none;
    gtk_window_present(window());
    if (*g_variant_get_string(address, NULL)) desk_visit(g_variant_get_string(address, NULL));
}

void device_start(void) {
    GSimpleAction *action = g_simple_action_new("visit", G_VARIANT_TYPE_STRING);
    g_signal_connect(action, "activate", G_CALLBACK(visit), NULL);
    g_action_map_add_action(G_ACTION_MAP(g_application_get_default()), G_ACTION(action));
    g_object_unref(action);
}
