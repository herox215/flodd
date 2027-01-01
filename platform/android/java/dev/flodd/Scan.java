package dev.flodd;

import android.app.Activity;
import android.app.Dialog;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.util.Log;
import android.util.Size;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.function.Consumer;

/**
 * Shows the camera until packages/flodd/extras/scan/scan.blood reads a code in its pictures. The camera and the reading have a thread of
 * their own, so nothing closes a picture that is being read.
 */
final class Scan extends Dialog implements SurfaceHolder.Callback {
    /** Larger pictures take longer and show no more of a code that fills them. */
    private static final int WIDEST = 1280;
    private static final int TEXT = 8192;

    private final CameraManager cameras;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final HandlerThread thread = new HandlerThread("scan");
    private final Handler worker;
    private final ByteBuffer text = ByteBuffer.allocateDirect(TEXT);
    private final String id;
    private final int turn;
    private Size size = new Size(0, 0);
    private Consumer<String> then;

    // Only for the worker
    private boolean wanted;
    private CameraDevice camera;
    private ImageReader pictures;

    /** `then` gets the text, null when the person closed it, and an empty text when the camera failed. */
    Scan(Activity activity, String close, String hint, Consumer<String> then) throws CameraAccessException {
        super(activity, android.R.style.Theme_DeviceDefault_NoActionBar);
        this.then = then;
        cameras = activity.getSystemService(CameraManager.class);
        String found = null;
        for (String c : cameras.getCameraIdList()) {
            Integer facing = cameras.getCameraCharacteristics(c).get(CameraCharacteristics.LENS_FACING);
            if (found == null || facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) found = c;
        }
        if (found == null) throw new IllegalStateException("there is no camera");
        id = found;
        CameraCharacteristics facts = cameras.getCameraCharacteristics(id);
        turn = facts.get(CameraCharacteristics.SENSOR_ORIENTATION);
        for (Size s : facts.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP).getOutputSizes(ImageFormat.YUV_420_888))
            if (s.getWidth() <= WIDEST && s.getWidth() * s.getHeight() > size.getWidth() * size.getHeight()) size = s;
        thread.start();
        worker = new Handler(thread.getLooper());

        FrameLayout page = new FrameLayout(activity);
        page.setBackgroundColor(Color.BLACK);
        SurfaceView preview = new Preview(activity);
        preview.getHolder().setFixedSize(size.getWidth(), size.getHeight());
        preview.getHolder().addCallback(this);
        page.addView(preview, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER));
        TextView words = new TextView(activity);
        words.setText(hint);
        words.setTextSize(18);
        words.setTextColor(Color.WHITE);
        words.setGravity(Gravity.CENTER);
        words.setShadowLayer(8, 0, 0, Color.BLACK);
        page.addView(words, low(activity, ViewGroup.LayoutParams.MATCH_PARENT, 128));
        Button button = new Button(activity);
        button.setText(close);
        button.setOnClickListener(v -> dismiss());
        page.addView(button, low(activity, ViewGroup.LayoutParams.WRAP_CONTENT, 64));
        setContentView(page);
        setOnDismissListener(d -> {
            worker.post(() -> { stop(); thread.quit(); });
            tell(null);
        });
    }

    /** At the bottom, so many dp above the edge. */
    private static FrameLayout.LayoutParams low(Activity activity, int width, int up) {
        float dp = activity.getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        at.setMargins((int) (24 * dp), 0, (int) (24 * dp), (int) (up * dp));
        return at;
    }

    /** Fills the screen with the picture in its own proportions. Android turns the picture by itself. */
    private final class Preview extends SurfaceView {
        Preview(Activity activity) { super(activity); }

        @Override
        protected void onMeasure(int wide, int high) {
            int w = View.MeasureSpec.getSize(wide), h = View.MeasureSpec.getSize(high);
            boolean upright = (turn / 90 + getDisplay().getRotation()) % 2 != 0;
            float across = upright ? size.getHeight() : size.getWidth(), down = upright ? size.getWidth() : size.getHeight();
            float scale = Math.max(w / across, h / down);
            setMeasuredDimension(Math.round(across * scale), Math.round(down * scale));
        }
    }

    /** Only the first answer counts. */
    private void tell(String answer) {
        Consumer<String> to = then;
        then = null;
        if (to != null) to.accept(answer);
        if (answer != null) dismiss();
    }

    // The camera follows the surface, which Android takes away while the app is in the background.

    @Override public void surfaceCreated(SurfaceHolder holder) { }
    @Override public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) { if (w == size.getWidth()) worker.post(() -> start(holder)); }
    @Override public void surfaceDestroyed(SurfaceHolder holder) { worker.post(this::stop); }

    private void stop() {
        wanted = false;
        if (camera != null) camera.close();
        if (pictures != null) pictures.close();
        camera = null;
        pictures = null;
    }

    private void fail(Object why) {
        Log.w("Flodd", "the camera failed: " + why);
        main.post(() -> tell(""));
    }

    private void start(SurfaceHolder holder) {
        if (wanted) return;
        wanted = true;
        try {
            cameras.openCamera(id, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(CameraDevice device) {
                    if (!wanted || camera != null) { device.close(); return; }
                    camera = device;
                    show(holder);
                }

                @Override public void onDisconnected(CameraDevice device) { device.close(); fail("another app has it"); }
                @Override public void onError(CameraDevice device, int error) { device.close(); fail(error); }
            }, worker);
        } catch (CameraAccessException | RuntimeException e) {
            fail(e);
        }
    }

    @SuppressWarnings("deprecation") // the replacement is longer and does the same
    private void show(SurfaceHolder holder) {
        try {
            pictures = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.YUV_420_888, 2);
            pictures.setOnImageAvailableListener(this::read, worker);
            CaptureRequest.Builder request = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            request.addTarget(holder.getSurface());
            request.addTarget(pictures.getSurface());
            camera.createCaptureSession(List.of(holder.getSurface(), pictures.getSurface()), new CameraCaptureSession.StateCallback() {
                @Override
                public void onConfigured(CameraCaptureSession session) {
                    try {
                        if (camera != null) session.setRepeatingRequest(request.build(), null, null);
                    } catch (CameraAccessException | RuntimeException e) {
                        fail(e);
                    }
                }

                @Override public void onConfigureFailed(CameraCaptureSession session) { fail("no session"); }
            }, worker);
        } catch (CameraAccessException | RuntimeException e) {
            if (wanted) fail(e);
        }
    }

    private void read(ImageReader from) {
        try (Image image = from.acquireLatestImage()) {
            if (image == null) return;
            // The brightness comes first. Its rows can be longer than the picture, and the last one shorter.
            Image.Plane bright = image.getPlanes()[0];
            int n = nativeScan(bright.getBuffer(), bright.getRowStride(), image.getHeight() - 1, text);
            if (n == 0) return;
            byte[] bytes = new byte[n];
            text.rewind();
            text.get(bytes);
            String answer = new String(bytes, StandardCharsets.UTF_8);
            main.post(() -> tell(answer));
        }
    }

    /** Writes the text of the code to `out` and answers its length, 0 without one. */
    private static native int nativeScan(ByteBuffer gray, int w, int h, ByteBuffer out);
}
