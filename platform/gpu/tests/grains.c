// Checks grains.h on Mesa: that all of them are in the order of their cells, that a step finds each pair that touches, as the plain way does that looks at all pairs, and
// what happens when some come, go or have wrong rules. Also that a space that goes leaves the window in its place. Says how long a step takes for as many as the first argument says; Mesa works that out on the processor.
#include "../gl.c"
#include <EGL/eglext.h>
#include <time.h>

static void need(bool ok, const char *what) {
    if (ok) return;
    fprintf(stderr, "failed: %s\n", what);
    exit(1);
}

// They stay where they are, but for what those around them do. What they say is the same for all.
static const char STILL[] =
    "void grain(inout vec3 at, inout vec3 way, inout float heat, float size, float hit, float dt, vec4 mean, out vec4 said) { said = vec4(u_in[0], 0.25, -0.5, mean.x); }\n"
    "void come(uint i, inout uint dice, out vec3 at, out vec3 way, out float size) { at = vec3(roll(dice) * 4.0 - 2.0, roll(dice) * 0.2, roll(dice) * 4.0 - 2.0);"
    " way = vec3(roll(dice), roll(dice), roll(dice)) * 4.0 - 2.0; size = roll(dice); }\n"
    "vec3 ink(vec3 at, float heat, out float glow) { glow = 0.0; return vec3(1.0); }";
// They fly round and round, and fast ones leave the cells.
static const char FLYING[] =
    "void grain(inout vec3 at, inout vec3 way, inout float heat, float size, float hit, float dt, vec4 mean, out vec4 said) { said = vec4(0.0); way -= at * dt * 9.0; at += way * dt; }\n"
    "void come(uint i, inout uint dice, out vec3 at, out vec3 way, out float size) { at = vec3(roll(dice) * 4.0 - 2.0, roll(dice) - 0.5, roll(dice) * 4.0 - 2.0);"
    " way = vec3(at.z, 0.0, -at.x) * 3.0; size = roll(dice); }\n"
    "vec3 ink(vec3 at, float heat, out float glow) { glow = heat; return vec3(1.0); }";

typedef struct { double at[3], way[3], radius; } One;

// As grains.glsl packs them.
static One read_one(const FloddGrains *g, const uint32_t *words, uint32_t i) {
    const uint32_t *p = words + (size_t)i * 2, *v = p + (size_t)g->room * 2;
    return (One){
        {((int)(p[0] >> 12) - 524288) / 32768.0, ((int)(p[1] >> 6 & 262143) - 131072) / 16384.0, ((int)((p[0] & 4095) << 8 | p[1] >> 24) - 524288) / 32768.0},
        {((int)(v[0] >> 12) - 524288) / 32768.0, ((int)(v[1] >> 8 & 65535) - 32768) / 4096.0, ((int)((v[0] & 4095) << 8 | v[1] >> 24) - 524288) / 32768.0},
        g->now.radius * (g->kind[1] + (g->kind[2] - g->kind[1]) * (p[1] & 63) / 63.0),
    };
}

static uint32_t *fetch(GLuint buffer, size_t size) {
    uint32_t *out = malloc(size);
    glMemoryBarrier(GL_BUFFER_UPDATE_BARRIER_BIT);
    glBindBuffer(GL_COPY_READ_BUFFER, buffer);
    const void *from = glMapBufferRange(GL_COPY_READ_BUFFER, 0, (GLsizeiptr)size, GL_MAP_READ_BIT);
    need(out && from, "to read a buffer");
    memcpy(out, from, size);
    glUnmapBuffer(GL_COPY_READ_BUFFER);
    return out;
}

static uint32_t along(const FloddCells *c, double v) { return (uint32_t)fminf(fmaxf((float)v * c->each + c->side * 0.5f, 0), c->side - 1); }

static void check_order(const FloddGrains *g, uint32_t count) {
    need(g->count == count, "as many as there should be");
    uint32_t *words = fetch(g->sorted, (size_t)g->room * 16), *first = fetch(g->first, (size_t)g->cells * 4), *cells = first + GRAIN_HEAD;
    const uint32_t last = (uint32_t)(g->now.side * g->now.side);
    need(cells[0] == 0 && cells[last] == count, "each of them is in a cell");
    for (uint32_t c = 0; c < last; c++) for (uint32_t i = cells[c]; i < cells[c + 1]; i++) {
        const One one = read_one(g, words, i);
        need(along(&g->now, one.at[2]) * (uint32_t)g->now.side + along(&g->now, one.at[0]) == c, "each of them is in its own cell");
    }
    free(words);
    free(first);
}

// Words as the core sends them, see packages/flodd/extras/space/grains.blood.
static void go_on(FloddGrains *g, uint32_t count, uint32_t half, float radius, float reach) {
    uint32_t words[GRAIN_WORDS] = {GRAIN_LIST, count, half};
    memcpy(words + 8, (float[]){radius, 0.6f, 1.45f, 0.96f, reach, 0.75f}, 24);
    go_on_grains(g, words);
}

static void check_pairs(void) {
    enum { COUNT = 6000 };
    FloddGrains *g = open_grains(STILL);
    need(g && g->ready, "the rules");
    go_on(g, COUNT, 2, 0.02f, 3);
    check_order(g, COUNT);
    uint32_t *before = fetch(g->sorted, (size_t)g->room * 16);
    go_on(g, COUNT, 3, 0.02f, 3);
    need(g->open, "half of a step");
    uint32_t *after = fetch(g->loose, (size_t)g->room * 16);
    double off_at = 0, off_way = 0;
    uint32_t hits = 0;
    for (uint32_t i = 0; i < COUNT; i++) {
        const One was = read_one(g, before, i), is = read_one(g, after, i);
        One goal = was;
        for (uint32_t j = 0; j < COUNT; j++) {
            const One other = read_one(g, before, j);
            const double d[3] = {other.at[0] - was.at[0], other.at[1] - was.at[1], other.at[2] - was.at[2]}, near = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], least = was.radius + other.radius;
            if (i == j || near >= least * least) continue;
            hits++;
            const double far = sqrt(near), a = pow(was.radius, 3), b = pow(other.radius, 3), share = b / (a + b);
            double speed = 0;
            for (int k = 0; k < 3; k++) speed += (other.way[k] - was.way[k]) * d[k] / far;
            for (int k = 0; k < 3; k++) {
                goal.at[k] -= d[k] / far * (least - far) * 0.8 * share;
                if (speed < 0) goal.way[k] += d[k] / far * speed * 1.96 * share;
            }
        }
        for (int k = 0; k < 3; k++) { off_at = fmax(off_at, fabs(is.at[k] - goal.at[k])); off_way = fmax(off_way, fabs(is.way[k] - goal.way[k])); }
    }
    printf("%u hits among %d: places off by at most %.6f, speeds by %.6f\n", hits, COUNT, off_at, off_way);
    need(hits > 1000 && off_at < 0.0001 && off_way < 0.0005, "the same as when all pairs are looked at");
    go_on(g, COUNT, 4, 0.02f, 3);
    uint32_t *first = fetch(g->first, 16);
    float mean[4];
    memcpy(mean, first, sizeof mean);
    need(fabsf(mean[0] - 0.75f) < 0.001f && fabsf(mean[1] - 0.25f) < 0.001f && fabsf(mean[2] + 0.5f) < 0.001f, "the mean of what they say");
    free(before);
    free(after);
    free(first);
    drop_grains(g);
}

static void check_life(void) {
    FloddGrains *g = open_grains(FLYING);
    need(g && g->ready, "the rules");
    uint32_t half = 2;
    go_on(g, 5, half, 0.2f, 4);
    check_order(g, 5);
    for (int i = 0; i < 50; i++) go_on(g, 5, ++half, 0.2f, 4);
    for (int i = 0; i < 101; i++) go_on(g, 20000, half += 1 + (uint32_t)i % 2, 0.01f, 4); // room for more, and other cells
    if (g->open) go_on(g, 20000, ++half, 0.01f, 4);
    check_order(g, 20000);
    go_on(g, 20000, half += 7, 0.01f, 4); // pictures that never came
    need(g->open && g->half == half, "half of a step after a pause");
    go_on(g, 300, half += 2, 0.05f, 4);
    check_order(g, 300);
    go_on(g, 0, ++half, 0.4f, 4);
    need(!g->count && !g->open, "none");
    go_on(g, 12, half += 2, 0.4f, 4);
    check_order(g, 12);
    drop_grains(g);
    fputs("a rule without its functions: ", stderr);
    g = open_grains("float nothing;");
    need(g && !g->ready, "wrong rules");
    go_on(g, 100, 2, 0.1f, 4);
    need(!g->count, "no grains with wrong rules");
    drop_grains(g);
}

static double now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (double)t.tv_sec * 1e3 + (double)t.tv_nsec / 1e6;
}

static void measure(uint32_t count) {
    FloddGrains *g = open_grains(FLYING);
    const float radius = 1.6f / sqrtf((float)count);
    double halves[2] = {0};
    for (uint32_t half = 2; half < 42; half++) {
        const double from = now();
        go_on(g, count, half, radius, 4);
        glFinish();
        if (half >= 12) halves[half & 1] += (now() - from) / 15;
    }
    check_order(g, count);
    printf("%u grains: %.1f ms to meet and %.1f ms to put in order\n", count, halves[1], halves[0]);
    drop_grains(g);
}

// The place of a space can go to a picture, just before the page is drawn into the window.
static void check_drop(void) {
    struct FloddSpaces *s = spaces_open();
    need(s && solid_room(s, 0), "a place for a space");
    s->attach = NULL; // as on a driver that needs buffers of its own for the samples
    size_texture(s, &s->all[0], 64, 64);
    size_buffers(&s->rooms[WHOLE], 64, 64);
    GLuint window = 0;
    GLint now = 0;
    glGenFramebuffers(1, &window);
    glBindFramebuffer(GL_FRAMEBUFFER, window);
    drop_solid(s, &s->all[0]);
    glGetIntegerv(GL_FRAMEBUFFER_BINDING, &now);
    need((GLuint)now == window, "a space that goes leaves the window in its place");
    glDeleteFramebuffers(1, &window);
    spaces_close(s);
}

int main(int argc, char **argv) {
    const EGLDisplay d = eglGetPlatformDisplay(EGL_PLATFORM_SURFACELESS_MESA, EGL_DEFAULT_DISPLAY, NULL);
    need(eglInitialize(d, NULL, NULL) && eglBindAPI(EGL_OPENGL_ES_API), "EGL");
    const EGLContext c = eglCreateContext(d, EGL_NO_CONFIG_KHR, EGL_NO_CONTEXT, (EGLint[]){EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE});
    need(eglMakeCurrent(d, EGL_NO_SURFACE, EGL_NO_SURFACE, c) && can_move_grains(), "OpenGL ES 3.1");
    check_drop();
    check_pairs();
    check_life();
    measure(argc > 1 ? (uint32_t)strtoul(argv[1], NULL, 10) : 100000);
    need(glGetError() == GL_NO_ERROR, "OpenGL");
    puts("ok");
}
