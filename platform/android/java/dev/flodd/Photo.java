package dev.flodd;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;

/** A photo from the camera app or from those of the person. Neither needs a permission. */
final class Photo {
    /** What Flodd shows by itself. Photos can also have formats such as HEIC. */
    private static final List<String> KNOWN = List.of("image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp");

    private static String name(int id) { return "photo" + id + ".jpg"; }

    /** The activity gets the answer with the number `id`. */
    static void ask(Activity activity, int id, boolean library) throws IOException {
        Intent ask;
        if (library) {
            ask = Build.VERSION.SDK_INT >= 33 ? new Intent(MediaStore.ACTION_PICK_IMAGES) : new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE);
            ask.setType("image/*");
        } else {
            Uri uri = Files.lend(activity, name(id), new byte[0]);
            ask = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri);
            ask.setClipData(ClipData.newRawUri(null, uri));
            ask.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        activity.startActivityForResult(ask, id);
    }

    /** The photo for the order `id`, or null without one. Not for the main thread. */
    static byte[] read(Context context, int id, boolean taken, Intent data) throws IOException {
        File file = Files.file(context, name(id));
        try {
            if (!taken) return null;
            if (file.length() > 0) return java.nio.file.Files.readAllBytes(file.toPath());
            Uri uri = data == null ? null : data.getData();
            if (uri == null) return null;
            if (KNOWN.contains(context.getContentResolver().getType(uri))) {
                return all(context, uri);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.getContentResolver(), uri),
                    (decoder, info, source) -> decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE)).compress(Bitmap.CompressFormat.JPEG, 92, out);
            return out.toByteArray();
        } finally {
            file.delete();
        }
    }

    /** The bytes of a file that the person picked. */
    static byte[] all(Context context, Uri uri) throws IOException {
        try (InputStream in = context.getContentResolver().openInputStream(uri)) { return Jobs.readAll(in); }
    }

    private Photo() { }
}
