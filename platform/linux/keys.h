// What a key does in an app, shared by window.c and bare.c. GTK and X11 have the same numbers for the keys.
#pragma once
#include "../desktop/desk.h"

enum { K_BACKSPACE = 0xff08, K_INSERT = 0xff63, K_PAD_INSERT = 0xff9e, K_PAD_DELETE, K_DELETE = 0xffff };

// The place of a key in KEYS, or -1 when it means nothing. `writes`: a field has the keys. Where Shift already made another key of it, `held` is false afterwards.
static int key_of(uint32_t value, bool *held, bool ctrl, bool alt, bool writes) {
    bool shift = *held;
    if (value == K_DELETE || value == K_INSERT || value == K_PAD_INSERT || value == K_PAD_DELETE || (ctrl && (value | 32) - 'a' < 26)) *held = false;
    static const uint16_t PAD[] = {0xff50, 0xff51, 0xff52, 0xff53, 0xff54, 0xff55, 0xff56, 0xff57, 0, K_INSERT, K_DELETE};
    if (value >= 0xff95 && value <= K_PAD_DELETE) value = PAD[value - 0xff95]; // the numbers beside the others, without Num
    switch (value) {
    case 0xff09: case 0xfe20: return KEY_TAB;
    case K_BACKSPACE: return KEY_BACKSPACE;
    case K_DELETE: return shift ? KEY_CUT : KEY_DELETE;
    case K_INSERT: return shift ? KEY_PASTE : ctrl ? KEY_COPY : -1;
    case 0xff51: return alt ? KEY_BACK : ctrl ? KEY_WORD_LEFT : KEY_LEFT;
    case 0xff53: return ctrl ? KEY_WORD_RIGHT : KEY_RIGHT;
    case 0xff52: return KEY_UP;
    case 0xff54: return KEY_DOWN;
    case 0xff50: return ctrl ? KEY_TOP : KEY_HOME;
    case 0xff57: return ctrl ? KEY_BOTTOM : KEY_END;
    case 0xff55: return KEY_PAGE_UP;
    case 0xff56: return KEY_PAGE_DOWN;
    case 0xff0d: case 0xff8d: case 0xfe34: return KEY_ENTER;
    case 0xff1b: return KEY_ESCAPE;
    case ' ': return writes || ctrl ? -1 : KEY_SPACE;
    }
    if (!ctrl) return -1;
    switch (value | 32) {
    case 'a': return KEY_SELECT_ALL;
    case 'c': return KEY_COPY;
    case 'x': return KEY_CUT;
    case 'v': return KEY_PASTE;
    case 'z': return shift ? KEY_REDO : KEY_UNDO;
    case 'y': return KEY_REDO;
    }
    return -1;
}
