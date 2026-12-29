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
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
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
    private Reader reader;
    private long app;
    private double now;
    private Rect marked = new Rect();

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
        View view = new View(context) { @Override public boolean isShown() { return true; } };
        window.addView(view);
        window.layout(0, 0, 800, 1600);
        view.layout(0, 0, 800, 1600);
        app = open(400, 800, SCALE, Files.readAllBytes(Path.of(System.getProperty("fonts"), "WorkSans.fonts")));
        assertTrue(app != 0);
        reader = new Reader(view, app, SCALE, () -> { }, box -> marked = box);
        frame();
        // The app starts empty until storage answers.
        assertTrue(act(find("Neue Aufgabe"), CLICK));
        type(app, "Brot".getBytes(StandardCharsets.UTF_8));
        frame();
        assertTrue(act(find("Anlegen"), CLICK));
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
        assertEquals("android.widget.Switch", info("Dunkles Design").getClassName());
        assertFalse(info("Dunkles Design").isChecked());
        assertTrue(act(find("Dunkles Design"), CLICK));
        assertTrue(info("Dunkles Design").isChecked());
        assertTrue(info("Flodd").isHeading());
        assertTrue(info("Aufgaben").isSelected());
        assertEquals("android.widget.CheckBox", info("Erledigt: Brot").getClassName());
        assertFalse(act(find("Flodd"), CLICK));
    }

    @Test
    public void placesAreInPixels() {
        Rect box = new Rect();
        info("Dunkles Design").getBoundsInScreen(box);
        assertEquals((int) (52 * SCALE), box.width());
        assertTrue(new Rect(0, 0, 800, 1600).contains(box));
    }

    @Test
    public void aStatusIsAnnounced() {
        events.clear();
        act(find("Erledigt: Brot"), CLICK);
        assertTrue(events.stream().anyMatch(e -> e.getContentChangeTypes() == AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT && e.getText().toString().contains("1 von 1")));
    }

    @Test
    public void aSliderMovesInStepsAndToAValue() {
        String name = "Schriftgröße";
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
        act(find("Zeilen"), CLICK);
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
        assertTrue(act(find("Neue Aufgabe"), CLICK));
        assertTrue(info("Neue Aufgabe").isFocused());
        events.clear();
        type(app, "Tee".getBytes(StandardCharsets.UTF_8));
        frame();
        assertEquals("Tee", info("Neue Aufgabe").getText().toString());
        assertTrue(events.stream().anyMatch(e -> e.getEventType() == AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED && e.getAddedCount() == 3 && e.getRemovedCount() == 0));
    }

    @Test
    public void fieldsHaveANameWhetherFilledOrEmpty() {
        assertTrue(act(find("Brot"), CLICK));
        AccessibilityNodeInfo title = info("Titel"), note = info("Notiz");
        assertEquals("android.widget.EditText", title.getClassName());
        assertEquals("Titel", title.getHintText().toString());
        assertEquals("Brot", title.getText().toString());
        assertFalse(title.isShowingHintText());
        assertEquals("android.widget.EditText", note.getClassName());
        assertEquals("Notiz", note.getText().toString());
        assertTrue(note.isShowingHintText());
        assertTrue(note.isMultiLine());
        // The id that tools such as Maestro and UI Automator look for.
        assertEquals("title", title.getViewIdResourceName());
        assertEquals("note", note.getViewIdResourceName());
    }

    @Test
    public void theOpenTabIsSelected() {
        assertTrue(info("Aufgaben").isSelected());
        assertFalse(info("Zeilen").isSelected());
        assertTrue(act(find("Zeilen"), CLICK));
        assertFalse(info("Aufgaben").isSelected());
        assertTrue(info("Zeilen").isSelected());
    }

    @Test
    public void aDialogStandsAlone() {
        int below = find("Dunkles Design");
        events.clear();
        act(find("Löschen: Brot"), CLICK);
        assertEquals(1, reader.createAccessibilityNodeInfo(View.NO_ID).getChildCount());
        assertEquals(0, find("Dunkles Design"));
        assertNull(reader.createAccessibilityNodeInfo(below));
        assertFalse(act(below, CLICK));
        assertTrue(events.stream().anyMatch(e -> e.getContentChangeTypes() == AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_APPEARED));
        act(find("Abbrechen"), CLICK);
        assertEquals(below, find("Dunkles Design"));
    }

    @Test
    public void aFingerFindsWhatLiesUnderIt() {
        Rect box = new Rect();
        info("Dunkles Design").getBoundsInScreen(box);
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
        act(find("Dunkles Design"), CLICK);
        assertEquals(0, events.size());
    }

    private static native long open(float w, float h, float scale, byte[] fonts);
    private static native int draw(long app, double now);
    private static native void type(long app, byte[] utf8);
}
