package dev.flodd;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.os.Bundle;
import android.view.SurfaceView;
import android.view.ViewGroup;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** With videos or web pages the first view of the window is not the app's. What begins with the app must find the right one all the same. */
@RunWith(RobolectricTestRunner.class)
public class StartTest {
    private static FloddActivity started(Bundle saved) {
        FloddActivity activity = Robolectric.buildActivity(FloddActivity.class).create(saved).start().get();
        ViewGroup content = activity.findViewById(android.R.id.content);
        assertTrue(Has.VIEW && content.getChildAt(0) instanceof SurfaceView);
        return activity;
    }

    @Test
    @Config(sdk = 34, application = DevApp.class)
    public void hotReloadFindsTheApp() {
        FloddActivity activity = started(null);
        DevApp app = (DevApp) RuntimeEnvironment.getApplication();
        assertSame(activity.view, app.view);
        // Such as the page that signs in, which comes and goes above the app.
        Robolectric.buildActivity(Activity.class).create().start().destroy();
        assertSame(activity.view, app.view);
    }

    @Test
    @Config(sdk = 34, application = StateApp.class)
    public void theSavedStateFindsTheApp() {
        Bundle saved = new Bundle();
        saved.putLong("flodd", 7);
        assertNotNull(started(saved).view.opened);
    }
}
