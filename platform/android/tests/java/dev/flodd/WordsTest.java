package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.graphics.Bitmap;
import android.graphics.Typeface;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

/** Runs with Android's own text code and fonts, which Robolectric brings for the desktop. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 34, manifest = Config.NONE)
public class WordsTest {
    static { System.loadLibrary("words_test"); }

    private static final int BACK = 2, OPEN = 4 | 8, CUT = 0x80000000;
    private static final int WORDS = 8, PIECES = 9, AGAIN = 64;

    private Words words;

    @Before
    public void start() { words = new Words(font("WorkSans-Regular.ttf", 400), font("WorkSans-Bold.ttf", 700)); }

    private static File file(String name) { return new File(System.getProperty("fonts"), name); }

    private static Typeface font(String name, int weight) { return new Typeface.Builder(file(name)).setWeight(weight).build(); }

    private static ByteBuffer entry(int flags, String text) {
        byte[] utf8 = text.getBytes(StandardCharsets.UTF_8);
        ByteBuffer out = ByteBuffer.allocate(20 + utf8.length).order(ByteOrder.LITTLE_ENDIAN);
        return out.putFloat(40).putInt(flags).position(16).putInt(utf8.length).put(utf8);
    }

    /** Width, ink above and below, and the places inside a word. */
    private record Measured(float w, float up, float down, int[] first, float[] x) { }

    private Measured measure(String text, boolean back) {
        ByteBuffer from = ByteBuffer.wrap(words.measure(entry(back ? BACK : 0, text).array())).order(ByteOrder.LITTLE_ENDIAN);
        float w = from.getFloat(), up = from.getFloat(), down = from.getFloat();
        int[] first = new int[from.getInt()];
        float[] x = new float[first.length];
        for (int i = 0; i < x.length; i++) { first[i] = from.getInt(); x[i] = from.getFloat(); }
        assertEquals(0, from.remaining());
        return new Measured(w, up, down, first, x);
    }

    private record Piece(int w, int h, int left, int top, boolean colored, byte[] bytes) {
        int alpha(int x, int y) {
            x -= left; y -= top;
            if (x < 0 || y < 0 || x >= w || y >= h) return 0;
            return bytes[colored ? (y * w + x) * 4 + 3 : y * w + x] & 255;
        }
    }

    private Piece draw(String text, int flags, int from, int to) {
        ByteBuffer order = entry(flags, text);
        order.putInt(8, from).putInt(12, to);
        ByteBuffer b = ByteBuffer.wrap(words.draw(order.array())).order(ByteOrder.LITTLE_ENDIAN);
        int w = b.getInt(), h = b.getInt(), left = b.getInt(), top = b.getInt();
        boolean colored = b.getInt() == 1;
        byte[] bytes = new byte[w * h * (colored ? 4 : 1)];
        b.get(bytes);
        assertEquals(0, b.remaining());
        return new Piece(w, h, left, top, colored, bytes);
    }

    @Test
    public void anEmojiIsOneColouredLetter() {
        for (String emoji : new String[] {"😀", "👍🏽", "👩‍👩‍👧‍👦", "🇩🇪", "❤️"}) {
            Measured m = measure(emoji, false);
            assertEquals(emoji, 0, m.first.length);
            assertTrue(emoji, m.w > 30 && m.w < 70 && m.up > 20);
            assertTrue(emoji, draw(emoji, OPEN, 0, Math.round(m.w)).colored);
        }
    }

    @Test
    public void lettersOfAnArabicWordJoinAndStayInOrder() {
        Measured word = measure("سلام", true);
        assertEquals(4, word.first.length);
        float alone = 0;
        for (String letter : "س ل ا م".split(" ")) alone += measure(letter, true).w;
        assertTrue("joined letters are narrower", word.w < alone - 5);
        for (int i = 1; i < 4; i++) {
            assertEquals(i * 2, word.first[i]);
            assertTrue(word.x[i] > word.x[i - 1] && word.x[i] < word.w);
        }
    }

    @Test
    public void hindiKeepsSignsTogetherAndThaiBreaksBetweenWords() {
        Measured hindi = measure("हिन्दी", false);
        assertEquals(0, hindi.first[0]);
        assertEquals(6, hindi.first[1]);
        assertTrue(hindi.first.length <= 3);
        Measured thai = measure("ภาษาไทยไม่มี", false);
        int cuts = 0;
        for (int f : thai.first) if ((f & CUT) != 0) cuts++;
        assertTrue("words in Thai: " + cuts, cuts >= 2 && cuts < thai.first.length - 1);
    }

    @Test
    public void theColumnsOfAWordMeet() {
        int w = Math.round(measure("العربية", true).w), middle = w / 2;
        Piece whole = draw("العربية", BACK | OPEN, 0, w), left = draw("العربية", BACK | 4, 0, middle), right = draw("العربية", BACK | 8, middle, w);
        assertTrue(!whole.colored && left.left + left.w == middle && right.left == middle);
        int most = 0;
        for (int y = whole.top; y < whole.top + whole.h; y++) {
            for (int x = whole.left; x < whole.left + whole.w; x++) {
                assertEquals(whole.alpha(x, y), left.alpha(x, y) + right.alpha(x, y));
                most = Math.max(most, whole.alpha(x, y));
            }
        }
        assertEquals(255, most);
    }

    @Test
    public void theExampleShowsAllItsWords() throws Exception {
        int scale = 2, w = 420 * scale, h = 960 * scale;
        long app = open(420, 960, scale, Files.readAllBytes(file("WorkSans-Regular.ttf").toPath()), Files.readAllBytes(file("WorkSans-Bold.ttf").toPath()));
        assertTrue(app != 0);
        int[] pixels = new int[w * h];
        int seen = 0, bits;
        for (int round = 0; ((bits = draw(app, pixels)) & AGAIN) != 0; round++) {
            assertTrue("no end", round < 8);
            byte[] order = order(app);
            assertNotNull(order);
            ByteBuffer head = ByteBuffer.wrap(order).order(ByteOrder.LITTLE_ENDIAN);
            int kind = head.getInt(), id = head.getInt();
            byte[] body = new byte[head.getInt(20)];
            head.position(24).get(body);
            assertTrue(kind == WORDS || kind == PIECES);
            assertTrue(answer(app, id, kind == WORDS ? words.measure(body) : words.draw(body)));
            seen |= 1 << kind;
        }
        assertEquals(1 << WORDS | 1 << PIECES, seen);
        assertEquals(1, bits & 1);
        String shots = System.getenv("SHOTS");
        if (shots == null) return;
        for (int i = 0; i < pixels.length; i++) pixels[i] = pixels[i] & 0xff00ff00 | (pixels[i] & 255) << 16 | pixels[i] >> 16 & 255;
        try (FileOutputStream out = new FileOutputStream(new File(shots, "android.png"))) {
            Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    private static native long open(float w, float h, float scale, byte[] regular, byte[] bold);
    private static native int draw(long app, int[] pixels);
    private static native byte[] order(long app);
    private static native boolean answer(long app, int id, byte[] body);
}
