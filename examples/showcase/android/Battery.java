package dev.flodd.showcase;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import dev.flodd.Call;
import dev.flodd.Native;

/** What `w.call("Battery.level", ..)` and `w.call("Battery.follow", ..)` do on Android. */
public final class Battery implements Native {
    private static final IntentFilter CHANGES = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);

    @Override
    public void call(Call call) {
        switch (call.name) {
            case "level":
                Intent now = call.activity.registerReceiver(null, CHANGES);
                if (now == null) call.missing(); else call.answer(percent(now));
                break;
            case "follow":
                BroadcastReceiver heard = new BroadcastReceiver() {
                    @Override public void onReceive(Context context, Intent intent) { call.more(percent(intent)); }
                };
                call.activity.registerReceiver(heard, CHANGES);
                call.onCancel(() -> call.activity.unregisterReceiver(heard));
                break;
            default: call.refuse();
        }
    }

    private static String percent(Intent now) {
        return String.valueOf(100 * now.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) / now.getIntExtra(BatteryManager.EXTRA_SCALE, 100));
    }
}
