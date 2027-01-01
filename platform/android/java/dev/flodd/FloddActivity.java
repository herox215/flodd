package dev.flodd;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/** Shows one Flodd app over the whole screen, also behind the system bars. */
public final class FloddActivity extends Activity {
    FloddView view; // DevApp and StateApp look at it

    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        // Servers such as those of OpenStreetMap refuse the name that Android gives to every app. A header of a request still wins.
        System.setProperty("http.agent", base.getPackageName() + " (Flodd; Android " + Build.VERSION.RELEASE + ")");
        FloddView.start(base);
    }

    @Override
    @SuppressWarnings("deprecation") // Android 15 draws behind the bars by itself; older versions need these calls
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        view = new FloddView(this, !getIntent().getBooleanExtra("cpu", false)); // am start --ez cpu true
        // The core draws right into the window. Without this Android starts a renderer of its own, with its memory, and puts the two together.
        // A window that was taken no longer shows views, so with videos or web pages the core draws below them.
        if (Has.VIEW) {
            SurfaceView below = new SurfaceView(this);
            below.getHolder().addCallback(view);
            setContentView(below);
            addContentView(view, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        } else {
            getWindow().takeSurface(view);
            setContentView(view);
        }
        askForFastestFrames();
        // With this in the manifest Android 13 and newer no longer call onBackPressed.
        if (Has.SWIPE && Build.VERSION.SDK_INT >= 33) {
            OnBackInvokedCallback back = Build.VERSION.SDK_INT >= 34 ? new Back(view::swipeBack, this::onBackPressed) : this::onBackPressed;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, back);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false); // FloddView picks readable symbols
        view.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    /** Some phones hold an app at 90 Hz until its window asks for more. Surface.setFrameRate did not lift that limit. */
    @SuppressWarnings("deprecation") // Activity.getDisplay needs API 30
    private void askForFastestFrames() {
        Display display = getWindowManager().getDefaultDisplay();
        Display.Mode now = display.getMode();
        WindowManager.LayoutParams window = getWindow().getAttributes();
        for (Display.Mode m : display.getSupportedModes()) {
            if (m.getPhysicalWidth() == now.getPhysicalWidth() && m.getPhysicalHeight() == now.getPhysicalHeight())
                window.preferredRefreshRate = Math.max(window.preferredRefreshRate, m.getRefreshRate());
        }
        getWindow().setAttributes(window);
    }

    // For the blocks of packages/flodd/extras/device/device.blood that the app uses

    @Override
    protected void onActivityResult(int id, int result, Intent data) {
        if (Has.CALL && view.jobs() != null && view.jobs().brought(id, result == RESULT_OK, data)) return;
        if ((Has.PHOTO || Has.PICK) && view.jobs() != null) view.jobs().result(id, result == RESULT_OK, data);
    }

    @Override
    public void onRequestPermissionsResult(int id, String[] permissions, int[] granted) {
        if (Has.NOTE || Has.PLACE || Has.EXACT || Has.SCAN || Has.RECORD || Has.CALL) Allow.answered(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        if (Has.ENTER && view.jobs() != null && view.jobs().entered(intent)) return;
        if (!Has.NOTE && !Has.LINK) return;
        if (view.jobs() == null) setIntent(intent);
        else view.jobs().visit(intent);
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (Has.BACK && view.jobs() != null) view.jobs().back();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (Has.PUSH) Push.front = true;
        if (Has.ENTER && view.jobs() != null) view.jobs().here();
        if (Has.CALL && view.jobs() != null) view.jobs().shown(true);
    }

    @Override
    protected void onPause() {
        if (Has.PUSH) Push.front = false;
        if (Has.ENTER && view.jobs() != null) view.jobs().left();
        if (Has.CALL && view.jobs() != null) view.jobs().shown(false);
        view.pause();
        super.onPause();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_BACKGROUND) view.forget();
    }

    @Override
    protected void onDestroy() {
        view.close();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation") // the replacement needs API 33
    public void onBackPressed() {
        if (Has.VIEW && view.jobs() != null && view.jobs().wentBack()) return;
        if (!view.back()) super.onBackPressed();
    }
}
