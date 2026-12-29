package dev.flodd;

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
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.cert.CertificateException;
import java.util.Calendar;
import java.util.GregorianCalendar;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.SSLPeerUnverifiedException;

/**
 * Carries out what the app orders: requests, timers and storage of flodd.Work, pictures to decode and words to draw. All
 * methods belong to the main thread. The numbers are those of packages/flodd/embed_work.blood
 * and embed_words.blood.
 */
final class Jobs {
    private static final int FETCH = 1, TIMER = 2, LOAD = 3, SAVE = 4, REMOVE = 5, FORGET = 6, DECODE = 7, WORDS = 8, PIECES = 9, OPEN = 10, ADDRESS = 11, VISIT = 12,
            SHARE = 14, FILE = 15, PHOTO = 16, NOTE = 17, QUERY = 18, CHANGE = 19, PLACE = 20, SCAN = 21, NOW = 22;
    private static final int DONE = 0, OFFLINE = 1, TIMEOUT = 2, MISSING = 3, STORAGE = 4, REFUSED = 5, DISMISSED = 6, CONFLICT = 7;
    private static final List<String> OPENED = List.of("https", "http", "mailto", "tel");
    private static final byte[] NONE = new byte[0];

    private final Activity context;
    private final long host;
    private final File folder;
    private final Runnable ask;
    private final Words words;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newCachedThreadPool();
    /** One thread, so that storage changes in the order the app asked for. */
    private final ExecutorService storage = Executors.newSingleThreadExecutor();
    /** One thread again, so a long query holds up only other databases. */
    private final ExecutorService databases = Executors.newSingleThreadExecutor();
    /** The core gives only a few pictures at a time. */
    private final ExecutorService pictures = Executors.newFixedThreadPool(2);
    /** How to stop the timers and requests that still run. */
    private final Map<Integer, Runnable> running = new HashMap<>();
    private boolean closed, visited;
    /** The order that waits for the next address. */
    private int visitor;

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
        network.shutdown();
        storage.shutdown();
        databases.shutdown();
        pictures.shutdown();
    }

    private static byte[] chunk(ByteBuffer from) {
        byte[] bytes = new byte[from.getInt()];
        from.get(bytes);
        return bytes;
    }

    private static String text(ByteBuffer from) { return new String(chunk(from), StandardCharsets.UTF_8); }

    private void carryOut(int kind, int id, long ms, String name, String head, byte[] body) {
        switch (kind) {
            case FETCH: fetch(id, ms, name, head, body); break;
            case TIMER:
                Runnable ring = () -> finish(id, new Result(DONE));
                running.put(id, () -> main.removeCallbacks(ring));
                main.postDelayed(ring, ms);
                break;
            case LOAD: case SAVE: case REMOVE:
                storage.execute(() -> {
                    Result result = store(kind, name, body);
                    main.post(() -> answer(id, result));
                });
                break;
            case DECODE:
                ByteBuffer size = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
                decode(id, (int) ms, size.getInt(), size.getInt());
                break;
            // The frame that needs them waits, see FloddView.doFrame.
            case WORDS: nativeAnswer(host, id, DONE, NONE, words.measure(body)); break;
            case PIECES: nativeAnswer(host, id, DONE, NONE, words.draw(body)); break;
            case OPEN: open(name); break;
            // Nothing here shows an address, and nobody opens another one after the start.
            case ADDRESS: break;
            case VISIT:
                if (visited) visitor = id;
                else main.post(() -> answer(id, new Result(DONE, "", Has.NOTE ? address(context.getIntent()) : NONE)));
                visited = true;
                break;
            // What the app does not use is false in Has, and R8 leaves out all that is behind it.
            case SHARE: if (Has.SHARE) device(id, () -> { Share.text(context, head); return new Result(DONE); }); break;
            case FILE: if (Has.FILE) device(id, () -> { Share.file(context, name, head, body); return new Result(DONE); }); break;
            case PHOTO: if (Has.PHOTO) photo(id, ms != 0); break;
            case QUERY: case CHANGE:
                if (Has.DATABASE) databases.execute(() -> {
                    Result result = database(name, head, kind == CHANGE, (int) ms, body);
                    main.post(() -> answer(id, result));
                });
                break;
            case NOTE: if (Has.NOTE) note(id, name, head); break;
            case PLACE: if (Has.PLACE || Has.EXACT) place(id, Has.EXACT && ms != 0); break;
            case SCAN: if (Has.SCAN) scan(id, name, head); break;
            case NOW:
                if (Has.NOW) {
                    Calendar now = new GregorianCalendar();
                    String text = now.get(Calendar.YEAR) + " " + (now.get(Calendar.MONTH) + 1) + " " + now.get(Calendar.DAY_OF_MONTH) + " "
                            + now.get(Calendar.HOUR_OF_DAY) + " " + now.get(Calendar.MINUTE);
                    main.post(() -> answer(id, new Result(DONE, "", text.getBytes(StandardCharsets.UTF_8))));
                }
                break;
            case FORGET:
                Runnable stop = running.remove(id);
                if (stop != null) stop.run();
                break;
            default: Log.w("Flodd", "unknown order " + kind);
        }
    }

    // The device, see packages/flodd/device.blood

    /** Without a result the answer comes later. */
    private void device(int id, Callable<Result> work) {
        Result result;
        try {
            result = work.call();
        } catch (Exception e) { // no app for it, no space, or a rule of the device
            Log.w("Flodd", "the device refused: " + e);
            result = new Result(REFUSED);
        }
        Result done = result;
        if (done != null) main.post(() -> answer(id, done));
    }

    /** The same once the person has allowed one of these. */
    private void device(int id, Callable<Result> work, String... names) {
        Allow.ask(context, () -> device(id, () -> Allow.allowed(context, names) ? work.call() : new Result(DISMISSED)), names);
    }

    private void photo(int id, boolean library) {
        Callable<Result> ask = () -> { Photo.ask(context, id, library); return null; };
        // The camera app needs no permission, unless this app has one of its own to ask for.
        if (Has.SCAN && !library) device(id, ask, Manifest.permission.CAMERA);
        else device(id, ask);
    }

    private void place(int id, boolean exact) {
        device(id, () -> Where.find(context, exact, at -> answer(id, at == null ? new Result(TIMEOUT) : new Result(DONE, "",
                ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN).putDouble(at.getLatitude()).putDouble(at.getLongitude()).putDouble(at.getAccuracy()).array())))
                ? null : new Result(MISSING), Where.names(exact));
    }

    private void scan(int id, String close, String hint) {
        device(id, () -> {
            Scan scan = new Scan(context, close, hint, text -> finish(id, text == null ? new Result(DISMISSED)
                    : text.isEmpty() ? new Result(REFUSED) : new Result(DONE, "", text.getBytes(StandardCharsets.UTF_8))));
            running.put(id, scan::dismiss);
            scan.show();
            return null;
        }, Manifest.permission.CAMERA);
    }

    private void note(int id, String address, String head) {
        Runnable show = () -> device(id, () -> {
            Notes.take(context, address, head);
            return new Result(Notes.allowed(context) ? DONE : DISMISSED);
        });
        if (head.split("\n", 4)[2].isEmpty()) show.run(); // it only takes one back
        else Notes.ask(context, show);
    }

    /** What another app that `Photo.ask` opened brought back. */
    void result(int id, boolean taken, Intent data) {
        storage.execute(() -> {
            Result result;
            try {
                byte[] photo = Photo.read(context, id, taken, data);
                result = photo == null ? new Result(DISMISSED) : new Result(DONE, "", photo);
            } catch (IOException | RuntimeException | OutOfMemoryError e) {
                Log.w("Flodd", "the photo could not be read: " + e);
                result = new Result(STORAGE);
            }
            Result done = result;
            main.post(() -> answer(id, done));
        });
    }

    /** The person tapped a notification while the app was open. */
    void visit(Intent intent) {
        byte[] address = address(intent);
        if (address.length > 0 && visitor != 0) answer(visitor, new Result(DONE, "", address));
    }

    /** The address in an intent of Notes, which counts only once. */
    private static byte[] address(Intent intent) {
        String address = intent.getStringExtra(Notes.ADDRESS);
        intent.removeExtra(Notes.ADDRESS);
        return address == null ? NONE : address.getBytes(StandardCharsets.UTF_8);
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

    private void answer(int id, Result r) {
        if (closed) return;
        if (nativeAnswer(host, id, r.code, r.head.getBytes(StandardCharsets.UTF_8), r.body)) ask.run();
        run();
    }

    /** The first result of a timer or request counts; a cancelled one has none. */
    private void finish(int id, Result r) {
        if (running.remove(id) != null) answer(id, r);
    }

    private static final class Result {
        final int code;
        final String head;
        final byte[] body;
        Result(int code) { this(code, "", NONE); }
        Result(int code, String head, byte[] body) { this.code = code; this.head = head; this.body = body; }
    }

    // Pictures

    /**
     * The pixels stay where the decoder put them, outside of Java's heap, and go as soon as the GPU has them. A direct ByteBuffer would lie
     * in that heap on Android, and both would wait for the next garbage collection.
     */
    private void decode(int id, int level, int w, int h) {
        ByteBuffer file = ByteBuffer.allocateDirect(nativeFile(host, id, null));
        nativeFile(host, id, file);
        pictures.execute(() -> {
            Bitmap pixels = null;
            try {
                if (file.capacity() > 0) pixels = pixels(file, level, w, h);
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
                if (nativePixels(host, id, done, w, h)) ask.run();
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

    private static Bitmap instead(Bitmap old, Bitmap now) {
        if (old != now) old.recycle();
        return now;
    }

    // Requests

    private void fetch(int id, long ms, String url, String head, byte[] body) {
        HttpURLConnection connection;
        try {
            connection = prepare(url, head, body, (int) Math.min(ms, Integer.MAX_VALUE));
        } catch (IOException | IllegalArgumentException e) {
            Log.w("Flodd", "request refused: " + e.getMessage());
            running.put(id, () -> { });
            main.post(() -> finish(id, new Result(REFUSED)));
            return;
        }
        // Closing can wait for the network, which Android forbids on the main thread.
        Runnable hangUp = () -> network.execute(connection::disconnect);
        Runnable late = () -> { finish(id, new Result(TIMEOUT)); hangUp.run(); };
        running.put(id, () -> { main.removeCallbacks(late); hangUp.run(); });
        main.postDelayed(late, ms);
        network.execute(() -> {
            Result result = exchange(connection, body);
            main.post(() -> { main.removeCallbacks(late); finish(id, result); });
        });
    }

    private static HttpURLConnection prepare(String url, String head, byte[] body, int ms) throws IOException {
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

    private static Result exchange(HttpURLConnection c, byte[] body) {
        try {
            if (body.length > 0) c.getOutputStream().write(body);
            int status = c.getResponseCode();
            if (status < 100) return new Result(OFFLINE);
            StringBuilder head = new StringBuilder();
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet())
                if (h.getKey() != null) for (String value : h.getValue()) head.append(h.getKey()).append(": ").append(value).append('\n');
            try (InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream()) {
                return new Result(status, head.toString(), in == null ? NONE : readAll(in));
            }
        } catch (SocketTimeoutException e) {
            return new Result(TIMEOUT);
        } catch (IOException | RuntimeException e) {
            // Without the INTERNET permission this is a SecurityException.
            Log.w("Flodd", "request failed: " + e);
            return new Result(distrusted(e) ? REFUSED : OFFLINE);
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

    private Result store(int kind, String key, byte[] bytes) {
        AtomicFile file = new AtomicFile(new File(folder, fileName(key)));
        try {
            if (kind == LOAD) return new Result(DONE, "", file.readFully());
            if (kind == REMOVE) file.delete();
            else write(file, bytes);
            return new Result(DONE);
        } catch (FileNotFoundException e) {
            if (kind == LOAD) return new Result(MISSING);
            Log.w("Flodd", "storage failed: " + e);
        } catch (IOException e) {
            Log.w("Flodd", "storage failed: " + e);
        }
        return new Result(STORAGE);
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

    private Result database(String name, String steps, boolean change, int count, byte[] body) {
        try {
            return new Result(DONE, "", Database.run(context, name, steps.getBytes(StandardCharsets.UTF_8), change, count, body));
        } catch (RuntimeException | OutOfMemoryError e) {
            Log.w("Flodd", "the database refused: " + e.getMessage());
            if (e instanceof SQLiteConstraintException) return new Result(CONFLICT);
            // SQLite has a class for each trouble of the device. Wrong SQL has none, or comes from our own checks.
            return new Result(e.getClass() == SQLiteException.class || !(e instanceof SQLiteException) ? REFUSED : STORAGE);
        }
    }

    /** The next order, or null. */
    private static native byte[] nativeOrder(long host);
    private static native boolean nativeAnswer(long host, int id, int code, byte[] head, byte[] body);
    /** Copies the file of a DECODE order into out when it fits, and answers its length. */
    private static native int nativeFile(long host, int id, ByteBuffer out);
    /** Takes the pixels of a DECODE order, none when that failed, and recycles them once they are used. */
    private static native boolean nativePixels(long host, int id, Bitmap pixels, int w, int h);
}
