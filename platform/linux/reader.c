// Tells screen readers and test tools what the app shows, from the core's list. Each entry is an invisible widget over the view,
// because GTK offers only widgets with their actions to AT-SPI. Drawing, mouse and keys do not meet them.
#include "../desktop/place.h"
#include "window.h"
#include <string.h>

// While the picture moves, they follow it this often, in milliseconds.
enum { PAUSE = 100 };

typedef struct {
    GtkWidget parent;
    Sense sense;
    GtkAccessibleRole as;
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
#pragma weak gtk_accessible_announce
G_GNUC_BEGIN_IGNORE_DEPRECATIONS // they are newer than what the build allows
static bool has_text(void) { return gtk_accessible_text_get_type != NULL; }
static void text_init(GtkAccessibleTextInterface *type);
G_DEFINE_TYPE_WITH_CODE(Part, part, GTK_TYPE_WIDGET, if (has_text()) G_IMPLEMENT_INTERFACE(gtk_accessible_text_get_type(), text_init))
#else
G_DEFINE_TYPE(Part, part, GTK_TYPE_WIDGET)
#endif

// A part with a value. GTK tells one only of what has this interface.
typedef Part Level;
typedef PartClass LevelClass;
static void level_init(Level *p) { (void)p; }
static void level_class_init(LevelClass *type) { (void)type; }
static gboolean set_level(GtkAccessibleRange *a, double to) {
    Sense s = ((Part *)a)->sense;
    if (s.role != ROLE_SLIDER) return FALSE;
    desk_act(&s, ACT_SET, (float)(s.row > 1 ? 1 - (to - 1) / (s.row - 1) : to));
    return TRUE;
}
static void range_init(GtkAccessibleRangeInterface *type) { type->set_current_value = set_level; }
G_DEFINE_TYPE_WITH_CODE(Level, level, part_get_type(), G_IMPLEMENT_INTERFACE(GTK_TYPE_ACCESSIBLE_RANGE, range_init))

static GHashTable *parts; // by id
static uint64_t here; // what a reader is on that is no place for the keys
static guint later;

static void act(GtkWidget *widget, const char *name, GVariant *none) {
    (void)none;
    Sense s = ((Part *)widget)->sense;
    // The keys go on from here.
    desk_go(id_of(&s));
    desk_note(id_of(&s));
    if (!strcmp(name, "part.press")) desk_act(&s, s.role == ROLE_FIELD ? ACT_FOCUS : ACT_TAP, 0);
    else desk_act(&s, ACT_SET, s.value + (!strcmp(name, "part.more") ? 0.05f : -0.05f));
}

// Whoever still has a place in the newest list lies elsewhere by now.
static void part_dispose(GObject *p) {
    for (GtkWidget *child; (child = gtk_widget_get_first_child(GTK_WIDGET(p))); ) gtk_widget_unparent(child);
    G_OBJECT_CLASS(part_parent_class)->dispose(p);
}

static void part_finalize(GObject *p) {
    g_free(((Part *)p)->content);
    G_OBJECT_CLASS(part_parent_class)->finalize(p);
}

static void part_class_init(PartClass *type) {
    G_OBJECT_CLASS(type)->dispose = part_dispose;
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
    const Field *f = p->sense.flags & FLAG_FOCUSED ? desk_field() : NULL;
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
        if (s->role != ROLE_FIELD || !(s->flags & FLAG_FOCUSED)) continue;
        gtk_accessible_text_update_caret_position(GTK_ACCESSIBLE_TEXT(raw));
        if (selects) gtk_accessible_text_update_selection_bound(GTK_ACCESSIBLE_TEXT(raw));
    }
}
G_GNUC_END_IGNORE_DEPRECATIONS
#endif

#if !GTK_CHECK_VERSION(4, 14, 0)
static void tell_caret(void) { }
#endif

// What a control is called depends on the box that it lies in.
static GtkAccessibleRole role_of(const Sense *list, const Sense *s) {
    const uint32_t box = desk_box(list, s);
    if (box == ROLE_TABS && s->role == ROLE_CHOICE) return GTK_ACCESSIBLE_ROLE_TAB;
    if (box == ROLE_TABLE && s->role == ROLE_ROW) return GTK_ACCESSIBLE_ROLE_ROW;
    if (box == ROLE_MENU) switch (s->role) {
    case ROLE_BUTTON: return GTK_ACCESSIBLE_ROLE_MENU_ITEM;
    case ROLE_CHOICE: return GTK_ACCESSIBLE_ROLE_MENU_ITEM_RADIO;
    case ROLE_CHECKBOX: case ROLE_SWITCH: return GTK_ACCESSIBLE_ROLE_MENU_ITEM_CHECKBOX;
    default: break;
    }
    switch (s->role) {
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
    case ROLE_TABS: return GTK_ACCESSIBLE_ROLE_TAB_LIST;
    case ROLE_MENU: return GTK_ACCESSIBLE_ROLE_MENU;
    case ROLE_CHOICES: return GTK_ACCESSIBLE_ROLE_GROUP; // Orca does not say the name of a radio group
    case ROLE_TABLE: return GTK_ACCESSIBLE_ROLE_TABLE;
    case ROLE_CELL: return GTK_ACCESSIBLE_ROLE_CELL;
    case ROLE_HEAD: return GTK_ACCESSIBLE_ROLE_COLUMN_HEADER;
    case ROLE_NAVIGATION: return GTK_ACCESSIBLE_ROLE_NAVIGATION;
    case ROLE_MAIN: return GTK_ACCESSIBLE_ROLE_MAIN;
    case ROLE_ALERT: return GTK_ACCESSIBLE_ROLE_ALERT;
    default: return GTK_ACCESSIBLE_ROLE_GROUP;
    }
}

// The table is sorted by the column of this head.
static bool sorts(const Sense *s) { return s->role == ROLE_HEAD && s->flags & FLAG_ON; }

// `next` is the entry after it, or NULL.
static void tell(Part *p, const Sense *list, const Sense *s, const Sense *next, const char *text) {
    GtkAccessible *a = GTK_ACCESSIBLE(p);
    p->sense = *s;
    // GTK has no name for what is out of sight, and tells nobody that it has one again. So the name comes after the part itself.
    const bool away = s->flags & FLAG_AWAY, amount = s->role == ROLE_SLIDER || s->role == ROLE_PROGRESS;
    gtk_widget_set_child_visible(GTK_WIDGET(p), !away);
    char *label = g_strndup(text + s->label, away ? 0 : s->label_len), *content = g_strndup(text + s->text, s->role == ROLE_TABS || amount ? 0 : s->text_len);
    // The text right after a wrong field says why. The button in the head of a column says how that is sorted, because GTK passes on no order.
    char *why = s->flags & FLAG_WRONG && next && next->role == ROLE_STATUS ? g_strndup(text + next->label, next->label_len) : NULL;
    if (s->parent != UINT32_MAX && sorts(&list[s->parent])) why = g_strdup(list[s->parent].value > 0 ? "↓" : "↑");
    gtk_accessible_update_property(a, GTK_ACCESSIBLE_PROPERTY_LABEL, label, GTK_ACCESSIBLE_PROPERTY_DESCRIPTION, why ? why : content, -1);
    g_free(why);
    g_free(label);
#if GTK_CHECK_VERSION(4, 14, 0)
    if (s->role == ROLE_FIELD && !p->content) p->content = content;
    else if (s->role == ROLE_FIELD && strcmp(p->content, content)) tell_text(p, content);
    else g_free(content);
#else
    g_free(content);
#endif
    bool on = s->flags & FLAG_ON;
    if (s->role == ROLE_CHECKBOX || s->role == ROLE_SWITCH || s->role == ROLE_CHOICE)
        gtk_accessible_update_state(a, p->as == GTK_ACCESSIBLE_ROLE_TAB ? GTK_ACCESSIBLE_STATE_SELECTED : GTK_ACCESSIBLE_STATE_CHECKED, on ? GTK_ACCESSIBLE_TRISTATE_TRUE : GTK_ACCESSIBLE_TRISTATE_FALSE, -1);
    if (s->flags & (FLAG_SHUT | FLAG_OPEN)) gtk_accessible_update_state(a, GTK_ACCESSIBLE_STATE_EXPANDED, (s->flags & FLAG_OPEN) != 0, -1);
    else gtk_accessible_reset_state(a, GTK_ACCESSIBLE_STATE_EXPANDED);
    // The handle of a row that can be moved says its place.
    if (amount) {
        const bool places = s->role == ROLE_SLIDER && s->row > 1;
        const uint32_t now = places ? place_of(s) : (uint32_t)(s->value * 100 + 0.5f);
        char *said = s->text_len ? g_strndup(text + s->text, s->text_len) : g_strdup_printf(places ? "%u" : "%u %%", now);
        gtk_accessible_update_property(a, GTK_ACCESSIBLE_PROPERTY_VALUE_MIN, places ? 1.0 : 0.0, GTK_ACCESSIBLE_PROPERTY_VALUE_MAX, places ? s->row : 1.0,
                                       GTK_ACCESSIBLE_PROPERTY_VALUE_TEXT, said, GTK_ACCESSIBLE_PROPERTY_VALUE_NOW, places ? now : (double)s->value, -1);
        g_free(said);
    }
    if (s->role == ROLE_FIELD) {
        gtk_accessible_update_property(a, GTK_ACCESSIBLE_PROPERTY_MULTI_LINE, (s->flags & FLAG_LINES) != 0, GTK_ACCESSIBLE_PROPERTY_REQUIRED, (s->flags & FLAG_NEEDED) != 0, -1);
        gtk_accessible_update_state(a, GTK_ACCESSIBLE_STATE_INVALID, s->flags & FLAG_WRONG ? GTK_ACCESSIBLE_INVALID_TRUE : GTK_ACCESSIBLE_INVALID_FALSE, -1);
    }
    GtkWidget *w = GTK_WIDGET(p);
    gtk_widget_action_set_enabled(w, "part.press", s->flags & FLAG_TAPS || s->role == ROLE_FIELD);
    gtk_widget_action_set_enabled(w, "part.more", s->role == ROLE_SLIDER);
    gtk_widget_action_set_enabled(w, "part.less", s->role == ROLE_SLIDER);
}

void reader_place(void) {
    if (!parts) return;
    GHashTableIter all;
    gpointer raw;
    for (g_hash_table_iter_init(&all, parts); g_hash_table_iter_next(&all, NULL, &raw); ) {
        const Sense *s = &((Part *)raw)->sense;
        GtkWidget *up = gtk_widget_get_parent(raw);
        const bool top = up == window_view();
        gtk_widget_measure(raw, GTK_ORIENTATION_HORIZONTAL, -1, NULL, NULL, NULL, NULL);
        gtk_widget_size_allocate(raw, &(GtkAllocation){(int)s->x - (top ? 0 : (int)((Part *)up)->sense.x), (int)s->y - (top ? 0 : (int)((Part *)up)->sense.y),
                                                       MAX(1, (int)s->w), MAX(1, (int)s->h)}, -1);
    }
}

static gboolean drop(gpointer id, gpointer raw, gpointer none) {
    (void)id; (void)none;
    Part *p = raw;
    if (p->kept) { p->kept = false; return FALSE; }
    if (gtk_widget_get_parent(raw)) gtk_widget_unparent(raw);
    return TRUE;
}

// GTK's own focus follows that of the app, so that a screen reader does too. The window hears all keys first.
static void focus(void) {
    const uint64_t on = desk_ring();
    GHashTableIter all;
    gpointer raw;
    GtkWidget *to = NULL;
    for (g_hash_table_iter_init(&all, parts); g_hash_table_iter_next(&all, NULL, &raw); ) {
        const Sense *s = &((Part *)raw)->sense;
        const bool keys = on ? id_of(s) == on : s->role == ROLE_FIELD && s->flags & FLAG_FOCUSED;
        if (keys) here = 0;
        if (keys || (!to && id_of(s) == here)) to = raw;
        if (keys) break;
    }
    // Out of sight it has no name to say. The next list has it in view.
    if (to && ((Part *)to)->sense.flags & FLAG_AWAY) return;
    if (to) gtk_widget_set_focusable(to, TRUE);
    if (to) gtk_widget_grab_focus(to);
    else gtk_window_set_focus(GTK_WINDOW(gtk_widget_get_root(window_view())), NULL);
}

static void say(const char *text, size_t len, bool urgent) {
#if GTK_CHECK_VERSION(4, 14, 0)
    G_GNUC_BEGIN_IGNORE_DEPRECATIONS
    if (!gtk_accessible_announce) return;
    GtkAccessible *root = GTK_ACCESSIBLE(gtk_widget_get_root(window_view()));
    // Without a bus for screen readers GTK has a stand-in that cannot do this, and crashes.
    GtkATContext *to = gtk_accessible_get_at_context(root);
    const bool heard = to && strcmp(G_OBJECT_TYPE_NAME(to), "GtkTestATContext");
    g_clear_object(&to);
    if (!heard) return;
    char *s = g_strndup(text, len);
    gtk_accessible_announce(root, s, urgent ? GTK_ACCESSIBLE_ANNOUNCEMENT_PRIORITY_HIGH : GTK_ACCESSIBLE_ANNOUNCEMENT_PRIORITY_MEDIUM);
    g_free(s);
    G_GNUC_END_IGNORE_DEPRECATIONS
#else
    (void)text; (void)len; (void)urgent;
#endif
}

// Answers whether something changed.
static bool update(void) {
    const Sense *list;
    const char *text;
    uint32_t count;
    if (!desk_senses(&list, &count, &text)) {
        if (parts) tell_caret();
        return false;
    }
    if (!parts) parts = g_hash_table_new_full(g_int64_hash, g_int64_equal, g_free, g_object_unref);
    // Of each entry its widget and the last one that lies in it.
    GtkWidget **made = g_new0(GtkWidget *, (count + 1) * 2), **last = made + count;
    for (uint32_t i = 0; i < count; i++) {
        const Sense *s = &list[i];
        gint64 id = (gint64)((uint64_t)s->id[1] << 32 | s->id[0]);
        Part *p = g_hash_table_lookup(parts, &id);
        const GtkAccessibleRole as = role_of(list, s);
        const bool top = s->parent == UINT32_MAX;
        GtkWidget *up = top ? window_view() : made[s->parent], **before = top ? &last[count] : &last[s->parent];
        // GTK cannot change a role, and it does not tell when something lies in another box.
        if (p && (p->as != as || gtk_widget_get_parent(GTK_WIDGET(p)) != up)) {
            if (gtk_widget_get_parent(GTK_WIDGET(p))) gtk_widget_unparent(GTK_WIDGET(p));
            g_hash_table_remove(parts, &id);
            p = NULL;
        }
        if (!p) {
            p = g_object_ref_sink(g_object_new(as == GTK_ACCESSIBLE_ROLE_SLIDER || as == GTK_ACCESSIBLE_ROLE_PROGRESS_BAR ? level_get_type() : part_get_type(), "accessible-role", as, NULL));
            p->as = as;
            gtk_widget_insert_after(GTK_WIDGET(p), up, *before);
            g_hash_table_insert(parts, g_memdup2(&id, sizeof id), p);
        } else if (gtk_widget_get_prev_sibling(GTK_WIDGET(p)) != *before && *before) gtk_widget_insert_after(GTK_WIDGET(p), up, *before);
        tell(p, list, s, i + 1 < count ? s + 1 : NULL, text);
        p->kept = true;
        made[i] = *before = GTK_WIDGET(p);
    }
    g_free(made);
    g_hash_table_foreach_remove(parts, drop, NULL);
    reader_place();
    // A reader begins at the title, before the first key. A mouse needs no place.
    static bool begun;
    const uint64_t on = here ? here : desk_ring();
    Place next = next_place(on, list, count, text);
    if (!begun && count) next.to = start_of((Seen){list, count, text}, false, &next.title);
    if (next.to && (on || !begun)) desk_go(here = next.to);
    begun = begun || count;
    if (next.title) say(text + next.title->label, next.title->label_len, false);
    focus();
    tell_caret();
    desk_heard(say);
    return true;
}

void reader_focus(void) {
    static uint64_t last;
    if (!parts) return;
    const bool other = desk_ring() != last;
    last = desk_ring();
    // A reader says what it comes to, so that must be up to date. A ring that only moves needs no more than its place.
    if (!other || !update()) focus();
}

static gboolean refresh(gpointer none) {
    (void)none;
    later = 0;
    update();
    return G_SOURCE_REMOVE;
}

void reader_changed(void) { if (!later) later = g_timeout_add(PAUSE, refresh, NULL); }
