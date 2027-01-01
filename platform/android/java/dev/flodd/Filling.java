package dev.flodd;

import static dev.flodd.Numbers.*;

import android.graphics.Rect;
import android.view.View;
import android.view.ViewStructure;
import android.view.autofill.AutofillManager;
import android.view.autofill.AutofillValue;
import java.util.List;

/**
 * Lets a password manager fill in the fields that say what they are for, and keep what was written there. To Android they are
 * children of the one view, by the numbers that {@link Reader} gives them.
 */
final class Filling {
    /** By the purpose of a field, see PURPOSE in numbers.blood. The words that View does not have are those of androidx. */
    private static final String[] HINTS = {null, null, View.AUTOFILL_HINT_EMAIL_ADDRESS, null, View.AUTOFILL_HINT_PHONE, View.AUTOFILL_HINT_PASSWORD,
            View.AUTOFILL_HINT_PASSWORD, View.AUTOFILL_HINT_USERNAME, "newPassword", null, "smsOTPCode"};

    private final View view;
    private final Reader.Typing typing;
    private final AutofillManager manager;
    /** The field that the person writes in, null without one, and what the manager knows of its text. */
    private Reader.Entry now;
    private String text = "";
    /** `now` as {@link Reader.Typing} numbers it. */
    private int id;
    /** The person was in one of the fields, and they are still there. */
    private boolean begun;

    /** manager is null where Android has none. */
    Filling(View view, Reader.Typing typing, AutofillManager manager) {
        this.view = view;
        this.typing = typing;
        this.manager = manager;
    }

    private static String hint(Reader.Entry e) { return e.role == Role.FIELD ? HINTS[(int) e.value] : null; }

    /** Whether it needs to hear of changes. */
    boolean on() { return (begun || typing.purpose() != 0) && manager != null && manager.isEnabled(); }

    /** Says which field the person is in. The login is over once no field is left, and then the manager may offer to save it. */
    void update(List<Reader.Entry> entries) {
        Reader.Entry before = now;
        now = null;
        boolean any = false;
        for (Reader.Entry e : entries) if (hint(e) != null) {
            any = true;
            if (e.is(Flag.FOCUSED)) now = e;
        }
        boolean same = before != null && now != null && before.number == now.number;
        if (before != null && !same) manager.notifyViewExited(view, before.number);
        if (now != null && !same) {
            id = typing.id();
            text = typing.text();
        }
        // It moves when the keyboard opens, and what the manager shows goes along.
        if (now != null && !(same && before.box.equals(now.box))) manager.notifyViewEntered(view, now.number, onScreen(now.box));
        if (begun && !any) manager.commit();
        begun = any && (begun || now != null);
    }

    private Rect onScreen(Rect box) {
        int[] corner = new int[2];
        view.getLocationOnScreen(corner);
        Rect r = new Rect(box);
        r.offset(corner[0], corner[1]);
        return r;
    }

    /** Passes on what the person wrote. It does not wait for `update`, because the next key can end the login. */
    void wrote() {
        if (now == null || typing.id() != id || typing.text().equals(text)) return;
        filled(now.number, AutofillValue.forText(text = typing.text()));
    }

    void filled(int number, AutofillValue value) { manager.notifyValueChanged(view, number, value); }

    /** Describes the fields. */
    void offer(ViewStructure out, List<Reader.Entry> entries) {
        for (Reader.Entry e : entries) if (hint(e) != null) {
            ViewStructure field = out.newChild(out.addChildCount(1));
            field.setAutofillId(out.getAutofillId(), e.number);
            field.setAutofillType(View.AUTOFILL_TYPE_TEXT);
            field.setAutofillHints(new String[] {hint(e)});
            // The core gives out a password only while the person is in it.
            field.setAutofillValue(AutofillValue.forText(e.is(Flag.FOCUSED) ? typing.text() : e.content));
            field.setClassName("android.widget.EditText");
            field.setInputType(FloddText.type((int) e.value));
            field.setHint(e.label);
            field.setFocused(e.is(Flag.FOCUSED));
            field.setDimens(e.box.left, e.box.top, 0, 0, e.box.width(), e.box.height());
        }
    }
}
