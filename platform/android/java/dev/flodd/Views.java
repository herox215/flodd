package dev.flodd;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.ImageDecoder;
import android.graphics.SurfaceTexture;
import android.graphics.drawable.Animatable;
import android.graphics.drawable.Drawable;
import android.media.MediaPlayer;
import android.net.Uri;
import android.util.Log;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebMessage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.MediaController;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.ByteBuffer;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.BiConsumer;
import java.util.function.Function;

/** The videos, moving pictures, web pages and own views of packages/flodd/views.blood. They lie over the picture of the app. */
final class Views {
    private static final int PAGE = 1, CONTROLS = 2, PLAYS = 4, LOOPS = 8, MUTED = 16, COVERED = 32, PICTURE = 64, OWN = 128;

    /** What is seen of a view: a window onto it. */
    private static final class Cut {
        final FrameLayout box;
        final View inside;
        String url;

        Cut(FrameLayout box, View inside) { this.box = box; this.inside = inside; }
    }

    private final Activity activity;
    private final BiConsumer<String, String> heard;
    private final Function<String, View> own;
    /** Physical pixels per logical pixel. */
    private float scale;
    private final Map<String, Cut> all = new HashMap<>();

    /** `heard` gets the website and the text of what a page says; null when the app does not listen. `own` makes the views of the app's own code. */
    Views(Activity activity, BiConsumer<String, String> heard, Function<String, View> own) {
        this.activity = activity;
        this.heard = heard;
        this.own = own;
    }

    /** Shows exactly those of the order. */
    void show(String order) {
        scale = activity.getResources().getDisplayMetrics().density;
        FrameLayout ground = activity.findViewById(android.R.id.content);
        Set<String> gone = new HashSet<>(all.keySet());
        for (String line : order.split("\u001e")) {
            if (line.isEmpty()) continue;
            String[] part = line.split("\u001f", -1), n = part[0].split(" ");
            int flags = Integer.parseInt(n[1]);
            boolean page = (flags & PAGE) != 0, mine = Has.OWN && (flags & OWN) != 0;
            Cut cut = all.get(n[0]);
            // The app's own view is made for its text, and anew for another one.
            if (mine && cut != null && !part[1].equals(cut.url)) { remove(ground, cut); cut = null; }
            if (cut == null) {
                cut = new Cut(new FrameLayout(activity), mine ? own.apply(part[1]) : page ? page() : (flags & PICTURE) != 0 ? new Moving(activity) : Has.FILM ? new Film(activity) : new View(activity));
                cut.box.addView(cut.inside);
                ground.addView(cut.box);
                all.put(n[0], cut);
            }
            gone.remove(n[0]);
            cut.inside.setContentDescription(part[2].isEmpty() ? null : part[2]);
            int w = px(n[4]), h = px(n[5]), left = px(n[6]), top = px(n[7]);
            place(cut.box, px(n[2]) + left, px(n[3]) + top, w - left - px(n[8]), h - top - px(n[9]));
            place(cut.inside, -left, -top, w, h);
            cut.box.setVisibility((flags & COVERED) != 0 ? View.INVISIBLE : View.VISIBLE);
            boolean fresh = !part[1].equals(cut.url);
            cut.url = part[1];
            if (mine) continue;
            // Any other scheme could reach the files of the app or run code in it.
            String url = part[1].matches("(?i)https?:.*") ? part[1] : null;
            if (page) { if (fresh) ((WebView) cut.inside).loadUrl(url == null ? "about:blank" : url); }
            else if (cut.inside instanceof Moving) { if (fresh) ((Moving) cut.inside).load(url); }
            else if (Has.FILM) ((Film) cut.inside).set(fresh, url, flags);
        }
        for (String id : gone) remove(ground, all.remove(id));
    }

    /** Says something to the pages from the website of this address. */
    void tell(String url, String text) {
        for (Cut cut : all.values()) if (cut.inside instanceof WebView) ((WebView) cut.inside).postWebMessage(new WebMessage(text), Uri.parse(site(url)));
    }

    private static String site(String url) {
        Uri at = Uri.parse(url == null ? "" : url);
        return at.getScheme() + "://" + at.getEncodedAuthority();
    }

    /** What a page says something to. */
    static final class Mouth {
        private final WebView page;
        private final BiConsumer<String, String> heard;

        Mouth(WebView page, BiConsumer<String, String> heard) { this.page = page; this.heard = heard; }

        /** The second value is there because a window has it too, where it says who may listen. Called on a thread of the page. */
        @JavascriptInterface
        public void postMessage(String text, String to) { if (text != null) page.post(() -> heard.accept(site(page.getUrl()), text)); }
    }

    void close() {
        FrameLayout ground = activity.findViewById(android.R.id.content);
        for (Cut cut : all.values()) remove(ground, cut);
        all.clear();
    }

    /** Whether the person went back inside a web page. */
    boolean back() {
        for (Cut cut : all.values()) {
            if (cut.inside instanceof WebView && cut.box.getVisibility() == View.VISIBLE && cut.inside.hasFocus() && ((WebView) cut.inside).canGoBack()) {
                ((WebView) cut.inside).goBack();
                return true;
            }
        }
        return false;
    }

    private static void remove(ViewGroup ground, Cut cut) {
        ground.removeView(cut.box);
        cut.box.removeAllViews();
        if (cut.inside instanceof WebView) ((WebView) cut.inside).destroy();
        else if (Has.FILM && cut.inside instanceof Film) ((Film) cut.inside).end();
    }

    private int px(String n) { return Math.round(Integer.parseInt(n) * scale); }

    private static void place(View view, int x, int y, int w, int h) {
        FrameLayout.LayoutParams at = (FrameLayout.LayoutParams) view.getLayoutParams();
        if (at.leftMargin == x && at.topMargin == y && at.width == w && at.height == h) return;
        at.gravity = Gravity.TOP | Gravity.LEFT;
        at.leftMargin = x;
        at.topMargin = y;
        at.width = w;
        at.height = h;
        view.setLayoutParams(at);
    }

    @SuppressLint("SetJavaScriptEnabled") // it is a browser, and what it may tell the app is a text
    private WebView page() {
        WebView page = new WebView(activity);
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        page.getSettings().setAllowFileAccess(false);
        page.setWebViewClient(new WebViewClient()); // links stay inside
        if (Has.TALK && heard != null) page.addJavascriptInterface(new Mouth(page, heard), "flodd");
        return page;
    }

    /** A picture that moves. A touch goes through it to the app. */
    static final class Moving extends ImageView {
        private String wanted;

        Moving(Activity activity) { super(activity); }

        void load(String url) {
            wanted = url;
            setImageDrawable(null);
            if (url == null) return;
            new Thread(() -> {
                Drawable got = null;
                try (InputStream in = new URL(url).openStream()) {
                    ByteArrayOutputStream file = new ByteArrayOutputStream();
                    byte[] part = new byte[16384];
                    for (int n; (n = in.read(part)) > 0; ) file.write(part, 0, n);
                    got = ImageDecoder.decodeDrawable(ImageDecoder.createSource(ByteBuffer.wrap(file.toByteArray())));
                } catch (IOException | RuntimeException | OutOfMemoryError e) { Log.w("Flodd", "no moving picture: " + e); }
                Drawable shown = got;
                post(() -> {
                    if (!url.equals(wanted) || shown == null) return;
                    setImageDrawable(shown);
                    if (shown instanceof Animatable) ((Animatable) shown).start();
                });
            }).start();
        }
    }

    /** A video, shown whole in the middle. It waits while the app is out of sight. */
    static final class Film extends FrameLayout implements TextureView.SurfaceTextureListener, MediaController.MediaPlayerControl {
        private final TextureView picture;
        private MediaPlayer player;
        private MediaController controls;
        private boolean ready, plays, waits;
        private int width, height, loaded;

        Film(Activity activity) {
            super(activity);
            picture = new TextureView(activity);
            picture.setSurfaceTextureListener(this);
            addView(picture, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER));
        }

        void set(boolean fresh, String url, int flags) {
            if (fresh) load(url);
            if (player == null) return;
            float volume = (flags & MUTED) != 0 ? 0 : 1;
            player.setVolume(volume, volume);
            player.setLooping((flags & LOOPS) != 0);
            if ((flags & CONTROLS) == 0) {
                if (controls != null) controls.hide();
                controls = null;
            } else if (controls == null) {
                controls = new MediaController(getContext());
                controls.setAnchorView(this);
                controls.setMediaPlayer(this);
                controls.setEnabled(ready);
            }
            boolean on = (flags & PLAYS) != 0;
            if (on != plays) {
                plays = on;
                if (ready && on) player.start(); else if (ready && player.isPlaying()) player.pause();
            }
        }

        private void load(String url) {
            end();
            plays = false;
            if (url == null) return;
            player = new MediaPlayer();
            player.setOnPreparedListener(p -> {
                ready = true;
                if (controls != null) controls.setEnabled(true);
                if (plays) p.start(); else p.seekTo(1); // the first picture
            });
            player.setOnVideoSizeChangedListener((p, w, h) -> { width = w; height = h; requestLayout(); });
            player.setOnBufferingUpdateListener((p, percent) -> loaded = percent);
            player.setOnErrorListener((p, what, extra) -> { Log.w("Flodd", "the video cannot be played: " + what + " " + extra); return true; });
            if (picture.isAvailable()) player.setSurface(new Surface(picture.getSurfaceTexture()));
            try {
                player.setDataSource(getContext(), Uri.parse(url));
                player.prepareAsync();
            } catch (IOException | RuntimeException e) { Log.w("Flodd", "the video cannot be opened: " + e); }
        }

        void end() {
            ready = false;
            if (controls != null) controls.hide();
            if (player != null) player.release();
            player = null;
        }

        @Override
        protected void onMeasure(int w, int h) {
            super.onMeasure(w, h);
            int across = getMeasuredWidth(), down = getMeasuredHeight();
            if (width == 0 || height == 0) return;
            float k = Math.min((float) across / width, (float) down / height);
            picture.measure(MeasureSpec.makeMeasureSpec(Math.round(width * k), MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(Math.round(height * k), MeasureSpec.EXACTLY));
        }

        @Override
        protected void onWindowVisibilityChanged(int now) {
            super.onWindowVisibilityChanged(now);
            if (!ready) return;
            if (now != VISIBLE) { waits = player.isPlaying(); if (waits) player.pause(); }
            else if (waits) { waits = false; player.start(); }
        }

        @Override
        @SuppressLint("ClickableViewAccessibility") // TalkBack clicks through performClick
        public boolean onTouchEvent(android.view.MotionEvent e) {
            if (controls == null) return false; // the app gets it
            if (e.getActionMasked() == android.view.MotionEvent.ACTION_UP) performClick();
            return true;
        }

        @Override
        public boolean performClick() {
            super.performClick();
            if (controls != null && ready) { if (controls.isShowing()) controls.hide(); else controls.show(); }
            return true;
        }

        @Override
        public void onSurfaceTextureAvailable(SurfaceTexture made, int w, int h) { if (player != null) player.setSurface(new Surface(made)); }

        @Override
        public void onSurfaceTextureSizeChanged(SurfaceTexture made, int w, int h) { }

        @Override
        public boolean onSurfaceTextureDestroyed(SurfaceTexture made) {
            if (player != null) player.setSurface(null);
            return true;
        }

        @Override
        public void onSurfaceTextureUpdated(SurfaceTexture made) { }

        @Override
        public void start() { if (ready) player.start(); }

        @Override
        public void pause() { if (ready) player.pause(); }

        @Override
        public int getDuration() { return ready ? player.getDuration() : 0; }

        @Override
        public int getCurrentPosition() { return ready ? player.getCurrentPosition() : 0; }

        @Override
        public void seekTo(int at) { if (ready) player.seekTo(at); }

        @Override
        public boolean isPlaying() { return ready && player.isPlaying(); }

        @Override
        public int getBufferPercentage() { return loaded; }

        @Override
        public boolean canPause() { return true; }

        @Override
        public boolean canSeekBackward() { return true; }

        @Override
        public boolean canSeekForward() { return true; }

        @Override
        public int getAudioSessionId() { return ready ? player.getAudioSessionId() : 0; }
    }
}
