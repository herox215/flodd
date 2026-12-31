package dev.flodd;

import android.security.NetworkSecurityPolicy;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ProtocolException;
import java.net.Socket;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/** A web socket (RFC 6455), which Android has no class for. One thread hears and one speaks; nothing here belongs to the main thread. */
final class Line {
    interface Heard {
        /** 101 when the line is open, 200 for a text, 202 for bytes, and 0 once it is closed. A `null` instead of bytes: the address is refused. */
        void on(int status, byte[] body);
    }

    private static final int MORE = 0, TEXT = 1, BYTES = 2, CLOSE = 8, PING = 9, PONG = 10, WAIT = 30000, LONGEST = 64 << 20;

    private final URI url;
    private final Heard heard;
    private final SecureRandom random = new SecureRandom();
    private final ExecutorService mouth = Executors.newSingleThreadExecutor();
    private volatile Socket socket;
    private volatile boolean ready, closed;

    Line(String url, Heard heard) {
        this.url = URI.create(url);
        this.heard = heard;
        String kind = String.valueOf(this.url.getScheme()).toLowerCase(Locale.ROOT);
        if (this.url.getHost() == null || !(kind.equals("wss") || kind.equals("ws"))) throw new IllegalArgumentException("no address of a line: " + url);
        new Thread(this::listen, "line").start();
    }

    /** What is said before the line is open or after its end is lost. */
    void say(byte[] body, boolean text) {
        if (ready && !closed) send(text ? TEXT : BYTES, body);
    }

    /** Nothing is heard after this. */
    void close() {
        closed = true;
        if (ready) send(CLOSE, new byte[]{3, (byte) 232}); // 1000, all is well
        else speak(this::hangUp);
        mouth.shutdown();
    }

    private void listen() {
        boolean refused = false;
        try {
            DataInputStream in = open();
            ready = true;
            tell(101, new byte[0]);
            ByteArrayOutputStream parts = new ByteArrayOutputStream();
            int kind = MORE;
            while (true) {
                int first = in.readUnsignedByte(), second = in.readUnsignedByte(), what = first & 15;
                long size = second & 127;
                if (size == 126) size = in.readUnsignedShort();
                else if (size == 127) size = in.readLong();
                if ((second & 128) != 0 || size < 0 || size + parts.size() > LONGEST) throw new ProtocolException("a frame that no server may send");
                byte[] body = new byte[(int) size];
                in.readFully(body);
                if (what == CLOSE) { send(CLOSE, body); break; }
                if (what == PING) { send(PONG, body); continue; }
                if (what == PONG) continue;
                if (what != MORE) kind = what;
                parts.write(body);
                if ((first & 128) == 0) continue;
                tell(kind == TEXT ? 200 : 202, parts.toByteArray());
                parts.reset();
            }
        } catch (SecurityException | javax.net.ssl.SSLPeerUnverifiedException | javax.net.ssl.SSLHandshakeException e) {
            android.util.Log.w("Flodd", "line refused: " + e.getMessage());
            refused = true;
        } catch (IOException e) {
            // closed by the network, the server or the app
        }
        tell(0, refused ? null : new byte[0]);
        closed = true;
        mouth.shutdown();
        hangUp();
    }

    private void tell(int status, byte[] body) { if (!closed) heard.on(status, body); }

    private DataInputStream open() throws IOException {
        boolean safe = url.getScheme().equalsIgnoreCase("wss");
        // The same rule that Android has for `http:`.
        if (!safe && !NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted(url.getHost())) throw new SecurityException("only wss: is allowed");
        Socket line = new Socket();
        socket = line;
        if (closed) throw new IOException("closed before it was open");
        int port = url.getPort() > 0 ? url.getPort() : safe ? 443 : 80;
        line.connect(new InetSocketAddress(url.getHost(), port), WAIT);
        line.setTcpNoDelay(true);
        line.setSoTimeout(WAIT);
        if (safe) {
            SSLSocket inside = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(line, url.getHost(), port, true);
            SSLParameters rules = inside.getSSLParameters();
            rules.setEndpointIdentificationAlgorithm("HTTPS"); // or any valid certificate would do
            inside.setSSLParameters(rules);
            inside.startHandshake();
            socket = line = inside;
        }
        byte[] key = new byte[16];
        random.nextBytes(key);
        String mine = Base64.getEncoder().encodeToString(key);
        String path = (url.getRawPath().isEmpty() ? "/" : url.getRawPath()) + (url.getRawQuery() == null ? "" : "?" + url.getRawQuery());
        String host = url.getHost() + (url.getPort() > 0 ? ":" + url.getPort() : "");
        line.getOutputStream().write(("GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                + "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: " + mine + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        DataInputStream in = new DataInputStream(new BufferedInputStream(line.getInputStream()));
        boolean agreed = false, status = false;
        for (String text; !(text = line(in)).isEmpty(); ) {
            if (!status) { if (!text.startsWith("HTTP/1.1 101")) throw new ProtocolException(text); status = true; }
            int colon = text.indexOf(':');
            if (colon > 0 && text.substring(0, colon).equalsIgnoreCase("Sec-WebSocket-Accept")) agreed = text.substring(colon + 1).trim().equals(answer(mine));
        }
        if (!agreed) throw new ProtocolException("the server does not speak over a line");
        line.setSoTimeout(0);
        return in;
    }

    static String answer(String key) {
        try {
            byte[] text = (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII);
            return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest(text));
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError(e); // every Android has it
        }
    }

    private static String line(DataInputStream in) throws IOException {
        StringBuilder text = new StringBuilder();
        for (int c; (c = in.readUnsignedByte()) != '\n'; ) {
            if (c != '\r') text.append((char) c);
            if (text.length() > 8192) throw new ProtocolException("too long");
        }
        return text.toString();
    }

    private void send(int kind, byte[] body) {
        speak(() -> {
            byte[] mask = new byte[4];
            random.nextBytes(mask);
            ByteBuffer all = ByteBuffer.allocate(body.length + 14).put((byte) (128 | kind));
            if (body.length < 126) all.put((byte) (128 | body.length));
            else if (body.length < 65536) all.put((byte) 254).putShort((short) body.length);
            else all.put((byte) 255).putLong(body.length);
            all.put(mask);
            for (int i = 0; i < body.length; i++) all.put((byte) (body[i] ^ mask[i & 3]));
            try {
                OutputStream out = socket.getOutputStream();
                out.write(all.array(), 0, all.position());
                out.flush();
            } catch (IOException e) {
                hangUp(); // the other thread tells
            }
            if (kind == CLOSE) hangUp();
        });
    }

    private void speak(Runnable what) {
        try { mouth.execute(what); } catch (RejectedExecutionException e) { /* closed at the same moment */ }
    }

    private void hangUp() {
        try { if (socket != null) socket.close(); } catch (IOException e) { /* it is gone */ }
    }
}
