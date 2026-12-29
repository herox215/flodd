package dev.flodd;

import android.app.Activity;
import android.app.Application;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.AtomicFile;
import android.util.Log;
import android.view.SurfaceHolder;
import android.view.ViewGroup;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Lets the app go on where it was after Android ended it in the background. Only a build with STATE=1 contains it.
 * The state lies in a file, because Android limits what it keeps itself. Android keeps the number of that file,
 * so an app that the person closed starts afresh.
 */
public final class StateApp extends Application implements Application.ActivityLifecycleCallbacks {
    private static final String MARK = "flodd";
    private static final int TRIES = 20, PAUSE_MS = 50;
    private final Handler main = new Handler(Looper.getMainLooper());
    private long mark;
    private byte[] pictures = {};

    @Override
    public void onCreate() {
        super.onCreate();
        registerActivityLifecycleCallbacks(this);
        try {
            pictures = String.join("\n", getAssets().list("pictures")).getBytes(StandardCharsets.UTF_8);
        } catch (IOException e) {
            Log.w("Flodd", "the pictures of the app are not known", e);
        }
    }

    private static FloddView view(Activity activity) {
        return (FloddView) activity.<ViewGroup>findViewById(android.R.id.content).getChildAt(0);
    }

    private AtomicFile file() { return new AtomicFile(new File(getNoBackupFilesDir(), "flodd.state")); }

    @Override
    public void onActivityCreated(Activity activity, Bundle saved) { mark = saved == null ? 0 : saved.getLong(MARK); }

    /** The view opens the app when it gets its window. This callback runs right after that, before the first frame. */
    @Override
    public void onActivityStarted(Activity activity) {
        long wanted = mark;
        mark = 0;
        if (wanted == 0) return;
        FloddView view = view(activity);
        view.getHolder().addCallback(new SurfaceHolder.Callback() {
            @Override public void surfaceCreated(SurfaceHolder holder) { }
            @Override public void surfaceDestroyed(SurfaceHolder holder) { }
            @Override public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) {
                if (view.host() == 0) return;
                view.post(() -> holder.removeCallback(this)); // not while the callbacks run
                if (!done) restore(view, wanted);
                done = true;
            }
            private boolean done;
        });
    }

    private void restore(FloddView view, long wanted) {
        try {
            byte[] all = file().readFully();
            if (all.length < 8 || ByteBuffer.wrap(all).getLong() != wanted) return;
            if (!nativeRestore(view.host(), Arrays.copyOfRange(all, 8, all.length))) Log.w("Flodd", "the saved state is of no use");
            view.ask();
        } catch (IOException e) {
            Log.w("Flodd", "the saved state is not readable", e);
        }
    }

    @Override
    public void onActivitySaveInstanceState(Activity activity, Bundle out) {
        FloddView view = view(activity);
        if (view.host() == 0) return;
        long number = System.currentTimeMillis();
        out.putLong(MARK, number);
        save(view, number, TRIES);
    }

    /** An app that waits for its storage can't give its state yet. */
    private void save(FloddView view, long number, int tries) {
        if (view.host() == 0) return;
        byte[] state = nativeSnapshot(view.host(), pictures);
        if (state == null) {
            if (tries > 0) main.postDelayed(() -> save(view, number, tries - 1), PAUSE_MS);
            return;
        }
        AtomicFile file = file();
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(ByteBuffer.allocate(8).putLong(number).array());
            out.write(state);
            file.finishWrite(out);
        } catch (IOException e) {
            Log.w("Flodd", "the state could not be saved", e);
            if (out != null) file.failWrite(out);
        }
    }

    @Override public void onActivityResumed(Activity activity) { }
    @Override public void onActivityPaused(Activity activity) { }
    @Override public void onActivityStopped(Activity activity) { }
    @Override public void onActivityDestroyed(Activity activity) { }

    /** Answers null while the app waits for its storage. */
    private static native byte[] nativeSnapshot(long host, byte[] pictures);
    private static native boolean nativeRestore(long host, byte[] state);
}
