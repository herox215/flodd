package dev.flodd;

import android.app.Activity;
import android.app.Application;
import android.os.Bundle;
import android.os.FileObserver;
import android.os.Handler;
import android.os.Looper;
import java.io.File;

/** Hot reload, only in development builds: asks for a frame when `flodd dev` has put a new core into the app's folder. The rest is in core.c. */
public final class DevApp extends Application implements Application.ActivityLifecycleCallbacks {
    private final Handler main = new Handler(Looper.getMainLooper());
    private FileObserver observer; // Android stops one that nobody holds
    FloddView view;

    @Override
    @SuppressWarnings("deprecation") // the constructor with a File needs API 29
    public void onCreate() {
        super.onCreate();
        // Android empties this folder when the app is installed again, so an old core never replaces a newer app. core.c knows the folder too.
        File folder = new File(getCodeCacheDir(), "flodd");
        folder.mkdirs();
        observer = new FileObserver(folder.getPath(), FileObserver.MOVED_TO) {
            @Override public void onEvent(int event, String name) { main.post(() -> { if (view != null) view.ask(); }); }
        };
        observer.startWatching();
        registerActivityLifecycleCallbacks(this);
    }

    @Override public void onActivityStarted(Activity activity) {
        if (activity instanceof FloddActivity) view = ((FloddActivity) activity).view;
    }

    @Override public void onActivityDestroyed(Activity activity) { if (activity instanceof FloddActivity && ((FloddActivity) activity).view == view) view = null; }

    @Override public void onActivityCreated(Activity activity, Bundle saved) { }
    @Override public void onActivityResumed(Activity activity) { }
    @Override public void onActivityPaused(Activity activity) { }
    @Override public void onActivityStopped(Activity activity) { }
    @Override public void onActivitySaveInstanceState(Activity activity, Bundle out) { }
}
