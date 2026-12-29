package dev.flodd;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.content.Intent;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.util.Arrays;
import javax.crypto.KeyGenerator;
import org.junit.Assert;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** Secrets, Entry and SignedIn with Android's own classes. The key is an ordinary one, because only a phone has the keystore. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class SafeTest {
    private final Activity activity = Robolectric.buildActivity(Activity.class).create().get();

    @Test
    public void aSecretOpensOnlyWithItsKeyAndUnchanged() throws Exception {
        KeyGenerator maker = KeyGenerator.getInstance("AES");
        Key key = maker.generateKey(), other = maker.generateKey();
        byte[] plain = "Sesame ä".getBytes(StandardCharsets.UTF_8), closed = Secrets.close(key, plain);
        assertArrayEquals(plain, Secrets.open(key, closed));
        assertFalse(new String(closed, StandardCharsets.ISO_8859_1).contains("Sesame"));
        assertFalse(Arrays.equals(closed, Secrets.close(key, plain)));
        assertArrayEquals(new byte[0], Secrets.open(key, Secrets.close(key, new byte[0])));
        Assert.assertThrows(GeneralSecurityException.class, () -> Secrets.open(other, closed));
        closed[closed.length - 1] ^= 1;
        Assert.assertThrows(GeneralSecurityException.class, () -> Secrets.open(key, closed));
        Assert.assertThrows(GeneralSecurityException.class, () -> Secrets.open(key, new byte[3]));
    }

    @Test
    public void aPageToSignInGetsWhatItNeeds() {
        // From RFC 7636, appendix B.
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", Entry.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
        assertEquals("com.example.my-app", Entry.scheme("com.example.My_App"));
        Entry e = new Entry(activity, 7, "https://a.b/in?r={back}&s={state}&c={challenge}");
        Uri page = shadowOf(activity).getNextStartedActivity().getData();
        assertEquals(Entry.scheme(activity.getPackageName()) + ":/signed-in", page.getQueryParameter("r"));
        String verifier = e.head().split("Verifier: ")[1];
        assertEquals(43, verifier.length());
        assertEquals(Entry.challenge(verifier), page.getQueryParameter("c"));
        assertNotEquals(verifier, page.getQueryParameter("s"));
        assertTrue(e.fits("x:/signed-in?code=1&state=" + page.getQueryParameter("s")));
        assertFalse(e.fits("x:/signed-in?code=1&state=y"));
        assertFalse(e.dismissed());
        e.left();
        assertTrue(e.dismissed());
        assertTrue(new Entry(activity, 8, "http://a.b").fits("x:/signed-in"));
        Assert.assertThrows(IllegalArgumentException.class, () -> new Entry(activity, 9, "tel:1"));
    }

    @Test
    public void theAddressGetsToTheApp() {
        Intent from = new Intent(Intent.ACTION_VIEW, Uri.parse("x:/signed-in?code=1"));
        SignedIn between = Robolectric.buildActivity(SignedIn.class, from).create().get();
        Intent to = shadowOf(between).getNextStartedActivity();
        assertEquals(FloddActivity.class.getName(), to.getComponent().getClassName());
        assertEquals(SignedIn.ACTION, to.getAction());
        assertEquals(from.getData(), to.getData());
        assertEquals(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP, to.getFlags());
        assertTrue(between.isFinishing());
    }

    @Test
    public void aPhoneThatCannotAskIsNotAPersonWhoSaidNo() {
        assertEquals(Proof.CANNOT, Proof.meaning(BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL));
        assertEquals(Proof.CANNOT, Proof.meaning(BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT));
        assertEquals(Proof.NO, Proof.meaning(BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED));
        assertEquals(Proof.NO, Proof.meaning(BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT));
    }
}
