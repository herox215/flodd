package dev.flodd;

import android.annotation.TargetApi;
import android.content.Context;
import android.os.Build;
import android.os.Debug;
import android.os.PerformanceHintManager;
import android.os.Process;

/**
 * Keeps pictures on time while something moves. Android hears how long each one took, and lets the processor run faster
 * before one comes late: by itself it only sees that the processor rests most of the time. When a picture still needs
 * more time than is left, all of them come a turn of the display later, which gives each a turn more and keeps them even.
 */
final class Pace {
    /** The part of a turn that the main thread should need at most. The rest is for the graphics chip and the system. */
    private static final float SHARE = 0.4f;
    /** So many pictures in a row have to come easily before they come sooner again, and only after a rest. */
    private static final int EASY = 120;
    /** The movement paused when no picture came for so long. */
    private static final long REST = 100_000_000;

    /** A PerformanceHintManager.Session, or null where the phone has none. */
    private Object session;
    private long target, turn = 16_666_667, due, last, began;
    private int easy, tight;
    private boolean later;
    /** Processor time since the last picture, with the touches that came before it. */
    private long used;

    Pace(Context context) {
        if (Build.VERSION.SDK_INT >= 33) open(context);
    }

    @TargetApi(33)
    private void open(Context context) {
        PerformanceHintManager hints = context.getSystemService(PerformanceHintManager.class);
        target = (long) (turn * SHARE);
        if (hints != null) session = hints.createHintSession(new int[] {Process.myTid()}, target);
    }

    void close() {
        if (Build.VERSION.SDK_INT >= 33 && session != null) ((PerformanceHintManager.Session) session).close();
        session = null;
    }

    /** The work for a picture begins, or that for a touch before it. */
    void begin() { began = Debug.threadCpuTimeNanos(); }

    void end() { used += Debug.threadCpuTimeNanos() - began; }

    /** Before a picture of the time `now` that has to be done at `due`. Answers how much later than usual it shall show. */
    long plan(long now, long due, long turn) {
        if (now - last > REST && easy >= EASY) later = false;
        last = now;
        this.turn = turn;
        this.due = later ? due + turn : due;
        return later ? turn : 0;
    }

    /** After it was handed over. The graphics chip will need about `gpu`. */
    void done(long gpu) {
        long left = due - System.nanoTime() - gpu;
        if (left < 0) {
            easy = 0;
            // A single one can be a surprise that does not come back.
            if (++tight >= 2) later = true;
        } else if (++easy >= EASY / 4) tight = 0;
        // Later ones have a turn more to spare, so only what fits without it is easy.
        if (later && left < turn) easy = 0;
        if (Build.VERSION.SDK_INT >= 33 && session != null && used > 0) tell();
        used = 0;
    }

    @TargetApi(33)
    private void tell() {
        PerformanceHintManager.Session s = (PerformanceHintManager.Session) session;
        long want = (long) (turn * SHARE);
        if (Math.abs(want - target) > target / 10) s.updateTargetWorkDuration(target = want);
        s.reportActualWorkDuration(used);
    }
}
