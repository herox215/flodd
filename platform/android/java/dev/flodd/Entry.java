package dev.flodd;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Locale;

/** Signing in through the browser, for packages/flodd/extras/device/safe.blood. The page leads back through SignedIn. */
final class Entry {
    final int id;
    private final String back, state = random(), verifier = random();
    private final boolean checked;
    private boolean left;

    /** Opens the page over the app, in a tab that shares its passwords with the browser. */
    Entry(Activity activity, int id, String url) {
        this.id = id;
        back = scheme(activity.getPackageName()) + ":/signed-in";
        checked = url.contains("{state}");
        Uri page = Uri.parse(url.replace("{back}", Uri.encode(back)).replace("{state}", state).replace("{challenge}", challenge(verifier)));
        if (!"https".equalsIgnoreCase(page.getScheme()) && !"http".equalsIgnoreCase(page.getScheme())) throw new IllegalArgumentException("not a web page: " + page.getScheme());
        Bundle tab = new Bundle();
        tab.putBinder("android.support.customtabs.extra.SESSION", null); // any other browser opens it as usual
        activity.startActivity(new Intent(Intent.ACTION_VIEW, page).putExtras(tab));
    }

    /** The name of an app can hold what the start of an address cannot. The build does the same for the manifest. */
    static String scheme(String name) { return name.toLowerCase(Locale.ROOT).replace('_', '-'); }

    void left() { left = true; }

    /** The person came back, and not through the page. */
    boolean dismissed() { return left; }

    /** Whether the page that led back is the one that was asked. */
    boolean fits(String address) { return !checked || address.contains(state); }

    String head() { return "Back: " + back + "\nVerifier: " + verifier; }

    static String challenge(String verifier) {
        try {
            return plain(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError(e);
        }
    }

    private static String random() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return plain(bytes);
    }

    private static String plain(byte[] bytes) { return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP); }
}
