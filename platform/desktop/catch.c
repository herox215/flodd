// The mouse that the app has caught, for packages/flodd/extras/device/caught.blood. The window catches it and says where it goes.
#include "desk.h"
#include <string.h>

static struct {
    uint32_t id; // of the order, 0 without one
    bool caught, news;
    struct { float x, y, wheel, buttons; } says; // the body of the answer
} catch;

// A mouse can move a thousand times in a second, so the app hears of it once for each picture.
void tell_mouse(void) {
    if (!catch.news) return;
    catch.news = false;
    uint8_t body[sizeof catch.says];
    memcpy(body, &catch.says, sizeof body);
    catch.says.x = catch.says.y = catch.says.wheel = 0;
    desk_answer(catch.id, RESULT_PIECE, NULL, 0, body, sizeof body);
}

void desk_catch(uint32_t id) {
    if (catch.id) face_catch(false);
    memset(&catch, 0, sizeof catch);
    catch.id = id;
    face_catch(true);
}

void desk_caught(void) {
    if (!catch.id || catch.caught) return;
    // What the mouse pressed and what it was on is over.
    desk_pointer(EVENT_CANCEL, 0, 0, 0, true);
    desk_hover(-1, -1);
    catch.caught = catch.news = true;
    tell_mouse();
}

void desk_freed(uint32_t code) {
    uint32_t id = catch.id;
    if (forget_catch(id)) desk_answer(id, code, NULL, 0, NULL, 0);
}

bool forget_catch(uint32_t id) {
    if (!id || id != catch.id) return false;
    face_catch(false);
    memset(&catch, 0, sizeof catch);
    return true;
}

void desk_mouse(float x, float y, float wheel) {
    if (!catch.caught) return;
    catch.says.x += x;
    catch.says.y += y;
    catch.says.wheel += wheel;
    catch.news = true;
    face_ask();
}

void desk_button(uint32_t bit, bool down) {
    uint32_t now = (uint32_t)catch.says.buttons, next = down ? now | bit : now & ~bit;
    if (!catch.caught || next == now) return;
    // The way up to here belongs to the buttons as they were.
    tell_mouse();
    catch.says.buttons = (float)next;
    catch.news = true;
    tell_mouse();
}
