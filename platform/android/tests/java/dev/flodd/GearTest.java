package dev.flodd;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.MimeTypeMap;
import java.io.DataInputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** Gear and Line with Android's own classes, and a server that speaks the bytes of RFC 6455. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class GearTest {
    private final Activity activity = Robolectric.buildActivity(Activity.class).create().get();
    private final BlockingQueue<String> heard = new LinkedBlockingQueue<>();

    private void on(int status, byte[] body) { heard.add(status + " " + (body == null ? "refused" : new String(body, StandardCharsets.UTF_8))); }
    private String next() throws InterruptedException { return heard.poll(5, TimeUnit.SECONDS); }

    @Test
    public void asksForTheKindsOfFilesThatFit() {
        shadowOf(MimeTypeMap.getSingleton()).addExtensionMimeTypeMapping("csv", "text/csv");
        Gear.pick(activity, 7, ".csv, application/pdf");
        Intent ask = shadowOf(activity).getNextStartedActivityForResult().intent;
        assertEquals("*/*", ask.getType());
        assertArrayEquals(new String[]{"text/csv", "application/pdf"}, ask.getStringArrayExtra(Intent.EXTRA_MIME_TYPES));
        Gear.pick(activity, 8, ".csv,.strange");
        assertNull(shadowOf(activity).getNextStartedActivityForResult().intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES));
        Gear.pick(activity, 9, "");
        assertEquals("*/*", shadowOf(activity).getNextStartedActivityForResult().intent.getType());
    }

    @Test
    public void copiesAndKeepsTheScreenOn() {
        Gear.clip(activity, "ä");
        assertEquals("ä", ((ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClip().getItemAt(0).getText());
        int on = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        Gear.awake(activity, true);
        assertEquals(on, activity.getWindow().getAttributes().flags & on);
        Gear.awake(activity, false);
        assertEquals(0, activity.getWindow().getAttributes().flags & on);
    }

    @Test
    public void takesTheWholeScreenAndGivesItBack() {
        Gear.full(activity, true, true);
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE, activity.getRequestedOrientation());
        Gear.full(activity, true, false);
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, activity.getRequestedOrientation());
        Gear.full(activity, false, true);
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, activity.getRequestedOrientation());
    }

    @Test
    public void knowsShortcuts() {
        List<String> all = List.of("Mod+K", "Mod+Shift+S", "Up", "F5");
        assertEquals("Mod+K", Gear.shortcut(key(KeyEvent.KEYCODE_K, KeyEvent.META_CTRL_ON), all, true));
        assertNull(Gear.shortcut(key(KeyEvent.KEYCODE_K, 0), all, false));
        assertNull(Gear.shortcut(key(KeyEvent.KEYCODE_S, KeyEvent.META_CTRL_ON), all, false));
        assertEquals("Mod+Shift+S", Gear.shortcut(key(KeyEvent.KEYCODE_S, KeyEvent.META_CTRL_ON | KeyEvent.META_SHIFT_ON), all, false));
        assertEquals("Up", Gear.shortcut(key(KeyEvent.KEYCODE_DPAD_UP, 0), all, false));
        assertNull(Gear.shortcut(key(KeyEvent.KEYCODE_DPAD_UP, 0), all, true));
        assertEquals("F5", Gear.shortcut(key(KeyEvent.KEYCODE_F5, 0), all, false));
    }

    private static KeyEvent key(int code, int held) { return new KeyEvent(0, 0, KeyEvent.ACTION_DOWN, code, 0, held); }

    /** A key of a keyboard that writes `sign` with it. */
    private static KeyEvent key(int code, int held, int sign) {
        return new KeyEvent(0, 0, KeyEvent.ACTION_DOWN, code, 0, held) { @Override public int getUnicodeChar(int with) { return sign; } };
    }

    @Test
    public void knowsShortcutsOnEveryKeyboard() {
        List<String> all = List.of("Mod+K", "Mod+Ü", "/", "^");
        assertEquals("Mod+K", Gear.shortcut(key(KeyEvent.KEYCODE_K, KeyEvent.META_CTRL_ON, 'л'), all, true));
        assertEquals("Mod+K", Gear.shortcut(key(KeyEvent.KEYCODE_K, KeyEvent.META_CTRL_ON, 'κ'), all, true));
        assertEquals("Mod+Ü", Gear.shortcut(key(KeyEvent.KEYCODE_LEFT_BRACKET, KeyEvent.META_CTRL_ON, 'ü'), all, true));
        assertEquals("/", Gear.shortcut(key(KeyEvent.KEYCODE_7, KeyEvent.META_SHIFT_ON, '/'), all, false));
        // A key that waits for the letter it belongs on.
        assertEquals("^", Gear.shortcut(key(KeyEvent.KEYCODE_GRAVE, 0, KeyCharacterMap.COMBINING_ACCENT | '^'), all, false));
        assertNull(Gear.shortcut(key(KeyEvent.KEYCODE_EQUALS, 0, KeyCharacterMap.COMBINING_ACCENT | 0xb4), all, false));
    }

    @Test
    public void aLineCarriesTextsAndBytesBothWays() throws Exception {
        try (ServerSocket server = new ServerSocket(0)) {
            Line line = new Line("ws://localhost:" + server.getLocalPort() + "/a?b=c", this::on);
            Socket s = server.accept();
            DataInputStream in = new DataInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            String asked = head(in);
            assertTrue(asked, asked.startsWith("GET /a?b=c HTTP/1.1\r\nHost: localhost:" + server.getLocalPort()));
            String key = asked.split("Sec-WebSocket-Key: ")[1].split("\r")[0];
            out.write(("HTTP/1.1 101 Switching Protocols\r\nsec-websocket-accept: " + Line.answer(key) + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            assertEquals("101 ", next());
            // A text in two parts with a ping between them, and bytes of 300, whose length takes two more bytes.
            out.write(new byte[]{1, 2, 'a', 'b', (byte) 137, 1, 'p', (byte) 128, 1, 'c'});
            assertEquals("200 abc", next());
            assertEquals("10 p", frame(in));
            out.write(new byte[]{(byte) 130, 126, 1, 44});
            out.write("x".repeat(300).getBytes(StandardCharsets.US_ASCII));
            assertEquals("202 " + "x".repeat(300), next());
            line.say("hä".getBytes(StandardCharsets.UTF_8), true);
            assertEquals("1 hä", frame(in));
            line.say("y".repeat(70000).getBytes(StandardCharsets.UTF_8), false);
            assertEquals("2 " + "y".repeat(70000), frame(in));
            out.write(new byte[]{(byte) 136, 0});
            assertEquals("0 ", next());
            line.say(new byte[1], true); // too late, and no harm
        }
    }

    @Test
    public void aLineSurvivesWordsThatComeTooEarly() throws Exception {
        try (ServerSocket server = new ServerSocket(0)) {
            Line line = new Line("ws://localhost:" + server.getLocalPort(), this::on);
            line.say("early".getBytes(StandardCharsets.UTF_8), true);
            Socket s = server.accept();
            line.say("early".getBytes(StandardCharsets.UTF_8), true);
            DataInputStream in = new DataInputStream(s.getInputStream());
            String asked = head(in);
            line.say("early".getBytes(StandardCharsets.UTF_8), true);
            s.getOutputStream().write(("HTTP/1.1 101 Fine\r\nSec-WebSocket-Accept: " + Line.answer(asked.split("Sec-WebSocket-Key: ")[1].split("\r")[0]) + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            assertEquals("101 ", next());
            line.say("now".getBytes(StandardCharsets.UTF_8), true);
            assertEquals("1 now", frame(in));
            line.close();
            line.close();
        }
    }

    @Test
    public void aLineThatIsClosedBeforeItIsOpenLeavesNothing() throws Exception {
        try (ServerSocket server = new ServerSocket(0)) {
            for (boolean early : new boolean[] {true, false}) {
                Line line = new Line("ws://localhost:" + server.getLocalPort(), this::on);
                if (early) line.close();
                server.setSoTimeout(early ? 300 : 5000);
                try (Socket s = server.accept()) {
                    s.setSoTimeout(5000);
                    if (!early) line.close();
                    while (s.getInputStream().read() >= 0) { } // the other side has hung up
                } catch (java.net.SocketTimeoutException e) {
                    assertTrue(e.toString(), early && e.getMessage().startsWith("Accept"));
                }
            }
        }
    }

    @Test
    public void aLineThatIsClosedOrRefusedSaysSo() throws Exception {
        try (ServerSocket server = new ServerSocket(0)) {
            new Line("ws://localhost:" + server.getLocalPort(), this::on);
            Socket s = server.accept();
            head(new DataInputStream(s.getInputStream()));
            s.getOutputStream().write("HTTP/1.1 101 Fine\r\nSec-WebSocket-Accept: wrong\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            assertEquals("0 ", next());
        }
        assertEquals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", Line.answer("dGhlIHNhbXBsZSBub25jZQ==")); // from the RFC
        assertThrows(IllegalArgumentException.class, () -> new Line("https://a.b", this::on));
        assertThrows(IllegalArgumentException.class, () -> new Line("wss:", this::on));
    }

    private static String head(DataInputStream in) throws Exception {
        StringBuilder text = new StringBuilder();
        while (text.indexOf("\r\n\r\n") < 0) text.append((char) in.readUnsignedByte());
        return text.toString();
    }

    private static String frame(DataInputStream in) throws Exception {
        int kind = in.readUnsignedByte() & 15, second = in.readUnsignedByte();
        assertTrue("a client covers what it says", (second & 128) != 0);
        long size = second & 127;
        if (size == 126) size = in.readUnsignedShort();
        else if (size == 127) size = in.readLong();
        byte[] mask = new byte[4], body = new byte[(int) size];
        in.readFully(mask);
        in.readFully(body);
        for (int i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
        return kind + " " + new String(body, StandardCharsets.UTF_8);
    }
}
