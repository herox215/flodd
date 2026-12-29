package dev.flodd;

import android.Manifest;
import android.content.Context;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import java.util.List;
import java.util.function.Consumer;

/** Finds out once where the device is, from all that Android offers: satellites, mobile network and Wi-Fi. */
final class Where implements LocationListener {
    private static final long WAIT = 20000; // ms, then the best so far counts
    private static final float EXACT = 25; // m, good enough to stop at once

    private final LocationManager manager;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Consumer<Location> then;
    private final float wanted;
    private Location best;

    /** What to ask the person for. Android lets them choose between both when an app wants the exact place. */
    static String[] names(boolean exact) {
        return exact ? new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}
                : new String[] {Manifest.permission.ACCESS_COARSE_LOCATION};
    }

    private Where(Context context, boolean exact, Consumer<Location> then) {
        manager = context.getSystemService(LocationManager.class);
        this.then = then;
        // A rough place never gets better by waiting.
        wanted = exact && Allow.allowed(context, Manifest.permission.ACCESS_FINE_LOCATION) ? EXACT : Float.MAX_VALUE;
    }

    /** Gives the place to `then`, or null when none came in time. Answers false when the person switched all of it off. */
    static boolean find(Context context, boolean exact, Consumer<Location> then) {
        Where where = new Where(context, exact, then);
        List<String> from = where.manager.getProviders(true);
        from.remove(LocationManager.PASSIVE_PROVIDER);
        // Satellites take long and need power.
        if (!exact && from.size() > 1) from.remove(LocationManager.GPS_PROVIDER);
        for (String name : from) where.manager.requestLocationUpdates(name, 0, 0, where, Looper.getMainLooper());
        where.main.postDelayed(where::stop, WAIT);
        if (from.isEmpty()) where.main.removeCallbacksAndMessages(null);
        return !from.isEmpty();
    }

    private void stop() {
        main.removeCallbacksAndMessages(null);
        manager.removeUpdates(this);
        then.accept(best);
    }

    @Override
    public void onLocationChanged(Location at) {
        if (best == null || at.getAccuracy() < best.getAccuracy()) best = at;
        if (best.getAccuracy() <= wanted) stop();
    }

    // Android 9 and 10 call these without looking whether they are there.
    @Override public void onProviderEnabled(String name) { }
    @Override public void onProviderDisabled(String name) { }
    @Override @SuppressWarnings("deprecation") public void onStatusChanged(String name, int status, Bundle extras) { }
}
