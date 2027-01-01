// Signing in, for packages/flodd/extras/device/safe.blood. The browser leads back to a tiny server of this program that only this computer reaches (RFC 8252).
#include "../desktop/desk.h"
#include "window.h"
#include <libsoup/soup.h>
#include <string.h>
#include <sys/random.h>

#define PLACE "/signed-in"

static struct { uint32_t id; SoupServer *server; char *back, *state, *verifier, *done; bool checked; } page;

// Bytes as a part of an address.
static char *plain(const uint8_t *bytes, size_t n) {
    char *text = g_base64_encode(bytes, n), *end = strchr(text, '=');
    if (end) *end = 0;
    g_strdelimit(text, "+", '-');
    return g_strdelimit(text, "/", '_');
}

static char *random_word(void) {
    uint8_t bytes[32];
    if (getrandom(bytes, sizeof bytes, 0) != sizeof bytes) g_error("no random numbers");
    return plain(bytes, sizeof bytes);
}

static gboolean stop_server(gpointer server) { soup_server_disconnect(server); g_object_unref(server); return G_SOURCE_REMOVE; }

static void end(uint32_t code, const char *address) {
    uint32_t id = page.id;
    char *head = g_strdup_printf("Back: %s\nVerifier: %s", page.back, page.verifier);
    page.id = 0;
    g_timeout_add(2000, stop_server, page.server); // the browser still reads the last page
    g_free(page.back); g_free(page.state); g_free(page.verifier); g_free(page.done);
    desk_answer(id, code, address ? head : NULL, address ? strlen(head) : 0, address, address ? strlen(address) : 0);
    g_free(head);
}

static void came(SoupServer *server, SoupServerMessage *message, const char *path, GHashTable *query, gpointer none) {
    (void)query; (void)none;
    if (server != page.server || !page.id || strcmp(path, PLACE)) { soup_server_message_set_status(message, 404, NULL); return; }
    const char *values = g_uri_get_query(soup_server_message_get_uri(message));
    bool fits = !page.checked || (values && strstr(values, page.state));
    char *words = g_markup_escape_text(page.done, -1);
    char *html = g_strdup_printf("<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>%s</title>"
        "<body style=\"font:1.2rem system-ui;margin:20vh auto;max-width:30rem;padding:0 1rem;text-align:center;color-scheme:light dark\">%s", TITLE, fits ? words : "");
    g_free(words);
    soup_server_message_set_status(message, fits ? 200 : 400, NULL);
    soup_server_message_set_response(message, "text/html", SOUP_MEMORY_TAKE, html, strlen(html));
    char *address = fits ? g_strconcat(page.back, values ? "?" : "", values, NULL) : NULL;
    end(fits ? RESULT_DONE : RESULT_REFUSED, address);
    g_free(address);
    gtk_window_present(GTK_WINDOW(gtk_widget_get_root(window_view())));
}

static char *put(char *url, const char *mark, const char *value) {
    char **parts = g_strsplit(url, mark, -1), *whole = g_strjoinv(value, parts);
    g_strfreev(parts);
    g_free(url);
    return whole;
}

void face_enter(uint32_t id, const char *url, const char *done) {
    if (page.id) end(RESULT_DISMISSED, NULL); // only one at a time
    SoupServer *server = soup_server_new(NULL, NULL);
    GSList *at = soup_server_listen_local(server, 0, SOUP_SERVER_LISTEN_IPV4_ONLY, NULL) ? soup_server_get_uris(server) : NULL;
    if (!at || (g_ascii_strncasecmp(url, "https://", 8) && g_ascii_strncasecmp(url, "http://", 7))) {
        g_slist_free_full(at, (GDestroyNotify)g_uri_unref);
        g_object_unref(server);
        desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0);
        return;
    }
    page.id = id;
    page.server = server;
    page.back = g_strdup_printf("http://127.0.0.1:%d" PLACE, g_uri_get_port(at->data));
    page.state = random_word();
    page.verifier = random_word();
    page.done = g_strdup(done);
    page.checked = strstr(url, "{state}");
    g_slist_free_full(at, (GDestroyNotify)g_uri_unref);
    soup_server_add_handler(server, PLACE, came, NULL, NULL);
    uint8_t hash[32];
    gsize n = sizeof hash;
    GChecksum *sum = g_checksum_new(G_CHECKSUM_SHA256);
    g_checksum_update(sum, (const guchar *)page.verifier, -1);
    g_checksum_get_digest(sum, hash, &n);
    g_checksum_free(sum);
    char *challenge = plain(hash, n), *back = g_uri_escape_string(page.back, NULL, FALSE);
    char *whole = put(put(put(g_strdup(url), "{back}", back), "{state}", page.state), "{challenge}", challenge);
    face_open(whole);
    g_free(whole); g_free(back); g_free(challenge);
}

bool enter_hang_up(uint32_t id) {
    if (!id || id != page.id) return false;
    end(RESULT_DISMISSED, NULL); // the app no longer waits for this answer
    return true;
}
