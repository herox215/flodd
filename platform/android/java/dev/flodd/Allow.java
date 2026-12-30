package dev.flodd;

import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import java.util.ArrayDeque;

/** Asks the person for permissions. Android shows one question at a time, so the others wait. */
final class Allow {
    private static final ArrayDeque<Allow> waiting = new ArrayDeque<>();
    private static boolean asking;

    private final Runnable then;
    private final String[] names;

    private Allow(Runnable then, String[] names) { this.then = then; this.names = names; }

    /** Runs `then` when the person has answered, now or earlier. */
    static void ask(Activity activity, Runnable then, String... names) {
        waiting.add(new Allow(then, names));
        if (!asking) next(activity);
    }

    /** Whether one of them is allowed: who asks for the exact place may get only the rough one. */
    static boolean allowed(Context context, String... names) {
        for (String name : names) if (context.checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED) return true;
        return false;
    }

    /** Whether nothing is left to ask for. With the rough place alone Android asks whether the app may have the exact one. */
    private static boolean all(Context context, String... names) {
        for (String name : names) if (context.checkSelfPermission(name) != PackageManager.PERMISSION_GRANTED) return false;
        return true;
    }

    static void answered(Activity activity) {
        asking = false;
        if (!waiting.isEmpty()) waiting.remove().then.run();
        if (!asking) next(activity);
    }

    private static void next(Activity activity) {
        for (Allow a; (a = waiting.peek()) != null; ) {
            if (!all(activity, a.names)) {
                asking = true;
                activity.requestPermissions(a.names, 0);
                return;
            }
            waiting.remove().then.run();
        }
    }
}
