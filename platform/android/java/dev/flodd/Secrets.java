package dev.flodd;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.spec.GCMParameterSpec;

/** Encrypts the secrets of packages/flodd/extras/device/safe.blood with a key that the phone does not give out, not even to this app. */
final class Secrets {
    private static final String KIND = "AES/GCM/NoPadding";
    private static final int START = 12, TAG = 128;

    static Key key() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        Key known = store.getKey("flodd", null);
        if (known != null) return known;
        KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        maker.init(new KeyGenParameterSpec.Builder("flodd", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return maker.generateKey();
    }

    static byte[] close(Key key, byte[] plain) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance(KIND);
        c.init(Cipher.ENCRYPT_MODE, key);
        byte[] start = c.getIV(), rest = c.doFinal(plain), all = Arrays.copyOf(start, START + rest.length);
        System.arraycopy(rest, 0, all, START, rest.length);
        return all;
    }

    static byte[] open(Key key, byte[] closed) throws GeneralSecurityException {
        if (closed.length < START) throw new GeneralSecurityException("too short");
        Cipher c = Cipher.getInstance(KIND);
        c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG, closed, 0, START));
        return c.doFinal(closed, START, closed.length - START);
    }

    private Secrets() { }
}
