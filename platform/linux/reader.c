// Tells screen readers and test tools what the app shows, from the core's list. Each entry is an invisible widget over the view,
// because GTK offers only widgets with their actions to AT-SPI. Drawing, mouse and keys do not meet them.
#include "../desktop/desk.h"
#include "window.h"
#include <string.h>

// While the picture moves, they follow it this often, in milliseconds.
enum { PAUSE = 100 };

typedef struct {
    GtkWidget parent;
    Sense sense;
    bool kept; // the newest list has it
    char *content; // of a field
} Part;
typedef struct { GtkWidgetClass parent; } PartClass;
#if GTK_CHECK_VERSION(4, 14, 0)
// A program built here still starts with GTK 4.10, which lacks these. There the reader hears the name of a field and not its text.
#pragma weak gtk_accessible_text_get_type
#pragma weak gtk_accessible_text_update_caret_position
#pragma weak gtk_accessible_text_update_selection_bound
#pragma weak gtk_accessible_text_update_contents
G_GNUC_BEGIN_IGNORE_DEPRECATIONS // they are newer than what the build allows
static bool has_text(void) { return gtk_accessible_text_get_type != NULL; }
static void text_init(GtkAccessibleTextInterface *type);
G_DEFINE_TYPE_WITH_CODE(Part, part, GTK_TYPE_WIDGET, if (has_text()) G_IMPLEMENT_INTERFACE(gtk_accessible_text_get_type(), text_init))
#else
G_DEFINE_TYPE(Part, part, GTK_TYPE_WIDGET)
#endif

static GHashTable *parts; // by id
static guint later;

static void act(GtkWidget *widget, const char *name, GVariant *none) {
    (void)none;
    Sense s = ((Part *)widget)->sense;
    if (!strcmp(name, "part.press")) desk_act(&s, s.role == ROLE_FIELD ? ACT_FOCUS : ACT_TAP, 0);
    else desk_act(&s, ACT_SET, s.value + (!strcmp(name, "part.more") ? 0.05f : -0.05f));
}

static void part_finalize(GObject *p) {
    g_free(((Part *)p)->content);
    G_OBJECT_CLASS(part_parent_class)->finalize(p);
}

static void part_class_init(PartClass *type) {
    G_OBJECT_CLASS(type)->finalize = part_finalize;
    static const char *const actions[] = {"part.press", "part.more", "part.less"};
    for (size_t i = 0; i < G_N_ELEMENTS(actions); i++) gtk_widget_class_install_action(GTK_WIDGET_CLASS(type), actions[i], NULL, act);
}

static void part_init(Part *p) { gtk_widget_set_can_target(GTK_WIDGET(p), FALSE); }

#if GTK_CHECK_VERSION(4, 14, 0)
// What is in a field, for reading out what is typed and where the caret goes. Places count characters here.

static const char *said(Part *p) { return p->content ? p->content : ""; }

static GBytes *part_of(Part *p, glong from, glong to) {
    char *s = g_utf8_substring(said(p), from, to);
    return g_bytes_new_take(s, strlen(s));
}

static GBytes *contents(GtkAccessibleText *a, unsigned from, unsigned to) {
    glong all = g_utf8_strlen(said((Part *)a), -1);
    glong end = MIN((glong)to, all);
    return part_of((Part *)a, MIN((glong)from, end), end);
}

static bool begins(const PangoLogAttr *at, GtkAccessibleTextGranularity by) {
    switch (by) {
    case GTK_ACCESSIBLE_TEXT_GRANULARITY_CHARACTER: return at->is_cursor_position;
    case GTK_ACCESSIBLE_TEXT_GRANULARITY_WORD: return at->is_word_start;
    case GTK_ACCESSIBLE_TEXT_GRANULARITY_SENTENCE: return at->is_sentence_start;
    default: return false;
    }
}

// A line ends only where a break was typed, because the list does not say where the core wraps it.
static GBytes *contents_at(GtkAccessibleText *a, unsigned at, GtkAccessibleTextGranularity by, unsigned *start, unsigned *end) {
    const char *s = said((Part *)a);
    glong all = g_utf8_strlen(s, -1), from = MIN((glong)at, all), to = MIN(from + 1, all);
    if (by == GTK_ACCESSIBLE_TEXT_GRANULARITY_LINE || by == GTK_ACCESSIBLE_TEXT_GRANULARITY_PARAGRAPH) {
        const char *here = g_utf8_offset_to_pointer(s, from), *first = here, *last = strchr(here, '\n');
        while (first > s && first[-1] != '\n') first--;
        from = g_utf8_pointer_to_offset(s, first);
        to = last ? g_utf8_pointer_to_offset(s, last) + 1 : all;
    } else {
        PangoLogAttr *marks = g_new0(PangoLogAttr, all + 1);
        pango_get_log_attrs(s, -1, -1, pango_language_get_default(), marks, (int)all + 1);
        while (from > 0 && !begins(&marks[from], by)) from--;
        while (to < all && !begins(&marks[to], by)) to++;
        g_free(marks);
    }
    *start = (unsigned)from;
    *end = (unsigned)to;
    return part_of((Part *)a, from, to);
}

// A place that counts UTF-16 units, in characters.
static unsigned characters(const char *s, int32_t units) {
    unsigned n = 0;
    for (; *s && units > 0; s = g_utf8_next_char(s), n++) units -= g_utf8_get_char(s) > 0xffff ? 2 : 1;
    return n;
}

// Both ends of the selection, 0 in a field without the focus and in one for a password, whose text the core keeps to itself.
static void ends(Part *p, unsigned *anchor, unsigned *caret) {
    const Field *f = p->sense.flags & IS_FOCUSED ? desk_field() : NULL;
    *anchor = f && f->id ? characters(said(p), f->anchor) : 0;
    *caret = f && f->id ? characters(said(p), f->caret) : 0;
}

static unsigned caret_of(GtkAccessibleText *a) {
    unsigned anchor, caret;
    ends((Part *)a, &anchor, &caret);
    return caret;
}

static gboolean selection_of(GtkAccessibleText *a, gsize *count, GtkAccessibleTextRange **ranges) {
    unsigned anchor, caret;
    ends((Part *)a, &anchor, &caret);
    *count = anchor != caret;
    if (!*count) return FALSE;
    *ranges = g_new(GtkAccessibleTextRange, 1);
    **ranges = (GtkAccessibleTextRange){MIN(anchor, caret), MAX(anchor, caret) - MIN(anchor, caret)};
    return TRUE;
}

static gboolean no_looks(GtkAccessibleText *a, unsigned at, gsize *count, GtkAccessibleTextRange **ranges, char ***names, char ***values) {
    (void)a; (void)at; (void)ranges; (void)names; (void)values;
    *count = 0;
    return FALSE;
}

static void no_look(GtkAccessibleText *a, char ***names, char ***values) {
    (void)a;
    *names = g_new0(char *, 1);
    *values = g_new0(char *, 1);
}

static void text_init(GtkAccessibleTextInterface *type) {
    type->get_contents = contents;
    type->get_contents_at = contents_at;
    type->get_caret_position = caret_of;
    type->get_selection = selection_of;
    type->get_attributes = no_looks;
    type->get_default_attributes = no_look;
}

// Tells what went away and what came. A screen reader asks for the text itself, so the old one stays until the first is told.
static void tell_text(Part *p, char *now) {
    const char *old = said(p), *a = old, *b = now;
    while (*a && *a == *b) a++, b++;
    while (a > old && (*a & 0xc0) == 0x80) a--, b--;
    const char *old_end = old + strlen(old), *end = now + strlen(now);
    while (old_end > a && end > b && old_end[-1] == end[-1]) old_end--, end--;
    while ((*old_end & 0xc0) == 0x80 || (*end & 0xc0) == 0x80) old_end++, end++;
    unsigned at = (unsigned)g_utf8_strlen(now, b - now), gone = (unsigned)g_utf8_strlen(a, old_end - a), came = (unsigned)g_utf8_strlen(b, end - b);
    GtkAccessibleText *text = has_text() ? GTK_ACCESSIBLE_TEXT(p) : NULL;
    if (text && gone) gtk_accessible_text_update_contents(text, GTK_ACCESSIBLE_TEXT_CONTENT_CHANGE_REMOVE, at, at + gone);
    g_free(p->content);
    p->content = now;
    if (text && came) gtk_accessible_text_update_contents(text, GTK_ACCESSIBLE_TEXT_CONTENT_CHANGE_INSERT, at, at + came);
}

static void tell_caret(void) {
    if (!has_text()) return;
    static int32_t id, anchor, caret;
    const Field *f = desk_field();
    if (f->id == id && f->anchor == anchor && f->caret == caret) return;
    bool selects = f->anchor != f->caret || anchor != caret;
    id = f->id, anchor = f->anchor, caret = f->caret;
    GHashTableIter all;
    gpointer raw;
    for (g_hash_table_iter_init(&all, parts); g_hash_table_iter_next(&all, NULL, &raw); ) {
        const Sense *s = &((Part *)raw)->sense;
        if (s->role != ROLE_FIELD || !(s->flags & IS_FOCUSED)) continue;
        gtk_accessible_text_update_caret_position(GTK_ACCESSIBLE_TEXT(raw));
        if (selects) gtk_accessible_text_update_selection_bound(GTK_ACCESSIBLE_TEXT(raw));
    }
}
G_GNUC_END_IGNORE_DEPRECATIONS
#endif

#if !GTK_CHECK_VERSION(4, 14, 0)
static void tell_caret(void) { }
#endif

static GtkAccessibleRole role_of(uint32_t role) {
    switch (role) {
    case ROLE_HEADING: return GTK_ACCESSIBLE_ROLE_HEADING;
    case ROLE_BUTTON: return GTK_ACCESSIBLE_ROLE_BUTTON;
    case ROLE_CHECKBOX: return GTK_ACCESSIBLE_ROLE_CHECKBOX;
    case ROLE_SWITCH: return GTK_ACCESSIBLE_ROLE_SWITCH;
    case ROLE_CHOICE: return GTK_ACCESSIBLE_ROLE_RADIO;
    case ROLE_SLIDER: return GTK_ACCESSIBLE_ROLE_SLIDER;
    case ROLE_PROGRESS: return GTK_ACCESSIBLE_ROLE_PROGRESS_BAR;
    case ROLE_FIELD: return GTK_ACCESSIBLE_ROLE_TEXT_BOX;
    case ROLE_IMAGE: return GTK_ACCESSIBLE_ROLE_IMG;
    case ROLE_LIST: return GTK_ACCESSIBLE_ROLE_LIST;
    case ROLE_ROW: return GTK_ACCESSIBLE_ROLE_LIST_ITEM;
    case ROLE_DIALOG: return GTK_ACCESSIBLE_ROLE_DIALOG;
    case ROLE_LINK: return GTK_ACCESSIBLE_ROLE_LINK;
    case ROLE_TEXT: case ROLE_STATUS: return GTK_ACCESSIBLE_ROLE_LABEL;
    default: return GTK_ACCESSIBLE_ROLE_GROUP;
    }
}

static void tell(Part *p, const Sense *s, const char *text) {
    GtkAccessible *a = GTK_ACCESSIBLE(p);
    p->sense = *s;
    char *label = g_strndup(text + s->label, s->label_len), *content = g_strndup(text + s->text, s->text_len);
    gtk_accessible_update_property(a, GTK_ACCESSIBLE_PROPERTY_LABEL, label, GTK_ACCESSIBLE_PROPERTY_DESCRIPTION, content, -1);
    g_free(label);
#if GTK_CHECK_VERSION(4, 14, 0)
    if (s->role == ROLE_FIELD && !p->content) p->content = content;
    else if (s->role == ROLE_FIELD && strcmp(p->content, content)) tell_text(p, content);
    else g_free(content);
#else
    g_free(content);
#endif
    bool on = s->flags & IS_ON;
    if (s->role == ROLE_CHECKBOX || s->role == ROLE_SWITCH || s->role == ROLE_CHOICE)
        gtk_accessible_update_state(a, GTK_ACCESSIBLE_STATE_CHECKED, on ? GTK_ACCESSIBLE_TRISTATE_TRUE : GTK_ACCESSIBLE_TRISTATE_FALSE, -1);
    if (s->role == ROLE_SLIDER || s->role == ROLE_PROGRESS)
        gtk_accessible_update_property(a, GTK_ACCESSIBLE_PROPERTY_VALUE_MIN, 0.0, GTK_ACCESSIBLE_PROPERTY_VALUE_MAX, 1.0, GTK_ACCESSIBLE_PROPERTY_VALUE_NOW, (double)s->value, -1);
    if (s->role == ROLE_FIELD) gtk_accessible_update_property(a, GTK_ACCESSIBLE_PROPERTY_MULTI_LINE, (s->flags & HAS_LINES) != 0, -1);
    GtkWidget *w = GTK_WIDGET(p);
    gtk_widget_action_set_enabled(w, "part.press", s->flags & TAPS || s->role == ROLE_FIELD);
    gtk_widget_action_set_enabled(w, "part.more", s->role == ROLE_SLIDER);
    gtk_widget_action_set_enabled(w, "part.less", s->role == ROLE_SLIDER);
    gtk_widget_set_child_visible(w, !(s->flags & IS_AWAY));
}

void reader_place(void) {
    if (!parts) return;
    GHashTableIter all;
    gpointer raw;
    for (g_hash_table_iter_init(&all, parts); g_hash_table_iter_next(&all, NULL, &raw); ) {
        const Sense *s = &((Part *)raw)->sense;
        gtk_widget_measure(raw, GTK_ORIENTATION_HORIZONTAL, -1, NULL, NULL, NULL, NULL);
        gtk_widget_size_allocate(raw, &(GtkAllocation){(int)s->x, (int)s->y, MAX(1, (int)s->w), MAX(1, (int)s->h)}, -1);
    }
}

static gboolean drop(gpointer id, gpointer raw, gpointer none) {
    (void)id; (void)none;
    Part *p = raw;
    if (p->kept) { p->kept = false; return FALSE; }
    gtk_widget_unparent(raw);
    return TRUE;
}

// GTK's own focus follows that of the app, so that a screen reader does too. The window hears all keys first.
void reader_focus(void) {
    if (!parts) return;
    uint64_t on = desk_ring();
    GHashTableIter all;
    gpointer raw;
    for (g_hash_table_iter_init(&all, parts); g_hash_table_iter_next(&all, NULL, &raw); ) {
        const Sense *s = &((Part *)raw)->sense;
        if (on ? ((uint64_t)s->id[1] << 32 | s->id[0]) != on : s->role != ROLE_FIELD || !(s->flags & IS_FOCUSED)) continue;
        gtk_widget_set_focusable(raw, TRUE);
        gtk_widget_grab_focus(raw);
        return;
    }
    gtk_window_set_focus(GTK_WINDOW(gtk_widget_get_root(window_view())), NULL);
}

static gboolean refresh(gpointer none) {
    (void)none;
    later = 0;
    const Sense *list;
    const char *text;
    uint32_t count;
    if (!desk_senses(&list, &count, &text)) {
        if (parts) tell_caret();
        return G_SOURCE_REMOVE;
    }
    if (!parts) parts = g_hash_table_new_full(g_int64_hash, g_int64_equal, g_free, NULL);
    GtkWidget *before = NULL;
    for (uint32_t i = 0; i < count; i++) {
        const Sense *s = &list[i];
        gint64 id = (gint64)((uint64_t)s->id[1] << 32 | s->id[0]);
        Part *p = g_hash_table_lookup(parts, &id);
        // GTK cannot change a role.
        if (p && p->sense.role != s->role) { gtk_widget_unparent(GTK_WIDGET(p)); g_hash_table_remove(parts, &id); p = NULL; }
        if (!p) {
            p = g_object_new(part_get_type(), "accessible-role", role_of(s->role), NULL);
            gtk_widget_insert_after(GTK_WIDGET(p), window_view(), before);
            g_hash_table_insert(parts, g_memdup2(&id, sizeof id), p);
        } else if (gtk_widget_get_prev_sibling(GTK_WIDGET(p)) != before && before) gtk_widget_insert_after(GTK_WIDGET(p), window_view(), before);
        tell(p, s, text);
        p->kept = true;
        before = GTK_WIDGET(p);
    }
    g_hash_table_foreach_remove(parts, drop, NULL);
    reader_place();
    reader_focus();
    tell_caret();
    return G_SOURCE_REMOVE;
}

void reader_changed(void) { if (!later) later = g_timeout_add(PAUSE, refresh, NULL); }
