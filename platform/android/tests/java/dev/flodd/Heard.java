package dev.flodd;

import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.content.Intent;
import android.os.Looper;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** An app that calls code and keeps the answers. Its graphics chip works for 7 nanoseconds. */
final class Heard {
    final List<Jobs.Result> answers = new ArrayList<>();
    private final Map<Integer, Runnable> stops = new HashMap<>();
    private final Calls calls;

    Heard(Activity activity) { calls = new Calls(activity, () -> 7, (id, result, last) -> { answers.add(result); if (last && stops.containsKey(id)) stops.remove(id).run(); }); }

    void send(int id, String to, String text) {
        stops.put(id, calls.begin(id, to, text.getBytes(StandardCharsets.UTF_8)));
        shadowOf(Looper.getMainLooper()).idle();
    }

    /** Puts something in the place of code. */
    void use(String name, Native code) { calls.natives.put(name, code); }

    /** A call that nothing has begun to answer. */
    Call open(int id) {
        Call[] made = {null};
        use("Open", new Native() { @Override public void call(Call call) { made[0] = call; } });
        send(id, "Open.it", "");
        return made[0];
    }

    void shown(boolean on) { calls.shown(on); }
    void cancel(int id) { stops.remove(id).run(); }
    boolean brought(int id, boolean ok, Intent data) { return calls.brought(id, ok, data); }

    Jobs.Result last() {
        shadowOf(Looper.getMainLooper()).idle();
        return answers.isEmpty() ? null : answers.get(answers.size() - 1);
    }
}
