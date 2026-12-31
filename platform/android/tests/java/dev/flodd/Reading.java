package dev.flodd;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.graphics.Rect;
import android.os.Bundle;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.FrameLayout;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.robolectric.RuntimeEnvironment;

/** Opens the example of the library that the test loads, with Reader.java over it, and asks and acts as a screen reader does. */
abstract class Reading {
    static final int CLICK = AccessibilityNodeInfo.ACTION_CLICK, READ = AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS;
    static final int ON = AccessibilityNodeInfo.ACTION_SCROLL_FORWARD, BACK = AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD;
    static final float SCALE = 2;

    final List<AccessibilityEvent> events = new ArrayList<>();
    AccessibilityManager manager;
    View view;
    Reader reader;
    long app;
    double now;
    Rect marked = new Rect();
    /** Does what FloddText does, without a keyboard. */
    final Reader.Typing typing = new Reader.Typing() {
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
        @Override public boolean key(int key) { return (Reading.key(app, key) & Core.USED) != 0; }
    };

    /** Opens the app of the library and shows its first frame. */
    void open() throws Exception {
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
    }

    void frame() {
        for (int i = 0; i < 3; i++) {
            now += 1000;
            // Longer than the reader's pause.
            org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofSeconds(1));
            reader.frame(draw(app, now));
        }
    }

    boolean act(int number, int action) { return act(number, action, null); }

    boolean act(int number, int action, Bundle arguments) {
        boolean done = reader.performAction(number, action, arguments);
        frame();
        return done;
    }

    /** All elements in the order that a service walks through them. */
    void walk(AccessibilityNodeInfo info, List<Integer> out) {
        for (int i = 0; i < info.getChildCount(); i++) {
            int number = numberOf(info.getChild(i));
            out.add(number);
            AccessibilityNodeInfo child = reader.createAccessibilityNodeInfo(number);
            assertNotNull(child);
            walk(child, out);
        }
    }

    /** Android has no public way to ask for the number that a service would send. */
    static int numberOf(AccessibilityNodeInfo info) {
        try { return (int) ((long) AccessibilityNodeInfo.class.getMethod("getSourceNodeId").invoke(info) >> 32); }
        catch (ReflectiveOperationException e) { throw new AssertionError(e); }
    }

    List<Integer> all() {
        List<Integer> out = new ArrayList<>();
        walk(reader.createAccessibilityNodeInfo(View.NO_ID), out);
        return out;
    }

    int find(String name) {
        for (int number : all()) {
            AccessibilityNodeInfo info = reader.createAccessibilityNodeInfo(number);
            if (name.contentEquals(info.getContentDescription() == null ? "" : info.getContentDescription())) return number;
            if (name.contentEquals(info.getHintText() == null ? "" : info.getHintText())) return number;
            if (name.contentEquals(info.getText() == null ? "" : info.getText())) return number;
        }
        return 0;
    }

    AccessibilityNodeInfo info(String name) { return reader.createAccessibilityNodeInfo(find(name)); }

    static native long open(float w, float h, float scale, byte[] fonts);
    static native int draw(long app, double now);
    static native void field(long app, int[] at);
    static native void edit(long app, byte[] utf8, int[] at);
    static native int key(long app, int key);
    static native String copied(long app);
    static native void type(long app, byte[] utf8);
}
