// The secrets of packages/flodd/extras/device/safe.blood in the keyring of the desktop. libsecret is looked for at run time, so a program starts without it.
#include "../desktop/desk.h"
#include "window.h"
#include <dlfcn.h>
#include <string.h>

enum { READ, KEEP, FORGET_IT };

// What libsecret expects, see secret-schema.h.
static const struct { const char *name; int flags; struct { const char *name; int type; } fields[32]; int more; void *rest[7]; } SCHEMA =
    {"dev.flodd.Secret", 0, {{"app", 0}, {"key", 0}}, 0, {0}};

static struct {
    void (*keep)(const void *, GHashTable *, const char *, const char *, const char *, GCancellable *, GAsyncReadyCallback, gpointer);
    gboolean (*kept)(GAsyncResult *, GError **);
    void (*read)(const void *, GHashTable *, GCancellable *, GAsyncReadyCallback, gpointer);
    char *(*found)(GAsyncResult *, GError **);
    void (*forget)(const void *, GHashTable *, GCancellable *, GAsyncReadyCallback, gpointer);
    gboolean (*forgot)(GAsyncResult *, GError **);
    void (*wipe)(char *);
} ring;

typedef struct { uint32_t id, what; char *key, *secret; } Wish;

static GQueue wishes = G_QUEUE_INIT; // one after the other, so that a secret is read as it was kept before
static void next(void);

static bool find_all(void) {
    if (ring.wipe) return true;
    void *lib = dlopen("libsecret-1.so.0", RTLD_LAZY);
    if (!lib) return false;
    const struct { void *to; const char *name; } all[] = {
        {&ring.keep, "secret_password_storev"}, {&ring.kept, "secret_password_store_finish"}, {&ring.read, "secret_password_lookupv"},
        {&ring.found, "secret_password_lookup_finish"}, {&ring.forget, "secret_password_clearv"}, {&ring.forgot, "secret_password_clear_finish"},
        {&ring.wipe, "secret_password_free"}};
    for (size_t i = 0; i < G_N_ELEMENTS(all); i++) {
        void *f = dlsym(lib, all[i].name);
        if (!f) return false;
        memcpy(all[i].to, &f, sizeof f);
    }
    return true;
}

static void end(uint32_t code, const char *secret) {
    Wish *w = g_queue_pop_head(&wishes);
    uint32_t id = w->id;
    bool more = !g_queue_is_empty(&wishes); // what the app orders with this answer starts by itself
    g_free(w->key);
    if (w->secret) { memset(w->secret, 0, strlen(w->secret)); g_free(w->secret); }
    g_free(w);
    desk_answer(id, code, NULL, 0, secret, secret ? strlen(secret) : 0);
    if (more) next();
}

static void done(GObject *source, GAsyncResult *result, gpointer raw) {
    (void)source;
    Wish *w = raw;
    GError *error = NULL;
    char *secret = NULL;
    if (w->what == READ) secret = ring.found(result, &error);
    else if (w->what == KEEP) ring.kept(result, &error);
    else ring.forgot(result, &error);
    uint32_t code = error ? g_error_matches(error, G_IO_ERROR, G_IO_ERROR_CANCELLED) ? RESULT_DISMISSED : RESULT_REFUSED : w->what == READ && !secret ? RESULT_MISSING : RESULT_DONE;
    if (error) { g_printerr("no secret: %s\n", error->message); g_error_free(error); }
    end(code, secret);
    if (secret) ring.wipe(secret);
}

static void next(void) {
    Wish *w = g_queue_peek_head(&wishes);
    if (!find_all()) { g_printerr("no secret: libsecret is not installed\n"); end(RESULT_REFUSED, NULL); return; }
    GHashTable *about = g_hash_table_new(g_str_hash, g_str_equal);
    g_hash_table_insert(about, (gpointer)"app", (gpointer)APP_ID);
    g_hash_table_insert(about, (gpointer)"key", w->key);
    if (w->what == READ) ring.read(&SCHEMA, about, NULL, done, w);
    else if (w->what == KEEP) ring.keep(&SCHEMA, about, NULL, TITLE, w->secret, NULL, done, w);
    else ring.forget(&SCHEMA, about, NULL, done, w);
    g_hash_table_unref(about);
}

void face_secret(uint32_t id, uint32_t what, const char *key, const uint8_t *secret, size_t len) {
    Wish *w = g_new(Wish, 1);
    *w = (Wish){id, what, g_strdup(key), what == KEEP ? g_strndup((const char *)secret, len) : NULL};
    g_queue_push_tail(&wishes, w);
    if (g_queue_get_length(&wishes) == 1) next();
}
