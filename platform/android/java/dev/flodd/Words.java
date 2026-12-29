package dev.flodd;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.icu.text.BreakIterator;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Measures and draws the words that the app's own font cannot, such as emoji, Arabic or Hindi, with the fonts of
 * Android. packages/flodd/embed_words.blood describes the bytes.
 */
final class Words {
    private static final int BOLD = 1, BACK = 2, OPEN_LEFT = 4, OPEN_RIGHT = 8, SYSTEM = 16, MAY_BREAK = 0x80000000;

    private final Typeface regular, bold;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);
    private final Canvas canvas = new Canvas();
    private final Rect ink = new Rect();
    /** Made for the first word that needs them. */
    private BreakIterator letters, speech;
    private Bitmap sheet;

    /** The app's fonts come first, for a letter of theirs with an accent they lack. */
    Words(Typeface regular, Typeface bold) {
        this.regular = regular;
        this.bold = bold;
        paint.setHinting(Paint.HINTING_OFF);
        paint.setColor(Color.BLACK);
    }

    /** Reads the start of an entry and answers its flags. */
    private int use(ByteBuffer from) {
        paint.setTextSize(from.getFloat());
        int flags = from.getInt();
        boolean heavy = (flags & BOLD) != 0;
        if ((flags & SYSTEM) != 0) paint.setTypeface(heavy ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        else paint.setTypeface(heavy ? bold : regular);
        return flags;
    }

    private static String text(ByteBuffer from) {
        byte[] utf8 = new byte[from.getInt()];
        from.get(utf8);
        return new String(utf8, StandardCharsets.UTF_8);
    }

    byte[] measure(byte[] body) {
        ByteBuffer from = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
        // An entry has 20 bytes and its text, the answer 16 and at most 8 for each byte of the text.
        ByteBuffer out = ByteBuffer.allocate(body.length * 8).order(ByteOrder.LITTLE_ENDIAN);
        while (from.hasRemaining()) {
            boolean back = (use(from) & BACK) != 0;
            from.getLong(); // the columns
            String text = text(from);
            int end = text.length();
            paint.getTextBounds(text, 0, end, ink);
            out.putFloat(paint.getRunAdvance(text, 0, end, 0, end, back, end)).putFloat(-ink.top).putFloat(ink.bottom);
            int count = out.position(), marks = 0;
            out.putInt(0);
            if (letters == null) letters = BreakIterator.getCharacterInstance();
            letters.setText(text);
            boolean unspaced = unspaced(text.charAt(0));
            if (unspaced) {
                if (speech == null) speech = BreakIterator.getWordInstance();
                speech.setText(text);
            }
            int first = 0;
            for (int at = letters.first(), next; (next = letters.next()) != BreakIterator.DONE; at = next) {
                // A word that is a single letter needs no places inside it.
                if (at == 0 && next == end) break;
                out.putInt(first | (at > 0 && unspaced && speech.isBoundary(at) ? MAY_BREAK : 0));
                out.putFloat(paint.getRunAdvance(text, 0, end, 0, end, back, at));
                first += text.substring(at, next).getBytes(StandardCharsets.UTF_8).length;
                marks++;
            }
            out.putInt(count, marks);
        }
        return done(out);
    }

    /** Scripts of Southeast Asia have no spaces between their words. */
    private static boolean unspaced(char c) {
        return c >= 0x0e00 && c < 0x0f00 || c >= 0x1000 && c < 0x10a0 || c >= 0x1780 && c < 0x1800 || c >= 0x1950 && c < 0x1aae;
    }

    byte[] draw(byte[] body) {
        ByteBuffer from = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
        List<byte[]> pieces = new ArrayList<>();
        int size = 0;
        while (from.hasRemaining()) {
            int flags = use(from), left = from.getInt(), right = from.getInt();
            String text = text(from);
            paint.getTextBounds(text, 0, text.length(), ink);
            if ((flags & OPEN_LEFT) != 0) left = Math.min(left, ink.left - 1);
            if ((flags & OPEN_RIGHT) != 0) right = Math.max(right, ink.right + 1);
            byte[] piece = piece(text, (flags & BACK) != 0, left, ink.top - 1, Math.max(1, right - left), ink.height() + 2);
            pieces.add(piece);
            size += piece.length;
        }
        ByteBuffer out = ByteBuffer.allocate(size);
        for (byte[] piece : pieces) out.put(piece);
        return out.array();
    }

    private byte[] piece(String text, boolean back, int left, int top, int w, int h) {
        if (sheet == null || sheet.getWidth() < w || sheet.getHeight() < h) {
            sheet = Bitmap.createBitmap(Math.max(w, sheet == null ? 256 : sheet.getWidth()), Math.max(h, sheet == null ? 64 : sheet.getHeight()), Bitmap.Config.ARGB_8888);
            canvas.setBitmap(sheet);
        }
        sheet.eraseColor(0);
        canvas.drawTextRun(text, 0, text.length(), 0, text.length(), -left, -top, back, paint);
        int[] row = new int[w];
        byte[] pixels = new byte[w * h * 4];
        int colors = 0;
        for (int y = 0, at = 0; y < h; y++) {
            sheet.getPixels(row, 0, w, 0, y, w, 1);
            for (int p : row) {
                int a = p >>> 24;
                pixels[at++] = (byte) (((p >> 16 & 255) * a + 127) / 255);
                pixels[at++] = (byte) (((p >> 8 & 255) * a + 127) / 255);
                pixels[at++] = (byte) (((p & 255) * a + 127) / 255);
                pixels[at++] = (byte) a;
                // Letters are drawn in black.
                colors |= p & 0xffffff;
            }
        }
        boolean colored = colors != 0;
        ByteBuffer out = ByteBuffer.allocate(20 + (colored ? w * h * 4 : w * h)).order(ByteOrder.LITTLE_ENDIAN);
        out.putInt(w).putInt(h).putInt(left).putInt(top).putInt(colored ? 1 : 0);
        if (colored) out.put(pixels);
        else for (int i = 3; i < pixels.length; i += 4) out.put(pixels[i]);
        return out.array();
    }

    private static byte[] done(ByteBuffer out) {
        byte[] bytes = new byte[out.position()];
        out.flip();
        out.get(bytes);
        return bytes;
    }
}
