package dev.flodd;

import static dev.flodd.Numbers.*;
import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPrivateKeySpec;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** Code of the app's own, and pushes, with Android's own classes. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class CallTest {
    private final Activity activity = Robolectric.buildActivity(Activity.class).setup().get();

    /** Example 5 of RFC 8291. */
    @Test
    public void aPushOpensOnlyWithItsKeyAndUnchanged() throws Exception {
        KeyPairGenerator maker = KeyPairGenerator.getInstance("EC");
        maker.initialize(new ECGenParameterSpec("secp256r1"));
        ECPublicKey any = (ECPublicKey) maker.generateKeyPair().getPublic();
        byte[] own = KeyFactory.getInstance("EC").generatePrivate(new ECPrivateKeySpec(new BigInteger(1, Push.bytes("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94")), any.getParams())).getEncoded();
        byte[] point = Push.bytes("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"), auth = Push.bytes("BTBZMqHH6r4Tts7J_aSIgg");
        byte[] message = Push.bytes("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
        assertEquals("When I grow up, I want to be a watermelon", new String(Push.open(own, point, auth, message), StandardCharsets.UTF_8));
        message[100] ^= 1;
        assertThrows(GeneralSecurityException.class, () -> Push.open(own, point, auth, message));
        assertThrows(GeneralSecurityException.class, () -> Push.open(own, point, auth, new byte[30]));
        assertEquals(65, Push.point(any).length);
    }

    @Test
    public void aSubscriptionAsksTheServicesAndAnswersLikeABrowser() throws Exception {
        shadowOf(activity.getApplication()).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS);
        // Their service, which keeps the questions.
        List<Message> asked = new ArrayList<>();
        Messenger services = new Messenger(new Handler(Looper.getMainLooper(), m -> asked.add(Message.obtain(m))));
        shadowOf(activity.getApplication()).setComponentNameAndServiceForBindService(new ComponentName(Push.SERVICES, "Registrar"), services.getBinder());
        Heard jobs = new Heard(activity);
        jobs.send(1, "Push.on", "KEY=");
        Bundle ask = asked(asked);
        assertEquals("KEY", ask.getString("sender"));
        String subtype = ask.getString("subtype");
        assertNull(jobs.last());
        answer(asked, "registration_id", "abc:def");
        JSONObject said = new JSONObject(new String(jobs.last().body, StandardCharsets.UTF_8));
        assertEquals("https://fcm.googleapis.com/fcm/send/abc:def", said.getString("endpoint"));
        assertEquals(65, Push.bytes(said.getJSONObject("keys").getString("p256dh")).length);
        assertEquals(16, Push.bytes(said.getJSONObject("keys").getString("auth")).length);
        // The next start keeps the keys.
        jobs.send(2, "Push.on", "KEY");
        assertEquals(subtype, asked(asked).getString("subtype"));
        answer(asked, "registration_id", "new");
        JSONObject again = new JSONObject(new String(jobs.last().body, StandardCharsets.UTF_8));
        assertEquals(said.getString("keys"), again.getString("keys"));
        assertEquals(Push.ENDPOINT + "new", again.getString("endpoint"));

        // Messages of a server, encrypted as it does it.
        push(subtype, again, "{\"title\":\"Milk\",\"text\":\"Until six\",\"address\":\"notes/7\"}");
        Notification shown = shadowOf(activity.getSystemService(NotificationManager.class)).getAllNotifications().get(0);
        assertEquals("Milk", shown.extras.getString(Notification.EXTRA_TITLE));
        assertEquals("notes/7", shadowOf(shown.contentIntent).getSavedIntent().getStringExtra(Notes.ADDRESS));
        jobs.send(3, "Push.hear", "");
        Push.front = true;
        push(subtype, again, "{\"title\":\"Seen\"}");
        assertEquals("{\"title\":\"Seen\"}", new String(jobs.last().body, StandardCharsets.UTF_8));
        assertEquals(Result.PIECE, jobs.last().code);
        jobs.send(4, "Push.off", "");
        assertEquals("1", asked(asked).getString("delete"));
        push(subtype, again, "{\"title\":\"Late\"}");
        assertEquals(1, shadowOf(activity.getSystemService(NotificationManager.class)).getAllNotifications().size());

        // Two questions at once both get their answer, and one without an answer ends.
        jobs.send(5, "Push.on", "KEY");
        asked(asked);
        jobs.send(6, "Push.on", "KEY");
        asked(asked);
        answer(asked.subList(0, asked.size() - 1), "registration_id", "one");
        assertEquals(Push.ENDPOINT + "one", new JSONObject(new String(jobs.last().body, StandardCharsets.UTF_8)).getString("endpoint"));
        answer(asked, "error", "SERVICE_NOT_AVAILABLE");
        assertEquals(Result.OFFLINE, jobs.last().code);
        jobs.send(7, "Push.on", "KEY");
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(1));
        assertEquals(Result.REFUSED, jobs.last().code);
    }

    /** The newest question to the services. */
    private static Bundle asked(List<Message> all) {
        shadowOf(Looper.getMainLooper()).idle();
        return all.get(all.size() - 1).getData().getBundle("data");
    }

    private static void answer(List<Message> all, String name, String value) throws Exception {
        Bundle said = new Bundle(), data = new Bundle();
        said.putString(name, value);
        data.putBundle("data", said);
        Message back = Message.obtain();
        back.setData(data);
        all.get(all.size() - 1).replyTo.send(back);
        shadowOf(Looper.getMainLooper()).idle();
    }

    private void push(String subtype, JSONObject to, String text) throws Exception {
        byte[] body = Sender.close(Push.bytes(to.getJSONObject("keys").getString("p256dh")), Push.bytes(to.getJSONObject("keys").getString("auth")), text.getBytes(StandardCharsets.UTF_8));
        new Pushed().onReceive(activity, new Intent("com.google.android.c2dm.intent.RECEIVE").putExtra("subtype", subtype).putExtra("rawData", body));
        shadowOf(Looper.getMainLooper()).idle();
    }

    @Test
    public void codeAnswersOnceOrOftenAndHearsOfItsEnd() {
        Heard jobs = new Heard(activity);
        jobs.send(1, "Echo.once", "ä");
        assertEquals("ä", new String(jobs.last().body, StandardCharsets.UTF_8));
        assertEquals("From: echo", jobs.last().head);
        assertEquals(1, jobs.answers.size());
        jobs.send(2, "Echo.often", "");
        Echo.open.more("1");
        Echo.open.more("2");
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals("2", new String(jobs.last().body, StandardCharsets.UTF_8));
        assertEquals(3, jobs.answers.size());
        assertFalse(Echo.stopped);
        jobs.cancel(2);
        assertTrue(Echo.stopped);
        Echo.open.more("3");
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals(3, jobs.answers.size());
        jobs.send(3, "Echo.fails", "");
        assertEquals(Result.REFUSED, jobs.last().code);
        jobs.send(4, "Nobody.home", "");
        assertEquals(Result.REFUSED, jobs.last().code);
        assertArrayEquals(new byte[0], jobs.last().body);
        jobs.send(5, "Echo.opens", "");
        assertEquals("x.PICK", shadowOf(activity).getNextStartedActivityForResult().intent.getAction());
        assertTrue(jobs.brought(5, true, new Intent("back")));
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals("back", new String(jobs.last().body, StandardCharsets.UTF_8));
    }

    @Test
    public void codeHearsHowLongTheGraphicsChipWorks() { assertEquals(7, new Heard(activity).open(1).chip()); }
}
