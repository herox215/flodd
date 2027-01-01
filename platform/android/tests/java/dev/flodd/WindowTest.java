package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.res.AssetManager;
import android.content.res.Configuration;
import android.graphics.Rect;
import android.os.Looper;
import android.os.SystemClock;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.SurfaceHolder;
import android.view.View;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeProvider;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowChoreographer;

/** The whole view with the tasks example behind it, in a window whose pixels window.c keeps. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, qualifiers = "xhdpi")
public class WindowTest {
    /** An activity that finds the fonts of the app. */
    public static final class Window extends Activity {
        @Override
        public AssetManager getAssets() {
            AssetManager assets = mock(AssetManager.class);
            try {
                when(assets.open("fonts")).thenAnswer(call -> Files.newInputStream(Path.of(System.getProperty("fonts"), "WorkSans.fonts")));
                when(assets.list("pictures")).thenReturn(new String[0]);
            } catch (java.io.IOException e) { throw new AssertionError(e); }
            return assets;
        }
    }

    private final Window activity = Robolectric.buildActivity(Window.class).setup().get();
    private final SurfaceHolder holder = mock(SurfaceHolder.class);
    private final int[] corner = new int[2];
    private FloddView view;

    @Before
    public void start() {
        ShadowChoreographer.setFrameDelay(Duration.ofMillis(16));
        when(holder.getSurface()).thenReturn(mock(Surface.class));
        FloddView.start(activity);
        view = new FloddView(activity, false);
        activity.setContentView(view);
        view.layout(0, 0, 800, 1600);
        view.surfaceChanged(holder, 0, 800, 1600);
        assertTrue(view.host() != 0);
        for (int i = 0; i < 100 && find("Connect the hosts for iOS and Android") == null; i++) frame(); // the app starts empty until storage answers
        frames();
    }

    @After public void close() { view.close(); }

    private void frame() {
        try { Thread.sleep(2); } catch (InterruptedException e) { throw new AssertionError(e); }
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(16));
    }

    /** Long enough for every animation of the app. */
    private void frames() { for (int i = 0; i < 40; i++) frame(); }

    /** Where the first element with this name lies in the window, in pixels. */
    private Rect find(String name) {
        AccessibilityNodeProvider all = view.getAccessibilityNodeProvider();
        view.getLocationOnScreen(corner);
        return find(all, all.createAccessibilityNodeInfo(View.NO_ID), name);
    }

    private Rect find(AccessibilityNodeProvider all, AccessibilityNodeInfo in, String name) {
        for (int i = 0; i < in.getChildCount(); i++) {
            AccessibilityNodeInfo one;
            try { one = all.createAccessibilityNodeInfo((int) ((long) AccessibilityNodeInfo.class.getMethod("getSourceNodeId").invoke(in.getChild(i)) >> 32)); }
            catch (ReflectiveOperationException e) { throw new AssertionError(e); }
            Rect box = new Rect();
            one.getBoundsInScreen(box);
            box.offset(-corner[0], -corner[1]);
            if (name.contentEquals(String.valueOf(one.getContentDescription())) || name.contentEquals(String.valueOf(one.getText())) || name.contentEquals(String.valueOf(one.getHintText()))) return box;
            Rect inside = find(all, one, name);
            if (inside != null) return inside;
        }
        return null;
    }

    private void tap(String name) {
        Rect at = find(name);
        assertNotNull(name, at);
        for (int action : new int[] {MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) view.onTouchEvent(MotionEvent.obtain(SystemClock.uptimeMillis(), SystemClock.uptimeMillis(), action, at.exactCenterX(), at.exactCenterY(), 0));
        frames();
    }

    private String written() { return new String(Core.field(view.host(), new int[10]), StandardCharsets.UTF_8); }

    /** A key that gives `sign` on the keyboard of the person. */
    private void press(int code, int meta, int sign) {
        view.onKeyDown(code, new KeyEvent(0, 0, KeyEvent.ACTION_DOWN, code, 0, meta) { @Override public int getUnicodeChar(int held) { return sign; } });
    }

    @Test
    public void drawsAndTakesTouchesAndKeys() {
        assertEquals(9, colors());
        tap("New task");
        press(KeyEvent.KEYCODE_B, 0, 'b');
        press(KeyEvent.KEYCODE_C, 0, 'ц');
        assertEquals("bц", written());
        press(KeyEvent.KEYCODE_A, KeyEvent.META_CTRL_ON, 'ф');
        press(KeyEvent.KEYCODE_C, KeyEvent.META_CTRL_ON, 'ц');
        press(KeyEvent.KEYCODE_MOVE_END, 0, 0);
        press(KeyEvent.KEYCODE_V, KeyEvent.META_CTRL_ON, 'м');
        assertEquals("bцbц", written());
        activity.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("", "😀"));
        press(KeyEvent.KEYCODE_PASTE, 0, 0);
        press(KeyEvent.KEYCODE_DEL, 0, 0);
        press(KeyEvent.KEYCODE_DEL, 0, 0);
        assertEquals("bцb", written());
        press(KeyEvent.KEYCODE_ENTER, 0, 10);
        frames();
        assertNotNull(find("bцb"));
    }

    @Test
    public void putsAccentsOnLetters() {
        tap("New task");
        int acute = KeyCharacterMap.COMBINING_ACCENT | 0xb4;
        press(KeyEvent.KEYCODE_EQUALS, 0, acute);
        assertEquals("", written());
        press(KeyEvent.KEYCODE_E, 0, 'e');
        press(KeyEvent.KEYCODE_E, 0, 'e');
        assertEquals("ée", written());
        // A letter that takes none, and the accent alone.
        press(KeyEvent.KEYCODE_EQUALS, 0, acute);
        press(KeyEvent.KEYCODE_X, 0, 'x');
        press(KeyEvent.KEYCODE_EQUALS, 0, acute);
        press(KeyEvent.KEYCODE_SPACE, 0, ' ');
        assertEquals("ée´x´", written());
    }

    @Test
    public void followsTheKeyboardOnTheScreen() {
        tap("New task");
        InputConnection keys = view.onCreateInputConnection(new EditorInfo());
        keys.setComposingText("Bro", 1);
        keys.setComposingText("Brot", 1);
        assertEquals("Brot", written());
        keys.commitText("Brot ", 1);
        keys.commitText("😀", 1);
        keys.deleteSurroundingText(2, 0);
        keys.beginBatchEdit();
        keys.setComposingRegion(0, 4);
        keys.commitText("Milch", 1);
        keys.endBatchEdit();
        assertEquals("Milch ", written());
        assertEquals("Milch ", keys.getTextBeforeCursor(20, 0) + "" + keys.getTextAfterCursor(20, 0));
    }

    /** As when a phone unfolds, and its larger screen is less dense. */
    @Test
    public void keepsItsSizeOnAnotherScreen() {
        Rect before = find("New task");
        RuntimeEnvironment.setQualifiers("+mdpi");
        activity.getResources().getDisplayMetrics().density = 1;
        view.dispatchConfigurationChanged(activity.getResources().getConfiguration());
        frames();
        assertEquals(before.height() / 2f, find("New task").height(), 1);
        tap("New task");
        press(KeyEvent.KEYCODE_B, 0, 'b');
        assertEquals("b", written());
    }

    /** With "Bold text" in the settings of the phone. */
    @Test
    public void writesBoldForWhoAsksForIt() {
        Rect before = find("1 of 3 done");
        assertNotNull(before);
        Configuration now = new Configuration(activity.getResources().getConfiguration());
        now.fontWeightAdjustment = 300;
        view.dispatchConfigurationChanged(now);
        frames();
        assertNotEquals(before.width(), find("1 of 3 done").width());
    }

    /** For what goes by itself, such as a snackbar. */
    @Test
    public void givesTimeToWhoListens() {
        AccessibilityManager manager = activity.getSystemService(AccessibilityManager.class);
        assertFalse(FloddView.wantsTime(manager));
        shadowOf(manager).setTouchExplorationEnabled(true);
        assertTrue(FloddView.wantsTime(manager));
    }

    static native int colors();
}
