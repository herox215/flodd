package dev.flodd;

import android.annotation.TargetApi;
import android.window.BackEvent;
import android.window.OnBackAnimationCallback;

/** Lets the screen follow Android's Back gesture, for an app with `Ui.swipe_back`. What cannot follow, such as a dialog, closes at its end. */
@TargetApi(34)
final class Back implements OnBackAnimationCallback {
    /** What a screen does during the gesture, see FloddView.swipeBack. */
    interface Screen { boolean swipe(int step, float far); }

    private final Screen screen;
    private final Runnable press;
    private boolean follows;

    /** `press` is a Back without a gesture. */
    Back(Screen screen, Runnable press) {
        this.screen = screen;
        this.press = press;
    }

    @Override public void onBackStarted(BackEvent e) { follows = screen.swipe(0, e.getProgress()); }

    @Override public void onBackProgressed(BackEvent e) { if (follows) screen.swipe(0, e.getProgress()); }

    @Override
    public void onBackCancelled() {
        if (follows) screen.swipe(2, 0);
        follows = false;
    }

    @Override
    public void onBackInvoked() {
        boolean done = follows;
        follows = false;
        if (done) screen.swipe(1, 1);
        else press.run();
    }
}
