package dev.flodd;

import static dev.flodd.Numbers.*;

import android.app.Activity;
import android.content.Intent;
import android.content.IntentSender;
import java.nio.charset.StandardCharsets;

/** One call of the app, which wants an answer. Only the first of {@code answer}, {@code refuse}, {@code dismiss} and {@code missing} counts. */
public final class Call {
    /** Hears what an activity brought that {@link #start} opened. */
    public interface Brought { void take(boolean ok, Intent data); }

    /** What to do: {@code level} for {@code w.call("Battery.level", ..)}. */
    public final String name;
    public final byte[] body;
    public final Activity activity;
    private final Calls calls;
    final int id;
    Runnable stop;
    Runnable again;
    Brought brought;

    Call(Calls calls, Activity activity, int id, String name, byte[] body) {
        this.calls = calls;
        this.activity = activity;
        this.id = id;
        this.name = name;
        this.body = body;
    }

    public String text() { return new String(body, StandardCharsets.UTF_8); }

    public void answer(String text) { answer(text, ""); }
    /** {@code head} holds lines {@code Name: value}, which {@code r.header("Name")} finds in the app. */
    public void answer(String text, String head) { answer(text.getBytes(StandardCharsets.UTF_8), head); }
    public void answer(byte[] bytes) { answer(bytes, ""); }
    public void answer(byte[] bytes, String head) { calls.answer(this, new Jobs.Reply(Result.DONE, head, bytes), true); }

    /** An answer after which others follow. The app takes them with {@code w.called}. */
    public void more(String text) { more(text, ""); }
    public void more(String text, String head) { more(text.getBytes(StandardCharsets.UTF_8), head); }
    public void more(byte[] bytes) { more(bytes, ""); }
    public void more(byte[] bytes, String head) { calls.answer(this, new Jobs.Reply(Result.PIECE, head, bytes), false); }

    /** {@code .Err(.Refused)}: it does not work here. */
    public void refuse() { fail(Result.REFUSED); }
    /** {@code .Err(.Dismissed)}: the person did not want it. */
    public void dismiss() { fail(Result.DISMISSED); }
    /** {@code .Err(.Missing)}: there is no such thing. */
    public void missing() { fail(Result.MISSING); }
    /** {@code .Err(.Offline)}: no connection. */
    public void offline() { fail(Result.OFFLINE); }
    private void fail(int code) { calls.answer(this, new Jobs.Reply(code), true); }

    /** Runs when the app cancels the call or closes before the last answer. */
    public void onCancel(Runnable stop) { this.stop = stop; }

    /** For a sensor and the like: runs {@code start} now and whenever the person comes back to the app, and {@code stop} when they leave it or as in {@link #onCancel}. */
    public void whileShown(Runnable start, Runnable stop) {
        again = start;
        onCancel(stop);
        start.run();
    }

    /** How long the graphics chip worked on one of the last pictures, in nanoseconds, or 0 where the phone does not say. The first ask begins to measure. Only on the main thread. */
    public long chip() { return calls.chip.getAsLong(); }

    /** Asks the person for these permissions, unless they are given, and goes on. When they say no to one, the call ends with {@code .Err(.Dismissed)}. */
    public void allow(Runnable then, String... permissions) {
        activity.runOnUiThread(() -> Allow.ask(activity, () -> {
            for (String one : permissions) if (!Allow.allowed(activity, one)) { dismiss(); return; }
            calls.guard(this, then::run);
        }, permissions));
    }

    /** Opens another activity and hears what it brings back. */
    public void start(Intent intent, Brought then) {
        calls.guard(this, () -> { brought = then; activity.startActivityForResult(intent, id); });
    }

    /** The same for a dialog of the system. */
    public void start(IntentSender dialog, Brought then) {
        calls.guard(this, () -> { brought = then; activity.startIntentSenderForResult(dialog, id, null, 0, 0, 0); });
    }
}
