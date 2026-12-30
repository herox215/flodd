package dev.flodd.code;

import dev.flodd.Call;
import dev.flodd.Native;

/** `w.call("Text.backwards", ..)`. */
public final class Text implements Native {
    @Override
    public void call(Call call) {
        if (call.name.equals("backwards")) call.answer(new StringBuilder(call.text()).reverse().toString());
        else call.refuse();
    }
}
