package dev.flodd;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.util.Base64;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import java.util.UUID;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Pushes, for packages/flodd/extras/device/push.blood. The services of Google on the phone take a subscription to Web Push from any app, as they do from its browser: its
 * "sender" is then the public key of the server, and no project at Firebase is needed. A message is encrypted for this app alone, and Pushed.java gets it.
 */
final class Push implements Native {
    static final String SERVICES = "com.google.android.gms", ENDPOINT = "https://fcm.googleapis.com/fcm/send/";
    private static final long PATIENCE = 30_000;

    /** The call that waits for messages. */
    private static Call ear;
    /** Whether the person looks at the app, which FloddActivity knows. */
    static boolean front;

    static SharedPreferences kept(Context context) { return context.getSharedPreferences("flodd-push", Context.MODE_PRIVATE); }

    @Override
    public void call(Call call) throws Exception {
        switch (call.name) {
            case "on":
                Notes.ask(call.activity, () -> {
                    if (!Notes.allowed(call.activity)) call.dismiss();
                    else try { subscribe(call); } catch (GeneralSecurityException e) { call.refuse(); }
                });
                break;
            case "off":
                String key = kept(call.activity).getString("server", null);
                if (key != null) request(call.activity, key, kept(call.activity).getString("subtype", ""), true, said -> { });
                kept(call.activity).edit().clear().apply();
                call.answer("");
                break;
            case "hear":
                ear = call;
                call.onCancel(() -> { if (ear == call) ear = null; });
                break;
            default: call.refuse();
        }
    }

    private static void subscribe(Call call) throws GeneralSecurityException {
        Context context = call.activity;
        String server = call.text().trim().replace("=", "");
        SharedPreferences kept = kept(context);
        // Another server gets another subscription, with keys of its own.
        if (!server.equals(kept.getString("server", null))) {
            KeyPairGenerator maker = KeyPairGenerator.getInstance("EC");
            maker.initialize(new ECGenParameterSpec("secp256r1"));
            KeyPair pair = maker.generateKeyPair();
            byte[] auth = new byte[16];
            new SecureRandom().nextBytes(auth);
            kept.edit().clear().putString("server", server).putString("subtype", "wp:" + UUID.randomUUID())
                    .putString("private", text(pair.getPrivate().getEncoded())).putString("public", text(point((ECPublicKey) pair.getPublic()))).putString("auth", text(auth)).apply();
        }
        Runnable stop = request(context, server, kept.getString("subtype", ""), false, said -> {
            String token = said.getString("registration_id"), error = said.getString("error");
            if (token != null) call.answer(subscription(context, token), "Type: application/json");
            else if ("SERVICE_NOT_AVAILABLE".equals(error) || "TIMEOUT".equals(error)) call.offline();
            else call.refuse();
        });
        call.onCancel(stop);
    }

    /**
     * Asks by a message to a service of theirs, as Google's own library does. A broadcast, which older phones took, is not answered any more. `then` gets
     * the answer, with an error or nothing in it when there is no token. Answers how to stop waiting.
     */
    private static Runnable request(Context context, String server, String subtype, boolean delete, Consumer<Bundle> then) {
        Bundle ask = new Bundle();
        for (String name : new String[] {"sender", "subscription", "X-subscription"}) ask.putString(name, server);
        for (String name : new String[] {"subtype", "X-subtype"}) ask.putString(name, subtype);
        ask.putString("scope", "GCM");
        if (delete) ask.putString("delete", "1");
        Bundle all = new Bundle();
        all.putString("pkg", context.getPackageName());
        all.putBundle("data", ask);
        Line line = new Line(context.getApplicationContext(), all, then);
        if (!line.context.bindService(new Intent("com.google.android.c2dm.intent.REGISTER").setPackage(SERVICES), line, Context.BIND_AUTO_CREATE)) line.end(new Bundle());
        else line.main.postDelayed(line.late, PATIENCE);
        return line::stop;
    }

    /** The way to their service for one question. */
    private static final class Line implements ServiceConnection {
        final Context context;
        final Handler main = new Handler(Looper.getMainLooper());
        final Runnable late = () -> end(new Bundle());
        private final Bundle ask;
        private Consumer<Bundle> then;

        Line(Context context, Bundle ask, Consumer<Bundle> then) {
            this.context = context;
            this.ask = ask;
            this.then = then;
        }

        @Override
        public void onServiceConnected(ComponentName name, IBinder service) {
            Message message = Message.obtain(null, 1, 1, 0); // a question that waits for an answer, and its number
            message.setData(ask);
            message.replyTo = new Messenger(new Handler(Looper.getMainLooper(), answer -> {
                Bundle said = answer.getData().getBundle("data");
                end(said == null ? new Bundle() : said);
                return true;
            }));
            try { new Messenger(service).send(message); } catch (RemoteException e) { end(new Bundle()); }
        }

        @Override public void onServiceDisconnected(ComponentName name) { end(new Bundle()); }

        void end(Bundle said) {
            Consumer<Bundle> now = then;
            stop();
            if (now != null) now.accept(said);
        }

        void stop() {
            if (then == null) return;
            then = null;
            main.removeCallbacks(late);
            context.unbindService(this); // also after a bind that failed, as Android asks for
        }
    }

    static String subscription(Context context, String token) {
        SharedPreferences kept = kept(context);
        return "{\"endpoint\":\"" + ENDPOINT + token + "\",\"expirationTime\":null,\"keys\":{\"p256dh\":\"" + kept.getString("public", "") + "\",\"auth\":\"" + kept.getString("auth", "") + "\"}}";
    }

    /** Whether the app takes a message itself, because the person looks at it. */
    static boolean heard(byte[] message) {
        if (ear == null || !front) return false;
        ear.more(message);
        return true;
    }

    // Encryption, RFC 8291 and 8188

    static byte[] open(Context context, byte[] message) throws GeneralSecurityException {
        SharedPreferences kept = kept(context);
        return open(bytes(kept.getString("private", "")), bytes(kept.getString("public", "")), bytes(kept.getString("auth", "")), message);
    }

    static byte[] open(byte[] own, byte[] ownPoint, byte[] auth, byte[] message) throws GeneralSecurityException {
        // 16 bytes of salt, the size of a record, and the key of the sender with its length. A push has only one record.
        if (message.length < 21 + 65 + 17 || message[20] != 65) throw new GeneralSecurityException("not a push");
        byte[] salt = Arrays.copyOf(message, 16), sender = Arrays.copyOfRange(message, 21, 86);
        KeyFactory keys = KeyFactory.getInstance("EC");
        PrivateKey mine = keys.generatePrivate(new PKCS8EncodedKeySpec(own));
        AlgorithmParameters curve = AlgorithmParameters.getInstance("EC");
        curve.init(new ECGenParameterSpec("secp256r1"));
        ECPoint point = new ECPoint(new BigInteger(1, Arrays.copyOfRange(sender, 1, 33)), new BigInteger(1, Arrays.copyOfRange(sender, 33, 65)));
        KeyAgreement both = KeyAgreement.getInstance("ECDH");
        both.init(mine);
        both.doPhase(keys.generatePublic(new ECPublicKeySpec(point, curve.getParameterSpec(ECParameterSpec.class))), true);
        byte[] first = mac(mac(auth, both.generateSecret()), ascii("WebPush: info\0"), ownPoint, sender, new byte[] {1});
        byte[] key = mac(salt, first);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(mac(key, ascii("Content-Encoding: aes128gcm\0"), new byte[] {1}), 0, 16, "AES"),
                new GCMParameterSpec(128, mac(key, ascii("Content-Encoding: nonce\0"), new byte[] {1}), 0, 12));
        byte[] plain = cipher.doFinal(message, 86, message.length - 86);
        int end = plain.length - 1;
        while (end >= 0 && plain[end] == 0) end--;
        if (end < 0 || plain[end] != 2) throw new GeneralSecurityException("the push does not end");
        return Arrays.copyOf(plain, end);
    }

    private static byte[] mac(byte[] key, byte[]... parts) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        for (byte[] part : parts) mac.update(part);
        return mac.doFinal();
    }

    /** 4, x and y, each of 32 bytes. */
    static byte[] point(ECPublicKey key) {
        ByteBuffer out = ByteBuffer.allocate(65).put((byte) 4);
        for (BigInteger n : new BigInteger[] {key.getW().getAffineX(), key.getW().getAffineY()}) {
            byte[] raw = n.toByteArray(); // with a zero in front, or shorter
            int size = Math.min(raw.length, 32);
            out.put(new byte[32 - size]).put(raw, raw.length - size, size);
        }
        return out.array();
    }

    private static byte[] ascii(String text) { return text.getBytes(StandardCharsets.US_ASCII); }
    static String text(byte[] bytes) { return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP); }
    static byte[] bytes(String text) { return Base64.decode(text, Base64.URL_SAFE); }
}
