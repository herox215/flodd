package dev.flodd;

import static org.junit.Assert.assertEquals;

import android.window.BackEvent;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** What the app hears of Android's Back gesture. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, manifest = Config.NONE)
public class BackTest {
    private final List<String> heard = new ArrayList<>();

    private Back back(boolean follows) {
        return new Back((step, far) -> { heard.add(step + " " + far); return follows; }, () -> heard.add("press"));
    }

    private static BackEvent at(float far) { return new BackEvent(0, 0, far, BackEvent.EDGE_LEFT); }

    @Test
    public void aScreenFollowsToTheEndOrBack() {
        Back back = back(true);
        back.onBackStarted(at(0));
        back.onBackProgressed(at(0.5f));
        back.onBackInvoked();
        back.onBackStarted(at(0));
        back.onBackCancelled();
        assertEquals(List.of("0 0.0", "0 0.5", "1 1.0", "0 0.0", "2 0.0"), heard);
    }

    @Test
    public void whatCannotFollowClosesAtTheEnd() {
        Back back = back(false);
        back.onBackStarted(at(0));
        back.onBackProgressed(at(0.5f));
        back.onBackCancelled();
        back.onBackStarted(at(0));
        back.onBackInvoked();
        assertEquals(List.of("0 0.0", "0 0.0", "press"), heard);
    }

    @Test
    public void aButtonHasNoGesture() {
        back(true).onBackInvoked();
        assertEquals(List.of("press"), heard);
    }
}
