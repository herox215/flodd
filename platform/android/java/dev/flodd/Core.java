package dev.flodd;

import android.view.Surface;

/** The functions of host.c, and the numbers of packages/flodd/embed.blood. All calls come from the main thread. */
final class Core {
    static { System.loadLibrary("flodd_host"); }

    /** Starts the graphics driver, on a thread of its own. */
    static native void prepare();

    // Events
    static final int DOWN = 1, MOVE = 2, UP = 3, CANCEL = 4, WHEEL = 5, KEY = 6, RESIZE = 7, INSETS_START = 8, INSETS_END = 9, PAUSE = 10, SYSTEM_TEXT = 11, HOVER = 12, AROUND = 13, BACK_SWIPE = 14;
    /** The id of AROUND. */
    static final int DARK = 4, STILL = 8, CONTRAST = 16, BOLD = 64, SLOW = 256;
    // Keys
    static final int BACKSPACE = 0, DELETE = 1, LEFT = 2, RIGHT = 3, HOME = 4, END = 5, ENTER = 6, ESCAPE = 7, BACK = 8,
            SELECT_ALL = 9, COPY_KEY = 10, CUT_KEY = 11, PASTE_KEY = 12, WORD_LEFT = 13, WORD_RIGHT = 14,
            LINE_UP = 15, LINE_DOWN = 16, TOP = 17, BOTTOM = 18, UNDO = 19, REDO = 20;
    // Bits an event answers
    static final int USED = 1, COPY = 2, PASTE = 4, HAND = 16, BEAM = 32;
    // Bits a frame answers
    static final int CHANGED = 1, ANIMATING = 2, KEYBOARD = 4, EDITED = 8, DARK_TOP = 16, DARK_BOTTOM = 32, AGAIN = 64;

    /** Answers a handle for the other calls, or 0. */
    static native long open(byte[] fonts, float w, float h, float scale);
    static native void close(long host);
    static native boolean picture(long host, byte[] name, byte[] picture);
    /** `surface` is null when the window goes away. */
    static native void surface(long host, Surface surface, boolean gpu);
    /** Gives back the memory of the graphics driver while there is no window. */
    static native void forget(long host);
    /** Marks a part of the window, in pixels, with a frame `line` thick; none with 0. */
    static native void ring(long host, int left, int top, int right, int bottom, int line);
    static native int event(long host, int kind, int id, float a, float b, float c, double time);
    /** `showAt` is when the frame shall be on the screen, 0 for as soon as possible. `again` shows the last one if nothing changed. */
    static native int frame(long host, double now, long showAt, boolean again);
    /** How long one of the last frames took the graphics chip, in nanoseconds, with the time in which it waited for the display, or 0. */
    static native long busy(long host);

    /** The same without that time. Only in an app with code of its own. */
    static native long work(long host);
    /** `at` receives anchor, caret, preview start and end, caret x, y and height, the field's number, 0 for none,
     * 1 for a field with several lines, and what the field is for. */
    static native byte[] field(long host, int[] at);
    /** `at` holds from, to, anchor, caret, preview start and end, and the field's number. */
    static native void edit(long host, byte[] utf8, int[] at);
    static native byte[] copied(long host);

    private Core() { }
}
