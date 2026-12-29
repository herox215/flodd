package dev.flodd;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;
import android.view.Choreographer;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.PointerIcon;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.ViewConfiguration;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.accessibility.AccessibilityNodeProvider;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** Passes touches, keys and window changes to the Flodd core and asks it for frames while something moves. */
final class FloddView extends SurfaceView implements SurfaceHolder.Callback, Choreographer.FrameCallback {
    /** A frame is asked for this much before its turn, or rounding makes Android keep it for the next one. */
    private static final long EARLY = 4_000_000;
    /** For so many frames a finger that rests keeps the picture coming, so that Android does not run out of frames in a movement. */
    private static final int REST = 30;

    private final float scale = getResources().getDisplayMetrics().density;
    private final FloddText text = new FloddText(this);
    private final boolean gpu;
    private long host;
    private Jobs jobs;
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
    private float left, top, right, bottom;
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
        getHolder().addCallback(this);
    }

    long host() { return host; }
    /** Null until the app is open. */
    Jobs jobs() { return jobs; }

    // Window

    @Override public void surfaceCreated(SurfaceHolder holder) { }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
        float w = width / scale, h = height / scale;
        if (host == 0) {
            if (!open(w, h)) return;
        } else {
            send(Core.RESIZE, 0, w, h, scale, now());
        }
        Core.surface(host, holder.getSurface(), gpu);
        ask();
    }

    private boolean open(float w, float h) {
        try {
            host = Core.open(asset("regular.ttf"), asset("bold.ttf"), w, h, scale);
            if (host == 0) return false;
            jobs = new Jobs((Activity) getContext(), host, new File(getContext().getFilesDir(), "flodd"), new Words(typeface("regular.ttf", 400), typeface("bold.ttf", 700)), this::ask);
            send(Core.SYSTEM_TEXT, 0, scale, 0, 0, now());
            jobs.run();
            for (String name : getContext().getAssets().list("pictures")) {
                if (!Core.picture(host, name.getBytes(StandardCharsets.UTF_8), asset("pictures/" + name))) Log.w("Flodd", name + " is not a picture");
            }
        } catch (IOException e) {
            Log.e("Flodd", "a file of the app is missing", e);
        }
        if (host == 0) return false;
        sendInsets();
        // The colour that the system makes from the wallpaper, or the person chose.
        if (Build.VERSION.SDK_INT >= 31) send(Core.AROUND, 0, getContext().getColor(android.R.color.system_accent1_600) & 0xffffff, 0, 0, now());
        reader = new Reader(this, host, scale, () -> { ask(); text.mirror(); });
        return true;
    }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        if (host != 0) Core.surface(host, null, gpu);
    }

    void pause() { send(Core.PAUSE, 0, 0, 0, 0, now()); }

    boolean back() { return key(Core.BACK, false); }

    /** `step` is 0 while the Back gesture is `far` on its way, from 0 to 1, then 1 when it is done or 2 when not. Answers whether a screen follows. */
    boolean swipeBack(int step, float far) { return send(Core.BACK_SWIPE, step, far, 0, 0, now()); }

    void close() {
        Choreographer.getInstance().removeFrameCallback(this);
        if (host == 0) return;
        if (reader != null) reader.close();
        reader = null;
        jobs.close();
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
        if (keyboard && keyboardSeen && !seen) key(Core.ESCAPE, false);
        keyboardSeen = keyboard && seen;
        return insets;
    }

    private void sendInsets() {
        send(Core.INSETS_START, 0, left / scale, top / scale, 0, now());
        send(Core.INSETS_END, 0, right / scale, bottom / scale, 0, now());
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
        frame(data.getFrameTimeNanos(), data.getPreferredFrameTimeline().getExpectedPresentationTimeNanos() - EARLY);
    }

    private void frame(long nanos, long showAt) {
        asked = false;
        if (host == 0) return;
        boolean again = finger && still < REST;
        int bits = Core.frame(host, nanos / 1e6, showAt, again);
        jobs.run();
        // Words come in a few rounds: measured, then drawn, and once more for rows that came into view.
        for (int round = 0; (bits & Core.AGAIN) != 0 && round < 8; round++) {
            bits = Core.frame(host, nanos / 1e6, showAt, again);
            jobs.run();
        }
        if ((bits & Core.AGAIN) != 0) ask();
        still = (bits & Core.CHANGED) != 0 ? 0 : still + 1;
        if ((bits & Core.ANIMATING) != 0 || again) ask();
        if (mouse && (bits & Core.CHANGED) != 0) hover();
        reader.frame(bits);
        colorBars(bits & (Core.DARK_TOP | Core.DARK_BOTTOM));
        if ((bits & Core.EDITED) != 0) text.mirror();
        boolean wanted = (bits & Core.KEYBOARD) != 0;
        if (wanted == keyboard) return;
        keyboard = wanted;
        if (wanted) text.show();
        else text.hide();
    }

    // Screen readers

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() { return reader; }

    @Override
    public boolean dispatchHoverEvent(MotionEvent e) { return reader != null && reader.hover(e) || super.dispatchHoverEvent(e); }

    /** Gives the system bars light symbols on a dark edge and dark symbols on a light one. */
    @SuppressWarnings("deprecation") // for Android 10 and older
    private void colorBars(int now) {
        if (now == dark) return;
        dark = now;
        boolean top = (now & Core.DARK_TOP) == 0, bottom = (now & Core.DARK_BOTTOM) == 0;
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
        int bits = Core.event(host, kind, id, a, b, c, time);
        jobs.run();
        ask();
        if (kind != Core.MOVE) text.mirror();
        if ((bits & (Core.COPY | Core.PASTE)) != 0) clipboard(bits);
        return (bits & Core.USED) != 0;
    }

    boolean key(int key, boolean shift) { return send(Core.KEY, 0, key, shift ? 1 : 0, 0, now()); }

    private void clipboard(int bits) {
        ClipboardManager clipboard = getContext().getSystemService(ClipboardManager.class);
        if ((bits & Core.COPY) != 0) {
            byte[] utf8 = Core.copied(host);
            if (utf8 != null) clipboard.setPrimaryClip(ClipData.newPlainText("", new String(utf8, StandardCharsets.UTF_8)));
        }
        if ((bits & Core.PASTE) != 0) {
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
            case MotionEvent.ACTION_POINTER_DOWN: pointer(Core.DOWN, e, e.getActionIndex()); return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_POINTER_UP: pointer(Core.UP, e, e.getActionIndex()); return true;
            case MotionEvent.ACTION_MOVE:
            case MotionEvent.ACTION_CANCEL:
                for (int i = 0; i < e.getPointerCount(); i++) pointer(action == MotionEvent.ACTION_MOVE ? Core.MOVE : Core.CANCEL, e, i);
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
        int bits = Core.event(host, Core.HOVER, 0, mouseX, mouseY, 0, now());
        if ((bits & Core.USED) != 0) ask();
        int now = (bits & Core.HAND) != 0 ? PointerIcon.TYPE_HAND : (bits & Core.BEAM) != 0 ? PointerIcon.TYPE_TEXT : PointerIcon.TYPE_ARROW;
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
        if (way != 0) send(Core.WHEEL, side, e.getX() / scale, e.getY() / scale, way / scale, e.getEventTime());
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent e) {
        int key = keyOf(code, e.isCtrlPressed(), e.isShiftPressed());
        if (key >= 0) return key(key, e.isShiftPressed()) || super.onKeyDown(code, e);
        int c = e.getUnicodeChar();
        if (c < 32 || !text.open() || e.isCtrlPressed()) return super.onKeyDown(code, e);
        text.insert(new String(Character.toChars(c)));
        return true;
    }

    private static int keyOf(int code, boolean ctrl, boolean shift) {
        switch (code) {
            case KeyEvent.KEYCODE_DEL: return Core.BACKSPACE;
            case KeyEvent.KEYCODE_FORWARD_DEL: return Core.DELETE;
            case KeyEvent.KEYCODE_DPAD_LEFT: return ctrl ? Core.WORD_LEFT : Core.LEFT;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return ctrl ? Core.WORD_RIGHT : Core.RIGHT;
            case KeyEvent.KEYCODE_DPAD_UP: return Core.LINE_UP;
            case KeyEvent.KEYCODE_DPAD_DOWN: return Core.LINE_DOWN;
            case KeyEvent.KEYCODE_MOVE_HOME: return ctrl ? Core.TOP : Core.HOME;
            case KeyEvent.KEYCODE_MOVE_END: return ctrl ? Core.BOTTOM : Core.END;
            case KeyEvent.KEYCODE_ENTER: return Core.ENTER;
            case KeyEvent.KEYCODE_ESCAPE: return Core.ESCAPE;
            case KeyEvent.KEYCODE_CUT: return Core.CUT_KEY;
            case KeyEvent.KEYCODE_COPY: return Core.COPY_KEY;
            case KeyEvent.KEYCODE_PASTE: return Core.PASTE_KEY;
            case KeyEvent.KEYCODE_A: return ctrl ? Core.SELECT_ALL : -1;
            case KeyEvent.KEYCODE_C: return ctrl ? Core.COPY_KEY : -1;
            case KeyEvent.KEYCODE_X: return ctrl ? Core.CUT_KEY : -1;
            case KeyEvent.KEYCODE_V: return ctrl ? Core.PASTE_KEY : -1;
            case KeyEvent.KEYCODE_Z: return !ctrl ? -1 : shift ? Core.REDO : Core.UNDO;
            case KeyEvent.KEYCODE_Y: return ctrl ? Core.REDO : -1;
            default: return -1;
        }
    }

    @Override public boolean onCheckIsTextEditor() { return text.open(); }

    @Override public InputConnection onCreateInputConnection(EditorInfo info) { return text.connect(info); }

    /** One of the app's fonts, with those of Android behind it. */
    private Typeface typeface(String name, int weight) {
        return new Typeface.Builder(getContext().getAssets(), name).setWeight(weight).build();
    }

    private byte[] asset(String name) throws IOException {
        try (InputStream in = getContext().getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return out.toByteArray();
        }
    }
}
