package dev.flodd;

import static dev.flodd.Numbers.*;

import android.animation.ValueAnimator;
import android.annotation.TargetApi;
import android.app.Activity;
import android.app.UiModeManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.res.AssetManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.graphics.Rect;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.util.SparseArray;
import android.view.Choreographer;
import android.view.InputDevice;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.PointerIcon;
import android.view.SurfaceHolder;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewStructure;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeProvider;
import android.view.autofill.AutofillValue;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Passes touches, keys and window changes to the Flodd core and asks it for frames while something moves. */
final class FloddView extends View implements SurfaceHolder.Callback2, Choreographer.FrameCallback {
    /** A frame is asked for this much before its turn, or rounding makes Android keep it for the next one. */
    private static final long EARLY = 4_000_000;
    /** For so many frames a finger that rests keeps the picture coming, so that Android does not run out of frames in a movement. */
    private static final int REST = 30;

    /** Changes when a phone unfolds, or the person chooses another size for everything on the screen. */
    private float scale = getResources().getDisplayMetrics().density;
    private final FloddText text = Has.TEXTS ? new FloddText(this) : null;
    private final boolean gpu;
    private long host;
    private Jobs jobs;
    private Pace pace;
    /** For TalkBack; null until the app is open. */
    private Reader reader;
    /** `keyboard` is what the core wants, `keyboardSeen` whether Android has shown it since. */
    private boolean asked, keyboard, keyboardSeen;
    /** Android 13 and newer: the frame callback that also says when the frame will be seen. */
    private final Choreographer.VsyncCallback paced = Build.VERSION.SDK_INT >= 33 ? this::frame : null;
    /** `still` counts the frames since the picture changed. */
    private boolean finger;
    private int still;
    /** Where the mouse is without a pressed button, while `mouse`. What lies there also changes when the page moves under it. */
    private boolean mouse;
    private float mouseX, mouseY;
    private int look = PointerIcon.TYPE_ARROW;
    /** The sign of a key such as ´ that waits for its letter, or 0. */
    private int accent;
    private float left, top, right, bottom;
    /** Of the window, in pixels, as the core knows it. */
    private int width, height;
    /** Which system bars lie on something dark, as bits of the core; -1 before the first frame. */
    private int dark = -1;

    /** Without `gpu` the core draws every pixel itself, which also happens when the GPU can't be used. */
    FloddView(Context context, boolean gpu) {
        super(context);
        this.gpu = gpu;
        setFocusable(true);
        setFocusableInTouchMode(true);
        // Android would darken the whole app after a key, because this one view has the focus. The app marks its own fields.
        setDefaultFocusHighlightEnabled(false);
        if (Has.FILL) setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_YES);
    }

    // Start

    /** Starts the graphics driver and reads the fonts, while Android opens the window. The app itself opens on the main thread,
     * because the core knows it only on the thread that opened it. */
    private static final class Start extends Thread {
        private final AssetManager assets;
        private byte[] fonts;

        Start(AssetManager assets) { this.assets = assets; }

        @Override
        public void run() {
            Core.prepare();
            try {
                fonts = asset(assets, "fonts");
            } catch (IOException e) {
                Log.e("Flodd", "the fonts of the app are missing", e);
            }
        }
    }

    private static Start start;

    /** Call it as early as possible, before the view is made. */
    static void start(Context context) {
        if (start != null) return; // the last activity never got a window
        start = new Start(context.getAssets());
        start.start();
    }

    long host() { return host; }
    /** Runs once the app is open, before its first frame. */
    Runnable opened;
    /** Null until the app is open. */
    Jobs jobs() { return jobs; }

    // Window

    @Override public void surfaceCreated(SurfaceHolder holder) { }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
        if (host == 0) {
            if (!open(width / scale, height / scale)) return;
        } else if (width != this.width || height != this.height) send(Event.RESIZE, 0, width / scale, height / scale, scale, now());
        this.width = width;
        this.height = height;
        Core.surface(host, holder.getSurface(), gpu);
        ask();
    }

    private boolean open(float w, float h) {
        if (start == null) return false;
        AssetManager assets = getContext().getAssets();
        try {
            start.join();
            if (start.fonts == null) return false;
            host = Core.open(start.fonts, w, h, scale);
            start = null;
            if (host == 0) return false;
            for (String name : assets.list("pictures")) {
                if (!Core.picture(host, name.getBytes(StandardCharsets.UTF_8), asset(assets, "pictures/" + name))) Log.w("Flodd", name + " is not a picture");
            }
        } catch (InterruptedException e) {
            return false;
        } catch (IOException e) {
            Log.e("Flodd", "a picture of the app is missing", e);
        }
        pace = new Pace(getContext());
        jobs = new Jobs((Activity) getContext(), host, new File(getContext().getFilesDir(), "flodd"), new Words(), this::ask);
        send(Event.SYSTEM_TEXT, 0, scale, 0, 0, now());
        jobs.run();
        sendInsets();
        tellAround(getResources().getConfiguration());
        reader = new Reader(this, host, scale, () -> { ask(); mirror(); }, this::mark, text);
        if (Has.LINGER) reader.around = () -> tellAround(getResources().getConfiguration());
        if (opened != null) opened.run();
        return true;
    }

    /** What the person chose for the phone. */
    private void tellAround(Configuration c) {
        // The colour that the system makes from the wallpaper, or the person chose.
        int accent = Build.VERSION.SDK_INT >= 31 ? getContext().getColor(android.R.color.system_accent1_600) & 0xffffff : -1;
        int is = ((c.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES ? Around.DARK : 0) | (ValueAnimator.areAnimatorsEnabled() ? 0 : Around.STILL)
            | (Has.CONTRAST && wantsContrast(getContext()) ? Around.CONTRAST : 0) | (Build.VERSION.SDK_INT >= 31 && c.fontWeightAdjustment >= 300 && c.fontWeightAdjustment <= 1000 ? Around.BOLD_TEXT : 0)
            | (Has.LINGER && wantsTime(getContext().getSystemService(AccessibilityManager.class)) ? Around.SLOW : 0);
        Locale own = c.getLocales().get(0);
        send(Event.AROUND, is, accent, c.fontScale, letters(own.getLanguage()) << 10 | letters(own.getCountry()), now());
    }

    /** Whether the person listens to the screen, or asked the system for more time. */
    static boolean wantsTime(AccessibilityManager manager) {
        return manager.isTouchExplorationEnabled() || Build.VERSION.SDK_INT >= 29 && manager.getRecommendedTimeoutMillis(1000, AccessibilityManager.FLAG_CONTENT_CONTROLS) > 1000;
    }

    /** Whether the person asked for more contrast: with the level that Android 14 has, or for all texts. */
    static boolean wantsContrast(Context context) {
        if (Build.VERSION.SDK_INT >= 34 && context.getSystemService(UiModeManager.class).getContrast() >= 0.5f) return true;
        // Without a public name before Android 16, but every app may read it.
        try { return Settings.Secure.getInt(context.getContentResolver(), "high_text_contrast_enabled", 0) == 1; } catch (SecurityException e) { return false; }
    }

    /** Two letters as ten bits, and 0 for anything else, see embed.blood. */
    private static int letters(String two) { return two.length() == 2 && two.charAt(0) > '9' ? (two.charAt(0) & 31) << 5 | two.charAt(1) & 31 : 0; }

    /** The person may come from the settings, and not all of them tell when they change. */
    @Override
    public void onWindowFocusChanged(boolean front) {
        super.onWindowFocusChanged(front);
        if (front && reader != null) reader.front();
        if ((Has.CONTRAST || Has.LINGER) && front && host != 0) tellAround(getResources().getConfiguration());
    }

    @Override
    protected void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        float before = scale;
        scale = getResources().getDisplayMetrics().density;
        if (host == 0) return;
        if (scale != before) {
            reader.scale = scale;
            send(Event.SYSTEM_TEXT, 0, scale, 0, 0, now());
            send(Event.RESIZE, 0, width / scale, height / scale, scale, now());
            sendInsets();
        }
        tellAround(now);
    }

    /** The window shows when this returns, so the first frame does not wait for its turn. */
    @Override public void surfaceRedrawNeeded(SurfaceHolder holder) { draw(System.nanoTime(), 0, true); }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        if (host != 0) Core.surface(host, null, gpu);
    }

    /** The app is in the background and Android needs the memory. */
    void forget() { if (host != 0) Core.forget(host); }

    /** Shows what TalkBack reads, or nothing for an empty box. */
    private void mark(Rect box) {
        Core.ring(host, box.left, box.top, box.right, box.bottom, box.isEmpty() ? 0 : Math.round(3 * scale));
        ask();
    }

    void pause() { send(Event.PAUSE, 0, 0, 0, 0, now()); }

    boolean back() { return key(Key.BACK, false); }

    /** `step` is 0 while the Back gesture is `far` on its way, from 0 to 1, then 1 when it is done or 2 when not. Answers whether a screen follows. */
    boolean swipeBack(int step, float far) { return send(Event.BACK_SWIPE, step, far, 0, 0, now()); }

    void close() {
        Choreographer.getInstance().removeFrameCallback(this);
        if (host == 0) return;
        if (reader != null) reader.close();
        reader = null;
        jobs.close();
        pace.close();
        Core.close(host);
        host = 0;
    }

    @Override
    @SuppressWarnings("deprecation") // for Android 10 and older
    public WindowInsets onApplyWindowInsets(WindowInsets insets) {
        boolean seen;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            left = i.left; top = i.top; right = i.right; bottom = i.bottom;
            seen = insets.isVisible(WindowInsets.Type.ime());
        } else {
            left = insets.getSystemWindowInsetLeft(); top = insets.getSystemWindowInsetTop();
            right = insets.getSystemWindowInsetRight(); bottom = insets.getSystemWindowInsetBottom();
            seen = bottom > insets.getStableInsetBottom();
        }
        sendInsets();
        // The person closed the keyboard, so the field gives up the focus. A tap on it opens both again.
        if (keyboard && keyboardSeen && !seen) key(Key.ESCAPE, false);
        keyboardSeen = keyboard && seen;
        return insets;
    }

    private void sendInsets() {
        send(Event.INSETS_START, 0, left / scale, top / scale, 0, now());
        send(Event.INSETS_END, 0, right / scale, bottom / scale, 0, now());
    }

    // Frames

    void ask() {
        if (asked || host == 0) return;
        asked = true;
        if (Build.VERSION.SDK_INT >= 33) Choreographer.getInstance().postVsyncCallback(paced);
        else Choreographer.getInstance().postFrameCallback(this);
    }

    @Override public void doFrame(long nanos) { frame(nanos, 0); }

    /**
     * With a fixed time for every frame, all take the same way to the screen. Without one a pause of a single frame
     * leaves the GPU less than a millisecond, and frames come late from then on.
     */
    @TargetApi(33)
    private void frame(Choreographer.FrameData data) {
        if (host == 0) return;
        Choreographer.FrameTimeline own = data.getPreferredFrameTimeline();
        Choreographer.FrameTimeline[] all = data.getFrameTimelines();
        long now = data.getFrameTimeNanos(), show = own.getExpectedPresentationTimeNanos();
        long turn = all.length > 1 ? all[1].getExpectedPresentationTimeNanos() - all[0].getExpectedPresentationTimeNanos() : 16_666_667;
        show += pace.plan(now, own.getDeadlineNanos(), turn);
        pace.begin();
        frame(now, show - EARLY);
        pace.end();
        pace.done(Core.busy(host));
    }

    private void frame(long nanos, long showAt) {
        asked = false;
        draw(nanos, showAt, finger && still < REST);
    }

    /** `again` shows the last picture if nothing changed. */
    private void draw(long nanos, long showAt, boolean again) {
        if (host == 0) return;
        int bits = Core.frame(host, nanos / 1e6, showAt, again);
        jobs.run();
        // Words come in a few rounds: measured, then drawn, and once more for rows that came into view.
        for (int round = 0; (bits & Frame.AGAIN) != 0 && round < 8; round++) {
            bits = Core.frame(host, nanos / 1e6, showAt, again);
            jobs.run();
        }
        if ((bits & Frame.AGAIN) != 0) ask();
        still = (bits & Frame.CHANGED) != 0 ? 0 : still + 1;
        if ((bits & Frame.ANIMATING) != 0 || finger && again) ask();
        if (mouse && (bits & Frame.CHANGED) != 0) hover();
        reader.frame(bits);
        colorBars(bits & (Frame.DARK_TOP | Frame.DARK_BOTTOM));
        if ((bits & Frame.EDITED) != 0) mirror();
        if (!Has.TEXTS) return;
        boolean wanted = (bits & Frame.KEYBOARD) != 0;
        if (wanted == keyboard) return;
        keyboard = wanted;
        if (wanted) text.show();
        else text.hide();
    }

    // Screen readers

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() { return reader; }

    @Override
    public boolean dispatchHoverEvent(MotionEvent e) { return reader != null && reader.hover(e) || super.dispatchHoverEvent(e); }

    // Password managers

    @Override public void onProvideAutofillVirtualStructure(ViewStructure out, int flags) { if (Has.FILL && reader != null) reader.offer(out); }

    @Override public void autofill(SparseArray<AutofillValue> values) { if (Has.FILL && reader != null) reader.fill(values); }

    /** Gives the system bars light symbols on a dark edge and dark symbols on a light one. */
    @SuppressWarnings("deprecation") // for Android 10 and older
    private void colorBars(int now) {
        if (now == dark) return;
        dark = now;
        boolean top = (now & Frame.DARK_TOP) == 0, bottom = (now & Frame.DARK_BOTTOM) == 0;
        if (Build.VERSION.SDK_INT >= 30) {
            int status = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS, navigation = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindowInsetsController().setSystemBarsAppearance((top ? status : 0) | (bottom ? navigation : 0), status | navigation);
        } else {
            int others = getSystemUiVisibility() & ~(SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            setSystemUiVisibility(others | (top ? SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : 0) | (bottom ? SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
        }
    }

    // Events

    private static double now() { return SystemClock.uptimeMillis(); }

    /** Answers whether the app used the event. */
    private boolean send(int kind, int id, float a, float b, float c, double time) {
        if (host == 0) return false;
        pace.begin();
        int bits = Core.event(host, kind, id, a, b, c, time);
        jobs.run();
        pace.end();
        ask();
        if (kind != Event.MOVE) mirror();
        if (Has.TEXTS && (bits & (Answer.COPY | Answer.PASTE)) != 0) clipboard(bits);
        return (bits & Answer.USED) != 0;
    }

    private void mirror() {
        if (Has.TEXTS) text.mirror();
        if (Has.FILL && reader != null) reader.wrote();
    }

    /** Whether the person writes in a field. */
    private boolean writes() { return Has.TEXTS && text.open(); }

    boolean key(int key, boolean shift) { return send(Event.KEY, 0, key, shift ? 1 : 0, 0, now()); }

    private void clipboard(int bits) {
        ClipboardManager clipboard = getContext().getSystemService(ClipboardManager.class);
        if ((bits & Answer.COPY) != 0) {
            byte[] utf8 = Core.copied(host);
            if (utf8 != null) clipboard.setPrimaryClip(ClipData.newPlainText("", new String(utf8, StandardCharsets.UTF_8)));
        }
        if ((bits & Answer.PASTE) != 0) {
            ClipData clip = clipboard.getPrimaryClip();
            if (clip != null && clip.getItemCount() > 0) text.insert(clip.getItemAt(0).coerceToText(getContext()));
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        finger = action != MotionEvent.ACTION_UP && action != MotionEvent.ACTION_CANCEL;
        if (action == MotionEvent.ACTION_DOWN) still = 0;
        switch (action) {
            case MotionEvent.ACTION_DOWN:
            case MotionEvent.ACTION_POINTER_DOWN: pointer(Event.DOWN, e, e.getActionIndex()); return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_POINTER_UP: pointer(Event.UP, e, e.getActionIndex()); return true;
            case MotionEvent.ACTION_MOVE:
            case MotionEvent.ACTION_CANCEL:
                for (int i = 0; i < e.getPointerCount(); i++) pointer(action == MotionEvent.ACTION_MOVE ? Event.MOVE : Event.CANCEL, e, i);
                return true;
            default: return super.onTouchEvent(e);
        }
    }

    private void pointer(int kind, MotionEvent e, int i) {
        boolean mouse = e.getToolType(i) == MotionEvent.TOOL_TYPE_MOUSE;
        send(kind, e.getPointerId(i), e.getX(i) / scale, e.getY(i) / scale, mouse ? 1 : 0, e.getEventTime());
    }

    @Override
    public boolean onHoverEvent(MotionEvent e) {
        if (!e.isFromSource(InputDevice.SOURCE_MOUSE)) return super.onHoverEvent(e);
        mouse = e.getActionMasked() != MotionEvent.ACTION_HOVER_EXIT;
        mouseX = mouse ? e.getX() / scale : -1;
        mouseY = mouse ? e.getY() / scale : -1;
        hover();
        return true;
    }

    private void hover() {
        if (host == 0) return;
        int bits = Core.event(host, Event.HOVER, 0, mouseX, mouseY, 0, now());
        if ((bits & Answer.USED) != 0) ask();
        int now = (bits & Answer.HAND) != 0 ? PointerIcon.TYPE_HAND : (bits & Answer.BEAM) != 0 ? PointerIcon.TYPE_TEXT : PointerIcon.TYPE_ARROW;
        if (now == look) return;
        look = now;
        setPointerIcon(PointerIcon.getSystemIcon(getContext(), now));
    }

    @Override
    public boolean onGenericMotionEvent(MotionEvent e) {
        if (e.getActionMasked() != MotionEvent.ACTION_SCROLL) return super.onGenericMotionEvent(e);
        ViewConfiguration c = ViewConfiguration.get(getContext());
        wheel(e, 0, -e.getAxisValue(MotionEvent.AXIS_VSCROLL) * c.getScaledVerticalScrollFactor());
        wheel(e, 1, e.getAxisValue(MotionEvent.AXIS_HSCROLL) * c.getScaledHorizontalScrollFactor());
        return true;
    }

    /** `side` is 1 for a wheel that turns sideways. */
    private void wheel(MotionEvent e, int side, float way) {
        if (way != 0) send(Event.WHEEL, side, e.getX() / scale, e.getY() / scale, way / scale, e.getEventTime());
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent e) {
        if (Has.KEYS && jobs != null && jobs.shortcut(e, writes())) return true;
        int key = keyOf(code, e.isCtrlPressed(), e.isShiftPressed());
        if (key >= 0) { accent = 0; return key(key, e.isShiftPressed()) || super.onKeyDown(code, e); }
        int c = e.getUnicodeChar(), sign = c & KeyCharacterMap.COMBINING_ACCENT_MASK;
        if (sign < 32 || !writes() || e.isCtrlPressed()) return super.onKeyDown(code, e);
        if (sign != c && accent == 0) { accent = sign; return true; }
        int both = accent == 0 ? sign : KeyCharacterMap.getDeadChar(accent, sign);
        text.insert(both != 0 ? new String(Character.toChars(both)) : new StringBuilder().appendCodePoint(accent).appendCodePoint(sign));
        accent = 0;
        return true;
    }

    private static int keyOf(int code, boolean ctrl, boolean shift) {
        switch (code) {
            case KeyEvent.KEYCODE_DEL: return Key.BACKSPACE;
            case KeyEvent.KEYCODE_FORWARD_DEL: return Key.DELETE;
            case KeyEvent.KEYCODE_DPAD_LEFT: return ctrl ? Key.WORD_LEFT : Key.LEFT;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return ctrl ? Key.WORD_RIGHT : Key.RIGHT;
            case KeyEvent.KEYCODE_DPAD_UP: return Key.UP;
            case KeyEvent.KEYCODE_DPAD_DOWN: return Key.DOWN;
            case KeyEvent.KEYCODE_MOVE_HOME: return ctrl ? Key.TOP : Key.HOME;
            case KeyEvent.KEYCODE_MOVE_END: return ctrl ? Key.BOTTOM : Key.END;
            case KeyEvent.KEYCODE_ENTER: return Key.ENTER;
            case KeyEvent.KEYCODE_ESCAPE: return Key.ESCAPE;
            case KeyEvent.KEYCODE_CUT: return Key.CUT;
            case KeyEvent.KEYCODE_COPY: return Key.COPY;
            case KeyEvent.KEYCODE_PASTE: return Key.PASTE;
            case KeyEvent.KEYCODE_A: return ctrl ? Key.SELECT_ALL : -1;
            case KeyEvent.KEYCODE_C: return ctrl ? Key.COPY : -1;
            case KeyEvent.KEYCODE_X: return ctrl ? Key.CUT : -1;
            case KeyEvent.KEYCODE_V: return ctrl ? Key.PASTE : -1;
            case KeyEvent.KEYCODE_Z: return !ctrl ? -1 : shift ? Key.REDO : Key.UNDO;
            case KeyEvent.KEYCODE_Y: return ctrl ? Key.REDO : -1;
            default: return -1;
        }
    }

    @Override public boolean onCheckIsTextEditor() { return writes(); }

    @Override public InputConnection onCreateInputConnection(EditorInfo info) { return Has.TEXTS ? text.connect(info) : null; }

    private static byte[] asset(AssetManager assets, String name) throws IOException {
        try (InputStream in = assets.open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return out.toByteArray();
        }
    }
}
