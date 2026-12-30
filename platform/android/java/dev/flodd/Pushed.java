package dev.flodd;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import org.json.JSONException;
import org.json.JSONObject;

/** Hears the services of Google, also while the app is closed: a message for a subscription of Push.java. Only they may send it something. */
public final class Pushed extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        byte[] message = intent.getByteArrayExtra("rawData");
        // One of a subscription that is over.
        if (message == null || !Push.kept(context).getString("subtype", "-").equals(intent.getStringExtra("subtype"))) return;
        try {
            byte[] plain = Push.open(context, message);
            if (Push.heard(plain)) return;
            JSONObject note = new JSONObject(new String(plain, StandardCharsets.UTF_8));
            String title = note.optString("title"), text = note.optString("text");
            if (!title.isEmpty()) Notes.show(context, note.optString("tag", "push"), note.optString("address"), title, text);
        } catch (GeneralSecurityException | JSONException | RuntimeException e) {
            Log.w("Flodd", "a push that nobody can read: " + e);
        }
    }
}
