package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowMediaPlayer;
import org.robolectric.shadows.util.DataSource;

/** Views with Android's own classes, two pixels to each unit of the app. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, qualifiers = "xhdpi")
public class ViewsTest {
    private final Activity activity = Robolectric.buildActivity(Activity.class).create().start().resume().visible().get();
    private final ViewGroup ground = activity.findViewById(android.R.id.content);
    private final List<String> heard = new ArrayList<>();
    private final Views views = new Views(activity, (from, text) -> heard.add(from + " " + text), new Calls(activity, () -> 0, null)::view);

    private static String at(View v) {
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) v.getLayoutParams();
        return p.leftMargin + " " + p.topMargin + " " + p.width + " " + p.height;
    }

    @Test
    public void aPageSaysSomethingToTheApp() {
        views.show("7 1 10 20 100 50 0 0 0 0\u001fhttps://a.b:8080/form?x=1\u001fShop\u001e");
        WebView page = (WebView) ((FrameLayout) ground.getChildAt(ground.getChildCount() - 1)).getChildAt(0);
        ((Views.Mouth) shadowOf(page).getJavascriptInterface("flodd")).postMessage("paid", "*");
        shadowOf(android.os.Looper.getMainLooper()).idle();
        assertEquals(List.of("https://a.b:8080 paid"), heard);
        views.close();
    }

    @Test
    public void placesCutsHidesAndRemoves() {
        ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(activity, Uri.parse("https://a.b/c.mp4")), new ShadowMediaPlayer.MediaInfo());
        int before = ground.getChildCount();
        views.show("7 1 10 20 100 50 0 0 0 0\u001fhttps://a.b/\u001fShop\u001e9 18 0 -30 200 100 0 30 0 0\u001fhttps://a.b/c.mp4\u001f\u001e");
        assertEquals(before + 2, ground.getChildCount());
        FrameLayout first = (FrameLayout) ground.getChildAt(before), second = (FrameLayout) ground.getChildAt(before + 1);
        WebView page = (WebView) first.getChildAt(0);
        assertEquals("20 40 200 100", at(first));
        assertEquals("Shop", page.getContentDescription());
        assertEquals("https://a.b/", shadowOf(page).getLastLoadedUrl());
        // Cut off at the top: the box begins at the edge and the video above it.
        assertEquals("0 0 400 140", at(second));
        assertEquals("0 -60 400 200", at(second.getChildAt(0)));
        assertTrue(second.getChildAt(0) instanceof Views.Film);
        assertNull(second.getChildAt(0).getContentDescription());

        // The same page stays, and is not loaded again.
        page.loadUrl("https://a.b/next");
        views.show("7 33 10 0 100 50 0 0 0 0\u001fhttps://a.b/\u001fShop\u001e");
        assertEquals(before + 1, ground.getChildCount());
        assertSame(first, ground.getChildAt(before));
        assertEquals("20 0 200 100", at(first));
        assertEquals(View.INVISIBLE, first.getVisibility());
        assertEquals("https://a.b/next", shadowOf(page).getLastLoadedUrl());

        views.show("8 1 0 0 10 10 0 0 0 0\u001ffile:///data/secret\u001f\u001e");
        assertEquals("about:blank", shadowOf((WebView) ((FrameLayout) ground.getChildAt(before)).getChildAt(0)).getLastLoadedUrl());
        views.close();
        assertEquals(before, ground.getChildCount());
    }

    @Test
    public void showsViewsOfTheAppAndMakesThemAnewForAnotherText() {
        int before = ground.getChildCount();
        String at = "5 128 0 0 40 40 0 0 0 0\u001f";
        views.show(at + "Echo.words one\ntwo\u001fEcho\u001e");
        View inside = ((FrameLayout) ground.getChildAt(before)).getChildAt(0);
        assertEquals("words: one\ntwo", ((android.widget.TextView) inside).getText().toString());
        assertEquals("Echo", inside.getContentDescription());
        views.show(at.replace(" 0 0 40", " 0 8 40") + "Echo.words one\ntwo\u001fEcho\u001e");
        assertSame(inside, ((FrameLayout) ground.getChildAt(before)).getChildAt(0));
        views.show(at + "Echo.words three\u001f\u001e");
        assertEquals("words: three", ((android.widget.TextView) ((FrameLayout) ground.getChildAt(before)).getChildAt(0)).getText().toString());
        // Without such code its place stays empty.
        views.show(at + "Nobody.home \u001f\u001e6 128 0 0 40 40 0 0 0 0\u001fEcho.nothing \u001f\u001e");
        assertEquals(before + 2, ground.getChildCount());
        views.show("");
        assertEquals(before, ground.getChildCount());
    }

    @Test
    public void showsMovingPicturesThatTouchesGoThrough() {
        int before = ground.getChildCount();
        views.show("5 64 0 0 40 40 0 0 0 0\u001fftp://a.b/c.gif\u001fEarth\u001e");
        View inside = ((FrameLayout) ground.getChildAt(before)).getChildAt(0);
        assertTrue(inside instanceof Views.Moving);
        assertEquals("Earth", inside.getContentDescription());
        assertTrue(!inside.isClickable());
        views.show("");
        assertEquals(before, ground.getChildCount());
    }
}
