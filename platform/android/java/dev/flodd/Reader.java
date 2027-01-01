package dev.flodd;

import static dev.flodd.Numbers.*;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ClipboardManager;
import android.graphics.Rect;
import android.icu.text.BreakIterator;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.style.LocaleSpan;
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
import android.view.textclassifier.TextClassificationManager;
import android.view.textclassifier.TextLanguage;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Consumer;

/**
 * Tells TalkBack and other accessibility services what the app shows, from the core's semantics list. Without such a
 * service it only keeps Android's Back gesture away from sliders and serves password managers. All methods belong to the main thread.
 */
final class Reader extends AccessibilityNodeProvider {
    /** While the picture moves, services hear of it at most this often, in milliseconds. */
    private static final long PAUSE = 100;
    /** The same while no service listens and only the edges are kept. */
    private static final long LONG_PAUSE = 500;
    /** The height of the largest slider that keeps the finger from Android's Back gesture, in logical pixels. */
    private static final float LOW = 80;
    /** What one step on a slider changes. */
    private static final float STEP = 0.05f;
    private static final int NOBODY = Integer.MIN_VALUE;
    /** What became different, with numbers of Android 16. Older ones pass them on, and services there say the state after a tap by themselves. */
    private static final int CHECKED = 8192, EXPANDED = 16384;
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
        /** Where it is in a table. The table has here how many there are, a list in it the line it begins with. */
        int line, column;
        Entry parent;
        final List<Entry> children = new ArrayList<>();
        /** In pixels of the view. */
        final Rect box = new Rect();
        float value, reach, height;
        String label = "", content = "", testId = "";
        /** The control beside a text whose name has the same words, so that nobody needs to hear them twice. */
        Entry echo;
        /** A button or link that is all of a heading, which has it as its echo. */
        boolean heads;

        boolean is(int flag) { return (flags & flag) != 0; }
        boolean secret() { return role == Role.FIELD && (value == Purpose.PASSWORD || value == Purpose.NEW_PASSWORD); }
        boolean news() { return role == Role.STATUS || role == Role.ALERT; }
        boolean text() { return role == Role.TEXT || role == Role.HEADING || news() || Has.TABLES && (role == Role.CELL || role == Role.HEAD) && !label.isEmpty(); }
        /** What a service reads letter by letter. */
        String words() { return role == Role.FIELD ? content : text() ? label : ""; }
        boolean scrolls() { return role == Role.SCROLL || role == Role.LIST; }
        /** Covers all else on the screen. */
        boolean covers() { return role == Role.DIALOG || role == Role.MENU; }
        /** Holds others, which a service counts, or jumps to. */
        boolean holds() { return role == Role.TABS || role == Role.CHOICES || role == Role.NAVIGATION || role == Role.MAIN || role == Role.TABLE; }
        /** Has nothing to say itself, or a control beside it does. The name of what covers all else is said when it opens. */
        boolean silent() { return echo != null || holds() || covers() || label.isEmpty() && (scrolls() || role == Role.ROW || role == Role.GROUP || role == Role.IMAGE || role == Role.CELL || role == Role.HEAD); }
        /** The same thing at another place of the app's tree. */
        boolean like(Entry e) {
            return role == e.role && label.equals(e.label) && testId.equals(e.testId) && (parent == null ? e.parent == null : e.parent != null && parent.id == e.parent.id);
        }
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
    private ByteBuffer words = room(64 * Sense.WORDS * 4), text = room(4096);
    /** What is there, and what the services were told of it. */
    private List<Entry> entries = new ArrayList<>(), told = entries;
    private SparseArray<Entry> byNumber = new SparseArray<>();
    private Map<Long, Entry> byId = new HashMap<>();
    /** The numbers given so far. What comes back from below a dialog has its old one, so a service finds its place again. */
    private final Map<Long, Integer> numbers = latest();
    /** The texts whose language is found, and that language if it is not the one of the system. */
    private String judged;
    private volatile LocaleSpan tongue;
    private int next = 1, reading = NOBODY, hovered = NOBODY, clicked = NOBODY;
    /** The page or layer that is open, as the app and as services call it, and the page below a layer with its heading and all that is on it. */
    private String name = "", title = "", page = "";
    private long heading;
    private Set<Long> under = Set.of();
    /** The page that each heading was on, because the first one may have scrolled away when the app comes back to it. */
    private final Map<String, String> pages = latest();
    /** The pages on the way here, and how services know what had each name the last time. */
    private final List<String> way = new ArrayList<>();
    private final Map<String, String> said = latest();
    /** The window with the name that the app gave it. */
    private final Activity window;
    private final CharSequence own;
    /** What was read when a layer opened, and all that was there, or null without a layer. */
    private Entry opener;
    private List<Entry> covered;
    private Rect marked = new Rect();
    private List<Rect> edges = List.of();
    /** What the services know of the selection, and how far they have read in a text without a caret. */
    private int selected = NOBODY, anchor, caret, spotIn = NOBODY, spot;
    private boolean dirty = true, waiting, closed;
    private long last;
    private final Runnable later = () -> { waiting = false; refresh(); };
    private final Runnable again = () -> { if (!title.isEmpty()) call(AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE, title); };
    /** Runs when a service that reads the screen starts or stops. */
    Runnable around = () -> { };
    private final AccessibilityManager.TouchExplorationStateChangeListener touched = on -> { front(); around.run(); };

    /** acted runs after a request changed the app and asks for a frame.
     * mark shows where the service reads; the box is empty while it reads nothing. typing may be null in an app without fields. */
    Reader(View view, long host, float scale, Runnable acted, Consumer<Rect> mark, Typing typing) {
        this.view = view;
        this.host = host;
        this.scale = scale;
        this.acted = acted;
        this.mark = mark;
        this.typing = typing;
        window = view.getContext() instanceof Activity ? (Activity) view.getContext() : null;
        own = window == null ? null : window.getTitle();
        filling = Has.FILL ? new Filling(view, typing, view.getContext().getSystemService(AutofillManager.class)) : null;
        manager = view.getContext().getSystemService(AccessibilityManager.class);
        listener = on -> { if (on) { dirty = true; told = List.of(); refresh(); front(); } };
        manager.addAccessibilityStateChangeListener(listener);
        manager.addTouchExplorationStateChangeListener(touched);
    }

    /** Call it before the app is closed. */
    void close() {
        closed = true;
        view.removeCallbacks(later);
        view.removeCallbacks(again);
        manager.removeAccessibilityStateChangeListener(listener);
        manager.removeTouchExplorationStateChangeListener(touched);
    }

    /**
     * Call it when the window comes to the front. A service that has just started, or was in another app, knows only the name of the window. It would keep the
     * place under that and not find it on the way back, so it hears the page's name once more, after what Android itself says of the window.
     */
    void front() {
        view.removeCallbacks(again);
        if (!closed) view.postDelayed(again, 3 * PAUSE);
    }

    /** Call it with the answer of every frame. */
    void frame(int bits) {
        if ((bits & (Frame.CHANGED | Frame.REWORDED)) != 0) dirty = true;
        if (clicked != NOBODY) {
            // A service asks at once for the new state.
            read();
            send(clicked, AccessibilityEvent.TYPE_VIEW_CLICKED);
            clicked = NOBODY;
        }
        if (!dirty && told == entries || waiting || closed || !(Has.EDGES || manager.isEnabled() || fills())) return;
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
            // The words beside a control are as good as the control.
            if (!e.is(Flag.AWAY) && (!e.silent() || e.echo != null) && seen(e).contains(x, y)) return (e.echo == null ? e : e.echo).number;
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
            act(e, Act.FOCUS, 0);
            typing.write(values.valueAt(i).getTextValue());
            changed();
            filling.filled(e.number, values.valueAt(i));
        }
        if (here != null) act(here, Act.FOCUS, 0);
    }

    // The list

    private static <K, V> Map<K, V> latest() {
        return new LinkedHashMap<K, V>(64, 0.75f, true) {
            @Override protected boolean removeEldestEntry(Map.Entry<K, V> eldest) { return size() > 2000; }
        };
    }

    private static ByteBuffer room(int bytes) { return ByteBuffer.allocateDirect(bytes).order(ByteOrder.LITTLE_ENDIAN); }

    /** Finds the texts that the name of a control repeats: those right before it, the one behind something to tick, or the heading that it is in. */
    private static void echo(List<Entry> list) {
        for (int i = 0; i < list.size(); i++) {
            Entry e = list.get(i), before = list.get(Math.max(0, i - 1));
            if (e.role == Role.HEADING && e.testId.isEmpty() && i + 1 < list.size()) {
                Entry of = list.get(i + 1);
                if (of.is(Flag.TAPS) && of.parent == e.parent && of.label.equals(e.label)) { e.echo = of; of.heads = true; }
            }
            if (e.role != Role.TEXT || !e.testId.isEmpty()) continue;
            if ((before.role == Role.CHECKBOX || before.role == Role.SWITCH || before.role == Role.CHOICE) && before.label.equals(e.label)) { e.echo = before; continue; }
            String all = "";
            int to = i;
            while (to < list.size() && to < i + 8 && list.get(to).role == Role.TEXT) all += ", " + list.get(to++).label;
            if (to == list.size()) continue;
            Entry of = list.get(to);
            if ((of.is(Flag.TAPS) || of.role == Role.SLIDER || of.role == Role.PROGRESS || of.role == Role.FIELD) && (", " + of.label).endsWith(all)) e.echo = of;
        }
    }

    /**
     * Finds the language by the words, because an app may know only one or let the person choose. The voice of the phone reads another
     * one as if it were its own.
     */
    private void listen(List<Entry> list) {
        StringBuilder all = new StringBuilder();
        for (Entry e : list) if (e.role != Role.FIELD && all.length() < 500) all.append(e.label.replaceAll("\\d", "")).append('\n');
        String now = all.toString();
        if (Build.VERSION.SDK_INT < 29 || now.length() < 40 || now.equals(judged)) return;
        judged = now;
        // The system does not answer on this thread.
        new Thread(() -> {
            TextLanguage is = view.getContext().getSystemService(TextClassificationManager.class).getTextClassifier().detectLanguage(new TextLanguage.Request.Builder(now).build());
            if (is.getLocaleHypothesisCount() == 0 || is.getConfidenceScore(is.getLocale(0)) < 0.8f) return;
            Locale one = is.getLocale(0).toLocale();
            tongue = one.getLanguage().equals(Locale.getDefault().getLanguage()) ? null : new LocaleSpan(one);
        }).start();
    }

    /** The words with their language, if it is another than that of the system. */
    private CharSequence spoken(String words) {
        LocaleSpan is = tongue;
        if (is == null) return words;
        SpannableString out = new SpannableString(words);
        out.setSpan(is, 0, words.length(), 0);
        return out;
    }

    /** Brings the entries up to date. */
    private void read() {
        if (!dirty || closed) return;
        dirty = false;
        int answer;
        while ((answer = nativeRead(host, words, text, info)) == Sense.TOO_SMALL) {
            words = room(Math.max(words.capacity(), info[0] * Sense.WORDS * 8));
            text = room(Math.max(text.capacity(), info[1] * 2));
        }
        if (answer != Sense.NEW) return;
        List<Entry> list = new ArrayList<>(info[0]);
        SparseArray<Entry> known = new SparseArray<>(info[0]);
        Map<Long, Entry> ids = new HashMap<>();
        for (int i = 0, at = 0; i < info[0]; i++, at += Sense.WORDS * 4) {
            Entry e = new Entry();
            e.id = words.getLong(at);
            Integer number = numbers.get(e.id);
            if (number == null) numbers.put(e.id, number = next++);
            e.number = number;
            e.role = words.getInt(at + 8);
            e.flags = words.getInt(at + 12);
            float x = words.getFloat(at + 20), y = words.getFloat(at + 24);
            e.height = words.getFloat(at + 32);
            e.box.set(Math.round(x * scale), Math.round(y * scale), Math.round((x + words.getFloat(at + 28)) * scale), Math.round((y + e.height) * scale));
            e.value = words.getFloat(at + 36);
            e.reach = words.getFloat(at + 40);
            e.label = part(words.getInt(at + 44), words.getInt(at + 48));
            e.content = part(words.getInt(at + 52), words.getInt(at + 56));
            e.row = words.getInt(at + 60);
            e.testId = part(words.getInt(at + 64), words.getInt(at + 68));
            int parent = words.getInt(at + 16);
            if (parent >= 0) e.parent = list.get(parent);
            boolean line = Has.TABLES && line(e);
            if (e.parent != null && !line) e.parent.children.add(e);
            list.add(e);
            known.put(e.number, e);
            ids.put(e.id, e);
        }
        echo(list);
        listen(list);
        Entry was = byNumber.get(reading);
        if (was != null && !ids.containsKey(was.id)) for (Entry e : list) {
            // What comes before it can give it another id. To a service it stays the same.
            if (byId.containsKey(e.id) || !e.like(was)) continue;
            known.remove(e.number);
            numbers.remove(was.id);
            numbers.put(e.id, e.number = was.number);
            known.put(e.number, e);
            break;
        }
        entries = list;
        byNumber = known;
        byId = ids;
    }

    /**
     * Finds the place of what lies in a table. Services count only cells that lie in the table itself, so a line without a name is left out,
     * for which this answers true.
     */
    private static boolean line(Entry e) {
        Entry table = e.within(Role.TABLE), up = e.parent;
        if (table == null) return false;
        if (e.role == Role.LIST) {
            e.line = table.line;
            table.line += e.row;
        } else if (e.role == Role.ROW) {
            e.line = up.role == Role.LIST ? up.line + e.row : table.line++;
            return e.silent() && !e.is(Flag.TAPS);
        } else if (up.role == Role.ROW && up.silent()) {
            e.line = up.line;
            e.row = up.row;
            e.column = up.column++;
            table.column = Math.max(table.column, up.column);
            e.parent = up.parent;
        }
        return false;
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
        read();
        if (Has.EDGES && Build.VERSION.SDK_INT >= 29) keepEdges();
        if (fills()) filling.update(entries);
        List<Entry> before = told;
        told = entries;
        if (!heard) return;
        if (before != entries) compare(before);
        selection();
    }

    /**
     * A finger on a slider at the side of the screen moves the slider and does not go back. Only low ones count, because Android leaves an app little of its
     * edges, and Back shall work beside a large area to draw on.
     */
    @TargetApi(29)
    private void keepEdges() {
        List<Rect> kept = new ArrayList<>();
        for (Entry e : entries) if (e.role == Role.SLIDER && !e.is(Flag.AWAY) && e.height <= LOW) {
            Rect box = seen(e);
            if (!box.isEmpty()) kept.add(box);
        }
        if (!kept.equals(edges)) view.setSystemGestureExclusionRects(edges = kept);
    }

    private void compare(List<Entry> old) {
        boolean opened = !entries.isEmpty() && entries.get(0).covers();
        // What is there after a layer closed was there before it, or is new.
        List<Entry> past = !opened && covered != null ? covered : old;
        Map<Long, Entry> before = new HashMap<>();
        for (Entry e : past) before.put(e.id, e);
        Entry was = null;
        for (Entry e : old) if (e.number == reading) was = e;
        if (reading != NOBODY && byNumber.get(reading) == null) reading = NOBODY;
        mark();
        if (hovered != NOBODY && byNumber.get(hovered) == null) hovered = NOBODY;
        AccessibilityEvent all = event(View.NO_ID, AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED);
        all.setContentChangeTypes(AccessibilityEvent.CONTENT_CHANGE_TYPE_SUBTREE);
        send(all);
        // What comes with another page, or into sight with a finger, is no news.
        boolean moved = past.isEmpty(), scrolled = false;
        for (Entry e : entries) {
            Entry o = before.get(e.id);
            moved |= o == null && (e.covers() || e.role == Role.HEADING);
            scrolled |= o != null && e.scrolls() && e.value != o.value;
        }
        boolean other = entitle(opened, scrolled);
        if (opened && covered == null) {
            opener = was;
            covered = old;
        } else if (!opened && covered != null) {
            Entry back = opener == null ? null : byId.get(opener.id);
            // A service finds the way back by the name of the page, but not to what is gone.
            if (opener != null && (back == null || !other)) go(back == null ? after(opener, covered) : back);
            covered = null;
        }
        if (was != null && reading == NOBODY && !other && !scrolled) go(after(was, old));
        for (Entry e : entries) {
            boolean read = was != null && e.number == was.number;
            Entry o = read ? was : before.get(e.id);
            if (o == null) {
                if (e.news() && !moved && !scrolled && !e.is(Flag.AWAY)) announce(e, AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT, e.label);
                continue;
            }
            if (e.news() && !e.label.equals(o.label)) announce(e, AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT, e.label);
            if (e.scrolls() && e.value != o.value) scrolled(e);
            if (e.is(Flag.FOCUSED) && !o.is(Flag.FOCUSED)) send(e.number, AccessibilityEvent.TYPE_VIEW_FOCUSED);
            if (e.role == Role.FIELD && e.is(Flag.FOCUSED) && !e.content.equals(o.content)) typed(e, o.content);
            if (read) answer(e, o);
        }
    }

    /**
     * Names the page or layer that is open now. A service says it, and goes back to where it was when it hears an old name again. Answers whether it is another.
     * A page has the name of its first heading. One that is only scrolled there, or was on the page already, is no new page.
     */
    private boolean entitle(boolean opened, boolean scrolled) {
        String now;
        if (opened) now = entries.get(0).label;
        else {
            Entry first = null;
            for (Entry e : entries) if (e.role == Role.HEADING) { first = e; break; }
            if (!byId.containsKey(heading) && !scrolled && (first == null || !under.contains(first.id))) {
                heading = first == null ? 0 : first.id;
                page = first == null ? "" : pages.getOrDefault(first.id + first.label, first.label);
            }
            for (Entry e : entries) if (e.role == Role.HEADING) pages.put(e.id + e.label, page);
            under = byId.keySet();
            now = page;
        }
        if (now.equals(name)) return false;
        name = now;
        int at = opened ? -1 : way.indexOf(now);
        if (at >= 0) way.subList(at + 1, way.size()).clear();
        else if (!opened) way.add(now);
        String old = title;
        title = said.getOrDefault(now, now);
        // A service that knows the name goes on where it was, but what opens anew starts at its top. So it gets a space more each time, which nobody hears.
        // TalkBack keeps ten places.
        if (at < 0 && !now.isEmpty() && said.containsKey(now)) title = title.length() < now.length() + 16 ? title + " " : now;
        said.put(now, title);
        // Whenever the window comes back, Android itself says its name, and a service looks for its place under both.
        if (window != null) window.setTitle(now.isEmpty() ? own : title);
        call(old.isEmpty() ? AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_APPEARED : now.isEmpty() ? AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_DISAPPEARED
                : AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE, now.isEmpty() ? old : title);
        return true;
    }

    private void call(int change, String words) {
        AccessibilityEvent event = event(View.NO_ID, AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED);
        event.setContentChangeTypes(change);
        event.getText().add(spoken(words));
        send(event);
    }

    /** Where to read on after this one went away: at what came after it in the innermost box that is left, else at what came before it. */
    private Entry after(Entry gone, List<Entry> old) {
        for (Entry box = gone.parent; ; box = box.parent) {
            if (box != null && !byId.containsKey(box.id)) continue;
            Entry before = null;
            boolean passed = false;
            for (Entry e : old) {
                passed |= e == gone;
                Entry now = byId.get(e.id);
                if (now == null || now.silent() || now.is(Flag.AWAY) || now.is(Flag.ASIDE)) continue;
                Entry up = e.parent;
                while (up != box && up != null) up = up.parent;
                if (up != box) continue;
                if (passed) return now;
                before = now;
            }
            if (before != null) return before;
            if (box == null) return null;
        }
    }

    private void go(Entry e) {
        if (e == null) return;
        reading = e.number;
        mark();
        send(reading, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED);
    }

    /** Lets a service say what became of the element that it is on, such as after a tap. */
    private void answer(Entry e, Entry old) {
        int differs = e.flags ^ old.flags;
        if ((differs & Flag.ON) != 0 && checks(e)) announce(e, CHECKED, e.label);
        if (Has.STATES && (differs & (Flag.SHUT | Flag.OPEN)) != 0) announce(e, EXPANDED, e.label);
        if (!Objects.equals(state(e), state(old))) announce(e, AccessibilityEvent.CONTENT_CHANGE_TYPE_STATE_DESCRIPTION, state(e));
        // Other texts may change all the time, such as a clock.
        if (e.is(Flag.TAPS) && !e.label.equals(old.label)) announce(e, AccessibilityEvent.CONTENT_CHANGE_TYPE_CONTENT_DESCRIPTION, e.label);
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
        for (Entry e : entries) if (e.role == Role.FIELD && e.is(Flag.FOCUSED)) return e;
        return null;
    }

    /** A service says the words, or finds out itself what they stand for. */
    private void announce(Entry e, int change, String words) {
        AccessibilityEvent event = event(e.number, AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED);
        event.setContentChangeTypes(change);
        if (words != null) event.getText().add(spoken(words));
        event.setContentDescription(e.label);
        send(event);
    }

    private void scrolled(Entry e) {
        AccessibilityEvent event = event(e.number, AccessibilityEvent.TYPE_VIEW_SCROLLED);
        event.setScrollable(true);
        event.setScrollY(Math.round(e.value * scale));
        event.setMaxScrollY(Math.round(e.reach * scale));
        if (e.role == Role.LIST && !e.children.isEmpty()) {
            event.setItemCount(e.row);
            int from = -1, to = -1;
            for (Entry row : e.children) if (!row.is(Flag.AWAY)) { if (from < 0) from = row.row; to = row.row; }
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
            case Role.BUTTON: case Role.LINK: return "android.widget.Button";
            case Role.CHOICE: return Has.SETS && one(e) ? "android.widget.RadioButton" : "android.widget.Button";
            case Role.CHECKBOX: return "android.widget.CheckBox";
            case Role.SWITCH: return "android.widget.Switch";
            case Role.SLIDER: return "android.widget.SeekBar";
            case Role.PROGRESS: return "android.widget.ProgressBar";
            case Role.FIELD: return "android.widget.EditText";
            case Role.IMAGE: return "android.widget.ImageView";
            case Role.SCROLL: return "android.widget.ScrollView";
            case Role.LIST: return Has.TABLES && e.within(Role.TABLE) != null ? "android.widget.GridView" : "android.widget.ListView";
            case Role.TABLE: return "android.widget.GridView";
            default: return e.text() ? "android.widget.TextView" : "android.view.ViewGroup";
        }
    }

    /** A choice of which exactly one is on. */
    private static boolean one(Entry e) { return e.within(Role.CHOICES) != null || e.within(Role.MENU) != null; }

    /** Is on or off, which a service says by itself. */
    private static boolean checks(Entry e) { return e.role == Role.CHECKBOX || e.role == Role.SWITCH || Has.SETS && e.role == Role.CHOICE && one(e); }

    /** How it stands, in words that Android does not find itself, or null. */
    private static String state(Entry e) {
        if (Has.TABLES && e.parent != null && e.parent.role == Role.HEAD && e.parent.is(Flag.ON)) return e.parent.value > 0 ? "↓" : "↑";
        if (e.role != Role.SLIDER && e.role != Role.PROGRESS) return null;
        if (!e.content.isEmpty()) return e.content;
        // The handle of a row that can be moved says its place.
        return e.row > 1 ? String.valueOf(Math.round((1 - e.value) * (e.row - 1)) + 1) : NumberFormat.getPercentInstance().format(Math.round(e.value * 100) / 100.0);
    }

    /** Says which one of how many this is, or how many are in it. */
    @SuppressWarnings("deprecation") // the constructors need API 30
    private static void count(Entry e, AccessibilityNodeInfo info) {
        boolean holds = e.role == Role.TABS || e.role == Role.CHOICES || e.role == Role.NAVIGATION || e.role == Role.MENU;
        Entry box = holds ? e : e.parent;
        // What is in a menu can scroll.
        if (box != null && box.role == Role.SCROLL) box = box.parent;
        if (box == null || !holds && (box.role != Role.TABS && box.role != Role.CHOICES && box.role != Role.NAVIGATION && box.role != Role.MENU)) return;
        int n = 0, at = -1;
        List<Entry> all = new ArrayList<>(box.children);
        for (int i = 0; i < all.size(); i++) {
            Entry child = all.get(i);
            if (child.role == Role.SCROLL) all.addAll(i + 1, child.children);
            if (child == e) at = n;
            if (box.role == Role.MENU ? child.is(Flag.TAPS) : child.role == Role.CHOICE) n++;
        }
        boolean across = box.role != Role.MENU && box.box.width() > box.box.height();
        if (holds) info.setCollectionInfo(CollectionInfo.obtain(across ? 1 : n, across ? n : 1, false, CollectionInfo.SELECTION_MODE_SINGLE));
        else if (box.role == Role.MENU ? e.is(Flag.TAPS) : e.role == Role.CHOICE) info.setCollectionItemInfo(CollectionItemInfo.obtain(across ? 0 : at, 1, across ? at : 0, 1, false, e.is(Flag.ON)));
        // Android has no kind of button for these. The app says the word.
        if (box.role == Role.TABS && e.role == Role.CHOICE) info.getExtras().putCharSequence("AccessibilityNodeInfo.roleDescription", box.content);
    }

    /** The same for a table and its cells. Of a long one only the lines near the window are here. */
    @SuppressWarnings("deprecation") // the constructors need API 30
    private static void place(Entry e, AccessibilityNodeInfo info) {
        Entry table = e.role == Role.TABLE ? e : e.within(Role.TABLE);
        if (table == null) return;
        if (e.role == Role.TABLE || e.role == Role.LIST) info.setCollectionInfo(CollectionInfo.obtain(table.line, table.column, false));
        if (e.role == Role.ROW) info.setCollectionItemInfo(CollectionItemInfo.obtain(e.line, 1, 0, Math.max(1, table.column), false));
        if (e.role != Role.CELL && e.role != Role.HEAD) return;
        info.setCollectionItemInfo(Build.VERSION.SDK_INT >= 33 ? titled(e, table) : CollectionItemInfo.obtain(e.line, 1, e.column, 1, e.role == Role.HEAD));
    }

    /** A cell with the name of its column, which a service does not find when the lines are a list of their own. */
    @TargetApi(33)
    private static CollectionItemInfo titled(Entry e, Entry table) {
        CollectionItemInfo.Builder out = new CollectionItemInfo.Builder().setRowIndex(e.line).setRowSpan(1).setColumnIndex(e.column).setColumnSpan(1).setHeading(e.role == Role.HEAD);
        for (Entry head : table.children) if (head.role == Role.HEAD && head.column == e.column && e.role == Role.CELL)
            out.setColumnTitle(head.label.isEmpty() && !head.children.isEmpty() ? head.children.get(0).label : head.label);
        return out.build();
    }

    /** The buttons that a service offers as actions of this one: those that follow it at once, or all in a row. */
    private void offer(Entry e, AccessibilityNodeInfo info) {
        if (e.is(Flag.ASIDE)) return;
        boolean row = e.role == Role.ROW || e.role == Role.GROUP;
        for (int i = entries.indexOf(e) + 1; i < entries.size(); i++) {
            Entry next = entries.get(i);
            if (next.is(Flag.ASIDE) && next.is(Flag.TAPS)) info.addAction(new AccessibilityAction(OWN + next.number, next.label));
            else if (row ? next.within(e.role) != e : true) return;
        }
    }

    /** What is said about a field, and about what opens something. */
    private void state(Entry e, AccessibilityNodeInfo info) {
        if (e.is(Flag.SHUT)) info.addAction(AccessibilityAction.ACTION_EXPAND);
        if (e.is(Flag.OPEN)) info.addAction(AccessibilityAction.ACTION_COLLAPSE);
        if (Build.VERSION.SDK_INT >= 36) {
            // By their names, so that an older SDK can build the app. A service on Android 16 only says after a tap what it finds here.
            try {
                if (e.is(Flag.NEEDED)) AccessibilityNodeInfo.class.getMethod("setFieldRequired", boolean.class).invoke(info, true);
                if (e.is(Flag.SHUT | Flag.OPEN)) AccessibilityNodeInfo.class.getMethod("setExpandedState", int.class).invoke(info, e.is(Flag.OPEN) ? 3 : 1);
            } catch (ReflectiveOperationException x) { }
        }
        if (!e.is(Flag.WRONG)) return;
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
            info.setPaneTitle(title.isEmpty() ? null : title);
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
        info.setEnabled(e.role != Role.BUTTON || e.is(Flag.TAPS));
        if (e.parent == null) info.setParent(view); else info.setParent(view, e.parent.number);
        for (Entry child : e.children) info.addChild(view, child.number);

        Rect box = seen(e);
        info.setVisibleToUser(!e.is(Flag.AWAY) && !box.isEmpty() && view.isShown());
        int[] corner = new int[2];
        view.getLocationOnScreen(corner);
        box.offset(corner[0], corner[1]);
        info.setBoundsInScreen(box);

        if (e.echo != null) info.setImportantForAccessibility(false);
        else if (e.text()) info.setText(spoken(e.label));
        else if (e.role == Role.MAIN && Build.VERSION.SDK_INT >= 34) { if (!e.label.isEmpty()) info.setContainerTitle(e.label); }
        // A field has a hint, and what covers all else is the title of the whole.
        else if (e.role != Role.FIELD && !e.covers() && !e.label.isEmpty()) info.setContentDescription(spoken(e.label));
        if (Build.VERSION.SDK_INT >= 30) info.setStateDescription(state(e));
        if (!e.words().isEmpty()) {
            info.setMovementGranularities(STEPS);
            info.addAction(AccessibilityAction.ACTION_NEXT_AT_MOVEMENT_GRANULARITY);
            info.addAction(AccessibilityAction.ACTION_PREVIOUS_AT_MOVEMENT_GRANULARITY);
        }
        if (e.is(Flag.TAPS)) {
            info.setClickable(true);
            info.setFocusable(true);
            info.addAction(AccessibilityAction.ACTION_CLICK);
        }
        if (e.is(Flag.HOLDS)) {
            info.setLongClickable(true);
            info.addAction(AccessibilityAction.ACTION_LONG_CLICK);
        }
        if (e.heads) info.setHeading(true);
        if (Has.SETS) count(e, info);
        if (Has.TABLES) place(e, info);
        if (Has.ACTIONS) offer(e, info);
        if (Has.STATES) state(e, info);
        switch (e.role) {
            case Role.HEADING: info.setHeading(true); break;
            case Role.STATUS: info.setLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE); break;
            case Role.ALERT: info.setLiveRegion(View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE); break;
            case Role.CHECKBOX: case Role.SWITCH: case Role.CHOICE:
                if (checks(e)) { info.setCheckable(true); info.setChecked(e.is(Flag.ON)); } else info.setSelected(e.is(Flag.ON));
                break;
            case Role.ROW: if (!Has.TABLES || e.within(Role.TABLE) == null) info.setCollectionItemInfo(CollectionItemInfo.obtain(e.row, 1, 0, 1, false)); break;
            case Role.SLIDER:
                info.setFocusable(true);
                info.addAction(AccessibilityAction.ACTION_SET_PROGRESS);
                if (e.value < 1) info.addAction(AccessibilityAction.ACTION_SCROLL_FORWARD);
                if (e.value > 0) info.addAction(AccessibilityAction.ACTION_SCROLL_BACKWARD);
                info.setRangeInfo(percent(e));
                break;
            case Role.PROGRESS: info.setRangeInfo(percent(e)); break;
            case Role.FIELD:
                info.setText(e.content.isEmpty() ? e.label : e.content);
                info.setHintText(spoken(e.label));
                info.setShowingHintText(e.content.isEmpty());
                info.setEditable(true);
                info.setPassword(e.secret());
                info.setMultiLine(e.is(Flag.LINES));
                // Without the action to focus it: services ask for that when they only read it, and the keyboard would open.
                info.setFocusable(true);
                info.setFocused(e.is(Flag.FOCUSED));
                info.setClickable(true);
                info.addAction(AccessibilityAction.ACTION_CLICK);
                if (typing != null) editable(e, info);
                break;
            case Role.SCROLL: case Role.LIST:
                info.setScrollable(e.reach > 0);
                if (e.value < e.reach) { info.addAction(AccessibilityAction.ACTION_SCROLL_FORWARD); info.addAction(AccessibilityAction.ACTION_SCROLL_DOWN); }
                if (e.value > 0) { info.addAction(AccessibilityAction.ACTION_SCROLL_BACKWARD); info.addAction(AccessibilityAction.ACTION_SCROLL_UP); }
                if (e.role == Role.LIST && !(Has.TABLES && e.within(Role.TABLE) != null)) info.setCollectionInfo(CollectionInfo.obtain(e.row, 1, false));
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
        if (!e.is(Flag.FOCUSED)) return;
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
        for (Entry e : entries) if (e.is(Flag.FOCUSED)) return createAccessibilityNodeInfo(e.number);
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
            if (e.is(Flag.AWAY)) act(e, Act.SHOW, 0);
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
            if (!act(e, e.role == Role.FIELD ? Act.FOCUS : Act.TAP, 0)) return false;
            clicked = number;
            return true;
        }
        if (Has.STATES && (action == AccessibilityNodeInfo.ACTION_EXPAND && e.is(Flag.SHUT) || action == AccessibilityNodeInfo.ACTION_COLLAPSE && e.is(Flag.OPEN))) return act(e, Act.TAP, 0);
        if (Has.ACTIONS && action >= OWN) {
            Entry one = byNumber.get(action - OWN);
            return one != null && act(one, Act.TAP, 0);
        }
        if (action == AccessibilityNodeInfo.ACTION_LONG_CLICK) return e.is(Flag.HOLDS) && act(e, Act.HOLD, 0);
        if (action == AccessibilityAction.ACTION_SHOW_ON_SCREEN.getId()) return act(e, Act.SHOW, 0);
        if (action == AccessibilityAction.ACTION_SET_PROGRESS.getId()) {
            if (e.role != Role.SLIDER || arguments == null || !arguments.containsKey(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE)) return false;
            return act(e, Act.SET, arguments.getFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE) / 100);
        }
        boolean next = action == AccessibilityNodeInfo.ACTION_NEXT_AT_MOVEMENT_GRANULARITY;
        if (next || action == AccessibilityNodeInfo.ACTION_PREVIOUS_AT_MOVEMENT_GRANULARITY) {
            return arguments != null && step(e, action, next, arguments.getInt(AccessibilityNodeInfo.ACTION_ARGUMENT_MOVEMENT_GRANULARITY_INT),
                    arguments.getBoolean(AccessibilityNodeInfo.ACTION_ARGUMENT_EXTEND_SELECTION_BOOLEAN));
        }
        if (e.role == Role.FIELD && typing != null) {
            switch (action) {
                case AccessibilityNodeInfo.ACTION_COPY: return !e.secret() && key(e, Key.COPY);
                case AccessibilityNodeInfo.ACTION_CUT: return !e.secret() && key(e, Key.CUT);
                case AccessibilityNodeInfo.ACTION_PASTE: return key(e, Key.PASTE);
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
        if (on ? e.value >= (e.role == Role.SLIDER ? 1 : e.reach) : e.value <= 0) return false;
        float way = on ? 1 : -1;
        if (e.role == Role.SLIDER) return act(e, Act.SET, e.value + way * STEP);
        return e.scrolls() && act(e, Act.SCROLL, Math.max(0, Math.min(e.reach, e.value + way * e.height)));
    }

    // Text

    /** Gives a field the focus that these requests need. */
    private boolean enter(Entry e) { return e.is(Flag.FOCUSED) || act(e, Act.FOCUS, 0); }

    private boolean changed() {
        dirty = true;
        acted.run();
        return true;
    }

    private boolean key(Entry e, int key) { return e.is(Flag.FOCUSED) && typing.key(key) && changed(); }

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
        boolean live = typing != null && e.role == Role.FIELD && e.is(Flag.FOCUSED);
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
