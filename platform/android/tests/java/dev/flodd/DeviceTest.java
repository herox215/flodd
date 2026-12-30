package dev.flodd;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import java.io.InputStream;
import java.io.OutputStream;
import java.time.Duration;
import java.util.ArrayList;
import java.util.GregorianCalendar;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlarmManager.ScheduledAlarm;

/** Share, Photo, Notes, Files, Allow and Where with Android's own classes. The other apps are played. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class DeviceTest {
    private final Activity activity = Robolectric.buildActivity(Activity.class).create().get();
    private final NotificationManager notes = activity.getSystemService(NotificationManager.class);

    @Before
    public void provider() {
        ProviderInfo info = new ProviderInfo();
        info.authority = activity.getPackageName() + ".files";
        Robolectric.buildContentProvider(Files.class).create(info);
    }

    private Intent shared() { return shadowOf(activity).getNextStartedActivity().getParcelableExtra(Intent.EXTRA_INTENT, Intent.class); }
    private List<ScheduledAlarm> alarms() { return shadowOf(activity.getSystemService(AlarmManager.class)).getScheduledAlarms(); }
    private void ring() { new Notes().onReceive(activity, shadowOf(alarms().get(0).operation).getSavedIntent()); }
    private Notification shown(String tag) { return shadowOf(notes).getNotification(tag, 0); }

    @Test
    public void sharesTextWithItsLink() {
        Share.text(activity, "Title\nhttps://a.b\nOne\nTwo");
        Intent sent = shared();
        assertEquals("One\nTwo\nhttps://a.b", sent.getStringExtra(Intent.EXTRA_TEXT));
        assertEquals("Title", sent.getStringExtra(Intent.EXTRA_SUBJECT));
        Share.text(activity, "\nhttps://a.b\n");
        sent = shared();
        assertEquals("https://a.b", sent.getStringExtra(Intent.EXTRA_TEXT));
        assertNull(sent.getStringExtra(Intent.EXTRA_SUBJECT));
    }

    @Test
    public void lendsASharedFileButNothingElse() throws Exception {
        Share.file(activity, "../../a b.txt", "text/plain", new byte[] {1, 2, 3});
        Intent sent = shared();
        Uri uri = sent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        assertEquals("text/plain", sent.getType());
        assertTrue((sent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
        try (InputStream in = activity.getContentResolver().openInputStream(uri)) { assertArrayEquals(new byte[] {1, 2, 3}, in.readAllBytes()); }
        try (Cursor c = activity.getContentResolver().query(uri, null, null, null, null)) {
            c.moveToFirst();
            assertEquals("a b.txt", c.getString(0));
            assertEquals(3, c.getInt(1));
        }
        // A name cannot lead out of the folder.
        assertEquals("secret", Files.file(activity, "../files/secret").getName());
        assertEquals("flodd", Files.file(activity, "../files/secret").getParentFile().getName());
    }

    @Test
    public void readsWhatTheCameraWrote() throws Exception {
        Photo.ask(activity, 7, false);
        Intent ask = shadowOf(activity).getNextStartedActivityForResult().intent;
        assertEquals(MediaStore.ACTION_IMAGE_CAPTURE, ask.getAction());
        Uri uri = ask.getParcelableExtra(MediaStore.EXTRA_OUTPUT, Uri.class);
        try (OutputStream out = activity.getContentResolver().openOutputStream(uri)) { out.write(new byte[] {4, 5}); }
        assertArrayEquals(new byte[] {4, 5}, Photo.read(activity, 7, true, null));
        // The photo now belongs to the app, and nothing stays behind.
        assertNull(Photo.read(activity, 7, true, null));
        Photo.ask(activity, 8, false);
        assertNull(Photo.read(activity, 8, false, null));
        Photo.ask(activity, 9, true);
        assertEquals(MediaStore.ACTION_PICK_IMAGES, shadowOf(activity).getNextStartedActivityForResult().intent.getAction());
    }

    @Test
    public void showsAndTakesBackANotification() {
        Notes.take(activity, "notes/7", "milk\n\nBuy milk\nTwo\nlitres");
        Notification n = shown("milk");
        assertEquals("Buy milk", n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals("Two\nlitres", n.extras.getString(Notification.EXTRA_TEXT));
        Intent open = shadowOf(n.contentIntent).getSavedIntent();
        assertEquals("notes/7", open.getStringExtra(Notes.ADDRESS));
        assertTrue(shadowOf(n.contentIntent).getFlags() != 0 && (shadowOf(n.contentIntent).getFlags() & PendingIntent.FLAG_IMMUTABLE) != 0);
        Notes.take(activity, "", "milk\n\n\n");
        assertNull(shown("milk"));
    }

    @Test
    public void remindsAtATimeAndAfterARestart() {
        Notes.take(activity, "", "milk\n2030 1 2 9 5\nBuy milk\n");
        long at = new GregorianCalendar(2030, 0, 2, 9, 5).getTimeInMillis();
        assertEquals(at, alarms().get(0).getTriggerAtMs());
        assertNull(shown("milk"));
        // The restart: Android has forgotten the alarm.
        activity.getSystemService(AlarmManager.class).cancel(alarms().get(0).operation);
        assertEquals(0, alarms().size());
        new Notes().onReceive(activity, new Intent(Intent.ACTION_BOOT_COMPLETED));
        assertEquals(at, alarms().get(0).getTriggerAtMs());
        ring();
        assertEquals("Buy milk", shown("milk").extras.getString(Notification.EXTRA_TITLE));
    }

    @Test
    public void aReminderReplacesAnotherAndCanBeTakenBack() {
        long now = System.currentTimeMillis();
        Notes.take(activity, "", "milk\n5000\nOne\n");
        Notes.take(activity, "", "milk\n9000\nTwo\n");
        assertEquals(1, alarms().size());
        assertTrue(alarms().get(0).getTriggerAtMs() >= now + 9000);
        PendingIntent late = alarms().get(0).operation;
        Notes.take(activity, "", "milk\n\n\n");
        assertEquals(0, alarms().size());
        // Even one that is already on its way.
        new Notes().onReceive(activity, shadowOf(late).getSavedIntent());
        assertNull(shown("milk"));
        assertTrue(activity.getSharedPreferences("flodd-reminders", Context.MODE_PRIVATE).getAll().isEmpty());
    }

    // Places

    private final LocationManager places = activity.getSystemService(LocationManager.class);
    private final List<Location> found = new ArrayList<>();

    private void allow(String... names) { shadowOf(activity.getApplication()).grantPermissions(names); }

    private void see(String from, float error) {
        Location at = new Location(from);
        at.setLatitude(52.5);
        at.setAccuracy(error);
        at.setElapsedRealtimeNanos(SystemClock.elapsedRealtimeNanos());
        at.setTime(System.currentTimeMillis());
        shadowOf(places).simulateLocation(from, at);
        shadowOf(Looper.getMainLooper()).idle();
    }

    @Test
    public void theExactPlaceWaitsForAGoodOne() {
        allow(Where.names(true));
        for (String name : List.of("gps", "network")) shadowOf(places).setProviderEnabled(name, true);
        assertTrue(Where.find(activity, true, found::add));
        see("network", 800);
        see("gps", 60);
        assertEquals(0, found.size());
        see("gps", 9);
        assertEquals(9, found.get(0).getAccuracy(), 0);
        // One answer only, and nothing keeps listening.
        see("gps", 5);
        assertEquals(1, found.size());
        assertTrue(shadowOf(places).getLocationUpdateListeners().isEmpty());
        // Without a good one the best counts after a while.
        assertTrue(Where.find(activity, true, found::add));
        see("gps", 70);
        see("network", 900);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(21));
        assertEquals(70, found.get(1).getAccuracy(), 0);
    }

    @Test
    public void aRoughPlaceComesAtOnceOrNotAtAll() {
        allow(Where.names(false));
        shadowOf(places).setProviderEnabled("gps", false);
        shadowOf(places).setProviderEnabled("network", false);
        assertFalse(Where.find(activity, false, found::add));
        shadowOf(places).setProviderEnabled("network", true);
        assertTrue(Where.find(activity, false, found::add));
        see("network", 2000);
        assertEquals(1, found.size());
        assertTrue(Where.find(activity, false, found::add));
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(21));
        assertNull(found.get(1));
    }

    @Test
    public void questionsForPermissionsWaitForEachOther() {
        List<String> done = new ArrayList<>();
        Allow.ask(activity, () -> done.add("a"), "one");
        Allow.ask(activity, () -> done.add("b"), "two", "three");
        Allow.ask(activity, () -> done.add("c"), "three");
        assertEquals(0, done.size());
        assertArrayEquals(new String[] {"one"}, shadowOf(activity).getLastRequestedPermission().requestedPermissions);
        Allow.answered(activity); // refused
        assertEquals(List.of("a"), done);
        assertArrayEquals(new String[] {"two", "three"}, shadowOf(activity).getLastRequestedPermission().requestedPermissions);
        allow("three");
        Allow.answered(activity);
        assertEquals(List.of("a", "b", "c"), done);
        Allow.ask(activity, () -> done.add("d"), "three");
        assertEquals(4, done.size());
        // With one of two, such as the rough place without the exact one, it asks for the rest.
        Allow.ask(activity, () -> done.add("e"), "two", "three");
        assertEquals(4, done.size());
        assertArrayEquals(new String[] {"two", "three"}, shadowOf(activity).getLastRequestedPermission().requestedPermissions);
        Allow.answered(activity); // refused
        assertEquals(5, done.size());
    }
}
