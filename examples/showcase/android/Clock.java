package dev.flodd.showcase;

import android.app.Activity;
import android.graphics.Typeface;
import android.view.View;
import android.widget.TextClock;
import dev.flodd.Native;

/** The view for `ui.native_view("Clock.face", ..)`, the clock of Android. */
public final class Clock implements Native {
    @Override
    public View view(Activity activity, String what, String zone) {
        TextClock clock = new TextClock(activity);
        clock.setTimeZone(zone);
        clock.setFormat12Hour("HH:mm:ss");
        clock.setFormat24Hour("HH:mm:ss");
        clock.setTextSize(32);
        clock.setTypeface(Typeface.MONOSPACE);
        return clock;
    }
}
