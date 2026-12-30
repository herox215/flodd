package dev.flodd;

import android.os.Build;
import android.text.Editable;
import android.text.InputType;
import android.text.Selection;
import android.text.SpannableStringBuilder;
import android.view.inputmethod.BaseInputConnection;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import java.nio.charset.StandardCharsets;

/**
 * Keeps a copy of the focused field for the keyboard. The keyboard changes the copy, {@link #sync} sends the
 * difference to the core, and {@link #mirror} takes over what the core made of it. Positions are UTF-16 units.
 */
final class FloddText implements Reader.Typing {
    // What a field is for, as the core numbers it. SHOWN is a password that the person has made readable.
    private static final int ADDRESS = 1, MAIL = 2, NUMBER = 3, PHONE = 4, PASSWORD = 5, SHOWN = 6, USER = 7, NEW_PASSWORD = 8, SEARCH = 9, CODE = 10;

    private final FloddView view;
    private final Editable copy = new SpannableStringBuilder();
    // What the core last said.
    private String text = "";
    private int id, anchor, caret, first, until, purpose;
    private boolean lines;

    FloddText(FloddView view) { this.view = view; }

    boolean open() { return id != 0; }

    private InputMethodManager keyboard() { return view.getContext().getSystemService(InputMethodManager.class); }

    void show() { view.requestFocus(); keyboard().showSoftInput(view, 0); }

    void hide() { keyboard().hideSoftInputFromWindow(view.getWindowToken(), 0); }

    /** Brings the copy up to date with the core. */
    void mirror() {
        int[] at = new int[10];
        byte[] utf8 = Core.field(view.host(), at);
        if (utf8 == null) return;
        boolean moved = at[7] != id || at[9] != purpose;
        id = at[7];
        lines = at[8] == 1;
        purpose = at[9];
        text = id == 0 ? "" : new String(utf8, StandardCharsets.UTF_8);
        anchor = at[0]; caret = at[1]; first = at[2]; until = at[3];
        if (moved || !text.contentEquals(copy)) {
            // The keyboard must forget the word it was working on.
            copy.replace(0, copy.length(), text);
            BaseInputConnection.removeComposingSpans(copy);
            Selection.setSelection(copy, anchor, caret);
            keyboard().restartInput(view);
        } else if (id != 0) {
            if (first == until) BaseInputConnection.removeComposingSpans(copy);
            if (anchor != Selection.getSelectionStart(copy) || caret != Selection.getSelectionEnd(copy)) Selection.setSelection(copy, anchor, caret);
            boolean preview = first != until;
            keyboard().updateSelection(view, Math.min(anchor, caret), Math.max(anchor, caret), preview ? first : -1, preview ? until : -1);
        }
    }

    /** Puts text from a hardware keyboard or the clipboard at the caret, after a word that is still in preview. */
    void insert(CharSequence s) {
        if (id == 0) return;
        BaseInputConnection.removeComposingSpans(copy);
        int from = Math.min(anchor, caret);
        copy.replace(from, Math.max(anchor, caret), s);
        Selection.setSelection(copy, from + s.length());
        sync();
    }

    // For screen readers and password managers

    @Override public int id() { return id; }
    @Override public int purpose() { return purpose; }
    @Override public String text() { return text; }
    @Override public int anchor() { return anchor; }
    @Override public int caret() { return caret; }
    @Override public boolean key(int key) { return view.key(key, false); }

    @Override
    public void select(int anchor, int caret) {
        BaseInputConnection.removeComposingSpans(copy);
        Selection.setSelection(copy, Math.min(anchor, copy.length()), Math.min(caret, copy.length()));
        sync();
    }

    @Override
    public void write(CharSequence all) {
        BaseInputConnection.removeComposingSpans(copy);
        copy.replace(0, copy.length(), all);
        Selection.setSelection(copy, copy.length());
        sync();
    }

    /** Sends what the keyboard changed in the copy. */
    private void sync() {
        if (id == 0) return;
        String now = copy.toString();
        int a = Math.max(0, Selection.getSelectionStart(copy)), c = Math.max(0, Selection.getSelectionEnd(copy));
        int start = Math.max(0, BaseInputConnection.getComposingSpanStart(copy)), end = Math.max(0, BaseInputConnection.getComposingSpanEnd(copy));
        if (start >= end) start = end = 0;
        if (now.equals(text) && a == anchor && c == caret && start == first && end == until) return;
        int from = 0, tail = 0, most = Math.min(text.length(), now.length());
        while (from < most && text.charAt(from) == now.charAt(from)) from++;
        while (inside(text, from) || inside(now, from)) from--;
        while (tail < most - from && text.charAt(text.length() - 1 - tail) == now.charAt(now.length() - 1 - tail)) tail++;
        while (tail > 0 && (inside(text, text.length() - tail) || inside(now, now.length() - tail))) tail--;
        byte[] changed = now.substring(from, now.length() - tail).getBytes(StandardCharsets.UTF_8);
        Core.edit(view.host(), changed, new int[] {from, text.length() - tail, a, c, start, end, id});
        mirror();
        view.ask();
    }

    /** Whether `i` lies between the two halves of one character. */
    private static boolean inside(String s, int i) {
        return i > 0 && i < s.length() && Character.isSurrogatePair(s.charAt(i - 1), s.charAt(i));
    }

    static int type(int purpose) {
        switch (purpose) {
            case ADDRESS: return InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI;
            case MAIL: case USER: return InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS;
            case NUMBER: return InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED;
            case PHONE: return InputType.TYPE_CLASS_PHONE;
            case CODE: return InputType.TYPE_CLASS_NUMBER;
            case PASSWORD: case NEW_PASSWORD: return InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD;
            case SHOWN: return InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD;
            case SEARCH: return InputType.TYPE_CLASS_TEXT;
            default: return InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_AUTO_CORRECT;
        }
    }

    InputConnection connect(EditorInfo info) {
        if (id == 0) return null;
        info.inputType = type(purpose);
        info.imeOptions = (purpose == SEARCH ? EditorInfo.IME_ACTION_SEARCH : EditorInfo.IME_ACTION_DONE) | EditorInfo.IME_FLAG_NO_FULLSCREEN | EditorInfo.IME_FLAG_NO_EXTRACT_UI;
        boolean secret = purpose == PASSWORD || purpose == SHOWN || purpose == NEW_PASSWORD;
        if (secret) info.imeOptions |= EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
        if (lines) {
            info.inputType |= InputType.TYPE_TEXT_FLAG_MULTI_LINE;
            info.imeOptions |= EditorInfo.IME_FLAG_NO_ENTER_ACTION;
        }
        info.initialSelStart = Math.min(anchor, caret);
        info.initialSelEnd = Math.max(anchor, caret);
        if (Build.VERSION.SDK_INT >= 30 && !secret) info.setInitialSurroundingText(copy);
        return new Connection();
    }

    /** The base class carries out what the keyboard wants on `copy`. */
    private final class Connection extends BaseInputConnection {
        private int batches;

        Connection() { super(view, true); }

        @Override public Editable getEditable() { return copy; }

        @Override public boolean beginBatchEdit() { batches++; return true; }

        @Override
        public boolean endBatchEdit() {
            if (batches > 0 && --batches == 0) sync();
            return batches > 0;
        }

        @Override
        public boolean setSelection(int start, int end) {
            boolean done = super.setSelection(start, end);
            if (batches == 0) sync();
            return done;
        }

        @Override public boolean performEditorAction(int action) { return view.key(Core.ENTER, false); }

        @Override
        public boolean performContextMenuAction(int action) {
            if (action == android.R.id.selectAll) return view.key(Core.SELECT_ALL, false);
            if (action == android.R.id.copy) return view.key(Core.COPY_KEY, false);
            if (action == android.R.id.cut) return view.key(Core.CUT_KEY, false);
            if (action == android.R.id.paste) return view.key(Core.PASTE_KEY, false);
            return false;
        }
    }
}
