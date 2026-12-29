package dev.flodd;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import java.util.GregorianCalendar;

/**
 * Notifications and reminders. Planned ones are kept under their tag as time, address, title and text on lines, because
 * Android forgets its alarms when the phone restarts. As a receiver this class hears of alarms and restarts.
 */
public final class Notes extends BroadcastReceiver {
    static final String ADDRESS = "address";
    private static final String CHANNEL = "flodd";

    /** Runs `then` when the person has answered, now or earlier. */
    static void ask(Activity activity, Runnable then) {
        if (Build.VERSION.SDK_INT < 33) then.run();
        else Allow.ask(activity, then, Manifest.permission.POST_NOTIFICATIONS);
    }

    static boolean allowed(Context context) { return context.getSystemService(NotificationManager.class).areNotificationsEnabled(); }

    /** `head` holds tag, time, title and text, see embed_work.blood. */
    static void take(Context context, String address, String head) {
        String[] parts = head.split("\n", 4);
        String tag = parts[0], when = parts[1];
        if (Has.REMINDER) forget(context, tag);
        if (parts[2].isEmpty()) context.getSystemService(NotificationManager.class).cancel(tag, 0);
        else if (!Has.REMINDER || when.isEmpty()) show(context, tag, address, parts[2], parts[3]);
        else {
            String[] n = when.split(" ");
            long at = n.length == 1 ? System.currentTimeMillis() + Long.parseLong(when)
                    : new GregorianCalendar(number(n[0]), number(n[1]) - 1, number(n[2]), number(n[3]), number(n[4])).getTimeInMillis();
            kept(context).edit().putString(tag, at + "\n" + address + "\n" + parts[2] + "\n" + parts[3]).apply();
            plan(context, tag, at);
        }
    }

    private static void show(Context context, String tag, String address, String title, String text) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        CharSequence app = context.getApplicationInfo().loadLabel(context.getPackageManager());
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, app, NotificationManager.IMPORTANCE_DEFAULT));
        // The data tells the intents of two notifications apart.
        Intent open = new Intent(context, FloddActivity.class).setData(uri(tag)).putExtra(ADDRESS, address)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        manager.notify(tag, 0, new Notification.Builder(context, CHANNEL)
                .setSmallIcon(context.getResources().getIdentifier("mark", "drawable", context.getPackageName()))
                .setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .build());
    }

    // Reminders

    private static int number(String s) { return Integer.parseInt(s); }

    private static SharedPreferences kept(Context context) { return context.getSharedPreferences("flodd-reminders", Context.MODE_PRIVATE); }

    private static Uri uri(String tag) { return Uri.fromParts("note", tag, null); }

    private static PendingIntent alarm(Context context, String tag) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, Notes.class).setData(uri(tag)), PendingIntent.FLAG_IMMUTABLE);
    }

    /** Exact alarms would need a permission that Android gives only to clocks and calendars. */
    private static void plan(Context context, String tag, long at) {
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(context, tag));
    }

    private static void forget(Context context, String tag) {
        kept(context).edit().remove(tag).apply();
        context.getSystemService(AlarmManager.class).cancel(alarm(context, tag));
    }

    /** Plans all again. Those whose time has passed come at once. */
    static void again(Context context) {
        for (String tag : kept(context).getAll().keySet()) plan(context, tag, Long.parseLong(kept(context).getString(tag, "").split("\n")[0]));
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent.getData() == null) { again(context); return; }
        String tag = intent.getData().getSchemeSpecificPart(), note = kept(context).getString(tag, null);
        if (note == null) return;
        kept(context).edit().remove(tag).apply();
        String[] parts = note.split("\n", 4);
        show(context, tag, parts[1], parts[2], parts[3]);
    }
}
