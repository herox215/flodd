// Requests with libsoup, pictures with GdkPixbuf and words with Pango, for desk.c.
#include "../desktop/desk.h"
#include "window.h"
#include <libsoup/soup.h>
#include <pango/pangocairo.h>
#include <math.h>
#include <string.h>

// Requests

typedef struct { uint32_t id, ms; GCancellable *stop; guint clock; bool late; SoupMessage *message; } Request;

static GList *requests;

static gboolean too_late(gpointer raw) {
    Request *r = raw;
    r->clock = 0;
    r->late = true;
    g_cancellable_cancel(r->stop);
    return G_SOURCE_REMOVE;
}

static void add_header(const char *name, const char *value, gpointer out) {
    add_bytes(out, name, strlen(name));
    add_bytes(out, ": ", 2);
    add_bytes(out, value, strlen(value));
    add_bytes(out, "\n", 1);
}

static void answer(Request *r, const void *body, size_t len) {
    Bytes head = {0};
    soup_message_headers_foreach(soup_message_get_response_headers(r->message), add_header, &head);
    desk_answer(r->id, soup_message_get_status(r->message), head.at, head.len, body, len);
    free(head.at);
}

static uint32_t trouble(const Request *r, const GError *error) {
    bool refused = g_error_matches(error, G_TLS_ERROR, G_TLS_ERROR_BAD_CERTIFICATE) || error->domain == SOUP_SESSION_ERROR;
    return r->late ? RESULT_TIMEOUT : refused ? RESULT_REFUSED : RESULT_OFFLINE;
}

// Answers whether the app still waits for it. One that it does not wait for any more is not in the list.
static bool close_request(Request *r) {
    if (r->clock) g_source_remove(r->clock);
    r->clock = 0;
    bool wanted = g_list_find(requests, r) != NULL;
    requests = g_list_remove(requests, r);
    return wanted;
}

static void free_request(Request *r) {
    g_object_unref(r->message);
    g_object_unref(r->stop);
    g_free(r);
}

static void finished(GObject *session, GAsyncResult *result, gpointer raw) {
    Request *r = raw;
    GError *error = NULL;
    GBytes *body = soup_session_send_and_read_finish(SOUP_SESSION(session), result, &error);
    bool wanted = close_request(r);
    if (wanted && body) {
        gsize len;
        const void *bytes = g_bytes_get_data(body, &len);
        answer(r, bytes, len);
    } else if (wanted) desk_answer(r->id, trouble(r, error), NULL, 0, NULL, 0);
    g_clear_error(&error);
    g_clear_pointer(&body, g_bytes_unref);
    free_request(r);
}

#ifdef STREAMS
static void piece_came(GObject *from, GAsyncResult *result, gpointer raw) {
    Request *r = raw;
    GError *error = NULL;
    GBytes *piece = g_input_stream_read_bytes_finish(G_INPUT_STREAM(from), result, &error);
    gsize len = 0;
    const void *bytes = piece ? g_bytes_get_data(piece, &len) : NULL;
    if (len) {
        if (r->clock) g_source_remove(r->clock);
        r->clock = g_timeout_add(r->ms, too_late, r);
        if (g_list_find(requests, r)) desk_answer(r->id, RESULT_PIECE, NULL, 0, bytes, len);
        // Should the app have hung up, this ends with an error.
        g_input_stream_read_bytes_async(G_INPUT_STREAM(from), 8192, G_PRIORITY_DEFAULT, r->stop, piece_came, r);
    } else {
        if (close_request(r)) desk_answer(r->id, piece ? RESULT_DONE : trouble(r, error), NULL, 0, NULL, 0);
        g_object_unref(from);
        free_request(r);
    }
    g_clear_error(&error);
    g_clear_pointer(&piece, g_bytes_unref);
}

static void begun(GObject *session, GAsyncResult *result, gpointer raw) {
    Request *r = raw;
    GError *error = NULL;
    GInputStream *from = soup_session_send_finish(SOUP_SESSION(session), result, &error);
    if (from) {
        if (g_list_find(requests, r)) answer(r, NULL, 0);
        g_input_stream_read_bytes_async(from, 8192, G_PRIORITY_DEFAULT, r->stop, piece_came, r);
        return;
    }
    if (close_request(r)) desk_answer(r->id, trouble(r, error), NULL, 0, NULL, 0);
    g_clear_error(&error);
    free_request(r);
}
#endif

static void request(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len, bool pieces) {
    static SoupSession *session;
    // The app's own limit counts. An answer that takes long leaves room for others.
    if (!session) session = soup_session_new_with_options("timeout", 0, "max-conns-per-host", 6, NULL);
    char **lines = g_strsplit(head, "\n", -1);
    SoupMessage *message = soup_message_new(lines[0], url);
    const char *type = NULL;
    for (int i = 1; message && lines[i]; i++) {
        char *value = strchr(lines[i], ':');
        if (!value) continue;
        *value++ = 0;
        g_strstrip(value);
        if (g_ascii_strcasecmp(lines[i], "Content-Type") == 0) type = value;
        soup_message_headers_append(soup_message_get_request_headers(message), lines[i], value);
    }
    // Some servers, such as that of OpenStreetMap, turn away who does not say what it is.
    if (message && !soup_message_headers_get_one(soup_message_get_request_headers(message), "User-Agent"))
        soup_message_headers_append(soup_message_get_request_headers(message), "User-Agent", "flodd");
    if (message && len) {
        GBytes *sent = g_bytes_new(body, len);
        soup_message_set_request_body_from_bytes(message, type, sent);
        g_bytes_unref(sent);
    }
    g_strfreev(lines);
    if (!message) { fl_answer(desk_app, id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    Request *r = g_new(Request, 1);
    *r = (Request){id, ms, g_cancellable_new(), 0, false, message};
    r->clock = g_timeout_add(ms, too_late, r);
    requests = g_list_prepend(requests, r);
#ifdef STREAMS
    if (pieces) { soup_session_send_async(session, message, G_PRIORITY_DEFAULT, r->stop, begun, r); return; }
#endif
    (void)pieces;
    soup_session_send_and_read_async(session, message, G_PRIORITY_DEFAULT, r->stop, finished, r);
}

void face_fetch(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len) { request(id, ms, url, head, body, len, false); }

#ifdef STREAMS
void face_stream(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len) { request(id, ms, url, head, body, len, true); }
#endif

void face_hang_up(uint32_t id) {
    for (GList *l = requests; l; l = l->next) {
        Request *r = l->data;
        if (r->id != id) continue;
        requests = g_list_delete_link(requests, l);
        g_cancellable_cancel(r->stop);
        return;
    }
}

// Pictures, on threads of their own

typedef struct { uint32_t id, w, h; uint8_t *file; size_t len; uint32_t *pixels; } Picture;

static void free_picture(gpointer raw) {
    Picture *p = raw;
    free(p->file);
    g_free(p->pixels);
    g_free(p);
}

static GdkPixbuf *read_picture(const Picture *p) {
    GdkPixbufLoader *loader = gdk_pixbuf_loader_new();
    bool read = p->len && gdk_pixbuf_loader_write(loader, p->file, p->len, NULL);
    read = gdk_pixbuf_loader_close(loader, NULL) && read;
    GdkPixbuf *upright = NULL, *raw = read ? gdk_pixbuf_loader_get_pixbuf(loader) : NULL;
    if (raw) upright = gdk_pixbuf_apply_embedded_orientation(raw);
    g_object_unref(loader);
    if (!upright) return NULL;
    // This averages all pixels when it makes a picture smaller.
    GdkPixbuf *fit = gdk_pixbuf_scale_simple(upright, (int)p->w, (int)p->h, GDK_INTERP_BILINEAR);
    g_object_unref(upright);
    return fit;
}

static void decode(GTask *task, gpointer source, gpointer raw, GCancellable *stop) {
    (void)source; (void)stop;
    Picture *p = raw;
    if (p->len && p->file[0] == '<') {
        size_t count = (size_t)p->w * p->h;
        p->pixels = g_malloc_n(count, 4);
        if (!fl_svg(p->file, p->len, p->w, p->pixels, count)) g_clear_pointer(&p->pixels, g_free);
        g_task_return_boolean(task, TRUE);
        return;
    }
    GdkPixbuf *picture = read_picture(p);
    if (picture) {
        int channels = gdk_pixbuf_get_n_channels(picture), stride = gdk_pixbuf_get_rowstride(picture);
        const uint8_t *from = gdk_pixbuf_read_pixels(picture);
        p->pixels = g_malloc_n((size_t)p->w * p->h, 4);
        uint8_t *to = (uint8_t *)p->pixels;
        for (uint32_t y = 0; y < p->h; y++) {
            const uint8_t *c = from + (size_t)y * (size_t)stride;
            for (uint32_t x = 0; x < p->w; x++, c += channels, to += 4) {
                uint32_t a = channels == 4 ? c[3] : 255;
                for (int i = 0; i < 3; i++) to[i] = (uint8_t)((c[i] * a + 127) / 255);
                to[3] = (uint8_t)a;
            }
        }
        g_object_unref(picture);
    }
    g_task_return_boolean(task, TRUE);
}

static void decoded(GObject *source, GAsyncResult *task, gpointer none) {
    (void)source; (void)none;
    Picture *p = g_task_get_task_data(G_TASK(task));
    desk_pixels(p->id, p->pixels, p->pixels ? (size_t)p->w * p->h : 0);
}

void face_decode(uint32_t id, uint32_t w, uint32_t h, uint8_t *file, size_t len) {
    Picture *p = g_new(Picture, 1);
    *p = (Picture){id, w, h, file, len, NULL};
    GTask *task = g_task_new(NULL, NULL, decoded, NULL);
    g_task_set_task_data(task, p, free_picture);
    g_task_run_in_thread(task, decode);
    g_object_unref(task);
}

// Words

// The word as one line. Its ink is relative to the left end of the baseline, in pixels.
static PangoLayoutLine *lay(float size, uint32_t look, const char *text, size_t len, PangoRectangle *ink, int *width) {
    static PangoLayout *layout;
    static PangoFontDescription *font;
    if (!layout) {
        PangoContext *context = pango_font_map_create_context(pango_cairo_font_map_get_default());
        cairo_font_options_t *options = cairo_font_options_create();
        cairo_font_options_set_antialias(options, CAIRO_ANTIALIAS_GRAY);
        cairo_font_options_set_hint_style(options, CAIRO_HINT_STYLE_NONE);
        cairo_font_options_set_hint_metrics(options, CAIRO_HINT_METRICS_OFF);
        pango_cairo_context_set_font_options(context, options);
        cairo_font_options_destroy(options);
        pango_context_set_round_glyph_positions(context, FALSE);
        layout = pango_layout_new(context);
        pango_layout_set_auto_dir(layout, FALSE);
        pango_layout_set_single_paragraph_mode(layout, TRUE);
        font = pango_font_description_from_string("sans-serif");
        g_object_unref(context);
    }
    pango_font_description_set_absolute_size(font, (double)size * PANGO_SCALE);
    pango_font_description_set_weight(font, look & WORD_BOLD ? PANGO_WEIGHT_BOLD : PANGO_WEIGHT_NORMAL);
    pango_context_set_base_dir(pango_layout_get_context(layout), look & WORD_BACK ? PANGO_DIRECTION_RTL : PANGO_DIRECTION_LTR);
    pango_layout_context_changed(layout);
    pango_layout_set_font_description(layout, font);
    pango_layout_set_text(layout, text, (int)len);
    PangoLayoutLine *line = pango_layout_get_line_readonly(layout, 0);
    PangoRectangle all;
    pango_layout_line_get_extents(line, ink, &all);
    *width = all.width;
    return line;
}

// Scripts of Southeast Asia have no spaces between their words.
static bool unspaced(gunichar c) { return (c >= 0x0e00 && c < 0x0f00) || (c >= 0x1000 && c < 0x10a0) || (c >= 0x1780 && c < 0x1800) || (c >= 0x1950 && c < 0x1aae); }

void face_measure(Bytes *out, float size, uint32_t look, const char *text, size_t len) {
    PangoRectangle ink;
    int width, count;
    PangoLayoutLine *line = lay(size, look, text, len, &ink, &width);
    const PangoLogAttr *letters = pango_layout_get_log_attrs_readonly(line->layout, &count);
    add_length(out, (float)width / PANGO_SCALE);
    add_length(out, (float)-ink.y / PANGO_SCALE);
    add_length(out, (float)(ink.y + ink.height) / PANGO_SCALE);
    size_t marks_at = out->len;
    uint32_t marks = 0;
    add_number(out, 0);
    const char *c = text;
    for (int i = 0; i < count - 1; i++, c = g_utf8_next_char(c)) {
        if (!letters[i].is_cursor_position) continue;
        int x;
        pango_layout_line_index_to_x(line, (int)(c - text), FALSE, &x);
        add_number(out, (uint32_t)(c - text) | (i > 0 && letters[i].is_line_break && unspaced(g_utf8_get_char(text)) ? WORD_CUT : 0));
        add_length(out, (float)(look & WORD_BACK ? width - x : x) / PANGO_SCALE);
        marks++;
    }
    // A word that is a single letter needs no places inside it.
    if (marks == 1) { marks = 0; out->len = marks_at + 4; }
    memcpy(out->at + marks_at, &marks, 4);
}

void face_draw_word(Bytes *out, float size, uint32_t look, const char *text, size_t len, int32_t left, int32_t right) {
    PangoRectangle ink;
    int width;
    PangoLayoutLine *line = lay(size, look, text, len, &ink, &width);
    int from = (int)floor((double)ink.x / PANGO_SCALE) - 1, to = (int)ceil((double)(ink.x + ink.width) / PANGO_SCALE) + 1;
    int top = (int)floor((double)ink.y / PANGO_SCALE) - 1, bottom = (int)ceil((double)(ink.y + ink.height) / PANGO_SCALE) + 1;
    if (look & WORD_OPEN_LEFT) left = MIN(left, from);
    if (look & WORD_OPEN_RIGHT) right = MAX(right, to);
    int w = MAX(1, right - left), h = bottom - top;
    cairo_surface_t *sheet = cairo_image_surface_create(CAIRO_FORMAT_ARGB32, w, h);
    cairo_t *pen = cairo_create(sheet);
    cairo_move_to(pen, -left, -top);
    pango_cairo_show_layout_line(pen, line);
    cairo_destroy(pen);
    cairo_surface_flush(sheet);
    const uint8_t *pixels = cairo_image_surface_get_data(sheet);
    size_t stride = (size_t)cairo_image_surface_get_stride(sheet);
    // Letters are black, so any colour comes from a picture such as an emoji.
    uint32_t colors = 0;
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) colors |= ((const uint32_t *)(const void *)(pixels + (size_t)y * stride))[x] & 0xffffff;
    uint32_t head[5] = {(uint32_t)w, (uint32_t)h, (uint32_t)left, (uint32_t)top, colors != 0};
    for (int i = 0; i < 5; i++) add_number(out, head[i]);
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
        uint32_t p = ((const uint32_t *)(const void *)(pixels + (size_t)y * stride))[x];
        if (colors) add_number(out, (p & 0xff00ff00) | (p >> 16 & 255) | (p & 255) << 16);
        else add_bytes(out, &(uint8_t){(uint8_t)(p >> 24)}, 1);
    }
    cairo_surface_destroy(sheet);
}
