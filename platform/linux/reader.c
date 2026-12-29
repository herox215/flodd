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
} Part;
typedef struct { GtkWidgetClass parent; } PartClass;
G_DEFINE_TYPE(Part, part, GTK_TYPE_WIDGET)

static GHashTable *parts; // by id
static guint later;

static void act(GtkWidget *widget, const char *name, GVariant *none) {
    (void)none;
    Sense s = ((Part *)widget)->sense;
    if (!strcmp(name, "part.press")) desk_act(&s, s.role == ROLE_FIELD ? ACT_FOCUS : ACT_TAP, 0);
    else desk_act(&s, ACT_SET, s.value + (!strcmp(name, "part.more") ? 0.05f : -0.05f));
}

static void part_class_init(PartClass *type) {
    static const char *const actions[] = {"part.press", "part.more", "part.less"};
    for (size_t i = 0; i < G_N_ELEMENTS(actions); i++) gtk_widget_class_install_action(GTK_WIDGET_CLASS(type), actions[i], NULL, act);
}

static void part_init(Part *p) { gtk_widget_set_can_target(GTK_WIDGET(p), FALSE); }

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
    g_free(content);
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
    if (!desk_senses(&list, &count, &text)) return G_SOURCE_REMOVE;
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
    return G_SOURCE_REMOVE;
}

void reader_changed(void) { if (!later) later = g_timeout_add(PAUSE, refresh, NULL); }
