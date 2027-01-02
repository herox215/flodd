package dev.flodd;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.database.Cursor;
import android.media.MediaDataSource;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.view.HapticFeedbackConstants;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.MimeTypeMap;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;

/** The small orders of packages/flodd/extras/device/gear.blood. */
final class Gear {

    // Any file

    /** The activity gets the answer with the number `id`. `kinds` are types and endings with a comma between. */
    static void pick(Activity activity, int id, String kinds) {
        String[] types = Arrays.stream(kinds.split(",")).map(String::trim).map(Gear::type).toArray(String[]::new);
        // One without a type of its own cannot be asked for.
        boolean any = Arrays.asList(types).contains("*/*");
        Intent ask = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(types.length == 1 ? types[0] : "*/*");
        if (types.length > 1 && !any) ask.putExtra(Intent.EXTRA_MIME_TYPES, types);
        activity.startActivityForResult(ask, id);
    }

    static String type(String kind) {
        if (kind.indexOf('/') > 0) return kind;
        String known = kind.startsWith(".") ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(kind.substring(1).toLowerCase(Locale.ROOT)) : null;
        return known == null ? "*/*" : known;
    }

    /** The headers for a file that was picked. */
    static String about(Context context, Uri file) {
        String name = file.getLastPathSegment(), type = context.getContentResolver().getType(file);
        try (Cursor c = context.getContentResolver().query(file, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) name = c.getString(0);
        }
        return "Name: " + String.valueOf(name).replace('\n', ' ') + "\nType: " + (type == null ? "" : type);
    }

    // The clipboard, a tremble and the screen

    static void clip(Context context, String text) {
        ((ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText(null, text));
    }

    /** What the person set for touches counts here too, and it needs no permission. */
    static void buzz(View view, int how) {
        boolean new30 = Build.VERSION.SDK_INT >= 30;
        view.performHapticFeedback(how == 0 ? HapticFeedbackConstants.CLOCK_TICK : how == 1 ? HapticFeedbackConstants.VIRTUAL_KEY
                : how == 2 ? new30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CONTEXT_CLICK
                : new30 ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS);
    }

    static void awake(Activity activity, boolean on) {
        if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /** A swipe from the edge brings the bars back for a moment. */
    @SuppressWarnings("deprecation") // the only way before Android 11
    static void full(Activity activity, boolean on, boolean sideways) {
        activity.setRequestedOrientation(on && sideways ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        View window = activity.getWindow().getDecorView();
        if (Build.VERSION.SDK_INT < 30) {
            int hidden = View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY, now = window.getSystemUiVisibility();
            window.setSystemUiVisibility(on ? now | hidden : now & ~hidden);
            return;
        }
        WindowInsetsController bars = window.getWindowInsetsController();
        if (bars == null) return;
        bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (on) bars.hide(WindowInsets.Type.systemBars()); else bars.show(WindowInsets.Type.systemBars());
    }

    // Shortcuts

    /** The one of `wanted` that this key is, or null. `writes` while a field has the cursor. */
    static String shortcut(KeyEvent e, List<String> wanted, boolean writes) {
        boolean mod = e.isCtrlPressed(), alt = e.isAltPressed(), shift = e.isShiftPressed();
        if (writes && !mod && !alt) return null;
        String key = name(e);
        String before = (mod ? "Mod+" : "") + (alt ? "Alt+" : "");
        // A sign such as ? needs Shift on many keyboards, so it counts with and without.
        boolean sign = key.length() == 1 && !Character.isLetterOrDigit(key.charAt(0));
        for (String w : wanted) if (w.equals(before + (shift ? "Shift+" : "") + key) || (sign && w.equals(before + key))) return w;
        return null;
    }

    private static String name(KeyEvent e) {
        int code = e.getKeyCode();
        switch (code) {
            case KeyEvent.KEYCODE_ENTER: return "Enter";
            case KeyEvent.KEYCODE_FORWARD_DEL: return "Delete";
            case KeyEvent.KEYCODE_SPACE: return "Space";
            case KeyEvent.KEYCODE_DPAD_UP: return "Up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "Down";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "Left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "Right";
            default:
                if (code >= KeyEvent.KEYCODE_F1 && code <= KeyEvent.KEYCODE_F12) return "F" + (code - KeyEvent.KEYCODE_F1 + 1);
                int c = e.getUnicodeChar(e.getMetaState() & KeyEvent.META_SHIFT_MASK) & KeyCharacterMap.COMBINING_ACCENT_MASK;
                // A keyboard with Cyrillic or Greek letters has the Latin ones on the same keys.
                if (c > 0x36f && code >= KeyEvent.KEYCODE_A && code <= KeyEvent.KEYCODE_Z) c = 'A' + code - KeyEvent.KEYCODE_A;
                return c == 0 ? "" : new String(Character.toChars(c)).toUpperCase(Locale.ROOT);
        }
    }

    // The network

    /** Runs `then` when the internet can be reached, on a thread of the system and maybe for several networks. Answers how to stop waiting. A VPN does not
     * count, because it stays when nothing carries it. */
    static Runnable online(Context context, Runnable then) {
        ConnectivityManager networks = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        ConnectivityManager.NetworkCallback wait = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) { then.run(); }
        };
        networks.registerNetworkCallback(new NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED).build(), wait);
        return () -> networks.unregisterNetworkCallback(wait);
    }

    // Sounds

    /** Plays until the end, and then tells whether it could. */
    static Sound play(Context context, String url, String head, byte[] body, Consumer<Boolean> over) throws IOException {
        String[] how = head.split("\n");
        Sound sound = new Sound();
        MediaPlayer player = sound.player;
        if (body.length > 0) player.setDataSource(new Bytes(body));
        else player.setDataSource(context, Uri.parse(url));
        sound.tune(head);
        player.setLooping(how[2].equals("1"));
        player.setOnPreparedListener(p -> { p.seekTo(Integer.parseInt(how[1])); p.start(); sound.begun = true; sound.hurry(); });
        player.setOnCompletionListener(p -> over.accept(true));
        player.setOnErrorListener((p, what, extra) -> { over.accept(false); return true; });
        player.prepareAsync();
        return sound;
    }

    /** One that plays, until it is run. */
    static final class Sound implements Runnable {
        private final MediaPlayer player = new MediaPlayer();
        private boolean begun;
        private float speed = 1, now = 1;

        void tune(String head) {
            String[] how = head.split("\n");
            float volume = Integer.parseInt(how[0]) / 100f, side = Integer.parseInt(how[4]) / 100f - 1;
            player.setVolume(volume * Math.min(1, 1 - side), volume * Math.min(1, 1 + side));
            speed = Integer.parseInt(how[3]) / 1000f;
            hurry();
        }

        /** A player takes this only once it plays. */
        private void hurry() {
            if (!begun || speed == now) return;
            now = speed;
            player.setPlaybackParams(new PlaybackParams().setSpeed(speed).setPitch(speed));
        }

        @Override
        public void run() { player.release(); }
    }

    private static final class Bytes extends MediaDataSource {
        private final byte[] all;

        Bytes(byte[] all) { this.all = all; }

        @Override
        public int readAt(long from, byte[] to, int at, int size) {
            if (from >= all.length) return -1;
            int n = (int) Math.min(size, all.length - from);
            System.arraycopy(all, (int) from, to, at, n);
            return n;
        }

        @Override
        public long getSize() { return all.length; }

        @Override
        public void close() { }
    }

    private Gear() { }
}
