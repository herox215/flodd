// Written by `flodd tool numbers`. packages/flodd/host/numbers.blood says what each number means.
#pragma once

// EVENT: kinds of an event. `a`, `b` and `c` are described per kind; unused ones are 0.
enum {
    EVENT_DOWN = 1, EVENT_MOVE = 2, EVENT_UP = 3, EVENT_CANCEL = 4, EVENT_WHEEL = 5, EVENT_KEY = 6, EVENT_RESIZE = 7, EVENT_INSETS_START = 8,
    EVENT_INSETS_END = 9, EVENT_PAUSE = 10, EVENT_SYSTEM_TEXT = 11, EVENT_HOVER = 12, EVENT_AROUND = 13, EVENT_BACK_SWIPE = 14
};

// WHEEL: what the `id` of a `WHEEL` can be, beside 1 for sideways.
enum {
    WHEEL_ZOOM = 2, WHEEL_HELD = 4, WHEEL_ROLLS = 8
};

// AROUND: what the `id` of an `AROUND` is a sum of.
enum {
    AROUND_GLASS = 1, AROUND_MOUSE = 2, AROUND_DARK = 4, AROUND_STILL = 8, AROUND_CONTRAST = 16, AROUND_COVERED = 32, AROUND_BOLD_TEXT = 64, AROUND_FAR = 128,
    AROUND_SLOW = 256
};

// KEY: the keys, by their place.
enum {
    KEY_BACKSPACE = 0, KEY_DELETE = 1, KEY_LEFT = 2, KEY_RIGHT = 3, KEY_HOME = 4, KEY_END = 5, KEY_ENTER = 6, KEY_ESCAPE = 7,
    KEY_BACK = 8, KEY_SELECT_ALL = 9, KEY_COPY = 10, KEY_CUT = 11, KEY_PASTE = 12, KEY_WORD_LEFT = 13, KEY_WORD_RIGHT = 14, KEY_UP = 15,
    KEY_DOWN = 16, KEY_TOP = 17, KEY_BOTTOM = 18, KEY_UNDO = 19, KEY_REDO = 20
};

// ANSWER: bits of the answer to an event.
enum {
    ANSWER_USED = 1, ANSWER_COPY = 2, ANSWER_PASTE = 4, ANSWER_HELD = 8, ANSWER_HAND = 16, ANSWER_BEAM = 32, ANSWER_FREE = 64
};

// FRAME: bits of the answer to a frame.
enum {
    FRAME_CHANGED = 1, FRAME_ANIMATING = 2, FRAME_KEYBOARD = 4, FRAME_EDITED = 8, FRAME_AGAIN = 64, FRAME_REWORDED = 128, FRAME_DARK_TOP = 16, FRAME_DARK_BOTTOM = 32,
    FRAME_BACKS = 8
};

// SENSE: what [[Host.semantics]] answers.
enum {
    SENSE_SAME = 0, SENSE_NEW = 1, SENSE_TOO_SMALL = 2, SENSE_WORDS = 18
};

// FLAG: bits of an entry of that list.
enum {
    FLAG_ON = 1, FLAG_TAPS = 2, FLAG_FOCUSED = 4, FLAG_AWAY = 8, FLAG_LINES = 16, FLAG_HOLDS = 32, FLAG_NAMED = 64, FLAG_BACK = 128,
    FLAG_SHUT = 256, FLAG_OPEN = 512, FLAG_WRONG = 1024, FLAG_NEEDED = 2048, FLAG_ASIDE = 4096
};

// ACT: requests for [[Host.act]]. `value` is a slider's new value or the offset to scroll to.
enum {
    ACT_TAP = 1, ACT_SET = 2, ACT_SCROLL = 3, ACT_SHOW = 4, ACT_FOCUS = 5, ACT_HOLD = 6
};

// ROLE: what an entry is for a screen reader.
enum {
    ROLE_AUTO = 0, ROLE_HIDDEN = 1, ROLE_TEXT = 2, ROLE_HEADING = 3, ROLE_STATUS = 4, ROLE_BUTTON = 5, ROLE_CHECKBOX = 6, ROLE_SWITCH = 7,
    ROLE_CHOICE = 8, ROLE_SLIDER = 9, ROLE_PROGRESS = 10, ROLE_FIELD = 11, ROLE_IMAGE = 12, ROLE_GROUP = 13, ROLE_SCROLL = 14, ROLE_LIST = 15,
    ROLE_ROW = 16, ROLE_DIALOG = 17, ROLE_LINK = 18, ROLE_TABS = 19, ROLE_MENU = 20, ROLE_CHOICES = 21, ROLE_TABLE = 22, ROLE_CELL = 23,
    ROLE_HEAD = 24, ROLE_NAVIGATION = 25, ROLE_MAIN = 26, ROLE_ALERT = 27, ROLE_ACTIONS = 28
};

// PURPOSE: what a field is for, as the tenth number of [[Host.field]] and the value of its entry in the list, by its place.
enum {
    PURPOSE_PLAIN = 0, PURPOSE_ADDRESS = 1, PURPOSE_MAIL = 2, PURPOSE_NUMBER = 3, PURPOSE_PHONE = 4, PURPOSE_PASSWORD = 5, PURPOSE_SHOWN = 6, PURPOSE_USER = 7,
    PURPOSE_NEW_PASSWORD = 8, PURPOSE_SEARCH = 9, PURPOSE_CODE = 10
};

// ORDER: kinds of an order, see `embed_work.blood`.
enum {
    ORDER_FETCH = 1, ORDER_TIMER = 2, ORDER_LOAD = 3, ORDER_SAVE = 4, ORDER_REMOVE = 5, ORDER_FORGET = 6, ORDER_DECODE = 7, ORDER_WORDS = 8,
    ORDER_PIECES = 9, ORDER_OPEN = 10, ORDER_ADDRESS = 11, ORDER_VISIT = 12, ORDER_TEXTS = 13, ORDER_SAID = 0x40000000, ORDER_SHARE = 14, ORDER_FILE = 15,
    ORDER_PHOTO = 16, ORDER_NOTE = 17, ORDER_QUERY = 18, ORDER_CHANGE = 19, ORDER_PLACE = 20, ORDER_SCAN = 21, ORDER_NOW = 22, ORDER_PICK = 23,
    ORDER_CLIP = 24, ORDER_BUZZ = 25, ORDER_AWAKE = 26, ORDER_SOUND = 27, ORDER_SOCKET = 28, ORDER_TELL = 29, ORDER_SHORTCUTS = 30, ORDER_RETURNED = 31,
    ORDER_ONLINE = 32, ORDER_VIEWS = 33, ORDER_SECRET = 34, ORDER_PROVE = 35, ORDER_ENTER = 36, ORDER_RECORD = 37, ORDER_RECORDED = 38, ORDER_STREAM = 39,
    ORDER_TALK = 40, ORDER_FULL = 41, ORDER_CALL = 42, ORDER_CONTROLS = 43, ORDER_COMPUTE = 44, ORDER_CATCH = 45, ORDER_RUMBLE = 46, ORDER_ASSET = 47
};

// RESULT: how an order ends. From 100 on it is the status of an HTTP reply.
enum {
    RESULT_DONE = 0, RESULT_OFFLINE = 1, RESULT_TIMEOUT = 2, RESULT_MISSING = 3, RESULT_STORAGE = 4, RESULT_REFUSED = 5, RESULT_DISMISSED = 6, RESULT_CONFLICT = 7,
    RESULT_PIECE = 100, RESULT_FONTS = 1
};

// VIEW: bits of what the host shows over the app, see `VIEWS`. Without any it is a video.
enum {
    VIEW_PAGE = 1, VIEW_CONTROLS = 2, VIEW_PLAYS = 4, VIEW_LOOPS = 8, VIEW_MUTED = 16, VIEW_COVERED = 32, VIEW_PICTURE = 64, VIEW_OWN = 128
};

// WORD: bits of `look`, and of a letter in the answer.
enum {
    WORD_BOLD = 1, WORD_BACK = 2, WORD_OPEN_LEFT = 4, WORD_OPEN_RIGHT = 8, WORD_SYSTEM = 16, WORD_CUT = 0x80000000
};
