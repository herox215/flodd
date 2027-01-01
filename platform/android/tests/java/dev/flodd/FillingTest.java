package dev.flodd;

import static dev.flodd.Numbers.*;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import android.graphics.Rect;
import android.text.InputType;
import android.view.View;
import android.view.ViewStructure;
import android.view.autofill.AutofillManager;
import android.view.autofill.AutofillValue;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** What a password manager hears of the fields that {@link Reader} reads. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, manifest = Config.NONE)
public class FillingTest {
    private static final int MAIL = 2, PASSWORD = 5, CODE = 10;

    private final AutofillManager manager = mock(AutofillManager.class);
    private int id, purpose;
    private String text = "";
    private final Reader.Typing typing = new Reader.Typing() {
        @Override public int id() { return id; }
        @Override public int purpose() { return purpose; }
        @Override public String text() { return text; }
        @Override public int anchor() { return 0; }
        @Override public int caret() { return 0; }
        @Override public void select(int anchor, int caret) { }
        @Override public void write(CharSequence s) { }
        @Override public boolean key(int key) { return false; }
    };
    private View view;
    private Filling filling;

    @Before
    public void start() {
        when(manager.isEnabled()).thenReturn(true);
        view = new View(RuntimeEnvironment.getApplication());
        filling = new Filling(view, typing, manager);
    }

    private static Reader.Entry field(int number, int purpose, int y) {
        Reader.Entry e = new Reader.Entry();
        e.number = number;
        e.role = Role.FIELD;
        e.value = purpose;
        e.box.set(0, y, 100, y + 50);
        return e;
    }

    /** What the core lists while the person is in field `in` and `text` stands there. */
    private void shows(int in, String text, Reader.Entry... fields) {
        id = in;
        this.text = text;
        purpose = 0;
        for (Reader.Entry e : fields) if (e.number == in) {
            e.flags = Flag.FOCUSED;
            purpose = (int) e.value;
        }
        filling.wrote();
        if (filling.on()) filling.update(List.of(fields));
    }

    private static AutofillValue value(String s) { return AutofillValue.forText(s); }

    @Test
    public void aLoginIsFollowedToItsEnd() {
        shows(0, "", field(1, MAIL, 0), field(2, PASSWORD, 60));
        verify(manager, never()).notifyViewEntered(any(), anyInt(), any());
        shows(1, "", field(1, MAIL, 0), field(2, PASSWORD, 60));
        verify(manager).notifyViewEntered(view, 1, new Rect(0, 0, 100, 50));
        shows(1, "a@b.org", field(1, MAIL, 0), field(2, PASSWORD, 60));
        verify(manager).notifyValueChanged(view, 1, value("a@b.org"));
        shows(2, "", field(1, MAIL, 0), field(2, PASSWORD, 60));
        verify(manager).notifyViewExited(view, 1);
        verify(manager).notifyViewEntered(view, 2, new Rect(0, 60, 100, 110));
        // The last letter and the end of the page can come in one frame.
        shows(2, "secret", field(1, MAIL, 0), field(2, PASSWORD, 60));
        verify(manager).notifyValueChanged(view, 2, value("secret"));
        verify(manager, never()).commit();
        shows(0, "");
        verify(manager).notifyViewExited(view, 2);
        verify(manager).commit();
        assertFalse(filling.on());
    }

    @Test
    public void whatItOffersGoesAlongWithTheField() {
        shows(1, "", field(1, PASSWORD, 700));
        shows(1, "", field(1, PASSWORD, 300));
        verify(manager).notifyViewEntered(view, 1, new Rect(0, 700, 100, 750));
        verify(manager).notifyViewEntered(view, 1, new Rect(0, 300, 100, 350));
        verify(manager, never()).notifyViewExited(any(), anyInt());
    }

    /** Looking at a login without a word in it is no reason to ask. */
    @Test
    public void otherFieldsAreNoneOfItsBusiness() {
        for (int purpose : new int[] {0, 1, 3, 9}) shows(1, "words", field(1, purpose, 0));
        shows(0, "", field(1, PASSWORD, 0));
        shows(0, "");
        verify(manager, org.mockito.Mockito.atLeast(0)).isEnabled();
        verifyNoMoreInteractions(manager);
    }

    @Test
    public void withoutAManagerNothingIsRead() {
        purpose = PASSWORD;
        assertTrue(filling.on());
        when(manager.isEnabled()).thenReturn(false);
        assertFalse(filling.on());
        assertFalse(new Filling(view, typing, null).on());
    }

    @Test
    public void theFieldsAreDescribed() {
        ViewStructure out = mock(ViewStructure.class), mail = mock(ViewStructure.class), code = mock(ViewStructure.class);
        when(out.addChildCount(1)).thenReturn(0, 1);
        when(out.newChild(0)).thenReturn(mail);
        when(out.newChild(1)).thenReturn(code);
        Reader.Entry first = field(1, MAIL, 0), last = field(3, CODE, 60), other = field(2, 0, 30), words = new Reader.Entry();
        first.content = "a@b.org";
        first.label = "E-mail";
        last.flags = Flag.FOCUSED;
        text = "123";
        filling.offer(out, List.of(words, first, other, last));
        verify(out, org.mockito.Mockito.times(2)).addChildCount(1);
        verify(mail).setAutofillId(any(), eq(1));
        verify(mail).setAutofillHints(new String[] {"emailAddress"});
        verify(mail).setAutofillValue(value("a@b.org"));
        verify(mail).setHint("E-mail");
        verify(mail).setDimens(0, 0, 0, 0, 100, 50);
        verify(code).setAutofillId(any(), eq(3));
        verify(code).setAutofillHints(new String[] {"smsOTPCode"});
        verify(code).setAutofillValue(value("123"));
        verify(code).setInputType(InputType.TYPE_CLASS_NUMBER);
        verify(code).setFocused(true);
    }
}
