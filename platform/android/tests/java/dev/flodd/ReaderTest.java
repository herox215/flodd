package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.graphics.Rect;
import android.os.Bundle;
import android.util.SparseArray;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
import android.view.autofill.AutofillValue;
import android.widget.FrameLayout;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, manifest = Config.NONE)
public class ReaderTest {
    static { System.loadLibrary("reader_test"); }

    private static final int CLICK = AccessibilityNodeInfo.ACTION_CLICK, READ = AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS;
    private static final int ON = AccessibilityNodeInfo.ACTION_SCROLL_FORWARD, BACK = AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD;
    private static final float SCALE = 2;

    private final List<AccessibilityEvent> events = new ArrayList<>();
    private AccessibilityManager manager;
    private View view;
    private Reader reader;
    private long app;
    private double now;
    private Rect marked = new Rect();
    /** Does what FloddText does, without a keyboard. */
    private final Reader.Typing typing = new Reader.Typing() {
        private int at(int i) { int[] at = new int[10]; field(app, at); return at[i]; }
        @Override public int id() { return at(7); }
        @Override public int purpose() { return at(9); }
        @Override public String text() { return ""; }
        @Override public int anchor() { return at(0); }
        @Override public int caret() { return at(1); }
        @Override public void select(int anchor, int caret) { edit(app, new byte[0], new int[] {0, 0, anchor, caret, 0, 0, at(7)}); }
        @Override public void write(CharSequence s) {
            edit(app, s.toString().getBytes(StandardCharsets.UTF_8), new int[] {0, 1 << 20, s.length(), s.length(), 0, 0, at(7)});
        }
        @Override public boolean key(int key) { return (ReaderTest.key(app, key) & Core.USED) != 0; }
    };

    @Before
    public void start() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        manager = context.getSystemService(AccessibilityManager.class);
        shadowOf(manager).setEnabled(true);
        shadowOf(manager).setTouchExplorationEnabled(true);
        FrameLayout window = new FrameLayout(context) {
            @Override public boolean requestSendAccessibilityEvent(View child, AccessibilityEvent event) { return events.add(event); }
        };
        // Without a real window no view counts as shown.
        view = new View(context) { @Override public boolean isShown() { return true; } };
        window.addView(view);
        window.layout(0, 0, 800, 1600);
        view.layout(0, 0, 800, 1600);
        app = open(400, 800, SCALE, Files.readAllBytes(Path.of(System.getProperty("fonts"), "WorkSans.fonts")));
        assertTrue(app != 0);
        reader = new Reader(view, app, SCALE, () -> { }, box -> marked = box, typing);
        frame();
        // The app starts empty until storage answers.
        assertTrue(act(find("New task"), CLICK));
        type(app, "Bread".getBytes(StandardCharsets.UTF_8));
        frame();
        assertTrue(act(find("Add"), CLICK));
    }

    private void frame() {
        for (int i = 0; i < 3; i++) {
            now += 1000;
            // Longer than the reader's pause.
            org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofSeconds(1));
            reader.frame(draw(app, now));
        }
    }

    private boolean act(int number, int action) { return act(number, action, null); }

    private boolean act(int number, int action, Bundle arguments) {
        boolean done = reader.performAction(number, action, arguments);
        frame();
        return done;
    }

    /** All elements in the order that a service walks through them. */
    private void walk(AccessibilityNodeInfo info, List<Integer> out) {
        for (int i = 0; i < info.getChildCount(); i++) {
            int number = numberOf(info.getChild(i));
            out.add(number);
            AccessibilityNodeInfo child = reader.createAccessibilityNodeInfo(number);
            assertNotNull(child);
            walk(child, out);
        }
    }

    /** Android has no public way to ask for the number that a service would send. */
    private static int numberOf(AccessibilityNodeInfo info) {
        try { return (int) ((long) AccessibilityNodeInfo.class.getMethod("getSourceNodeId").invoke(info) >> 32); }
        catch (ReflectiveOperationException e) { throw new AssertionError(e); }
    }

    private List<Integer> all() {
        List<Integer> out = new ArrayList<>();
        walk(reader.createAccessibilityNodeInfo(View.NO_ID), out);
        return out;
    }

    /** A focusable screen would take the place of the plain texts in it. */
    @Test
    public void theScreenItselfIsNoStop() {
        assertFalse(reader.createAccessibilityNodeInfo(View.NO_ID).isFocusable());
    }

    private int find(String name) {
        for (int number : all()) {
            AccessibilityNodeInfo info = reader.createAccessibilityNodeInfo(number);
            if (name.contentEquals(info.getContentDescription() == null ? "" : info.getContentDescription())) return number;
            if (name.contentEquals(info.getHintText() == null ? "" : info.getHintText())) return number;
            if (name.contentEquals(info.getText() == null ? "" : info.getText())) return number;
        }
        return 0;
    }

    private AccessibilityNodeInfo info(String name) { return reader.createAccessibilityNodeInfo(find(name)); }

    @Test
    public void controlsHaveKindNameAndState() {
        assertEquals("android.widget.Switch", info("Dark mode").getClassName());
        assertFalse(info("Dark mode").isChecked());
        assertTrue(act(find("Dark mode"), CLICK));
        assertTrue(info("Dark mode").isChecked());
        assertTrue(info("Flodd").isHeading());
        assertTrue(info("Tasks").isSelected());
        assertEquals("android.widget.CheckBox", info("Done: Bread").getClassName());
        assertFalse(act(find("Flodd"), CLICK));
    }

    @Test
    public void placesAreInPixels() {
        Rect box = new Rect();
        info("Dark mode").getBoundsInScreen(box);
        assertEquals((int) (52 * SCALE), box.width());
        assertTrue(new Rect(0, 0, 800, 1600).contains(box));
    }

    @Test
    public void aStatusIsAnnounced() {
        events.clear();
        act(find("Done: Bread"), CLICK);
        assertTrue(events.stream().anyMatch(e -> e.getContentChangeTypes() == AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT && e.getText().toString().contains("1 of 1")));
    }

    @Test
    public void aSliderMovesInStepsAndToAValue() {
        String name = "Text size";
        assertEquals(30, info(name).getRangeInfo().getCurrent(), 0);
        assertTrue(act(find(name), ON));
        assertEquals(35, info(name).getRangeInfo().getCurrent(), 0);
        Bundle to = new Bundle();
        to.putFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE, 100);
        assertTrue(act(find(name), AccessibilityAction.ACTION_SET_PROGRESS.getId(), to));
        assertEquals(100, info(name).getRangeInfo().getCurrent(), 0);
        assertFalse(act(find(name), ON));
    }

    @Test
    public void aListScrollsByPagesAndFollowsTheReader() {
        act(find("Rows"), CLICK);
        int list = 0;
        for (int number : all()) if (reader.createAccessibilityNodeInfo(number).getCollectionInfo() != null) list = number;
        assertEquals(10000, reader.createAccessibilityNodeInfo(list).getCollectionInfo().getRowCount());
        assertFalse(act(list, BACK));
        events.clear();
        assertTrue(act(list, ON));
        assertTrue(events.stream().anyMatch(e -> e.getEventType() == AccessibilityEvent.TYPE_VIEW_SCROLLED && e.getItemCount() == 10000 && e.getFromIndex() > 5));
        // The reader steps past the edge, and the row comes into sight.
        List<Integer> rows = all();
        int last = rows.get(rows.size() - 1);
        assertFalse(reader.createAccessibilityNodeInfo(last).isVisibleToUser());
        assertTrue(act(last, READ));
        assertTrue(reader.createAccessibilityNodeInfo(last).isVisibleToUser());
        assertTrue(reader.createAccessibilityNodeInfo(last).isAccessibilityFocused());
        assertNotNull(reader.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY));
        // The app marks the place itself, and takes the mark away again.
        assertFalse(marked.isEmpty());
        assertTrue(act(last, AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS));
        assertTrue(marked.isEmpty());
    }

    @Test
    public void aFieldTellsWhatIsTyped() {
        assertTrue(act(find("New task"), CLICK));
        assertTrue(info("New task").isFocused());
        events.clear();
        type(app, "Tea".getBytes(StandardCharsets.UTF_8));
        frame();
        assertEquals("Tea", info("New task").getText().toString());
        assertTrue(events.stream().anyMatch(e -> e.getEventType() == AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED && e.getAddedCount() == 3 && e.getRemovedCount() == 0));
    }

    private static boolean offers(AccessibilityNodeInfo info, AccessibilityAction action) { return info.getActionList().contains(action); }

    private boolean step(int number, boolean next, int unit, boolean extend) {
        Bundle how = new Bundle();
        how.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_MOVEMENT_GRANULARITY_INT, unit);
        how.putBoolean(AccessibilityNodeInfo.ACTION_ARGUMENT_EXTEND_SELECTION_BOOLEAN, extend);
        events.clear();
        return act(number, next ? AccessibilityNodeInfo.ACTION_NEXT_AT_MOVEMENT_GRANULARITY : AccessibilityNodeInfo.ACTION_PREVIOUS_AT_MOVEMENT_GRANULARITY, how);
    }

    /** What the last step went over, as the event for it says. */
    private String went() {
        for (AccessibilityEvent e : events) {
            if (e.getEventType() == AccessibilityEvent.TYPE_VIEW_TEXT_TRAVERSED_AT_MOVEMENT_GRANULARITY) return e.getText().get(0).toString().substring(e.getFromIndex(), e.getToIndex());
        }
        return null;
    }

    private boolean select(int number, int from, int to) {
        Bundle ends = new Bundle();
        ends.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, from);
        ends.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, to);
        return act(number, AccessibilityNodeInfo.ACTION_SET_SELECTION, ends);
    }

    @Test
    public void theCaretMovesByLettersAndWords() {
        int letter = AccessibilityNodeInfo.MOVEMENT_GRANULARITY_CHARACTER, word = AccessibilityNodeInfo.MOVEMENT_GRANULARITY_WORD;
        int field = find("New task");
        assertTrue(act(field, CLICK));
        type(app, "Tea, m\u00fcsli \ud83d\ude00".getBytes(StandardCharsets.UTF_8));
        frame();
        assertTrue(step(field, false, letter, false));
        assertEquals("\ud83d\ude00", went());
        assertEquals(11, typing.caret());
        assertTrue(events.stream().anyMatch(e -> e.getEventType() == AccessibilityEvent.TYPE_VIEW_TEXT_SELECTION_CHANGED && e.getFromIndex() == 11 && e.getToIndex() == 11));
        assertTrue(step(field, false, word, false));
        assertEquals("m\u00fcsli", went());
        assertTrue(step(field, false, word, true));
        assertEquals("Tea", went());
        assertEquals(0, typing.caret());
        assertEquals(5, typing.anchor());
        assertFalse(step(field, false, letter, false));
        assertTrue(step(field, true, AccessibilityNodeInfo.MOVEMENT_GRANULARITY_PARAGRAPH, false));
        assertEquals(13, typing.caret());
        assertFalse(step(field, true, word, false));
    }

    @Test
    public void aPlainTextIsReadInPieces() {
        int title = find("Flodd");
        assertTrue(step(title, true, AccessibilityNodeInfo.MOVEMENT_GRANULARITY_CHARACTER, false));
        assertEquals("F", went());
        assertTrue(step(title, true, AccessibilityNodeInfo.MOVEMENT_GRANULARITY_CHARACTER, false));
        assertEquals("l", went());
        assertTrue(step(title, false, AccessibilityNodeInfo.MOVEMENT_GRANULARITY_CHARACTER, false));
        assertEquals("l", went());
        assertFalse(select(title, 0, 1));
    }

    @Test
    public void theMenuOffersWhatAFieldCanDo() {
        int field = find("New task");
        assertFalse(offers(info("New task"), AccessibilityAction.ACTION_COPY));
        assertTrue(act(field, CLICK));
        type(app, "Tea and milk".getBytes(StandardCharsets.UTF_8));
        frame();
        assertFalse(offers(info("New task"), AccessibilityAction.ACTION_COPY));
        assertTrue(select(field, 4, 8));
        assertEquals(4, info("New task").getTextSelectionStart());
        assertEquals(8, info("New task").getTextSelectionEnd());
        assertTrue(offers(info("New task"), AccessibilityAction.ACTION_COPY));
        assertTrue(offers(info("New task"), AccessibilityAction.ACTION_CUT));
        assertTrue(act(field, AccessibilityNodeInfo.ACTION_CUT));
        assertEquals("and ", copied(app));
        assertEquals("Tea milk", info("New task").getText().toString());
        assertFalse(select(field, 0, 99));
        assertFalse(offers(info("New task"), AccessibilityAction.ACTION_PASTE));
        RuntimeEnvironment.getApplication().getSystemService(android.content.ClipboardManager.class).setPrimaryClip(android.content.ClipData.newPlainText("", "x"));
        assertTrue(offers(info("New task"), AccessibilityAction.ACTION_PASTE));
        assertTrue(act(field, AccessibilityNodeInfo.ACTION_PASTE));
    }

    @Test
    public void aServiceWritesIntoAFieldWithoutTheFocus() {
        int field = find("New task");
        Bundle text = new Bundle();
        text.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, "Bread");
        assertTrue(act(field, AccessibilityNodeInfo.ACTION_SET_TEXT, text));
        assertTrue(info("New task").isFocused());
        assertEquals("Bread", reader.createAccessibilityNodeInfo(field).getText().toString());
        assertTrue(act(field, AccessibilityNodeInfo.ACTION_SET_TEXT));
        assertTrue(reader.createAccessibilityNodeInfo(field).isShowingHintText());
    }

    @Test
    public void aPasswordManagerWritesIntoItsFieldsAndThePersonStaysWhereTheyAre() {
        act(find("Bread"), CLICK);
        int title = find("Title"), note = find("Note");
        assertTrue(act(note, CLICK));
        SparseArray<AutofillValue> values = new SparseArray<>();
        values.put(title, AutofillValue.forText("Ada"));
        values.put(note, AutofillValue.forText("geheim"));
        values.put(4711, AutofillValue.forText("gone"));
        reader.fill(values);
        frame();
        assertEquals("Ada", info("Title").getText().toString());
        assertEquals("geheim", info("Note").getText().toString());
        assertTrue(info("Note").isFocused());
    }

    @Test
    public void fieldsHaveANameWhetherFilledOrEmpty() {
        assertTrue(act(find("Bread"), CLICK));
        AccessibilityNodeInfo title = info("Title"), note = info("Note");
        assertEquals("android.widget.EditText", title.getClassName());
        assertEquals("Title", title.getHintText().toString());
        assertEquals("Bread", title.getText().toString());
        assertFalse(title.isShowingHintText());
        assertEquals("android.widget.EditText", note.getClassName());
        assertEquals("Note", note.getText().toString());
        assertTrue(note.isShowingHintText());
        assertTrue(note.isMultiLine());
        // The id that tools such as Maestro and UI Automator look for.
        assertEquals("title", title.getViewIdResourceName());
        assertEquals("note", note.getViewIdResourceName());
    }

    @Test
    public void theOpenTabIsSelected() {
        assertTrue(info("Tasks").isSelected());
        assertFalse(info("Rows").isSelected());
        assertTrue(act(find("Rows"), CLICK));
        assertFalse(info("Tasks").isSelected());
        assertTrue(info("Rows").isSelected());
    }

    @Test
    public void aDialogStandsAlone() {
        int below = find("Dark mode");
        events.clear();
        act(find("Delete: Bread"), CLICK);
        assertEquals(1, reader.createAccessibilityNodeInfo(View.NO_ID).getChildCount());
        assertEquals(0, find("Dark mode"));
        assertNull(reader.createAccessibilityNodeInfo(below));
        assertFalse(act(below, CLICK));
        assertTrue(events.stream().anyMatch(e -> e.getContentChangeTypes() == AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_APPEARED));
        act(find("Cancel"), CLICK);
        assertEquals(below, find("Dark mode"));
    }

    @Test
    public void aFingerFindsWhatLiesUnderIt() {
        Rect box = new Rect();
        info("Dark mode").getBoundsInScreen(box);
        events.clear();
        assertTrue(reader.hover(MotionEvent.obtain(0, 0, MotionEvent.ACTION_HOVER_ENTER, box.centerX(), box.centerY(), 0)));
        assertEquals(AccessibilityEvent.TYPE_VIEW_HOVER_ENTER, events.get(0).getEventType());
        assertTrue(reader.hover(MotionEvent.obtain(0, 0, MotionEvent.ACTION_HOVER_EXIT, box.centerX(), box.centerY(), 0)));
        assertEquals(AccessibilityEvent.TYPE_VIEW_HOVER_EXIT, events.get(1).getEventType());
    }

    @Test
    public void withoutAServiceNothingIsSent() {
        shadowOf(manager).setEnabled(false);
        events.clear();
        act(find("Dark mode"), CLICK);
        assertEquals(0, events.size());
    }

    @Test
    public void aSliderKeepsTheBackGestureAwayAlsoWithoutAService() {
        Rect slider = new Rect();
        info("Text size").getBoundsInScreen(slider);
        shadowOf(manager).setEnabled(false);
        frame();
        assertTrue(view.getSystemGestureExclusionRects().contains(slider));
        // Only sliders do.
        for (Rect kept : view.getSystemGestureExclusionRects()) assertTrue(kept.height() <= 80 * SCALE);
        Rect button = new Rect();
        info("Add").getBoundsInScreen(button);
        assertFalse(view.getSystemGestureExclusionRects().contains(button));
    }

    private static native long open(float w, float h, float scale, byte[] fonts);
    private static native int draw(long app, double now);
    private static native void field(long app, int[] at);
    private static native void edit(long app, byte[] utf8, int[] at);
    private static native int key(long app, int key);
    private static native String copied(long app);
    private static native void type(long app, byte[] utf8);
}
