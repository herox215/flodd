package dev.flodd;

import android.app.Activity;
import android.content.Intent;
import android.view.View;
import android.widget.TextView;

/** Stands in for the code of an app in CallTest and ViewsTest. */
public final class Echo implements Native {
    static Call open;
    static boolean stopped;

    @Override
    public void call(Call call) {
        switch (call.name) {
            case "once": call.answer(call.text(), "From: echo"); call.answer("again"); break;
            case "often": open = call; call.onCancel(() -> stopped = true); break;
            case "opens": call.start(new Intent("x.PICK"), (ok, data) -> call.answer(ok ? data.getAction() : "no")); break;
            default: throw new IllegalStateException(call.name);
        }
    }

    @Override
    public View view(Activity activity, String what, String text) {
        if (!what.equals("words")) return null;
        TextView view = new TextView(activity);
        view.setText(what + ": " + text);
        return view;
    }
}
