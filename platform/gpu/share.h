// How finely a space with `Camera.coarse_if_slow` is drawn while it moves, for a chip that is too slow for it: at 1, 3/4 or half of its size, and always in full once it rests.
// Only the time that the chip itself needs counts, as a late picture can also come from the processor or another app. A chip that manages 60 pictures a
// second never gets here. space.js has the same rule.
#pragma once
#include <stdint.h>

enum { FLODD_TURN = 16666667, FLODD_SLOW = 20, FLODD_REST = 300, FLODD_PATIENCE = 18000 };

typedef struct {
    int step; // how many quarters less than all
    int slow; // how many more pictures took too long than did not
    int rest; // so many pictures until a finer step is tried, and how many that were last time
    int waits;
} FloddShare;

static inline float flodd_share(const FloddShare *s) { return 1 - (float)s->step / 4; }

// Tells how long the chip worked on a picture, in nanoseconds.
static inline void flodd_share_tell(FloddShare *s, int64_t busy) {
    s->slow = busy > FLODD_TURN ? s->slow + 1 : s->slow > 0 ? s->slow - 1 : 0;
    if (s->slow >= FLODD_SLOW) {
        s->slow = 0;
        if (s->step == 2) return;
        s->step++;
        // A finer step that did not last is tried later each time.
        s->waits = s->waits ? s->waits * 2 : FLODD_REST;
        if (s->waits > FLODD_PATIENCE) s->waits = FLODD_PATIENCE;
        s->rest = s->waits;
    } else if (s->step && --s->rest <= 0) {
        s->step--;
        s->rest = s->waits;
    }
}
