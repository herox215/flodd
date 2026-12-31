package dev.flodd;

import android.annotation.TargetApi;
import android.content.ClipboardManager;
import android.graphics.Rect;
import android.icu.text.BreakIterator;
import android.os.Build;
import android.os.Bundle;
import android.util.SparseArray;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewParent;
import android.view.ViewStructure;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
import android.view.accessibility.AccessibilityNodeInfo.CollectionInfo;
import android.view.accessibility.AccessibilityNodeInfo.CollectionItemInfo;
import android.view.accessibility.AccessibilityNodeInfo.RangeInfo;
import android.view.accessibility.AccessibilityNodeProvider;
import android.view.autofill.AutofillManager;
import android.view.autofill.AutofillValue;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Tells TalkBack and other accessibility services what the app shows, from the core's semantics list. Without such a
 * service it only keeps Android's Back gesture away from sliders and serves password managers. All methods belong to the main thread.
 */
final class Reader extends AccessibilityNodeProvider {
    // Numbers of packages/flodd/embed.blood and reader.blood.
    private static final int CHANGED = 1, REWORDED = 128;
    private static final int NEW = 1, TOO_SMALL = 2, WORDS = 18;
    static final int FOCUSED = 4;
    private static final int ON = 1, TAPS = 2, AWAY = 8, LINES = 16, HOLDS = 32, SHUT = 256, OPEN = 512, WRONG = 1024, NEEDED = 2048,
            ASIDE = 4096;
    private static final int TAP = 1, SET = 2, SCROLL = 3, SHOW = 4, FOCUS = 5, HOLD = 6;
    static final int FIELD = 11;
    private static final int TEXT = 2, HEADING = 3, STATUS = 4, BUTTON = 5, CHECKBOX = 6, SWITCH = 7, CHOICE = 8, SLIDER = 9,
            PROGRESS = 10, IMAGE = 12, GROUP = 13, REGION = 14, LIST = 15, ROW = 16, DIALOG = 17, LINK = 18, TABS = 19, MENU = 20, CHOICES = 21,
            TABLE = 22, CELL = 23, HEAD = 24, NAVIGATION = 25, MAIN = 26, ALERT = 27;
    /** While the picture moves, services hear of it at most this often, in milliseconds. */
    private static final long PAUSE = 100;
    /** The same while no service listens and only the edges are kept. */
    private static final long LONG_PAUSE = 500;
    /** The value of a field for a password, whose text the core keeps to itself. */
    private static final int PASSWORD = 5, NEW_PASSWORD = 8;
    /** The height of the largest slider that keeps the finger from Android's Back gesture, in logical pixels. */
    private static final float LOW = 80;
    /** What one step on a slider changes. */
    private static final float STEP = 0.05f;
    private static final int NOBODY = Integer.MIN_VALUE;
    /** The number of an action of the app is this and that of its button. Lower ones belong to Android. */
    private static final int OWN = 0x10000000;

    /** The units that a service moves by. Lines are missing, because only the core knows where they break. */
    private static final int STEPS = AccessibilityNodeInfo.MOVEMENT_GRANULARITY_CHARACTER | AccessibilityNodeInfo.MOVEMENT_GRANULARITY_WORD
            | AccessibilityNodeInfo.MOVEMENT_GRANULARITY_PARAGRAPH;

    /** The field that has the focus. Places are UTF-16 units. */
    interface Typing {
        /** Tells the fields apart, 0 without one. */
        int id();
        /** What the field is for, as FloddText numbers it. */
        int purpose();
        String text();
        int anchor();
        int caret();
        void select(int anchor, int caret);
        /** Puts this in the place of the whole text. */
        void write(CharSequence text);
        /** Sends one of the keys of Core. */
        boolean key(int key);
    }

    /** One entry of the list. */
    static final class Entry {
        long id;
        /** The number Android knows it by. */
        int number;
        int role, flags, row;
        Entry parent;
        final List<Entry> children = new ArrayList<>();
        /** In pixels of the view. */
        final Rect box = new Rect();
        float value, reach, height;
        String label = "", content = "", testId = "";

        boolean is(int flag) { return (flags & flag) != 0; }
        boolean secret() { return role == FIELD && (value == PASSWORD || value == NEW_PASSWORD); }
        boolean news() { return role == STATUS || role == ALERT; }
        boolean text() { return role == TEXT || role == HEADING || news() || Has.TABLES && (role == CELL || role == HEAD) && !label.isEmpty(); }
        /** What a service reads letter by letter. */
        String words() { return role == FIELD ? content : text() ? label : ""; }
        boolean scrolls() { return role == REGION || role == LIST; }
        /** Covers all else on the screen. */
        boolean covers() { return role == DIALOG || role == MENU; }
        /** Holds others, which a service counts, or jumps to. */
        boolean holds() { return role == TABS || role == CHOICES || role == NAVIGATION || role == MAIN || role == TABLE; }
        /** Has nothing to say itself. */
        boolean silent() { return holds() || label.isEmpty() && (scrolls() || role == ROW || role == GROUP || role == IMAGE || role == CELL || role == HEAD); }
        /** What it lies in that has this role, or null. */
        Entry within(int role) {
            Entry up = parent;
            while (up != null && up.role != role) up = up.parent;
            return up;
        }
    }

    private final View view;
    private final long host;
    /** Physical pixels per logical pixel. */
    float scale;
    private final Runnable acted;
    private final Consumer<Rect> mark;
    private final Typing typing;
    private final Filling filling;
    private final AccessibilityManager manager;
    private final AccessibilityManager.AccessibilityStateChangeListener listener;
    private final int[] info = new int[2];
    private ByteBuffer words = room(64 * WORDS * 4), text = room(4096);
    private List<Entry> entries = new ArrayList<>();
    private SparseArray<Entry> byNumber = new SparseArray<>();
    private Map<Long, Entry> byId = new HashMap<>();
    /** The numbers given so far. What comes back from below a dialog has its old one, so a service finds its place again. */
    private final Map<Long, Integer> numbers = new LinkedHashMap<>(64, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<Long, Integer> eldest) { return size() > 2000; }
    };
    private int next = 1, reading = NOBODY, hovered = NOBODY;
    private Rect marked = new Rect();
    private List<Rect> edges = List.of();
    /** What the services know of the selection, and how far they have read in a text without a caret. */
    private int selected = NOBODY, anchor, caret, spotIn = NOBODY, spot;
    private boolean dirty = true, waiting, closed;
    private long last;
    private final Runnable later = () -> { waiting = false; refresh(); };

    /** acted runs after a request changed the app and asks for a frame.
     * mark shows where the service reads; the box is empty while it reads nothing. typing may be null in an app without fields. */
    Reader(View view, long host, float scale, Runnable acted, Consumer<Rect> mark, Typing typing) {
        this.view = view;
        this.host = host;
        this.scale = scale;
        this.acted = acted;
        this.mark = mark;
        this.typing = typing;
        filling = Has.FILL ? new Filling(view, typing, view.getContext().getSystemService(AutofillManager.class)) : null;
        manager = view.getContext().getSystemService(AccessibilityManager.class);
        listener = on -> { if (on) { dirty = true; refresh(); } };
        manager.addAccessibilityStateChangeListener(listener);
    }

    /** Call it before the app is closed. */
    void close() {
        closed = true;
        view.removeCallbacks(later);
        manager.removeAccessibilityStateChangeListener(listener);
    }

    /** Call it with the answer of every frame. */
    void frame(int bits) {
        if ((bits & (CHANGED | REWORDED)) != 0) dirty = true;
        if (!dirty || waiting || closed || !(Has.EDGES || manager.isEnabled() || fills())) return;
        long wait = last + (manager.isEnabled() || fills() ? PAUSE : LONG_PAUSE) - android.os.SystemClock.uptimeMillis();
        if (wait <= 0) refresh();
        else { waiting = true; view.postDelayed(later, wait); }
    }

    /** Exploring by touch: call it first in dispatchHoverEvent. Answers true when an element is under the finger. */
    boolean hover(MotionEvent e) {
        if (!manager.isEnabled() || !manager.isTouchExplorationEnabled()) return false;
        int at = e.getActionMasked() == MotionEvent.ACTION_HOVER_EXIT ? NOBODY : find((int) e.getX(), (int) e.getY());
        if (at != hovered) {
            int before = hovered;
            hovered = at;
            if (at != NOBODY) send(at, AccessibilityEvent.TYPE_VIEW_HOVER_ENTER);
            if (before != NOBODY) send(before, AccessibilityEvent.TYPE_VIEW_HOVER_EXIT);
            return true;
        }
        return at != NOBODY;
    }

    private int find(int x, int y) {
        read();
        // Later entries lie above or inside earlier ones.
        for (int i = entries.size() - 1; i >= 0; i--) {
            Entry e = entries.get(i);
            if (!e.is(AWAY) && !e.silent() && seen(e).contains(x, y)) return e.number;
        }
        return NOBODY;
    }

    // Password managers

    private boolean fills() { return Has.FILL && filling.on(); }

    /** Call it after every change of the text. */
    void wrote() { filling.wrote(); }

    void offer(ViewStructure out) {
        read();
        filling.offer(out, entries);
    }

    /** Writes what the manager has for these fields. The person stays in the one they are in. */
    void fill(SparseArray<AutofillValue> values) {
        read();
        Entry here = focused();
        for (int i = 0; i < values.size(); i++) {
            Entry e = byNumber.get(values.keyAt(i));
            if (e == null || !values.valueAt(i).isText()) continue;
            act(e, FOCUS, 0);
            typing.write(values.valueAt(i).getTextValue());
            changed();
            filling.filled(e.number, values.valueAt(i));
        }
        if (here != null) act(here, FOCUS, 0);
    }

    // The list

    private static ByteBuffer room(int bytes) { return ByteBuffer.allocateDirect(bytes).order(ByteOrder.LITTLE_ENDIAN); }

    /** Brings the entries up to date. Answers false when nothing changed. */
    private boolean read() {
        if (!dirty || closed) return false;
        dirty = false;
        int answer;
        while ((answer = nativeRead(host, words, text, info)) == TOO_SMALL) {
            words = room(Math.max(words.capacity(), info[0] * WORDS * 8));
            text = room(Math.max(text.capacity(), info[1] * 2));
        }
        if (answer != NEW) return false;
        List<Entry> list = new ArrayList<>(info[0]);
        SparseArray<Entry> known = new SparseArray<>(info[0]);
        Map<Long, Entry> ids = new HashMap<>();
        for (int i = 0, at = 0; i < info[0]; i++, at += WORDS * 4) {
            Entry e = new Entry();
            e.id = words.getLong(at);
            Integer number = numbers.get(e.id);
            if (number == null) numbers.put(e.id, number = next++);
            e.number = number;
            e.role = words.getInt(at + 8);
            e.flags = words.getInt(at + 12);
            int parent = words.getInt(at + 16);
            if (parent >= 0) {
                e.parent = list.get(parent);
                e.parent.children.add(e);
            }
            float x = words.getFloat(at + 20), y = words.getFloat(at + 24);
            e.height = words.getFloat(at + 32);
            e.box.set(Math.round(x * scale), Math.round(y * scale), Math.round((x + words.getFloat(at + 28)) * scale), Math.round((y + e.height) * scale));
            e.value = words.getFloat(at + 36);
            e.reach = words.getFloat(at + 40);
            e.label = part(words.getInt(at + 44), words.getInt(at + 48));
            e.content = part(words.getInt(at + 52), words.getInt(at + 56));
            e.row = words.getInt(at + 60);
            e.testId = part(words.getInt(at + 64), words.getInt(at + 68));
            list.add(e);
            known.put(e.number, e);
            ids.put(e.id, e);
        }
        entries = list;
        byNumber = known;
        byId = ids;
        return true;
    }

    private void mark() {
        Entry e = byNumber.get(reading);
        Rect box = e == null ? new Rect() : seen(e);
        if (!box.equals(marked)) mark.accept(marked = box);
    }

    private String part(int at, int length) {
        if (length == 0) return "";
        byte[] bytes = new byte[length];
        for (int i = 0; i < length; i++) bytes[i] = text.get(at + i);
        return new String(bytes, StandardCharsets.UTF_8);
    }

    /** Reads the list again and tells the services what became different. */
    private void refresh() {
        boolean heard = manager.isEnabled();
        if (closed || !(Has.EDGES || heard || fills())) return;
        last = android.os.SystemClock.uptimeMillis();
        Map<Long, Entry> before = byId;
        boolean changed = read();
        if (Has.EDGES && Build.VERSION.SDK_INT >= 29) keepEdges();
        if (fills()) filling.update(entries);
        if (!heard) return;
        if (changed) compare(before);
        selection();
    }

    /**
     * A finger on a slider at the side of the screen moves the slider and does not go back. Only low ones count, because Android leaves an app little of its
     * edges, and Back shall work beside a large area to draw on.
     */
    @TargetApi(29)
    private void keepEdges() {
        List<Rect> kept = new ArrayList<>();
        for (Entry e : entries) if (e.role == SLIDER && !e.is(AWAY) && e.height <= LOW) {
            Rect box = seen(e);
            if (!box.isEmpty()) kept.add(box);
        }
        if (!kept.equals(edges)) view.setSystemGestureExclusionRects(edges = kept);
    }

    private void compare(Map<Long, Entry> before) {
        if (reading != NOBODY && byNumber.get(reading) == null) reading = NOBODY;
        mark();
        if (hovered != NOBODY && byNumber.get(hovered) == null) hovered = NOBODY;
        AccessibilityEvent all = event(View.NO_ID, AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED);
        all.setContentChangeTypes(AccessibilityEvent.CONTENT_CHANGE_TYPE_SUBTREE);
        send(all);
        // What comes with another page, or into sight with a finger, is no news.
        boolean moved = before.isEmpty();
        for (Entry e : entries) {
            Entry old = before.get(e.id);
            moved |= old == null ? e.covers() || e.role == HEADING : e.scrolls() && e.value != old.value;
        }
        for (Entry e : entries) {
            Entry old = before.get(e.id);
            if (old == null) {
                if (e.covers()) announce(e, AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED, AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_APPEARED);
                if (e.news() && !moved && !e.is(AWAY)) announce(e, AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED, AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT);
                continue;
            }
            if (e.news() && !e.label.equals(old.label))
                announce(e, AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED, AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT);
            if (e.scrolls() && e.value != old.value) scrolled(e);
            if (e.is(FOCUSED) && !old.is(FOCUSED)) send(e.number, AccessibilityEvent.TYPE_VIEW_FOCUSED);
            if (e.role == FIELD && e.is(FOCUSED) && !e.content.equals(old.content)) typed(e, old.content);
        }
    }

    /** Says where the caret is now. */
    private void selection() {
        Entry e = typing == null ? null : focused();
        int now = e == null ? NOBODY : e.number;
        if (e == null || now == selected && anchor == typing.anchor() && caret == typing.caret()) { selected = now; return; }
        selected = now;
        anchor = typing.anchor();
        caret = typing.caret();
        // The places would say how long a password is.
        if (e.secret()) return;
        AccessibilityEvent event = event(now, AccessibilityEvent.TYPE_VIEW_TEXT_SELECTION_CHANGED);
        event.getText().add(e.content);
        event.setFromIndex(anchor);
        event.setToIndex(caret);
        event.setItemCount(e.content.length());
        send(event);
    }

    private Entry focused() {
        for (Entry e : entries) if (e.role == FIELD && e.is(FOCUSED)) return e;
        return null;
    }

    private void announce(Entry e, int type, int change) {
        AccessibilityEvent event = event(e.number, type);
        event.setContentChangeTypes(change);
        event.getText().add(e.label);
        send(event);
    }

    private void scrolled(Entry e) {
        AccessibilityEvent event = event(e.number, AccessibilityEvent.TYPE_VIEW_SCROLLED);
        event.setScrollable(true);
        event.setScrollY(Math.round(e.value * scale));
        event.setMaxScrollY(Math.round(e.reach * scale));
        if (e.role == LIST && !e.children.isEmpty()) {
            event.setItemCount(e.row);
            int from = -1, to = -1;
            for (Entry row : e.children) if (!row.is(AWAY)) { if (from < 0) from = row.row; to = row.row; }
            event.setFromIndex(from);
            event.setToIndex(to);
        }
        send(event);
    }

    /** Lets a service read out what was typed or deleted. */
    private void typed(Entry e, String old) {
        int from = 0, tail = 0, most = Math.min(old.length(), e.content.length());
        while (from < most && old.charAt(from) == e.content.charAt(from)) from++;
        while (tail < most - from && old.charAt(old.length() - 1 - tail) == e.content.charAt(e.content.length() - 1 - tail)) tail++;
        AccessibilityEvent event = event(e.number, AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED);
        event.setBeforeText(old);
        event.getText().add(e.content);
        event.setFromIndex(from);
        event.setRemovedCount(old.length() - from - tail);
        event.setAddedCount(e.content.length() - from - tail);
        send(event);
    }

    // Events

    private void send(int number, int type) { send(event(number, type)); }

    @SuppressWarnings("deprecation") // the constructor needs API 30
    private AccessibilityEvent event(int number, int type) {
        AccessibilityEvent event = AccessibilityEvent.obtain(type);
        event.setPackageName(view.getContext().getPackageName());
        Entry e = byNumber.get(number);
        if (e == null) event.setSource(view);
        else {
            event.setSource(view, number);
            event.setClassName(kind(e));
        }
        return event;
    }

    private void send(AccessibilityEvent event) {
        ViewParent parent = view.getParent();
        if (parent != null && manager.isEnabled()) parent.requestSendAccessibilityEvent(view, event);
    }

    // What services ask

    private static String kind(Entry e) {
        switch (e.role) {
            case BUTTON: case LINK: return "android.widget.Button";
            case CHOICE: return Has.SETS && one(e) ? "android.widget.RadioButton" : "android.widget.Button";
            case CHECKBOX: return "android.widget.CheckBox";
            case SWITCH: return "android.widget.Switch";
            case SLIDER: return "android.widget.SeekBar";
            case PROGRESS: return "android.widget.ProgressBar";
            case FIELD: return "android.widget.EditText";
            case IMAGE: return "android.widget.ImageView";
            case REGION: return "android.widget.ScrollView";
            // In a table it holds only the lines, which the table counts itself.
            case LIST: return Has.TABLES && e.within(TABLE) != null ? "android.widget.ScrollView" : "android.widget.ListView";
            case TABLE: return "android.widget.GridView";
            default: return e.text() ? "android.widget.TextView" : "android.view.ViewGroup";
        }
    }

    /** A choice of which exactly one is on. */
    private static boolean one(Entry e) { return e.within(CHOICES) != null || e.within(MENU) != null; }

    /** Says which one of how many this is, or how many are in it. */
    @SuppressWarnings("deprecation") // the constructors need API 30
    private static void count(Entry e, AccessibilityNodeInfo info) {
        if (e.role == TABS || e.role == CHOICES || e.role == NAVIGATION) {
            int n = 0;
            for (Entry child : e.children) if (child.role == CHOICE) n++;
            boolean across = e.box.width() > e.box.height();
            info.setCollectionInfo(CollectionInfo.obtain(across ? 1 : n, across ? n : 1, false, CollectionInfo.SELECTION_MODE_SINGLE));
        }
        Entry up = e.parent;
        if (e.role != CHOICE || up == null || up.role != TABS && up.role != CHOICES && up.role != NAVIGATION) return;
        int at = 0;
        for (Entry child : up.children) { if (child == e) break; if (child.role == CHOICE) at++; }
        boolean across = up.box.width() > up.box.height();
        info.setCollectionItemInfo(CollectionItemInfo.obtain(across ? 0 : at, 1, across ? at : 0, 1, false, e.is(ON)));
    }

    /** The same for a table and its cells. Of a long one only the lines near the window are here. */
    @SuppressWarnings("deprecation") // the constructors need API 30
    private static void place(Entry e, AccessibilityNodeInfo info) {
        if (e.role == TABLE) {
            int lines = 0, columns = 0;
            for (Entry child : e.children) {
                lines += child.role == LIST ? child.row : 1;
                if (child.role == ROW) columns = Math.max(columns, child.children.size());
            }
            info.setCollectionInfo(CollectionInfo.obtain(lines, columns, false));
        }
        Entry line = e.parent, table = e.within(TABLE);
        if (e.role != CELL && e.role != HEAD || table == null || line == table) return;
        int at = line.parent.role == LIST ? line.row + 1 : line.parent.children.indexOf(line);
        info.setCollectionItemInfo(CollectionItemInfo.obtain(at, 1, line.children.indexOf(e), 1, e.role == HEAD));
    }

    /** The buttons that a service offers as actions of this one: those that follow it at once, or all in a row. */
    private void offer(Entry e, AccessibilityNodeInfo info) {
        if (e.is(ASIDE)) return;
        boolean row = e.role == ROW || e.role == GROUP;
        for (int i = entries.indexOf(e) + 1; i < entries.size(); i++) {
            Entry next = entries.get(i);
            if (next.is(ASIDE) && next.is(TAPS)) info.addAction(new AccessibilityAction(OWN + next.number, next.label));
            else if (row ? next.within(e.role) != e : true) return;
        }
    }

    /** What is said about a field, and about what opens something. */
    private void state(Entry e, AccessibilityNodeInfo info) {
        if (e.is(SHUT)) info.addAction(AccessibilityAction.ACTION_EXPAND);
        if (e.is(OPEN)) info.addAction(AccessibilityAction.ACTION_COLLAPSE);
        if (e.is(NEEDED) && Build.VERSION.SDK_INT >= 36) {
            // By its name, so that an older SDK can build the app.
            try { AccessibilityNodeInfo.class.getMethod("setFieldRequired", boolean.class).invoke(info, true); } catch (ReflectiveOperationException x) { }
        }
        if (!e.is(WRONG)) return;
        info.setContentInvalid(true);
        // The text right after it says why.
        int next = entries.indexOf(e) + 1;
        if (next < entries.size() && entries.get(next).news()) info.setError(entries.get(next).label);
    }

    /** The part of an entry that is not scrolled out of sight. */
    private Rect seen(Entry e) {
        Rect r = new Rect(e.box);
        if (!r.intersect(0, 0, view.getWidth(), view.getHeight())) r.setEmpty();
        for (Entry up = e.parent; up != null; up = up.parent) if (up.scrolls() && !r.intersect(up.box)) r.setEmpty();
        return r;
    }

    @Override
    @SuppressWarnings("deprecation") // the constructors need API 30
    public AccessibilityNodeInfo createAccessibilityNodeInfo(int number) {
        read();
        if (number == View.NO_ID) {
            AccessibilityNodeInfo info = AccessibilityNodeInfo.obtain(view);
            view.onInitializeAccessibilityNodeInfo(info);
            // The view needs the input focus for keys, but TalkBack skips the texts in a focusable parent.
            info.setFocusable(false);
            info.setFocused(false);
            info.removeAction(AccessibilityAction.ACTION_FOCUS);
            info.removeAction(AccessibilityAction.ACTION_CLEAR_FOCUS);
            for (Entry e : entries) if (e.parent == null) info.addChild(view, e.number);
            return info;
        }
        Entry e = byNumber.get(number);
        if (e == null) return null;
        AccessibilityNodeInfo info = AccessibilityNodeInfo.obtain(view, number);
        info.setPackageName(view.getContext().getPackageName());
        info.setClassName(kind(e));
        if (!e.testId.isEmpty()) info.setViewIdResourceName(e.testId);
        info.setImportantForAccessibility(true);
        info.setEnabled(e.role != BUTTON || e.is(TAPS));
        if (e.parent == null) info.setParent(view); else info.setParent(view, e.parent.number);
        for (Entry child : e.children) info.addChild(view, child.number);

        Rect box = seen(e);
        info.setVisibleToUser(!e.is(AWAY) && !box.isEmpty() && view.isShown());
        int[] corner = new int[2];
        view.getLocationOnScreen(corner);
        box.offset(corner[0], corner[1]);
        info.setBoundsInScreen(box);

        if (e.text()) info.setText(e.label);
        else if (e.holds() && Build.VERSION.SDK_INT >= 34) { if (!e.label.isEmpty()) info.setContainerTitle(e.label); }
        else if (e.role != FIELD && !e.label.isEmpty()) info.setContentDescription(e.label);
        if (!e.words().isEmpty()) {
            info.setMovementGranularities(STEPS);
            info.addAction(AccessibilityAction.ACTION_NEXT_AT_MOVEMENT_GRANULARITY);
            info.addAction(AccessibilityAction.ACTION_PREVIOUS_AT_MOVEMENT_GRANULARITY);
        }
        if (e.is(TAPS)) {
            info.setClickable(true);
            info.setFocusable(true);
            info.addAction(AccessibilityAction.ACTION_CLICK);
        }
        if (e.is(HOLDS)) {
            info.setLongClickable(true);
            info.addAction(AccessibilityAction.ACTION_LONG_CLICK);
        }
        if (Has.SETS) count(e, info);
        if (Has.TABLES) place(e, info);
        if (Has.ACTIONS) offer(e, info);
        if (Has.STATES) state(e, info);
        switch (e.role) {
            case HEADING: info.setHeading(true); break;
            case STATUS: info.setLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE); break;
            case ALERT: info.setLiveRegion(View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE); break;
            case CHECKBOX: case SWITCH: info.setCheckable(true); info.setChecked(e.is(ON)); break;
            case CHOICE:
                if (Has.SETS && one(e)) { info.setCheckable(true); info.setChecked(e.is(ON)); } else info.setSelected(e.is(ON));
                break;
            case DIALOG: case MENU: info.setPaneTitle(e.label); break;
            case ROW: if (!Has.TABLES || e.within(TABLE) == null) info.setCollectionItemInfo(CollectionItemInfo.obtain(e.row, 1, 0, 1, false)); break;
            case SLIDER:
                info.setFocusable(true);
                info.addAction(AccessibilityAction.ACTION_SET_PROGRESS);
                if (e.value < 1) info.addAction(AccessibilityAction.ACTION_SCROLL_FORWARD);
                if (e.value > 0) info.addAction(AccessibilityAction.ACTION_SCROLL_BACKWARD);
                info.setRangeInfo(percent(e));
                break;
            case PROGRESS: info.setRangeInfo(percent(e)); break;
            case FIELD:
                info.setText(e.content.isEmpty() ? e.label : e.content);
                info.setHintText(e.label);
                info.setShowingHintText(e.content.isEmpty());
                info.setEditable(true);
                info.setPassword(e.secret());
                info.setMultiLine(e.is(LINES));
                info.setFocusable(true);
                info.setFocused(e.is(FOCUSED));
                info.setClickable(true);
                info.addAction(AccessibilityAction.ACTION_CLICK);
                info.addAction(AccessibilityAction.ACTION_FOCUS);
                if (typing != null) editable(e, info);
                break;
            case REGION: case LIST:
                info.setScrollable(e.reach > 0);
                if (e.value < e.reach) { info.addAction(AccessibilityAction.ACTION_SCROLL_FORWARD); info.addAction(AccessibilityAction.ACTION_SCROLL_DOWN); }
                if (e.value > 0) { info.addAction(AccessibilityAction.ACTION_SCROLL_BACKWARD); info.addAction(AccessibilityAction.ACTION_SCROLL_UP); }
                if (e.role == LIST && !(Has.TABLES && e.within(TABLE) != null)) info.setCollectionInfo(CollectionInfo.obtain(e.row, 1, false));
                break;
            default: break;
        }
        info.addAction(AccessibilityAction.ACTION_SHOW_ON_SCREEN);
        info.setAccessibilityFocused(reading == number);
        info.addAction(reading == number ? AccessibilityAction.ACTION_CLEAR_ACCESSIBILITY_FOCUS : AccessibilityAction.ACTION_ACCESSIBILITY_FOCUS);
        return info;
    }

    /** What the menu of a service offers for a field. */
    private void editable(Entry e, AccessibilityNodeInfo info) {
        info.addAction(AccessibilityAction.ACTION_SET_TEXT);
        if (!e.content.isEmpty()) info.addAction(AccessibilityAction.ACTION_SET_SELECTION);
        if (!e.is(FOCUSED)) return;
        info.setTextSelection(typing.anchor(), typing.caret());
        if (typing.anchor() != typing.caret() && !e.secret()) {
            info.addAction(AccessibilityAction.ACTION_COPY);
            info.addAction(AccessibilityAction.ACTION_CUT);
        }
        if (view.getContext().getSystemService(ClipboardManager.class).hasPrimaryClip()) info.addAction(AccessibilityAction.ACTION_PASTE);
    }

    @SuppressWarnings("deprecation") // the constructor needs API 30
    private static RangeInfo percent(Entry e) { return RangeInfo.obtain(RangeInfo.RANGE_TYPE_PERCENT, 0, 100, Math.round(e.value * 100)); }

    @Override
    public AccessibilityNodeInfo findFocus(int focus) {
        read();
        if (focus == AccessibilityNodeInfo.FOCUS_ACCESSIBILITY) return reading == NOBODY ? null : createAccessibilityNodeInfo(reading);
        for (Entry e : entries) if (e.is(FOCUSED)) return createAccessibilityNodeInfo(e.number);
        return null;
    }

    @Override
    public List<AccessibilityNodeInfo> findAccessibilityNodeInfosByText(String wanted, int number) {
        read();
        List<AccessibilityNodeInfo> found = new ArrayList<>();
        String low = wanted.toLowerCase();
        Entry within = byNumber.get(number);
        for (Entry e : entries) {
            boolean inside = number == View.NO_ID;
            for (Entry up = e; up != null && !inside; up = up.parent) inside = up == within;
            if (inside && (e.label.toLowerCase().contains(low) || e.content.toLowerCase().contains(low))) found.add(createAccessibilityNodeInfo(e.number));
        }
        return found;
    }

    @Override
    public boolean performAction(int number, int action, Bundle arguments) {
        if (number == View.NO_ID) return view.performAccessibilityAction(action, arguments);
        read();
        Entry e = byNumber.get(number);
        if (e == null) return false;
        if (action == AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS) {
            if (reading == number) return false;
            reading = number;
            if (e.is(AWAY)) act(e, SHOW, 0);
            mark();
            send(number, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED);
            return true;
        }
        if (action == AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS) {
            if (reading != number) return false;
            reading = NOBODY;
            mark();
            send(number, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
            return true;
        }
        if (action == AccessibilityNodeInfo.ACTION_CLICK) {
            if (!act(e, e.role == FIELD ? FOCUS : TAP, 0)) return false;
            send(number, AccessibilityEvent.TYPE_VIEW_CLICKED);
            return true;
        }
        if (Has.STATES && (action == AccessibilityNodeInfo.ACTION_EXPAND && e.is(SHUT) || action == AccessibilityNodeInfo.ACTION_COLLAPSE && e.is(OPEN))) return act(e, TAP, 0);
        if (Has.ACTIONS && action >= OWN) {
            Entry one = byNumber.get(action - OWN);
            return one != null && act(one, TAP, 0);
        }
        if (action == AccessibilityNodeInfo.ACTION_LONG_CLICK) return e.is(HOLDS) && act(e, HOLD, 0);
        if (action == AccessibilityNodeInfo.ACTION_FOCUS) return e.role == FIELD && act(e, FOCUS, 0);
        if (action == AccessibilityAction.ACTION_SHOW_ON_SCREEN.getId()) return act(e, SHOW, 0);
        if (action == AccessibilityAction.ACTION_SET_PROGRESS.getId()) {
            if (e.role != SLIDER || arguments == null || !arguments.containsKey(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE)) return false;
            return act(e, SET, arguments.getFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE) / 100);
        }
        boolean next = action == AccessibilityNodeInfo.ACTION_NEXT_AT_MOVEMENT_GRANULARITY;
        if (next || action == AccessibilityNodeInfo.ACTION_PREVIOUS_AT_MOVEMENT_GRANULARITY) {
            return arguments != null && step(e, action, next, arguments.getInt(AccessibilityNodeInfo.ACTION_ARGUMENT_MOVEMENT_GRANULARITY_INT),
                    arguments.getBoolean(AccessibilityNodeInfo.ACTION_ARGUMENT_EXTEND_SELECTION_BOOLEAN));
        }
        if (e.role == FIELD && typing != null) {
            switch (action) {
                case AccessibilityNodeInfo.ACTION_COPY: return !e.secret() && key(e, Core.COPY_KEY);
                case AccessibilityNodeInfo.ACTION_CUT: return !e.secret() && key(e, Core.CUT_KEY);
                case AccessibilityNodeInfo.ACTION_PASTE: return key(e, Core.PASTE_KEY);
                case AccessibilityNodeInfo.ACTION_SET_SELECTION: return select(e, arguments);
                case AccessibilityNodeInfo.ACTION_SET_TEXT:
                    if (!enter(e)) return false;
                    CharSequence text = arguments == null ? null : arguments.getCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE);
                    typing.write(text == null ? "" : text);
                    return changed();
                default: break;
            }
        }
        boolean on = action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD || action == AccessibilityAction.ACTION_SCROLL_DOWN.getId();
        boolean back = action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD || action == AccessibilityAction.ACTION_SCROLL_UP.getId();
        if (!on && !back) return false;
        // The end answers false, so that a service goes on to what follows.
        if (on ? e.value >= (e.role == SLIDER ? 1 : e.reach) : e.value <= 0) return false;
        float way = on ? 1 : -1;
        if (e.role == SLIDER) return act(e, SET, e.value + way * STEP);
        return e.scrolls() && act(e, SCROLL, Math.max(0, Math.min(e.reach, e.value + way * e.height)));
    }

    // Text

    /** Gives a field the focus that these requests need. */
    private boolean enter(Entry e) { return e.is(FOCUSED) || act(e, FOCUS, 0); }

    private boolean changed() {
        dirty = true;
        acted.run();
        return true;
    }

    private boolean key(Entry e, int key) { return e.is(FOCUSED) && typing.key(key) && changed(); }

    /** Without places the selection ends where the caret is. */
    private boolean select(Entry e, Bundle arguments) {
        int from = arguments == null ? -1 : arguments.getInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, -1);
        int to = arguments == null ? -1 : arguments.getInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, -1);
        if (Math.max(from, to) > e.content.length() || (from < 0) != (to < 0) || !enter(e)) return false;
        typing.select(from < 0 ? typing.caret() : from, to < 0 ? typing.caret() : to);
        return changed();
    }

    /** Reads the next piece of a text. In the field with the focus the caret goes along. */
    private boolean step(Entry e, int action, boolean next, int unit, boolean extend) {
        String text = e.words();
        boolean live = typing != null && e.role == FIELD && e.is(FOCUSED);
        int at = live ? typing.caret() : spotIn == e.number ? Math.min(spot, text.length()) : next ? 0 : text.length();
        int[] piece = piece(text, at, next, unit);
        if (piece == null) return false;
        int to = next ? piece[1] : piece[0];
        if (live) {
            typing.select(extend ? typing.anchor() : to, to);
            changed();
        } else {
            spotIn = e.number;
            spot = to;
        }
        AccessibilityEvent event = event(e.number, AccessibilityEvent.TYPE_VIEW_TEXT_TRAVERSED_AT_MOVEMENT_GRANULARITY);
        event.getText().add(text);
        event.setFromIndex(piece[0]);
        event.setToIndex(piece[1]);
        event.setAction(action);
        event.setMovementGranularity(unit);
        send(event);
        return true;
    }

    /** Start and end of the piece behind or before `at`, null at the end of the text. Words are without the spaces and marks between them. */
    private static int[] piece(String text, int at, boolean next, int unit) {
        if (unit == AccessibilityNodeInfo.MOVEMENT_GRANULARITY_PARAGRAPH) {
            int way = next ? 1 : -1, near = next ? at : at - 1;
            while (near >= 0 && near < text.length() && text.charAt(near) == '\n') near += way;
            if (near < 0 || near >= text.length()) return null;
            int end = text.indexOf('\n', near);
            return new int[] {next ? near : text.lastIndexOf('\n', near) + 1, next ? end < 0 ? text.length() : end : near + 1};
        }
        boolean word = unit == AccessibilityNodeInfo.MOVEMENT_GRANULARITY_WORD;
        if (!word && unit != AccessibilityNodeInfo.MOVEMENT_GRANULARITY_CHARACTER) return null;
        BreakIterator all = word ? BreakIterator.getWordInstance() : BreakIterator.getCharacterInstance();
        all.setText(text);
        while (true) {
            int to = next ? at < text.length() ? all.following(at) : BreakIterator.DONE : at > 0 ? all.preceding(at) : BreakIterator.DONE;
            if (to == BreakIterator.DONE) return null;
            int from = Math.min(at, to), until = Math.max(at, to);
            if (!word || text.codePoints().skip(text.codePointCount(0, from)).limit(text.codePointCount(from, until)).anyMatch(Character::isLetterOrDigit)) return new int[] {from, until};
            at = to;
        }
    }

    private boolean act(Entry e, int kind, float value) {
        boolean done = (nativeAct(host, e.id, kind, value) & 1) != 0;
        dirty = true;
        acted.run();
        return done;
    }

    private static native int nativeRead(long host, ByteBuffer words, ByteBuffer text, int[] info);
    private static native int nativeAct(long host, long id, int kind, float value);
}
