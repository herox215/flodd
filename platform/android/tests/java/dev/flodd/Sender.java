package dev.flodd;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Encrypts a push as a server does, RFC 8291. */
final class Sender {
    static byte[] close(byte[] to, byte[] auth, byte[] text) throws Exception {
        KeyPairGenerator maker = KeyPairGenerator.getInstance("EC");
        maker.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair own = maker.generateKeyPair();
        ECPublicKey mine = (ECPublicKey) own.getPublic();
        ECPoint point = new ECPoint(new BigInteger(1, Arrays.copyOfRange(to, 1, 33)), new BigInteger(1, Arrays.copyOfRange(to, 33, 65)));
        KeyAgreement both = KeyAgreement.getInstance("ECDH");
        both.init(own.getPrivate());
        both.doPhase(KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(point, mine.getParams())), true);
        byte[] from = Push.point(mine), salt = new byte[16];
        byte[] key = mac(salt, mac(mac(auth, both.generateSecret()), "WebPush: info\0".getBytes(StandardCharsets.US_ASCII), to, from, new byte[] {1}));
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(mac(key, "Content-Encoding: aes128gcm\0\1".getBytes(StandardCharsets.US_ASCII)), 0, 16, "AES"),
                new GCMParameterSpec(128, mac(key, "Content-Encoding: nonce\0\1".getBytes(StandardCharsets.US_ASCII)), 0, 12));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(salt);
        out.write(new byte[] {0, 0, 16, 0, 65});
        out.write(from);
        ByteArrayOutputStream plain = new ByteArrayOutputStream();
        plain.write(text);
        plain.write(new byte[] {2, 0, 0, 0});
        out.write(cipher.doFinal(plain.toByteArray()));
        return out.toByteArray();
    }

    private static byte[] mac(byte[] key, byte[]... parts) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        for (byte[] part : parts) mac.update(part);
        return mac.doFinal();
    }
}
