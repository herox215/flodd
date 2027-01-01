package dev.flodd;

import android.content.Context;
import android.database.Cursor;
import android.database.CursorWindow;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteStatement;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/**
 * The orders QUERY and CHANGE with Android's own SQLite, which apps reach only from Java. It does the same as
 * platform/database/database.c, and packages/flodd/host/embed_work.blood says what the bytes mean.
 */
final class Database {
    private static final int INT = 1, REAL = 2, TEXT = 3, BLOB = 4, HEAD = 24, CELL = 12, WINDOW = 16 << 20;
    private static final Map<String, Database> OPEN = new HashMap<>();

    private final SQLiteDatabase sql;
    /** The length of the steps that have run. */
    private int grown = -1;

    private Database(File file) {
        file.getParentFile().mkdirs();
        sql = SQLiteDatabase.openDatabase(file, new SQLiteDatabase.OpenParams.Builder()
                .addOpenFlags(SQLiteDatabase.CREATE_IF_NECESSARY | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING)
                .setSynchronousMode("NORMAL")
                // Its usual one deletes a damaged file at once.
                .setErrorHandler(damaged -> { }).build());
    }

    /** Databases stay open, also for the next activity of the app. */
    static synchronized byte[] run(Context context, String name, byte[] steps, boolean change, int count, byte[] body) {
        Database db = OPEN.get(name);
        if (db == null) OPEN.put(name, db = new Database(context.getDatabasePath(name + ".db")));
        if (db.grown != steps.length) db.grow(steps);
        ByteBuffer order = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
        return change ? db.change(count, order) : db.query(order);
    }

    /** Runs the steps that this database has not had, all or none, without checking references between tables meanwhile. */
    private void grow(byte[] steps) {
        // Split keeps no empty text at the end.
        String[] all = steps.length == 0 ? new String[0] : new String(steps, StandardCharsets.UTF_8).split("\0");
        sql.setForeignKeyConstraintsEnabled(false);
        sql.beginTransaction();
        try {
            int had = sql.getVersion();
            if (had > all.length) throw new IllegalStateException("the database comes from a newer version of the app");
            for (int i = had; i < all.length; i++) sql.execSQL(all[i]);
            if (had < all.length) sql.setVersion(all.length);
            sql.setTransactionSuccessful();
        } finally {
            sql.endTransaction();
        }
        sql.setForeignKeyConstraintsEnabled(true);
        grown = steps.length;
    }

    private static String text(ByteBuffer from, int length) {
        String text = new String(from.array(), from.position(), length, StandardCharsets.UTF_8);
        from.position(from.position() + length);
        return text;
    }

    private static String statement(ByteBuffer order) {
        String text = text(order, order.getInt());
        order.get();
        return text;
    }

    private static void bind(SQLiteProgram to, int width, ByteBuffer order) {
        for (int i = 1; i <= width; i++) {
            switch (order.get()) {
                case INT: to.bindLong(i, order.getLong()); break;
                case REAL: to.bindDouble(i, order.getDouble()); break;
                case TEXT: to.bindString(i, text(order, order.getInt())); break;
                case BLOB:
                    byte[] bytes = new byte[order.getInt()];
                    order.get(bytes);
                    to.bindBlob(i, bytes);
                    break;
                default: to.bindNull(i);
            }
        }
    }

    private byte[] change(int count, ByteBuffer order) {
        int changed = 0;
        sql.beginTransactionNonExclusive();
        try {
            for (int n = 0; n < count; n++) {
                try (SQLiteStatement run = sql.compileStatement(statement(order))) {
                    int width = order.getInt(), times = order.getInt();
                    for (int i = 0; i < times; i++) {
                        run.clearBindings();
                        bind(run, width, order);
                        changed += run.executeUpdateDelete();
                    }
                }
            }
            long last = DatabaseUtils.longForQuery(sql, "SELECT last_insert_rowid()", null);
            sql.setTransactionSuccessful();
            return head(0, 0, changed, last, 0).array();
        } finally {
            sql.endTransaction();
        }
    }

    private static ByteBuffer head(int columns, int rows, int changed, long last, int more) {
        return ByteBuffer.allocate(HEAD + more).order(ByteOrder.LITTLE_ENDIAN).putInt(columns).putInt(rows).putInt(changed).putInt(0).putLong(last);
    }

    private byte[] query(ByteBuffer order) {
        String text = statement(order);
        if (DatabaseUtils.getSqlStatementType(text) == DatabaseUtils.STATEMENT_UPDATE) throw new IllegalArgumentException("a query cannot change anything");
        int width = order.getInt();
        order.getInt();
        // Without a factory all values would arrive as text, and `? = 1` would be wrong for 1.
        try (Cursor found = sql.rawQueryWithFactory((db, driver, table, query) -> {
            bind(query, width, order);
            SQLiteCursor cursor = new SQLiteCursor(driver, table, query);
            // A result that does not fit into its window runs again for each further part. The usual one has 2 MB.
            cursor.setWindow(new CursorWindow(null, WINDOW));
            return cursor;
        }, text, null, null)) {
            int columns = found.getColumnCount(), rows = found.getCount();
            ByteBuffer out = head(columns, rows, 0, 0, rows * columns * CELL);
            ByteArrayOutputStream heap = new ByteArrayOutputStream();
            while (found.moveToNext()) {
                for (int i = 0; i < columns; i++) {
                    switch (found.getType(i)) {
                        case Cursor.FIELD_TYPE_INTEGER: out.putInt(INT).putLong(found.getLong(i)); break;
                        case Cursor.FIELD_TYPE_FLOAT: out.putInt(REAL).putDouble(found.getDouble(i)); break;
                        case Cursor.FIELD_TYPE_NULL: out.putInt(0).putLong(0); break;
                        case Cursor.FIELD_TYPE_BLOB: put(out, heap, BLOB, found.getBlob(i)); break;
                        default: put(out, heap, TEXT, found.getString(i).getBytes(StandardCharsets.UTF_8));
                    }
                }
            }
            byte[] all = Arrays.copyOf(out.array(), out.capacity() + heap.size());
            System.arraycopy(heap.toByteArray(), 0, all, out.capacity(), heap.size());
            return all;
        }
    }

    private static void put(ByteBuffer out, ByteArrayOutputStream heap, int kind, byte[] bytes) {
        out.putInt(kind | bytes.length << 3).putLong(heap.size());
        heap.write(bytes, 0, bytes.length);
    }
}
