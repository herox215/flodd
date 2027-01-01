package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.graphics.Rect;
import android.icu.util.ULocale;
import android.os.Looper;
import android.text.Spanned;
import android.text.style.LocaleSpan;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
import android.view.textclassifier.TextClassificationManager;
import android.view.textclassifier.TextClassifier;
import android.view.textclassifier.TextLanguage;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** What a service is told about sets, tables, forms, menus and swiped rows, in the example `gallery`. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, manifest = Config.NONE)
public class RolesTest extends Reading {
    static { System.loadLibrary("roles_test"); }

    @Before
    public void start() throws Exception { open(); }

    private static boolean offers(AccessibilityNodeInfo info, AccessibilityAction action) { return info.getActionList().contains(action); }

    /** The names of the actions that the app adds. */
    private static List<String> own(AccessibilityNodeInfo info) {
        List<String> out = new ArrayList<>();
        for (AccessibilityAction one : info.getActionList()) if (one.getLabel() != null) out.add(one.getLabel().toString());
        return out;
    }

    /** What `number` lies in. */
    private int parent(int number) {
        for (int up : all()) {
            AccessibilityNodeInfo info = reader.createAccessibilityNodeInfo(up);
            for (int i = 0; i < info.getChildCount(); i++) if (numberOf(info.getChild(i)) == number) return up;
        }
        return View.NO_ID;
    }

    private boolean announced(String text) {
        return events.stream().anyMatch(e -> e.getContentChangeTypes() == AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT && e.getText().toString().contains(text));
    }

    @Test
    public void theBarAtTheBottomCountsItsPages() {
        AccessibilityNodeInfo page = info("Lists");
        assertEquals("android.widget.Button", page.getClassName());
        assertFalse(page.isSelected());
        assertEquals(1, page.getCollectionItemInfo().getColumnIndex());
        AccessibilityNodeInfo bar = reader.createAccessibilityNodeInfo(parent(find("Lists")));
        assertEquals(5, bar.getCollectionInfo().getColumnCount());
        assertEquals(1, bar.getCollectionInfo().getRowCount());
        int first = numberOf(bar.getChild(0)), second = numberOf(bar.getChild(1));
        assertTrue(reader.createAccessibilityNodeInfo(first).isSelected());
        assertTrue(act(find("Lists"), CLICK));
        assertFalse(reader.createAccessibilityNodeInfo(first).isSelected());
        assertTrue(reader.createAccessibilityNodeInfo(second).isSelected());
    }

    @Test
    public void oneOfAGroupIsChecked() {
        AccessibilityNodeInfo size = info("Medium");
        assertEquals("android.widget.RadioButton", size.getClassName());
        assertTrue(size.isCheckable());
        assertTrue(size.isChecked());
        assertFalse(size.isSelected());
        assertTrue(act(find("Large"), CLICK));
        assertFalse(info("Medium").isChecked());
        assertTrue(info("Large").isChecked());
        AccessibilityNodeInfo group = reader.createAccessibilityNodeInfo(parent(find("Large")));
        // A service says both names when it comes to a box that it counts.
        assertEquals("Size", group.getContentDescription().toString());
        assertNull(group.getContainerTitle());
        assertEquals(3, group.getCollectionInfo().getColumnCount());
        assertEquals(2, info("Large").getCollectionItemInfo().getColumnIndex());
    }

    /** The app gave the slider no name, only the word above it. That is heard once, and a finger on it finds the slider. */
    @Test
    public void theWordBesideAControlIsItsName() {
        assertTrue(act(find("Grid"), CLICK));
        int page = parent(find("Card 1"));
        while (!reader.createAccessibilityNodeInfo(page).isScrollable() || reader.createAccessibilityNodeInfo(page).getCollectionInfo() != null) page = parent(page);
        while (find("Angle") == 0) assertTrue(act(page, ON));
        int slider = find("Angle");
        List<Integer> all = all();
        int word = all.get(all.indexOf(slider) - 1);
        assertEquals("android.widget.SeekBar", reader.createAccessibilityNodeInfo(slider).getClassName());
        AccessibilityNodeInfo info = reader.createAccessibilityNodeInfo(word);
        assertFalse(info.isImportantForAccessibility());
        assertNull(info.getText());
        assertTrue(act(slider, READ));
        Rect box = new Rect();
        reader.createAccessibilityNodeInfo(word).getBoundsInScreen(box);
        assertFalse(box.isEmpty());
        events.clear();
        assertTrue(reader.hover(MotionEvent.obtain(0, 0, MotionEvent.ACTION_HOVER_ENTER, box.centerX(), box.centerY(), 0)));
        assertEquals(AccessibilityEvent.TYPE_VIEW_HOVER_ENTER, events.get(0).getEventType());
        // From there to the slider nothing changes.
        reader.createAccessibilityNodeInfo(slider).getBoundsInScreen(box);
        assertTrue(reader.hover(MotionEvent.obtain(0, 0, MotionEvent.ACTION_HOVER_MOVE, box.centerX(), box.centerY(), 0)));
        assertEquals(1, events.size());
    }

    /** A phone in German, and an app in English. */
    @Test
    public void anotherLanguageThanThatOfThePhoneIsSaid() throws Exception {
        assertEquals("Medium", info("Medium").getContentDescription().toString());
        assertFalse(info("Medium").getContentDescription() instanceof Spanned);
        Locale was = Locale.getDefault();
        CountDownLatch asked = new CountDownLatch(2);
        window.getSystemService(TextClassificationManager.class).setTextClassifier(new TextClassifier() {
            @Override public TextLanguage detectLanguage(TextLanguage.Request request) {
                asked.countDown();
                return new TextLanguage.Builder().putLocale(ULocale.ENGLISH, 0.9f).build();
            }
        });
        try {
            for (Locale phone : new Locale[] {Locale.GERMANY, Locale.UK}) {
                Locale.setDefault(phone);
                act(find(phone == Locale.UK ? "Back" : "Lists"), CLICK);
                for (int i = 0; i < 100 && spoken() != (phone == Locale.GERMANY); i++) Thread.sleep(10);
                assertEquals(phone == Locale.GERMANY, spoken());
            }
        } finally { Locale.setDefault(was); }
        assertTrue(asked.await(1, TimeUnit.SECONDS));
    }

    private boolean spoken() {
        return info("Dark mode").getContentDescription() instanceof Spanned words && words.getSpans(0, words.length(), LocaleSpan.class)[0].getLocale().equals(Locale.ENGLISH);
    }

    @Test
    public void aMenuOpensAndClosesAndStandsAlone() {
        assertTrue(act(find("Notices"), CLICK));
        int button = find("Menu");
        assertTrue(offers(info("Menu"), AccessibilityAction.ACTION_EXPAND));
        assertFalse(offers(info("Menu"), AccessibilityAction.ACTION_COLLAPSE));
        assertFalse(act(button, AccessibilityNodeInfo.ACTION_COLLAPSE));
        events.clear();
        assertTrue(act(button, AccessibilityNodeInfo.ACTION_EXPAND));
        assertEquals("Menu", title());
        assertEquals(1, told(AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE).size());
        assertEquals(6, info("Archive").getCollectionItemInfo().getRowIndex() + 3);
        assertEquals("android.widget.RadioButton", info("By name").getClassName());
        assertTrue(info("By name").isChecked());
        assertEquals("android.widget.Button", info("Refresh").getClassName());
        assertEquals(0, find("Lose the connection"));
        act(find("By name"), CLICK);
        assertEquals("Notices", title());
        assertEquals(button, find("Menu"));
        // What a choice in it brings is said.
        act(button, CLICK);
        events.clear();
        act(find("Archive"), CLICK);
        assertTrue(announced("Note archived"));
    }

    @Test
    public void aTabIsCalledOne() {
        act(find("Lists"), CLICK);
        assertEquals("Tab", info("People").getExtras().getCharSequence("AccessibilityNodeInfo.roleDescription"));
        assertNull(info("Grid").getExtras().getCharSequence("AccessibilityNodeInfo.roleDescription"));
    }

    @Test
    public void whatOpensSaysSoAfterATap() {
        act(find("Lists"), CLICK);
        act(find("More details"), READ);
        events.clear();
        act(find("More details"), CLICK);
        assertEquals(1, told(16384).size());
        assertTrue(offers(info("More details"), AccessibilityAction.ACTION_COLLAPSE));
    }

    @Test
    public void aHeadingThatIsAButtonIsSaidOnce() {
        act(find("Lists"), CLICK);
        int found = 0;
        for (int number : all()) {
            AccessibilityNodeInfo one = reader.createAccessibilityNodeInfo(number);
            if (!"Older".contentEquals(String.valueOf(one.getContentDescription())) && !"Older".contentEquals(String.valueOf(one.getText()))) continue;
            if (one.isImportantForAccessibility()) { found++; assertTrue(one.isHeading() && one.isClickable()); }
        }
        assertEquals(1, found);
        assertFalse(info("More details").isHeading());
    }

    @Test
    public void whatMovesToAnotherPlaceStaysTheSame() {
        act(find("Notices"), CLICK);
        int check = find("Check");
        act(check, READ);
        events.clear();
        act(check, CLICK);
        assertEquals(check, reading());
        assertFalse(events.stream().anyMatch(e -> e.getEventType() == AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED));
        assertEquals(check, find("Check"));
    }

    @Test
    public void aHandleSaysItsPlace() {
        act(find("Gestures"), CLICK);
        String first = null;
        for (int number : all()) {
            CharSequence name = reader.createAccessibilityNodeInfo(number).getContentDescription();
            if (first == null && name != null && name.toString().startsWith("Move ")) first = name.toString();
        }
        assertEquals("1", info(first).getStateDescription().toString());
        act(find(first), READ);
        events.clear();
        act(find(first), BACK);
        assertEquals("2", info(first).getStateDescription().toString());
        assertEquals(1, told(AccessibilityEvent.CONTENT_CHANGE_TYPE_STATE_DESCRIPTION).size());
    }

    @Test
    public void aFieldSaysThatItIsNeededAndWhatIsWrong() {
        act(find("Notices"), CLICK);
        assertFalse(info("Email").isContentInvalid());
        assertNull(info("Email").getError());
        events.clear();
        assertTrue(act(find("Check"), CLICK));
        assertTrue(info("Email").isContentInvalid());
        assertEquals("The @ is missing here.", info("Email").getError().toString());
        assertTrue(announced("The @ is missing here."));
    }

    @Test
    public void whatCannotWaitIsSaidAtOnce() {
        act(find("Notices"), CLICK);
        events.clear();
        act(find("Archive"), CLICK);
        assertTrue(announced("Note archived"));
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_POLITE, info("Note archived").getLiveRegion());
        events.clear();
        // The app takes it away after four seconds, so only one frame may pass.
        reader.performAction(find("Lose the connection"), CLICK, null);
        now += 100;
        org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofSeconds(1));
        reader.frame(draw(app, now));
        assertTrue(announced("No connection"));
        assertEquals(View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE, info("No connection").getLiveRegion());
    }

    @Test
    public void whatComesWithAPageIsNoNews() {
        act(find("Lists"), CLICK);
        events.clear();
        act(find("Notices"), CLICK);
        assertFalse(events.stream().anyMatch(e -> e.getContentChangeTypes() == AccessibilityEvent.CONTENT_CHANGE_TYPE_TEXT));
    }

    @Test
    public void aSwipedRowOffersItsButtonAsAnAction() {
        act(find("Gestures"), CLICK);
        AccessibilityNodeInfo row = info("Invoice");
        assertEquals(List.of("Delete"), own(row));
        int delete = 0;
        for (AccessibilityAction one : row.getActionList()) if ("Delete".contentEquals(one.getLabel() == null ? "" : one.getLabel())) delete = one.getId();
        // Android's own numbers lie below.
        assertTrue(delete > 0x0fffffff);
        assertTrue(act(find("Invoice"), delete));
        assertEquals(0, find("Invoice"));
        assertEquals(List.of("Delete"), own(info("Invitation")));
        assertFalse(act(find("Invitation"), delete));
    }

    @Test
    public void aMenuStartsAtItsFirstLineEachTime() {
        act(find("Notices"), CLICK);
        String page = title();
        Set<String> names = new HashSet<>();
        for (int i = 0; i < 12; i++) {
            act(find("Menu"), CLICK);
            // A service knows its place by the name, so each time has one of its own that sounds the same.
            assertEquals("Menu", title().trim());
            assertEquals(title(), window.getTitle().toString());
            assertTrue(names.add(title()));
            act(find("Archive"), CLICK);
            // A page that comes back is no new one.
            assertEquals(page, title());
        }
        for (int i = 0; i < 40; i++) {
            act(find("Menu"), CLICK);
            act(find("Archive"), CLICK);
            names.add(title());
        }
        for (String name : names) assertTrue(name.length() <= 20);
    }

    @Test
    public void aServiceThatStartsLateHearsTheNameOfThePage() {
        act(find("Notices"), CLICK);
        shadowOf(manager).setTouchExplorationEnabled(false);
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1));
        for (Runnable comes : List.<Runnable>of(() -> shadowOf(manager).setTouchExplorationEnabled(true), reader::front)) {
            events.clear();
            comes.run();
            // Android says the name of the window first.
            assertEquals(0, events.size());
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(1));
            assertEquals(1, events.size());
            assertEquals(AccessibilityEvent.CONTENT_CHANGE_TYPE_PANE_TITLE, events.get(0).getContentChangeTypes());
            assertEquals("[Notices]", events.get(0).getText().toString());
        }
    }

    @Test
    public void theWindowHasTheNameOfThePage() {
        act(find("Notices"), CLICK);
        assertEquals("Notices", window.getTitle().toString());
        act(find("Menu"), CLICK);
        assertEquals("Menu", window.getTitle().toString());
        act(find("By name"), CLICK);
        assertEquals("Notices", window.getTitle().toString());
    }

    @Test
    public void bothEndsOfAStretchHaveAPlaceAndSayWhatTheyStandFor() {
        act(find("Grid"), CLICK);
        String said = info("Lowest price").getStateDescription().toString();
        assertTrue(said, said.matches("\\d+ €"));
        act(find("Lowest price"), AccessibilityAction.ACTION_SHOW_ON_SCREEN.getId());
        Rect low = new Rect(), high = new Rect();
        info("Lowest price").getBoundsInScreen(low);
        info("Highest price").getBoundsInScreen(high);
        assertTrue(low + " " + high, !low.isEmpty() && !high.isEmpty() && low.right <= high.left);
    }

    @Test
    public void aTableTellsTheColumnOfACell() {
        act(find("Grid"), CLICK);
        int first = find("Bread");
        assertTrue(first != 0);
        AccessibilityNodeInfo cell = reader.createAccessibilityNodeInfo(first), head = reader.createAccessibilityNodeInfo(parent(find("Amount")));
        assertEquals("android.widget.TextView", cell.getClassName());
        assertEquals(0, cell.getCollectionItemInfo().getColumnIndex());
        assertTrue(cell.getCollectionItemInfo().getRowIndex() > 0);
        assertEquals(1, head.getCollectionItemInfo().getColumnIndex());
        assertEquals(0, head.getCollectionItemInfo().getRowIndex());
        assertTrue(head.isHeading());
        // A service only looks at cells that lie in the table itself.
        int table = parent(first);
        assertEquals("Item", cell.getCollectionItemInfo().getColumnTitle());
        AccessibilityNodeInfo.CollectionInfo all = reader.createAccessibilityNodeInfo(table).getCollectionInfo();
        assertEquals(5, all.getRowCount());
        assertEquals(3, all.getColumnCount());
        assertEquals("↑", info("Item").getStateDescription().toString());
        assertNull(info("Amount").getStateDescription());
        act(find("Item"), READ);
        events.clear();
        act(find("Item"), CLICK);
        assertEquals("↓", info("Item").getStateDescription().toString());
        // A service says the words of the event.
        assertEquals(List.of("↓"), told(AccessibilityEvent.CONTENT_CHANGE_TYPE_STATE_DESCRIPTION).get(0).getText());
    }
}
