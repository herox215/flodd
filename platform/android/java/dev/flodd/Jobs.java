package dev.flodd;

import static dev.flodd.Numbers.*;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.sqlite.SQLiteConstraintException;
import android.database.sqlite.SQLiteException;
import android.graphics.Bitmap;
import android.graphics.ColorSpace;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.AtomicFile;
import android.util.Log;
import android.view.KeyEvent;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.MalformedURLException;
import java.net.ProtocolException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.cert.CertificateException;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Calendar;
import java.util.GregorianCalendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import javax.net.ssl.SSLPeerUnverifiedException;

/**
 * Carries out what the app orders: requests, timers and storage of flodd.Work, pictures to decode and words to draw. All
 * methods belong to the main thread.
 */
final class Jobs {
    private static final int STACK = 8 << 20; // as the main thread has
    private static final List<String> OPENED = List.of("https", "http", "mailto", "tel");
    private static final byte[] NONE = new byte[0];
    /**
     * In nanoseconds. A query that was quicker the last time runs on the main thread, because the way to another one and back takes longer.
     * Together they get a part of the time that a frame has.
     */
    private static final long QUICK = 200_000, TURN = 4_000_000;

    private final Activity context;
    private final long host;
    private final File folder;
    private final Runnable ask;
    private final Words words;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Has.FETCH || Has.STREAM ? Executors.newCachedThreadPool() : null;
    /** One thread, so that storage changes in the order the app asked for. */
    private final ExecutorService storage = Has.KEEP || Has.SECRET || Has.PHOTO || Has.PICK ? Executors.newSingleThreadExecutor() : null;
    /** One thread again, so a long query holds up only other databases. */
    private final ExecutorService databases = Has.DATABASE ? Executors.newSingleThreadExecutor() : null;
    /** The orders that `databases` has, how long each query took last, in nanoseconds, and when `run` began. */
    private int asked;
    private final Map<String, Long> took = new HashMap<>();
    private long began;
    /** The core gives only a few pictures at a time. */
    private final ExecutorService pictures = Has.PICTURES ? Executors.newFixedThreadPool(2) : null;
    /** How to stop the timers and requests that still run. */
    private final Map<Integer, Runnable> running = new HashMap<>();
    private boolean closed, visited;
    /** The order that waits for the next address. */
    private int visitor;
    /** Those that wait for the person to come back and for a shortcut. */
    private int returned, listener, ear;
    /** What web pages said that the app has not heard yet. */
    private final ArrayDeque<Reply> said = new ArrayDeque<>();
    private List<String> shortcuts = List.of();
    /** Orders whose file is any file, not a photo, and the open lines. */
    private final Set<Integer> picks = new HashSet<>();
    private final Map<Integer, Line> lines = new HashMap<>();
    private Views views;
    /** The page to sign in that is open, and the running recordings. */
    private Entry entry;
    private final Map<Integer, Recording> recordings = new HashMap<>();
    private Calls calls;
    private Held held;

    /** Keeps the app's data in folder. ask requests a frame. */
    Jobs(Activity context, long host, File folder, Words words, Runnable ask) {
        this.context = context;
        this.host = host;
        this.folder = folder;
        this.words = words;
        this.ask = ask;
        if (Has.REMINDER) Notes.again(context); // Android also forgets them when the person stops the app
    }

    /** Takes all waiting orders. Call it after every native call that can run the app. */
    void run() {
        began = System.nanoTime();
        for (byte[] bytes; !closed && (bytes = nativeOrder(host)) != null; ) {
            ByteBuffer order = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
            int kind = order.getInt(), id = order.getInt();
            long ms = order.getInt() & 0xffffffffL;
            carryOut(kind, id, ms, text(order), text(order), chunk(order));
        }
    }

    /** Call it before the host is closed. Changes to the storage are still finished. */
    void close() {
        closed = true;
        main.removeCallbacksAndMessages(null);
        for (Runnable stop : running.values()) stop.run();
        running.clear();
        if (Has.VIEW && views != null) views.close();
        if (network != null) network.shutdown();
        if (storage != null) storage.shutdown();
        if (databases != null) databases.shutdown();
        if (pictures != null) pictures.shutdown();
    }

    /** Whether a web page inside the app took the Back of the person. */
    boolean wentBack() { return Has.VIEW && views != null && views.back(); }

    private static byte[] chunk(ByteBuffer from) {
        byte[] bytes = new byte[from.getInt()];
        from.get(bytes);
        return bytes;
    }

    private static String text(ByteBuffer from) { return new String(chunk(from), StandardCharsets.UTF_8); }

    private void carryOut(int kind, int id, long ms, String name, String head, byte[] body) {
        switch (kind) {
            case Order.FETCH: if (Has.FETCH) fetch(id, ms, name, head, body, false); break;
            case Order.STREAM: if (Has.STREAM) fetch(id, ms, name, head, body, true); break;
            case Order.TIMER:
                if (!Has.TIMER) break;
                Runnable ring = () -> finish(id, new Reply(Result.DONE));
                running.put(id, () -> main.removeCallbacks(ring));
                main.postDelayed(ring, ms);
                break;
            case Order.ASSET:
                if (Has.ASSET) storage.execute(() -> {
                    Reply read;
                    try { read = new Reply(Result.DONE, "", FloddView.asset(context.getAssets(), "files/" + name)); } catch (IOException e) { read = new Reply(Result.MISSING); }
                    Reply result = read;
                    main.post(() -> answer(id, result));
                });
                break;
            case Order.LOAD: case Order.SAVE: case Order.REMOVE:
                if (Has.KEEP) storage.execute(() -> {
                    Reply result = store(kind, name, body);
                    main.post(() -> answer(id, result));
                });
                break;
            case Order.DECODE:
                if (!Has.PICTURES) break;
                ByteBuffer size = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
                decode(id, (int) ms, size.getInt(), size.getInt(), size.getInt() != 0);
                break;
            // The frame that needs them waits, see FloddView.doFrame.
            case Order.WORDS: nativeAnswer(host, id, Result.DONE, NONE, words.measure(body)); break;
            case Order.PIECES: nativeAnswer(host, id, Result.DONE, NONE, words.draw(body)); break;
            case Order.OPEN: if (Has.OPEN) open(name); break;
            // Nothing here shows an address, and nobody opens another one after the start.
            case Order.ADDRESS: break;
            case Order.VISIT:
                if (visited) visitor = id;
                else main.post(() -> answer(id, new Reply(Result.DONE, "", Has.NOTE || Has.LINK ? address(context.getIntent()) : NONE)));
                visited = true;
                break;
            // What the app does not use is false in Has, and R8 leaves out all that is behind it.
            case Order.SHARE: if (Has.SHARE) device(id, () -> { Share.text(context, head); return new Reply(Result.DONE); }); break;
            case Order.FILE: if (Has.FILE) device(id, () -> { Share.file(context, name, head, body); return new Reply(Result.DONE); }); break;
            case Order.PHOTO: if (Has.PHOTO) photo(id, ms != 0); break;
            case Order.QUERY: case Order.CHANGE:
                if (Has.DATABASE) database(kind, id, (int) ms, name, head, body);
                break;
            case Order.NOTE: if (Has.NOTE) note(id, name, head); break;
            case Order.PLACE: if (Has.PLACE || Has.EXACT) place(id, Has.EXACT && ms != 0); break;
            case Order.SCAN: if (Has.SCAN) scan(id, name, head); break;
            case Order.NOW:
                if (Has.NOW) {
                    Calendar now = new GregorianCalendar();
                    String text = now.get(Calendar.YEAR) + " " + (now.get(Calendar.MONTH) + 1) + " " + now.get(Calendar.DAY_OF_MONTH) + " "
                            + now.get(Calendar.HOUR_OF_DAY) + " " + now.get(Calendar.MINUTE);
                    main.post(() -> answer(id, new Reply(Result.DONE, "", text.getBytes(StandardCharsets.UTF_8))));
                }
                break;
            case Order.PICK: if (Has.PICK) device(id, () -> { Gear.pick(context, id, name); picks.add(id); return null; }); break;
            case Order.CLIP: if (Has.CLIP) Gear.clip(context, new String(body, StandardCharsets.UTF_8)); break;
            case Order.BUZZ: if (Has.BUZZ) Gear.buzz(context.getWindow().getDecorView(), (int) ms); break;
            case Order.AWAKE: if (Has.AWAKE) Gear.awake(context, ms != 0); break;
            case Order.FULL: if (Has.FULL) Gear.full(context, (ms & 1) != 0, (ms & 2) != 0); break;
            case Order.SOUND:
                if (Has.SOUND && ms != 0) { if (running.get((int) ms) instanceof Gear.Sound) ((Gear.Sound) running.get((int) ms)).tune(head); }
                else if (Has.SOUND) device(id, () -> {
                    running.put(id, Gear.play(context, name, head, body, played -> {
                        Runnable stop = running.get(id);
                        if (stop != null) stop.run();
                        finish(id, new Reply(played ? Result.DONE : Result.REFUSED));
                    }));
                    return null;
                });
                break;
            case Order.SOCKET: if (Has.SOCKET) device(id, () -> { line(id, name); return null; }); break;
            case Order.TELL: if (Has.SOCKET && lines.containsKey((int) ms)) lines.get((int) ms).say(body, head.isEmpty()); break;
            case Order.SHORTCUTS:
                if (Has.KEYS) {
                    listener = id;
                    shortcuts = List.of(new String(body, StandardCharsets.UTF_8).split("\n"));
                    running.put(id, () -> listener = 0);
                }
                break;
            case Order.RETURNED: if (Has.BACK) { returned = id; running.put(id, () -> returned = 0); } break;
            case Order.ONLINE:
                if (Has.ONLINE) running.put(id, Gear.online(context, () -> main.post(() -> {
                    Runnable stop = running.get(id);
                    if (stop != null) stop.run();
                    finish(id, new Reply(Result.DONE));
                })));
                break;
            case Order.CONTROLS:
                if (Has.HELD) {
                    if (held != null) held.stop(); // the app asks again
                    Held now = held = new Held(((FloddActivity) context).view, this, all -> main.post(() -> {
                        if (running.containsKey(id)) answer(id, new Reply(Result.PIECE, "", all.getBytes(StandardCharsets.UTF_8)));
                    }));
                    running.put(id, () -> { now.stop(); if (held == now) held = null; });
                }
                break;
            case Order.RUMBLE:
                if (Has.RUMBLE && held != null) held.rumble((int) ms >>> 27, ((int) ms >> 20 & 127) / 100f, ((int) ms >> 13 & 127) / 100f, (int) ms & 8191);
                break;
            case Order.VIEWS:
                if (Has.VIEW) {
                    if (views == null) views = new Views(context, Has.TALK ? this::hear : null, said -> calls().view(said));
                    views.show(new String(body, StandardCharsets.UTF_8));
                }
                break;
            case Order.TALK:
                if (Has.TALK && Has.VIEW) {
                    if (ms == 0) { ear = id; running.put(id, () -> ear = 0); hear(null, null); }
                    else if (views != null) views.tell(name, new String(body, StandardCharsets.UTF_8));
                }
                break;
            case Order.SECRET:
                if (Has.SECRET) storage.execute(() -> {
                    Reply result = secret((int) ms, name, body);
                    main.post(() -> answer(id, result));
                });
                break;
            case Order.PROVE:
                if (Has.PROVE) device(id, () -> {
                    running.put(id, () -> { });
                    Runnable stop = Proof.ask(context, name, said -> finish(id, new Reply(said == Proof.YES ? Result.DONE : said == Proof.NO ? Result.DISMISSED : Result.REFUSED)));
                    running.replace(id, stop);
                    return null;
                });
                break;
            case Order.ENTER:
                if (Has.ENTER) device(id, () -> {
                    Entry old = entry;
                    entry = new Entry(context, id, name);
                    running.put(id, () -> entry = null);
                    if (old != null) finish(old.id, new Reply(Result.DISMISSED));
                    return null;
                });
                break;
            case Order.RECORD: if (Has.RECORD) record(id, ms); break;
            case Order.RECORDED: if (Has.RECORD) recorded((int) ms); break;
            case Order.CALL:
                if (!Has.CALL) break;
                running.put(id, calls().begin(id, name, body));
                break;
            case Order.COMPUTE:
                if (Has.COMPUTE) new Thread(null, () -> {
                    byte[] found = nativeCompute(body);
                    main.post(() -> answer(id, found == null ? new Reply(Result.REFUSED) : new Reply(Result.DONE, "", found))); // the app ignores what it cancelled
                }, "compute", STACK).start();
                break;
            case Order.FORGET:
                Runnable stop = running.remove(id);
                if (stop != null) stop.run();
                break;
            default: // such as one that only a computer carries out
                Log.w("Flodd", "unknown order " + kind);
                main.post(() -> answer(id, new Reply(Result.REFUSED)));
        }
    }

    // The device, see packages/flodd/extras/device/device.blood

    /** Without a result the answer comes later. */
    private void device(int id, Callable<Reply> work) {
        Reply result;
        try {
            result = work.call();
        } catch (Exception e) { // no app for it, no space, or a rule of the device
            Log.w("Flodd", "the device refused: " + e);
            result = new Reply(Result.REFUSED);
        }
        Reply done = result;
        if (done != null) main.post(() -> answer(id, done));
    }

    /** The same once the person has allowed one of these. */
    private void device(int id, Callable<Reply> work, String... names) {
        Allow.ask(context, () -> device(id, () -> Allow.allowed(context, names) ? work.call() : new Reply(Result.DISMISSED)), names);
    }

    private void photo(int id, boolean library) {
        Callable<Reply> ask = () -> { Photo.ask(context, id, library); return null; };
        // The camera app needs no permission, unless this app has one of its own to ask for.
        if (Has.SCAN && !library) device(id, ask, Manifest.permission.CAMERA);
        else device(id, ask);
    }

    private void place(int id, boolean exact) {
        device(id, () -> Where.find(context, exact, at -> answer(id, at == null ? new Reply(Result.TIMEOUT) : new Reply(Result.DONE, "",
                ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN).putDouble(at.getLatitude()).putDouble(at.getLongitude()).putDouble(at.getAccuracy()).array())))
                ? null : new Reply(Result.MISSING), Where.names(exact));
    }

    private void scan(int id, String close, String hint) {
        device(id, () -> {
            Scan scan = new Scan(context, close, hint, text -> finish(id, text == null ? new Reply(Result.DISMISSED)
                    : text.isEmpty() ? new Reply(Result.REFUSED) : new Reply(Result.DONE, "", text.getBytes(StandardCharsets.UTF_8))));
            running.put(id, scan::dismiss);
            scan.show();
            return null;
        }, Manifest.permission.CAMERA);
    }

    private void record(int id, long longest) {
        // Cancelling counts from the order on, also while the person is asked.
        running.put(id, () -> { });
        Allow.ask(context, () -> {
            if (!running.containsKey(id)) return;
            if (!Allow.allowed(context, Manifest.permission.RECORD_AUDIO)) { main.post(() -> finish(id, new Reply(Result.DISMISSED))); return; }
            try {
                Recording made = new Recording(context, longest, () -> recorded(id));
                recordings.put(id, made);
                running.put(id, () -> {
                    Recording open = recordings.remove(id);
                    if (open != null) open.drop(); // or it has just ended by itself
                });
            } catch (IOException | RuntimeException e) { // no microphone, or another app has it
                Log.w("Flodd", "no recording: " + e);
                main.post(() -> finish(id, new Reply(Result.REFUSED)));
            }
        }, Manifest.permission.RECORD_AUDIO);
    }

    private void recorded(int id) {
        Recording made = recordings.remove(id);
        if (made == null) { // the person is still asked, or it is over already
            main.post(() -> finish(id, new Reply(Result.DISMISSED)));
            return;
        }
        byte[] sound = made.finish();
        main.post(() -> finish(id, sound == null ? new Reply(Result.REFUSED) : new Reply(Result.DONE, "Type: audio/mp4", sound)));
    }

    /** What the page to sign in led back to. */
    boolean entered(Intent intent) {
        Uri to = intent.getData();
        if (!SignedIn.ACTION.equals(intent.getAction()) || to == null) return false;
        Entry e = entry;
        if (e == null) return true;
        entry = null;
        String address = to.toString();
        finish(e.id, e.fits(address) ? new Reply(Result.DONE, e.head(), address.getBytes(StandardCharsets.UTF_8)) : new Reply(Result.REFUSED));
        return true;
    }

    void left() { if (Has.ENTER && entry != null) entry.left(); }

    /** The app is in front, and an address from the page would have come before this. */
    void here() {
        Entry e = entry;
        if (e == null || !e.dismissed()) return;
        entry = null;
        finish(e.id, new Reply(Result.DISMISSED));
    }

    private void note(int id, String address, String head) {
        Runnable show = () -> device(id, () -> {
            Notes.take(context, address, head);
            return new Reply(Notes.allowed(context) ? Result.DONE : Result.DISMISSED);
        });
        if (head.split("\n", 4)[2].isEmpty()) show.run(); // it only takes one back
        else Notes.ask(context, show);
    }

    private void line(int id, String url) {
        lines.put(id, new Line(url, (status, body) -> main.post(() -> {
            if (!lines.containsKey(id)) return;
            if (status == 0) { lines.remove(id); finish(id, new Reply(body == null ? Result.REFUSED : Result.OFFLINE)); }
            else answer(id, new Reply(status, "", body));
        })));
        running.put(id, () -> lines.remove(id).close());
    }

    /** Something that a web page says, or null to look for what one said before. */
    private void hear(String from, String text) {
        if (text != null) said.add(new Reply(Result.DONE, "From: " + from, text.getBytes(StandardCharsets.UTF_8)));
        if (ear != 0 && !said.isEmpty()) { int id = ear; ear = 0; finish(id, said.poll()); }
    }

    /** The person is in front of the app again. */
    void back() {
        if (returned != 0) finish(returned, new Reply(Result.DONE));
    }

    /** Whether a shortcut of the app is this key. */
    boolean shortcut(KeyEvent e, boolean writes) {
        String pressed = listener == 0 ? null : Gear.shortcut(e, shortcuts, writes);
        if (pressed == null) return false;
        int id = listener;
        listener = 0;
        finish(id, new Reply(Result.DONE, "", pressed.getBytes(StandardCharsets.UTF_8)));
        return true;
    }

    /** The person left the app or came back. */
    void shown(boolean on) { if (calls != null) calls.shown(on); }

    private Calls calls() {
        if (calls == null) calls = new Calls(context, () -> closed ? 0 : Core.work(host), (call, result, last) -> {
            if (last) finish(call, result); else if (running.containsKey(call)) answer(call, result);
        });
        return calls;
    }

    /** What an activity brought that the app's own code opened. */
    boolean brought(int id, boolean ok, Intent data) { return calls != null && calls.brought(id, ok, data); }

    /** What another app that `Photo.ask` or `Gear.pick` opened brought back. */
    void result(int id, boolean taken, Intent data) {
        boolean any = Has.PICK && picks.remove(id);
        storage.execute(() -> {
            Reply result;
            try {
                if (any) {
                    Uri file = taken && data != null ? data.getData() : null;
                    Reply found = file == null ? new Reply(Result.DISMISSED) : new Reply(Result.DONE, Gear.about(context, file), Photo.all(context, file));
                    main.post(() -> answer(id, found));
                    return;
                }
                byte[] photo = Photo.read(context, id, taken, data);
                result = photo == null ? new Reply(Result.DISMISSED) : new Reply(Result.DONE, "", photo);
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                Log.w("Flodd", "the file could not be read: " + e);
                result = new Reply(Result.STORAGE);
            }
            Reply done = result;
            main.post(() -> answer(id, done));
        });
    }

    /** The person tapped a notification or a link to the app while it was open. */
    void visit(Intent intent) {
        byte[] address = address(intent);
        if (address.length > 0 && visitor != 0) answer(visitor, new Reply(Result.DONE, "", address));
    }

    /** The address in an intent of Notes or in a link, which counts only once. */
    private static byte[] address(Intent intent) {
        if (Has.LINK && Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            String link = intent.getDataString();
            intent.setData(null);
            // Android shows the intent of the first start again when it brings the app back.
            boolean old = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
            return old ? NONE : inside(link).getBytes(StandardCharsets.UTF_8);
        }
        if (!Has.NOTE) return NONE;
        String address = intent.getStringExtra(Notes.ADDRESS);
        intent.removeExtra(Notes.ADDRESS);
        return address == null ? NONE : address.getBytes(StandardCharsets.UTF_8);
    }

    /** Where in the app a link leads, the same as a browser gives: without what its links begin with, and readable. */
    static String inside(String link) {
        for (String one : Has.LINKS) {
            if (!link.regionMatches(true, 0, one, 0, one.length())) continue;
            String address = link.substring(one.length()).replaceFirst("^[/#]+", "").replaceFirst("/+$", "");
            // Signs with a meaning in an address stay as they are.
            return Uri.decode(address.replaceAll("(?i)%(3B|2F|3F|3A|40|3D|2B|24|2C|23|26)", "%25$1"));
        }
        return "";
    }

    private void open(String url) {
        Uri uri = Uri.parse(url);
        try {
            // Anything else could start parts of other apps.
            if (!OPENED.contains(String.valueOf(uri.getScheme()).toLowerCase(Locale.ROOT))) throw new ActivityNotFoundException("its kind is not allowed");
            context.startActivity(new Intent(uri.getScheme().equalsIgnoreCase("tel") ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            Log.w("Flodd", "not opened: " + url + ": " + e.getMessage());
        }
    }

    private void answer(int id, Reply r) {
        if (closed) return;
        give(id, r);
        run();
    }

    private void give(int id, Reply r) {
        if (nativeAnswer(host, id, r.code, r.head.getBytes(StandardCharsets.UTF_8), r.body)) ask.run();
    }

    /** The first result of a timer or request counts; a cancelled one has none. */
    private void finish(int id, Reply r) {
        if (running.remove(id) != null) answer(id, r);
    }

    static final class Reply {
        final int code;
        final String head;
        final byte[] body;
        Reply(int code) { this(code, "", NONE); }
        Reply(int code, String head, byte[] body) { this.code = code; this.head = head; this.body = body; }
    }

    // Pictures

    /**
     * The pixels stay where the decoder put them, outside of Java's heap, and go as soon as the GPU has them. A direct ByteBuffer would lie
     * in that heap on Android, and both would wait for the next garbage collection. With `own` the core draws them itself, not the GPU.
     */
    private void decode(int id, int level, int w, int h, boolean own) {
        ByteBuffer file = ByteBuffer.allocateDirect(nativeFile(host, id, null));
        nativeFile(host, id, file);
        pictures.execute(() -> {
            Bitmap pixels = null;
            try {
                if (file.capacity() > 0) pixels = Has.SVG && file.get(0) == '<' ? drawing(file, w, h) : pixels(file, level, w, h);
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                Log.w("Flodd", "a picture could not be decoded: " + e);
            }
            Bitmap done = pixels;
            // The order needs its answer even without pixels.
            main.post(() -> {
                if (closed) {
                    if (done != null) done.recycle();
                    return;
                }
                if (nativePixels(host, id, done, w, h, own)) ask.run();
                run();
            });
        });
    }

    /** Android's own decoder also turns a photo upright. Halving step by step averages all pixels. */
    private static Bitmap pixels(ByteBuffer file, int level, int w, int h) throws IOException {
        Bitmap bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(file), (decoder, info, source) -> {
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB));
            // A JPEG can skip up to three halvings before it is decoded, which saves most of the work.
            if (info.getMimeType().equals("image/jpeg")) decoder.setTargetSampleSize(1 << Math.min(level, 3));
        });
        while (bitmap.getWidth() != w || bitmap.getHeight() != h)
            bitmap = instead(bitmap, Bitmap.createScaledBitmap(bitmap, Math.max(w, (bitmap.getWidth() + 1) / 2), Math.max(h, (bitmap.getHeight() + 1) / 2), true));
        // A file with 16 bits per channel can come out wider.
        if (bitmap.getConfig() != Bitmap.Config.ARGB_8888) bitmap = instead(bitmap, bitmap.copy(Bitmap.Config.ARGB_8888, false));
        return bitmap;
    }

    /** Android has no code for SVG files, so the core draws them. */
    private static Bitmap drawing(ByteBuffer file, int w, int h) throws IOException {
        Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        if (nativeDrawing(file, bitmap, w, h)) return bitmap;
        bitmap.recycle();
        throw new IOException("a damaged SVG");
    }

    private static Bitmap instead(Bitmap old, Bitmap now) {
        if (old != now) old.recycle();
        return now;
    }

    // Requests

    /** An answer in pieces has no limit as a whole: ms is how long nothing may come. */
    private void fetch(int id, long ms, String url, String head, byte[] body, boolean pieces) {
        HttpURLConnection connection;
        try {
            connection = prepare(url, head, body, (int) Math.min(ms, Integer.MAX_VALUE));
            // Packed bytes would wait until there are enough to unpack.
            if (Has.STREAM && pieces) connection.setRequestProperty("Accept-Encoding", "identity");
        } catch (IOException | IllegalArgumentException e) {
            Log.w("Flodd", "request refused: " + e.getMessage());
            running.put(id, () -> { });
            main.post(() -> finish(id, new Reply(Result.REFUSED)));
            return;
        }
        // Closing can wait for the network, which Android forbids on the main thread.
        Runnable hangUp = () -> network.execute(connection::disconnect);
        Runnable late = () -> { finish(id, new Reply(Result.TIMEOUT)); hangUp.run(); };
        running.put(id, () -> { main.removeCallbacks(late); hangUp.run(); });
        if (!pieces) main.postDelayed(late, ms);
        Consumer<Reply> each = Has.STREAM && pieces ? piece -> main.post(() -> { if (running.containsKey(id)) answer(id, piece); }) : null;
        network.execute(() -> {
            Reply result = exchange(connection, body, each);
            main.post(() -> { main.removeCallbacks(late); finish(id, result); });
        });
    }

    static HttpURLConnection prepare(String url, String head, byte[] body, int ms) throws IOException {
        URL target = new URL(url);
        if (!target.getProtocol().equals("https") && !target.getProtocol().equals("http"))
            throw new MalformedURLException(target.getProtocol() + " is not supported");
        String[] lines = head.split("\n");
        HttpURLConnection c = (HttpURLConnection) target.openConnection();
        c.setRequestMethod(lines[0]);
        c.setConnectTimeout(ms);
        c.setReadTimeout(ms);
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            c.addRequestProperty(lines[i].substring(0, colon), lines[i].substring(colon + 1).trim());
        }
        if (body.length > 0) {
            // The connection would silently turn a GET into a POST; browsers refuse this too.
            if (lines[0].equals("GET") || lines[0].equals("HEAD")) throw new ProtocolException(lines[0] + " has no body");
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(body.length);
        }
        return c;
    }

    static Reply exchange(HttpURLConnection c, byte[] body, Consumer<Reply> each) {
        try {
            if (body.length > 0) c.getOutputStream().write(body);
            int status = c.getResponseCode();
            if (status < 100) return new Reply(Result.OFFLINE);
            StringBuilder head = new StringBuilder();
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet())
                if (h.getKey() != null) for (String value : h.getValue()) head.append(h.getKey()).append(": ").append(value).append('\n');
            try (InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream()) {
                if (Has.STREAM && each != null) {
                    each.accept(new Reply(status, head.toString(), NONE));
                    byte[] room = new byte[8192];
                    for (int n; in != null && (n = in.read(room)) >= 0; ) if (n > 0) each.accept(new Reply(Result.PIECE, "", Arrays.copyOf(room, n)));
                    return new Reply(Result.DONE);
                }
                return new Reply(status, head.toString(), in == null ? NONE : readAll(in));
            }
        } catch (SocketTimeoutException e) {
            return new Reply(Result.TIMEOUT);
        } catch (IOException | RuntimeException e) {
            // Without the INTERNET permission this is a SecurityException.
            Log.w("Flodd", "request failed: " + e);
            return new Reply(distrusted(e) ? Result.REFUSED : Result.OFFLINE);
        } catch (OutOfMemoryError e) {
            Log.w("Flodd", "the answer is too large: " + e);
            return new Reply(Result.OFFLINE);
        } finally {
            c.disconnect();
        }
    }

    /** Whether the server's certificate is to blame. Another try would not help then. */
    private static boolean distrusted(Throwable e) {
        for (; e != null; e = e.getCause()) if (e instanceof CertificateException || e instanceof SSLPeerUnverifiedException) return true;
        return false;
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] part = new byte[65536];
        for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
        return out.toByteArray();
    }

    // Storage: a file per key, which is replaced in one step

    private Reply store(int kind, String key, byte[] bytes) {
        AtomicFile file = new AtomicFile(new File(folder, fileName(key)));
        try {
            if (kind == Order.LOAD) return new Reply(Result.DONE, "", file.readFully());
            if (kind == Order.REMOVE) file.delete();
            else write(file, bytes);
            return new Reply(Result.DONE);
        } catch (FileNotFoundException e) {
            if (kind == Order.LOAD) return new Reply(Result.MISSING);
            Log.w("Flodd", "storage failed: " + e);
        } catch (IOException e) {
            Log.w("Flodd", "storage failed: " + e);
        }
        return new Reply(Result.STORAGE);
    }

    /** The same files, but encrypted. An app cannot name them, because its keys have no zero byte in front. */
    private Reply secret(int what, String key, byte[] secret) {
        String at = "\0secret " + key;
        try {
            if (what == 2) return store(Order.REMOVE, at, NONE);
            if (what == 1) return store(Order.SAVE, at, Secrets.close(Secrets.key(), secret));
            Reply kept = store(Order.LOAD, at, NONE);
            return kept.code == Result.DONE ? new Reply(Result.DONE, "", Secrets.open(Secrets.key(), kept.body)) : kept;
        } catch (GeneralSecurityException | IOException | RuntimeException e) { // a file from another phone, or a key that the phone lost
            Log.w("Flodd", "a secret cannot be " + (what == 1 ? "kept: " : "read: ") + e);
            return new Reply(what == 1 ? Result.REFUSED : Result.MISSING);
        }
    }

    private void write(AtomicFile file, byte[] bytes) throws IOException {
        folder.mkdirs();
        FileOutputStream out = file.startWrite();
        try {
            out.write(bytes);
            file.finishWrite(out);
        } catch (IOException e) {
            file.failWrite(out);
            throw e;
        }
    }

    /** A key can hold any characters and be longer than a file name. */
    private static String fileName(String key) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8));
            return String.format("%064x", new BigInteger(1, hash));
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError(e);
        }
    }

    // Databases

    private void database(int kind, int id, int count, String name, String steps, byte[] body) {
        // The text of a query says how long it will take, because it did so before.
        String text = kind == Order.CHANGE ? "" : name + "\n" + new String(body, 4, ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN).getInt(), StandardCharsets.UTF_8);
        long from = System.nanoTime();
        if (asked == 0 && from - began < TURN && took.getOrDefault(text, TURN) < QUICK) {
            give(id, database(name, steps, false, count, body));
            took.put(text, System.nanoTime() - from);
            return;
        }
        asked++;
        databases.execute(() -> {
            long start = System.nanoTime();
            Reply result = database(name, steps, kind == Order.CHANGE, count, body);
            long time = System.nanoTime() - start;
            main.post(() -> {
                asked--;
                if (took.size() > 200) took.clear();
                if (kind == Order.QUERY) took.put(text, time);
                answer(id, result);
            });
        });
    }

    private Reply database(String name, String steps, boolean change, int count, byte[] body) {
        try {
            return new Reply(Result.DONE, "", Database.run(context, name, steps.getBytes(StandardCharsets.UTF_8), change, count, body));
        } catch (RuntimeException | OutOfMemoryError e) {
            Log.w("Flodd", "the database refused: " + e.getMessage());
            if (e instanceof SQLiteConstraintException) return new Reply(Result.CONFLICT);
            // SQLite has a class for each trouble of the device. Wrong SQL has none, or comes from our own checks.
            return new Reply(e.getClass() == SQLiteException.class || !(e instanceof SQLiteException) ? Result.REFUSED : Result.STORAGE);
        }
    }

    /** The next order, or null. */
    private static native byte[] nativeOrder(long host);
    /** What the app's `compute` makes of a task, or null when it broke off. For any thread. */
    static native byte[] nativeCompute(byte[] task);
    private static native boolean nativeAnswer(long host, int id, int code, byte[] head, byte[] body);
    /** Copies the file of a DECODE order into out when it fits, and answers its length. */
    private static native int nativeFile(long host, int id, ByteBuffer out);
    /** Draws an SVG into a bitmap of this size, on any thread. */
    private static native boolean nativeDrawing(ByteBuffer file, Bitmap to, int w, int h);

    /** Takes the pixels of a DECODE order, none when that failed, and recycles them once they are used. */
    private static native boolean nativePixels(long host, int id, Bitmap pixels, int w, int h, boolean own);
}
