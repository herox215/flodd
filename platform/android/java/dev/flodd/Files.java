package dev.flodd;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** Lends single files to other apps: a shared one to read, and an empty one that the camera fills. Only who got its address may open it. */
public final class Files extends ContentProvider {
    /** Android empties this folder when it needs the space. */
    static File file(Context context, String name) { return new File(new File(context.getCacheDir(), "flodd"), new File(name).getName()); }

    static Uri lend(Context context, String name, byte[] bytes) throws IOException {
        File file = file(context, name);
        file.getParentFile().mkdirs();
        try (FileOutputStream out = new FileOutputStream(file)) { out.write(bytes); }
        return new Uri.Builder().scheme("content").authority(context.getPackageName() + ".files").appendPath(file.getName()).build();
    }

    private File file(Uri uri) { return file(getContext(), uri.getLastPathSegment()); }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public Cursor query(Uri uri, String[] columns, String where, String[] with, String order) {
        MatrixCursor found = new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
        found.addRow(new Object[] {file(uri).getName(), file(uri).length()});
        return found;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return null; } // the intent says it
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int update(Uri uri, ContentValues values, String where, String[] with) { return 0; }
    @Override public int delete(Uri uri, String where, String[] with) { return 0; }
}
