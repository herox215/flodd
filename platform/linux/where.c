// Where the computer is, from GeoClue, the service of the desktops for this. It asks the person where the desktop wants that.
#include "../desktop/desk.h"
#include "window.h"
#include <string.h>

#define SERVICE "org.freedesktop.GeoClue2"
#define PATIENCE 20 // seconds

typedef struct { uint32_t id; bool exact; GDBusProxy *client; GCancellable *stop; guint clock; } Search;

static void end(Search *s, uint32_t code, const double *spot) {
    desk_answer(s->id, code, NULL, 0, spot, spot ? 3 * sizeof *spot : 0);
    g_cancellable_cancel(s->stop);
    if (s->clock) g_source_remove(s->clock);
    if (s->client) {
        g_signal_handlers_disconnect_by_data(s->client, s);
        g_dbus_proxy_call(s->client, "Stop", NULL, G_DBUS_CALL_FLAGS_NONE, -1, NULL, NULL, NULL);
        g_object_unref(s->client);
    }
    g_object_unref(s->stop);
    g_free(s);
}

static gboolean late(gpointer raw) { ((Search *)raw)->clock = 0; end(raw, RESULT_TIMEOUT, NULL); return G_SOURCE_REMOVE; }

// A search that is over cancelled its calls, and is no longer there.
static bool over(GError *error) {
    bool is = g_error_matches(error, G_IO_ERROR, G_IO_ERROR_CANCELLED);
    if (is) g_error_free(error);
    return is;
}

static void failed(Search *s, GError *error) {
    bool refused = g_error_matches(error, G_DBUS_ERROR, G_DBUS_ERROR_ACCESS_DENIED);
    g_printerr("no location: %s\n", error->message);
    g_error_free(error);
    end(s, refused ? RESULT_DISMISSED : RESULT_REFUSED, NULL);
}

static void read_spot(GObject *source, GAsyncResult *result, gpointer raw) {
    GError *error = NULL;
    GDBusProxy *place = g_dbus_proxy_new_for_bus_finish(result, &error);
    (void)source;
    if (!place) { if (!over(error)) failed(raw, error); return; }
    static const char *const names[] = {"Latitude", "Longitude", "Accuracy"};
    double spot[3];
    bool all = true;
    for (int i = 0; i < 3; i++) {
        GVariant *v = g_dbus_proxy_get_cached_property(place, names[i]);
        if (v && g_variant_is_of_type(v, G_VARIANT_TYPE_DOUBLE)) spot[i] = g_variant_get_double(v); else all = false;
        if (v) g_variant_unref(v);
    }
    g_object_unref(place);
    end(raw, all ? RESULT_DONE : RESULT_MISSING, all ? spot : NULL);
}

static void heard(GDBusProxy *client, const char *sender, const char *name, GVariant *with, gpointer raw) {
    Search *s = raw;
    (void)client; (void)sender;
    if (strcmp(name, "LocationUpdated")) return;
    const char *before, *now;
    g_variant_get(with, "(&o&o)", &before, &now);
    if (!strcmp(now, "/")) return;
    g_dbus_proxy_new_for_bus(G_BUS_TYPE_SYSTEM, G_DBUS_PROXY_FLAGS_NONE, NULL, SERVICE, now, SERVICE ".Location", s->stop, read_spot, s);
}

static void started(GObject *client, GAsyncResult *result, gpointer raw) {
    GError *error = NULL;
    GVariant *answer = g_dbus_proxy_call_finish(G_DBUS_PROXY(client), result, &error);
    if (answer) g_variant_unref(answer); else if (!over(error)) failed(raw, error);
}

static void set(Search *s, const char *name, GVariant *value) {
    g_dbus_proxy_call(s->client, "org.freedesktop.DBus.Properties.Set", g_variant_new("(ssv)", SERVICE ".Client", name, value), G_DBUS_CALL_FLAGS_NONE, -1, NULL, NULL, NULL);
}

static void have_client(GObject *source, GAsyncResult *result, gpointer raw) {
    GError *error = NULL;
    GDBusProxy *client = g_dbus_proxy_new_for_bus_finish(result, &error);
    Search *s = raw;
    (void)source;
    if (!client) { if (!over(error)) failed(s, error); return; }
    s->client = client;
    g_signal_connect(client, "g-signal", G_CALLBACK(heard), s);
    // The desktop asks the person in the name of the entry in its menu. The levels are 4 for the town, 8 for the exact place.
    set(s, "DesktopId", g_variant_new_string(g_application_get_application_id(g_application_get_default())));
    set(s, "RequestedAccuracyLevel", g_variant_new_uint32(s->exact ? 8 : 4));
    g_dbus_proxy_call(client, "Start", NULL, G_DBUS_CALL_FLAGS_NONE, PATIENCE * 1000, s->stop, started, s);
}

static void have_path(GObject *bus, GAsyncResult *result, gpointer raw) {
    GError *error = NULL;
    GVariant *answer = g_dbus_connection_call_finish(G_DBUS_CONNECTION(bus), result, &error);
    Search *s = raw;
    if (!answer) { if (!over(error)) failed(s, error); return; }
    const char *path;
    g_variant_get(answer, "(&o)", &path);
    g_dbus_proxy_new_for_bus(G_BUS_TYPE_SYSTEM, G_DBUS_PROXY_FLAGS_NONE, NULL, SERVICE, path, SERVICE ".Client", s->stop, have_client, s);
    g_variant_unref(answer);
}

static void have_bus(GObject *source, GAsyncResult *result, gpointer raw) {
    GError *error = NULL;
    GDBusConnection *bus = g_bus_get_finish(result, &error);
    Search *s = raw;
    (void)source;
    if (!bus) { if (!over(error)) failed(s, error); return; }
    g_dbus_connection_call(bus, SERVICE, "/org/freedesktop/GeoClue2/Manager", SERVICE ".Manager", "CreateClient", NULL, G_VARIANT_TYPE("(o)"),
        G_DBUS_CALL_FLAGS_NONE, -1, s->stop, have_path, s);
    g_object_unref(bus);
}

void face_place(uint32_t id, bool exact) {
    Search *s = g_new0(Search, 1);
    *s = (Search){.id = id, .exact = exact, .stop = g_cancellable_new()};
    s->clock = g_timeout_add_seconds(PATIENCE, late, s);
    g_bus_get(G_BUS_TYPE_SYSTEM, s->stop, have_bus, s);
}
