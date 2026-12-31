package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.graphics.Rect;
import android.os.Bundle;
import android.util.SparseArray;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
import android.view.autofill.AutofillValue;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, manifest = Config.NONE)
public class ReaderTest extends Reading {
    static { System.loadLibrary("reader_test"); }

    @Before
    public void start() throws Exception {
        open();
        // The app starts empty until storage answers.
        assertTrue(act(find("New task"), CLICK));
        type(app, "Bread".getBytes(StandardCharsets.UTF_8));
        frame();
        assertTrue(act(find("Add"), CLICK));
    }

    /** A focusable screen would take the place of the plain texts in it. */
    @Test
    public void theScreenItselfIsNoStop() {
        assertFalse(reader.createAccessibilityNodeInfo(View.NO_ID).isFocusable());
    }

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
        assertEquals((int) (56 * SCALE), box.width());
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
        assertEquals("Delete task?", title());
        assertEquals("[Delete task?]", told(AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE).get(0).getText().toString());
        act(find("Cancel"), CLICK);
        assertEquals(below, find("Dark mode"));
        assertEquals("Flodd", title());
    }

    @Test
    public void aTapSaysWhatBecameOfTheElement() {
        act(find("Dark mode"), READ);
        events.clear();
        act(find("Dark mode"), CLICK);
        AccessibilityEvent change = told(8192).get(0);
        assertEquals(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED, change.getEventType());
        assertEquals(AccessibilityEvent.TYPE_VIEW_CLICKED, events.get(0).getEventType());
        // That a service asks before it is told takes nothing away.
        events.clear();
        reader.performAction(find("Dark mode"), CLICK, null);
        draw(app, now += 10);
        assertFalse(info("Dark mode").isChecked());
        reader.frame(0);
        assertEquals(1, told(8192).size());
        // Nobody reads this one.
        events.clear();
        act(find("Done: Bread"), CLICK);
        assertTrue(told(8192).isEmpty());
    }

    @Test
    public void aSliderSaysItsNewValue() {
        act(find("Text size"), READ);
        events.clear();
        act(find("Text size"), ON);
        assertEquals("35%", info("Text size").getStateDescription().toString());
        assertEquals(1, told(AccessibilityEvent.CONTENT_CHANGE_TYPE_STATE_DESCRIPTION).size());
    }

    @Test
    public void aNewPageSaysItsTitle() {
        assertEquals("Flodd", title());
        events.clear();
        act(find("Bread"), CLICK);
        assertEquals("Task", title());
        assertEquals(1, told(AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE).size());
        // Typing changes the page and not its title.
        events.clear();
        act(find("Title"), CLICK);
        type(app, "s".getBytes(StandardCharsets.UTF_8));
        frame();
        act(find("Done"), CLICK);
        assertTrue(told(AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE).isEmpty());
        act(find("Back"), CLICK);
        assertEquals("Flodd", title());
        // Another tab of the same page has the same title.
        events.clear();
        act(find("Rows"), CLICK);
        assertTrue(told(AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE).isEmpty());
    }

    @Test
    public void readingGoesOnBesideWhatWasDeleted() {
        for (String name : List.of("Milk", "Tea")) {
            act(find("New task"), CLICK);
            type(app, name.getBytes(StandardCharsets.UTF_8));
            frame();
            act(find("Add"), CLICK);
        }
        act(find("Delete: Milk"), READ);
        act(find("Delete: Milk"), CLICK);
        assertEquals("Delete task?", title());
        events.clear();
        act(find("Delete"), CLICK);
        assertEquals(0, find("Milk"));
        assertEquals("Done: Tea", reader.createAccessibilityNodeInfo(reading()).getContentDescription().toString());
        assertTrue(events.stream().anyMatch(e -> e.getEventType() == AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED));
    }

    @Test
    public void readingAFieldOpensNoKeyboard() {
        act(find("Bread"), CLICK);
        assertFalse(offers(info("Note"), AccessibilityAction.ACTION_FOCUS));
        assertFalse(act(find("Note"), AccessibilityNodeInfo.ACTION_FOCUS));
        assertFalse(info("Note").isFocused());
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
}
