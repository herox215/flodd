package dev.flodd;

import android.app.Activity;
import android.view.View;

/**
 * Code of an app or a package for {@code w.call("NAME.what", ..)} and {@code ui.native_view("NAME.what", ..)}. NAME is the class, which lies in a file of the same name in the folder
 * {@code android/} and has a constructor without parameters. It is made for the first of them and lives as long as the activity.
 */
public interface Native {
    /** Runs on the main thread. Work that takes long goes to a thread of its own; every method of {@code call} may be used from there. */
    default void call(Call call) throws Exception { call.refuse(); }

    /**
     * The view for {@code ui.native_view("NAME.what", text)}. It is made anew when the text changes, and ends what it holds in {@code onDetachedFromWindow}.
     */
    default View view(Activity activity, String what, String text) throws Exception { return null; }
}
