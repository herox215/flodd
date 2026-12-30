// Written by `flodd tool orders`. packages/flodd/embed_work.blood says what each number means.
package dev.flodd;

final class Orders {
    static final int FETCH = 1, TIMER = 2, LOAD = 3, SAVE = 4, REMOVE = 5, FORGET = 6, DECODE = 7, WORDS = 8,
            PIECES = 9, OPEN = 10, ADDRESS = 11, VISIT = 12, TEXTS = 13, SHARE = 14, FILE = 15, PHOTO = 16,
            NOTE = 17, QUERY = 18, CHANGE = 19, PLACE = 20, SCAN = 21, NOW = 22, PICK = 23, CLIP = 24,
            BUZZ = 25, AWAKE = 26, SOUND = 27, SOCKET = 28, TELL = 29, SHORTCUTS = 30, RETURNED = 31, ONLINE = 32,
            VIEWS = 33, SECRET = 34, PROVE = 35, ENTER = 36, RECORD = 37, RECORDED = 38, STREAM = 39, TALK = 40,
            FULL = 41, CALL = 42, CONTROLS = 43, COMPUTE = 44;
    /** How an order ends. */
    static final int DONE = 0, OFFLINE = 1, TIMEOUT = 2, MISSING = 3, STORAGE = 4, REFUSED = 5, DISMISSED = 6, CONFLICT = 7,
            PIECE = 100, FONTS = 1;
}
