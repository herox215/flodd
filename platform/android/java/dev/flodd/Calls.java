package dev.flodd;

import android.app.Activity;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/** Runs the code behind `w.call` and `ui.native_view`, see Native.java, and passes on what it answers. */
final class Calls {
    /** Hears an answer on the main thread. More follow unless it is the last. */
    interface Answers { void take(int id, Jobs.Result result, boolean last); }
    /** Something that may throw, as code of an app may. */
    interface Risky { void run() throws Exception; }

    private final Activity activity;
    private final Answers answers;
    /** See {@link Call#chip}. */
    final LongSupplier chip;
    private final Handler main = new Handler(Looper.getMainLooper());
    final Map<String, Native> natives = new HashMap<>();
    /** Those that wait for an answer. */
    private final Map<Integer, Call> open = new HashMap<>();

    Calls(Activity activity, LongSupplier chip, Answers answers) {
        this.activity = activity;
        this.chip = chip;
        this.answers = answers;
    }

    /** Runs `NAME.what`, and answers how to stop it. */
    Runnable begin(int id, String to, byte[] body) {
        int dot = Math.max(to.lastIndexOf('.'), 0);
        String name = to.substring(0, dot);
        Call call = new Call(this, activity, id, to.substring(Math.min(dot + 1, to.length())), body);
        open.put(id, call);
        guard(call, () -> {
            code(name).call(call);
        });
        return () -> {
            open.remove(id);
            if (call.stop != null) call.stop.run();
        };
    }

    /** The person left the app or came back. */
    void shown(boolean on) {
        for (Call call : open.values().toArray(new Call[0])) if (call.again != null) (on ? call.again : call.stop).run();
    }

    private Native code(String name) throws ClassNotFoundException {
        Native code = natives.get(name);
        if (code == null) natives.put(name, code = Has.code(name));
        if (code == null) throw new ClassNotFoundException("no class " + name + " in the folder android/ is a Native");
        return code;
    }

    /** The view for "Camera.preview front". An empty one stands for a view that fails. */
    View view(String said) {
        String[] part = said.split(" ", 2);
        int dot = Math.max(part[0].lastIndexOf('.'), 0);
        View made = null;
        try {
            made = code(part[0].substring(0, dot)).view(activity, part[0].substring(dot + 1), part[1]);
        } catch (Exception | LinkageError e) { Log.w("Flodd", "the view " + said + " failed", e); }
        return made != null ? made : new View(activity);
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
