package dev.flodd;

import android.app.Activity;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import java.util.HashMap;
import java.util.Map;

/** Runs the code behind `w.call`, see Native.java, and passes on what it answers. */
final class Calls {
    /** Hears an answer on the main thread. More follow unless it is the last. */
    interface Answers { void take(int id, Jobs.Result result, boolean last); }
    /** Something that may throw, as code of an app may. */
    interface Risky { void run() throws Exception; }

    private final Activity activity;
    private final Answers answers;
    private final Handler main = new Handler(Looper.getMainLooper());
    final Map<String, Native> natives = new HashMap<>();
    /** Those that wait for an answer. */
    private final Map<Integer, Call> open = new HashMap<>();

    Calls(Activity activity, Answers answers) {
        this.activity = activity;
        this.answers = answers;
    }

    /** Runs `NAME.what`, and answers how to stop it. */
    Runnable begin(int id, String to, byte[] body) {
        int dot = Math.max(to.lastIndexOf('.'), 0);
        String name = to.substring(0, dot);
        Call call = new Call(this, activity, id, to.substring(Math.min(dot + 1, to.length())), body);
        open.put(id, call);
        guard(call, () -> {
            Native code = natives.get(name);
            if (code == null) natives.put(name, code = Has.code(name));
            if (code == null) throw new ClassNotFoundException("no class " + name + " in the folder android/ is a Native");
            code.call(call);
        });
        return () -> {
            open.remove(id);
            if (call.stop != null) call.stop.run();
        };
    }

    /** A call whose code fails has its answer too. */
    void guard(Call call, Risky code) {
        try {
            code.run();
        } catch (Exception | LinkageError e) {
            Log.w("Flodd", "the call of " + call.name + " failed", e);
            call.refuse();
        }
    }

    /** An answer from any thread. */
    void answer(Call call, Jobs.Result result, boolean last) {
        main.post(() -> {
            if (open.get(call.id) != call) return;
            if (last) open.remove(call.id);
            answers.take(call.id, result, last);
        });
    }

    /** What an activity brought that a call opened. */
    boolean brought(int id, boolean ok, Intent data) {
        Call call = open.get(id);
        if (call == null || call.brought == null) return false;
        Call.Brought then = call.brought;
        call.brought = null;
        guard(call, () -> then.take(ok, data));
        return true;
    }
}
