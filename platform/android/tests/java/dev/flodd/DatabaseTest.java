package dev.flodd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.database.sqlite.SQLiteConstraintException;
import android.database.sqlite.SQLiteException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.SQLiteMode;

/** Database.java with the SQLite that Android 14 has. The same cases as platform/database/tests/database.c. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
@SQLiteMode(SQLiteMode.Mode.NATIVE)
public class DatabaseTest {
    private static final String ONE = "CREATE TABLE a (id INTEGER PRIMARY KEY, t TEXT UNIQUE)\0";
    private static final String TWO = ONE + "ALTER TABLE a ADD COLUMN n INTEGER DEFAULT 7\0";
    private final Activity activity = Robolectric.buildActivity(Activity.class).create().get();

    private static final class Order {
        final ByteBuffer bytes = ByteBuffer.allocate(1 << 20).order(ByteOrder.LITTLE_ENDIAN);
        int count;
        Order run(String sql, Object[]... times) {
            byte[] text = sql.getBytes(StandardCharsets.UTF_8);
            bytes.putInt(text.length).put(text).put((byte) 0).putInt(times.length == 0 ? 0 : times[0].length).putInt(Math.max(1, times.length));
            count++;
            for (Object[] values : times) for (Object v : values) {
                if (v == null) bytes.put((byte) 0);
                else if (v instanceof Long) bytes.put((byte) 1).putLong((Long) v);
                else if (v instanceof Double) bytes.put((byte) 2).putDouble((Double) v);
                else if (v instanceof String) { byte[] s = ((String) v).getBytes(StandardCharsets.UTF_8); bytes.put((byte) 3).putInt(s.length).put(s); }
                else { byte[] b = (byte[]) v; bytes.put((byte) 4).putInt(b.length).put(b); }
            }
            return this;
        }
    }

    private static Object[] of(Object... values) { return values; }

    private ByteBuffer run(String steps, boolean change, Order o) {
        byte[] body = java.util.Arrays.copyOf(o.bytes.array(), o.bytes.position());
        return ByteBuffer.wrap(Database.run(activity, "test", steps.getBytes(StandardCharsets.UTF_8), change, o.count, body)).order(ByteOrder.LITTLE_ENDIAN);
    }

    private static Object cell(ByteBuffer rows, int row, int column) {
        int columns = rows.getInt(0), at = 24 + 12 * (row * columns + column), kind = rows.getInt(at);
        if ((kind & 7) == 0) return null;
        if ((kind & 7) == 1) return rows.getLong(at + 4);
        if ((kind & 7) == 2) return rows.getDouble(at + 4);
        byte[] bytes = new byte[kind >>> 3];
        rows.duplicate().position(24 + 12 * columns * rows.getInt(4) + (int) rows.getLong(at + 4)).get(bytes);
        return (kind & 7) == 3 ? new String(bytes, StandardCharsets.UTF_8) : bytes.length;
    }

    @Test
    public void changesAreWholeAndValuesKeepTheirKind() {
        String insert = "INSERT INTO a (t) VALUES (?)";
        ByteBuffer done = run(ONE, true, new Order().run(insert, of("it's"), of("zwei \uD83D\uDE00")));
        assertEquals(2, done.getInt(8));
        assertEquals(2, done.getLong(16));
        assertThrows(SQLiteConstraintException.class, () -> run(ONE, true, new Order().run(insert, of("three"), of("it's"))));
        ByteBuffer rows = run(ONE, false, new Order().run("SELECT id, t FROM a WHERE id > ? ORDER BY id", of(0L)));
        assertEquals(2, rows.getInt(4));
        assertEquals("it's", cell(rows, 0, 1));
        assertEquals("zwei \uD83D\uDE00", cell(rows, 1, 1));
        ByteBuffer kinds = run(ONE, false, new Order().run("SELECT ?, ?, ?, ?, ? = 1, typeof(?)", of(null, -3L, 1.5, new byte[70000], 1L, 2L)));
        assertEquals(null, cell(kinds, 0, 0));
        assertEquals(-3L, cell(kinds, 0, 1));
        assertEquals(1.5, cell(kinds, 0, 2));
        assertEquals(70000, cell(kinds, 0, 3));
        assertEquals(1L, cell(kinds, 0, 4));
        assertEquals("integer", cell(kinds, 0, 5));

        // New steps run once, all or none.
        rows = run(TWO, false, new Order().run("SELECT * FROM a"));
        assertEquals(7L, cell(rows, 0, 2));
        assertThrows(IllegalStateException.class, () -> run(ONE, false, new Order().run("SELECT 1")));
        assertThrows(SQLiteException.class, () -> run(TWO + "CREATE TABLE b (x)\0CREATE TABL c (x)\0", false, new Order().run("SELECT 1")));
        String three = TWO + "CREATE TABLE b (x INTEGER REFERENCES a)\0";
        run(three, true, new Order().run("INSERT INTO b VALUES (?)", of(1L)));
        assertThrows(SQLiteConstraintException.class, () -> run(three, true, new Order().run("INSERT INTO b VALUES (?)", of(99L))));

        assertThrows(IllegalArgumentException.class, () -> run(three, false, new Order().run("DELETE FROM a")));
        assertThrows(SQLiteException.class, () -> run(three, true, new Order().run("SELECT 1")));

        // More rows than fit into one window of Android's cursor.
        Object[][] many = new Object[20][];
        for (int i = 0; i < many.length; i++) many[i] = of("x" + i + "y".repeat(40000));
        run(three, true, new Order().run(insert, many));
        run(three, true, new Order().run("INSERT INTO a (t) SELECT a.t || b.t || c.id FROM a, a AS b, (SELECT 1 AS id UNION SELECT 2) AS c"));
        rows = run(three, false, new Order().run("SELECT t FROM a"));
        assertTrue(rows.capacity() > 20 << 20);
        assertEquals("it's", cell(rows, 0, 0));
    }
}
