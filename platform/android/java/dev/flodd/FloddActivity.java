package dev.flodd;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/** Shows one Flodd app over the whole screen, also behind the system bars. */
public final class FloddActivity extends Activity {
    private FloddView view;

    @Override
    @SuppressWarnings("deprecation") // Android 15 draws behind the bars by itself; older versions need these calls
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        view = new FloddView(this, !getIntent().getBooleanExtra("cpu", false)); // am start --ez cpu true
        setContentView(view);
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

    // For the blocks of packages/flodd/device.blood that the app uses

    @Override
    protected void onActivityResult(int id, int result, Intent data) {
        if (Has.PHOTO && view.jobs() != null) view.jobs().result(id, result == RESULT_OK, data);
    }

    @Override
    public void onRequestPermissionsResult(int id, String[] permissions, int[] granted) {
        if (Has.NOTE || Has.PLACE || Has.EXACT || Has.SCAN) Allow.answered(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        if (!Has.NOTE) return;
        if (view.jobs() == null) setIntent(intent);
        else view.jobs().visit(intent);
    }

    @Override
    protected void onPause() {
        view.pause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        view.close();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation") // the replacement needs API 33
    public void onBackPressed() {
        if (!view.back()) super.onBackPressed();
    }
}
