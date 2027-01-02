// Written by `flodd tool numbers`. packages/flodd/host/numbers.blood says what each number means.
package dev.flodd;

final class Numbers {
    // EVENT: kinds of an event. `a`, `b` and `c` are described per kind; unused ones are 0.
    static final class Event {
        static final int DOWN = 1, MOVE = 2, UP = 3, CANCEL = 4, WHEEL = 5, KEY = 6, RESIZE = 7, INSETS_START = 8,
                INSETS_END = 9, PAUSE = 10, SYSTEM_TEXT = 11, HOVER = 12, AROUND = 13, BACK_SWIPE = 14;
    }
    // WHEEL: what the `id` of a `WHEEL` can be, beside 1 for sideways.
    static final class Wheel {
        static final int ZOOM = 2, HELD = 4, ROLLS = 8;
    }
    // AROUND: what the `id` of an `AROUND` is a sum of.
    static final class Around {
        static final int GLASS = 1, MOUSE = 2, DARK = 4, STILL = 8, CONTRAST = 16, COVERED = 32, BOLD_TEXT = 64, FAR = 128,
                SLOW = 256;
    }
    // KEY: the keys, by their place.
    static final class Key {
        static final int BACKSPACE = 0, DELETE = 1, LEFT = 2, RIGHT = 3, HOME = 4, END = 5, ENTER = 6, ESCAPE = 7,
                BACK = 8, SELECT_ALL = 9, COPY = 10, CUT = 11, PASTE = 12, WORD_LEFT = 13, WORD_RIGHT = 14, UP = 15,
                DOWN = 16, TOP = 17, BOTTOM = 18, UNDO = 19, REDO = 20;
    }
    // ANSWER: bits of the answer to an event.
    static final class Answer {
        static final int USED = 1, COPY = 2, PASTE = 4, HELD = 8, HAND = 16, BEAM = 32, FREE = 64;
    }
    // FRAME: bits of the answer to a frame.
    static final class Frame {
        static final int CHANGED = 1, ANIMATING = 2, KEYBOARD = 4, EDITED = 8, AGAIN = 64, REWORDED = 128, DARK_TOP = 16, DARK_BOTTOM = 32,
                BACKS = 8;
    }
    // SENSE: what [[Host.semantics]] answers.
    static final class Sense {
        static final int SAME = 0, NEW = 1, TOO_SMALL = 2, WORDS = 18;
    }
    // FLAG: bits of an entry of that list.
    static final class Flag {
        static final int ON = 1, TAPS = 2, FOCUSED = 4, AWAY = 8, LINES = 16, HOLDS = 32, NAMED = 64, BACK = 128,
                SHUT = 256, OPEN = 512, WRONG = 1024, NEEDED = 2048, ASIDE = 4096;
    }
    // ACT: requests for [[Host.act]]. `value` is a slider's new value or the offset to scroll to.
    static final class Act {
        static final int TAP = 1, SET = 2, SCROLL = 3, SHOW = 4, FOCUS = 5, HOLD = 6;
    }
    // ROLE: what an entry is for a screen reader.
    static final class Role {
        static final int AUTO = 0, HIDDEN = 1, TEXT = 2, HEADING = 3, STATUS = 4, BUTTON = 5, CHECKBOX = 6, SWITCH = 7,
                CHOICE = 8, SLIDER = 9, PROGRESS = 10, FIELD = 11, IMAGE = 12, GROUP = 13, SCROLL = 14, LIST = 15,
                ROW = 16, DIALOG = 17, LINK = 18, TABS = 19, MENU = 20, CHOICES = 21, TABLE = 22, CELL = 23,
                HEAD = 24, NAVIGATION = 25, MAIN = 26, ALERT = 27, ACTIONS = 28;
    }
    // PURPOSE: what a field is for, as the tenth number of [[Host.field]] and the value of its entry in the list, by its place.
    static final class Purpose {
        static final int PLAIN = 0, ADDRESS = 1, MAIL = 2, NUMBER = 3, PHONE = 4, PASSWORD = 5, SHOWN = 6, USER = 7,
                NEW_PASSWORD = 8, SEARCH = 9, CODE = 10;
    }
    // ORDER: kinds of an order, see `embed_work.blood`.
    static final class Order {
        static final int FETCH = 1, TIMER = 2, LOAD = 3, SAVE = 4, REMOVE = 5, FORGET = 6, DECODE = 7, WORDS = 8,
                PIECES = 9, OPEN = 10, ADDRESS = 11, VISIT = 12, TEXTS = 13, SAID = 0x40000000, SHARE = 14, FILE = 15,
                PHOTO = 16, NOTE = 17, QUERY = 18, CHANGE = 19, PLACE = 20, SCAN = 21, NOW = 22, PICK = 23,
                CLIP = 24, BUZZ = 25, AWAKE = 26, SOUND = 27, SOCKET = 28, TELL = 29, SHORTCUTS = 30, RETURNED = 31,
                ONLINE = 32, VIEWS = 33, SECRET = 34, PROVE = 35, ENTER = 36, RECORD = 37, RECORDED = 38, STREAM = 39,
                TALK = 40, FULL = 41, CALL = 42, CONTROLS = 43, COMPUTE = 44, CATCH = 45, RUMBLE = 46, ASSET = 47;
    }
    // RESULT: how an order ends. From 100 on it is the status of an HTTP reply.
    static final class Result {
        static final int DONE = 0, OFFLINE = 1, TIMEOUT = 2, MISSING = 3, STORAGE = 4, REFUSED = 5, DISMISSED = 6, CONFLICT = 7,
                PIECE = 100, FONTS = 1;
    }
    // VIEW: bits of what the host shows over the app, see `VIEWS`. Without any it is a video.
    static final class View {
        static final int PAGE = 1, CONTROLS = 2, PLAYS = 4, LOOPS = 8, MUTED = 16, COVERED = 32, PICTURE = 64, OWN = 128;
    }
    // WORD: bits of `look`, and of a letter in the answer.
    static final class Word {
        static final int BOLD = 1, BACK = 2, OPEN_LEFT = 4, OPEN_RIGHT = 8, SYSTEM = 16, CUT = 0x80000000;
    }
}
