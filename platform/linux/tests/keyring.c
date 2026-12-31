// Stands in for libsecret in window_test.mjs: it keeps one secret for each key, answers a moment later, and writes what it was asked into the file KEYRING.
#include <gio/gio.h>
#include <stdio.h>
#include <stdlib.h>

static GHashTable *kept;

static gboolean answer(gpointer task) {
    g_task_return_pointer(task, g_strdup(g_object_get_data(task, "found")), g_free);
    g_object_unref(task);
    return G_SOURCE_REMOVE;
}

static void ask(const char *what, GHashTable *about, const char *secret, GAsyncReadyCallback then, gpointer with) {
    const char *key = g_hash_table_lookup(about, "key");
    if (!kept) kept = g_hash_table_new(g_str_hash, g_str_equal);
    FILE *log = fopen(getenv("KEYRING"), "a");
    fprintf(log, "%s %s\n", what, key);
    fclose(log);
    if (secret) g_hash_table_replace(kept, g_strdup(key), g_strdup(secret));
    GTask *task = g_task_new(NULL, NULL, then, with);
    g_object_set_data(G_OBJECT(task), "found", g_hash_table_lookup(kept, key));
    g_timeout_add(5, answer, task);
}

void secret_password_storev(const void *schema, GHashTable *about, const char *ring, const char *label, const char *secret, GCancellable *stop, GAsyncReadyCallback then, gpointer with) {
    (void)schema; (void)ring; (void)label; (void)stop;
    ask("keep", about, secret, then, with);
}
void secret_password_lookupv(const void *schema, GHashTable *about, GCancellable *stop, GAsyncReadyCallback then, gpointer with) { (void)schema; (void)stop; ask("read", about, NULL, then, with); }
void secret_password_clearv(const void *schema, GHashTable *about, GCancellable *stop, GAsyncReadyCallback then, gpointer with) { (void)schema; (void)stop; ask("forget", about, NULL, then, with); }
char *secret_password_lookup_finish(GAsyncResult *result, GError **error) { return g_task_propagate_pointer(G_TASK(result), error); }
gboolean secret_password_store_finish(GAsyncResult *result, GError **error) { g_free(g_task_propagate_pointer(G_TASK(result), error)); return TRUE; }
gboolean secret_password_clear_finish(GAsyncResult *result, GError **error) { return secret_password_store_finish(result, error); }
void secret_password_free(char *secret) { g_free(secret); }
