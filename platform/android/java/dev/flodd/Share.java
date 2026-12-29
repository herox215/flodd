package dev.flodd;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import java.io.IOException;

/** The system's share sheet. */
final class Share {
    /** `head` holds a title, a link and the text, see embed_work.blood. */
    static void text(Context context, String head) {
        String[] parts = head.split("\n", 3);
        String text = parts[1].isEmpty() || parts[2].isEmpty() ? parts[1] + parts[2] : parts[2] + "\n" + parts[1];
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        if (!parts[0].isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, parts[0]).putExtra(Intent.EXTRA_TITLE, parts[0]);
        context.startActivity(Intent.createChooser(send, null));
    }

    static void file(Context context, String name, String type, byte[] bytes) throws IOException {
        Uri uri = Files.lend(context, name, bytes);
        Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        // The share sheet shows a preview, and gets the right to read it from here.
        send.setClipData(ClipData.newRawUri(null, uri));
        context.startActivity(Intent.createChooser(send, null));
    }

    private Share() { }
}
