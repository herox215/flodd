// Moves grains on the chip and keeps them there, see grains.comp, and draws them. Part of space.h when the app is built with GRAINS. `Sand` in
// packages/flodd/extras/space/grains.blood describes the words from the core. A chip without OpenGL ES 3.1 cannot do this, and gl.c tells the core.
#pragma once

#include <GLES3/gl31.h>
#ifdef __ANDROID__
#include <android/log.h>
#endif

enum { GRAIN_LIST = 3, GRAIN_WORDS = 29, GRAIN_HEAD = 8, GRAIN_BLOCK = 512, GRAIN_GROUP = 64 };
enum { GRAIN_CLEAR, GRAIN_MEET, GRAIN_COME, GRAIN_SUM, GRAIN_SUMS, GRAIN_PLACE, GRAIN_SORT, GRAIN_PASSES };
// The grains take a step this many times a second. One picture has the first half of it and the next one the rest, so that all pictures take equally long at 120 Hz.
#define GRAIN_BEAT 60

// How the grains lie in cells: the cells side by side, how many of them are one long, and the radius of an average grain, for which two of the widest ones fit into one.
typedef struct { float side, each, radius; } FloddCells;

typedef struct FloddGrains {
    char *text; // the rules of the app
    GLuint passes[GRAIN_PASSES], points;
    GLint at[GRAIN_PASSES][7], point_at[9];
    FloddProgram balls[SEEN];
    GLuint sorted, loose, first, next, layout;
    uint32_t count, coming, room, cells; // how many are sorted, how many are after the half step, and for how many grains and cells there is room
    FloddCells was, now;
    float kind[4], in[16], reach, radius, beyond;
    uint32_t half, dice;
    bool ready; // the rules are right
    bool open; // the first half of a step is done and the second one is not
} FloddGrains;

// On a computer the window can have an OpenGL without ES, which knows all of ES 3.1 from 4.5 on.
static bool can_move_grains(void) {
    const char *version = (const char *)glGetString(GL_VERSION);
    const bool es = version && !strncmp(version, "OpenGL ES ", 10);
    int major = 0, minor = 0;
    return version && sscanf(version + (es ? 10 : 0), "%d.%d", &major, &minor) == 2 && major * 10 + minor >= (es ? 31 : 45);
}

// A shader made of the numbers that all programs share, the rules of the app and a part of its own.
static GLuint compile_grains(GLenum kind, const char *head, const char *text, const char *body) {
    const GLuint shader = glCreateShader(kind);
    glShaderSource(shader, 5, (const char *const[]){head, GRAINS_GLSL, text, "\n", body}, NULL);
    glCompileShader(shader);
    GLint ok = 0;
    glGetShaderiv(shader, GL_COMPILE_STATUS, &ok);
    if (ok) return shader;
    char why[1000] = "";
    glGetShaderInfoLog(shader, sizeof why, NULL, why);
#ifdef __ANDROID__
    __android_log_write(ANDROID_LOG_ERROR, "flodd", why);
#else
    fputs(why, stderr);
#endif
    return shader;
}

static bool open_passes(FloddGrains *g) {
    static const char *const heads[] = {"CLEAR", "MEET", "COME", "SUM", "SUMS", "PLACE", "SORT"}, *const names[] = {"u_in", "u_kind", "u_grid", "u_job", "u_room", "u_was", "u_cells"};
    for (int i = 0; i < GRAIN_PASSES; i++) {
        char head[160];
        snprintf(head, sizeof head, "#version 310 es\n#define %s\n#define SORTED %s\n#define LOOSE %s\n#define FIRST readonly\n", heads[i], i == GRAIN_SORT ? "writeonly" : "readonly", i == GRAIN_MEET || i == GRAIN_COME ? "writeonly" : "readonly");
        const GLuint id = g->passes[i] = glCreateProgram(), shader = compile_grains(GL_COMPUTE_SHADER, head, g->text, GRAINS_COMP);
        glAttachShader(id, shader);
        glLinkProgram(id);
        glDeleteShader(shader);
    }
    g->points = start_link(compile_grains(GL_VERTEX_SHADER, "#version 300 es\n#define POINTS\n", g->text, GRAINS_VERT), compile(GL_FRAGMENT_SHADER, GRAINS_FRAG));
    for (int i = 0; i < GRAIN_PASSES; i++) {
        if (!is_linked(g->passes[i])) return false;
        for (int k = 0; k < 7; k++) g->at[i][k] = glGetUniformLocation(g->passes[i], names[k]);
    }
    if (!is_linked(g->points)) return false;
    static const char *const drawn[] = {"u_in", "u_kind", "u_grid", "u_frame", "u_lens", "u_air", "u_more", "u_dot", "u_pass"};
    for (int k = 0; k < 9; k++) g->point_at[k] = glGetUniformLocation(g->points, drawn[k]);
    return true;
}

static void drop_grains(FloddGrains *g) {
    if (!g) return;
    for (int i = 0; i < GRAIN_PASSES; i++) glDeleteProgram(g->passes[i]);
    for (int i = 0; i < SEEN; i++) glDeleteProgram(g->balls[i].id);
    glDeleteProgram(g->points);
    glDeleteBuffers(4, (GLuint[]){g->sorted, g->loose, g->first, g->next});
    glDeleteVertexArrays(1, &g->layout);
    free(g->text);
    free(g);
}

// With wrong rules there are no grains. NULL: no memory.
static FloddGrains *open_grains(const char *text) {
    FloddGrains *g = calloc(1, sizeof *g);
    const size_t size = strlen(text) + 1;
    if (!g || !(g->text = malloc(size))) { free(g); return NULL; }
    memcpy(g->text, text, size);
    glGenVertexArrays(1, &g->layout);
    g->ready = open_passes(g);
    return g;
}

// One more cell, which stays empty, tells where the last one ends.
static uint32_t block_count(const FloddCells *c) { return ((uint32_t)c->side * (uint32_t)c->side + GRAIN_BLOCK) / GRAIN_BLOCK; }

static FloddCells cells_for(const FloddGrains *g, float radius) {
    const float widest = 4 * radius * g->kind[2] * 1.001f;
    return (FloddCells){ceilf(2 * g->reach / widest) + 2, 1 / widest, radius};
}

// Another buffer with room for `size` bytes, and the first `keep` of each of `parts` that the old one had `from` apart, now `to` apart.
static void wider_grains(GLuint *buffer, size_t size, int parts, size_t keep, size_t from, size_t to) {
    GLuint wide;
    glGenBuffers(1, &wide);
    glBindBuffer(GL_COPY_WRITE_BUFFER, wide);
    glBufferData(GL_COPY_WRITE_BUFFER, (GLsizeiptr)size, NULL, GL_DYNAMIC_COPY);
    if (keep) {
        glBindBuffer(GL_COPY_READ_BUFFER, *buffer);
        for (int i = 0; i < parts; i++) glCopyBufferSubData(GL_COPY_READ_BUFFER, GL_COPY_WRITE_BUFFER, (GLintptr)(from * (size_t)i), (GLintptr)(to * (size_t)i), (GLsizeiptr)keep);
    }
    glDeleteBuffers(1, buffer);
    *buffer = wide;
}

static void run_grains(FloddGrains *g, int pass, uint32_t count, uint32_t each, uint32_t fresh) {
    glUseProgram(g->passes[pass]);
    const GLint *at = g->at[pass];
    glUniform1fv(at[0], 16, g->in);
    glUniform4f(at[1], g->now.radius, g->kind[1], g->kind[2], g->kind[3]);
    glUniform4f(at[2], g->now.side, g->now.each, 1.0f / GRAIN_BEAT, 0);
    glUniform4ui(at[3], pass == GRAIN_SORT ? g->coming : g->count, fresh, block_count(&g->now) * GRAIN_BLOCK, g->dice);
    glUniform1ui(at[4], g->room);
    glUniform4f(at[5], g->was.radius, g->kind[1], g->kind[2], g->kind[3]);
    glUniform2f(at[6], g->was.side, g->was.each);
    glDispatchCompute((count + each - 1) / each, 1, 1);
}

static void bind_grains(const FloddGrains *g) {
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 0, g->sorted);
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 1, g->loose);
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 2, g->first);
    glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 3, g->next);
}

// The first half: all of them bounce and go on, and new ones come, up to `count`.
static void grains_meet(FloddGrains *g, uint32_t count) {
    const uint32_t fresh = count > g->count ? count - g->count : 0;
    // When many come at once, the large ones that are there shrink within half a second, but not so slowly that hundreds of the new ones would fill a cell.
    const float goal = g->kind[0], from = g->radius > goal * 1.25f || g->radius <= 0 ? goal * (g->radius > 0 ? 1.25f : 1) : g->radius < goal * 0.8f ? goal * 0.8f : g->radius;
    g->radius = from + (goal - from) * (5.0f / GRAIN_BEAT);
    g->was = g->now;
    g->now = cells_for(g, g->radius);
    if (count > g->room) {
        const uint32_t room = count + count / 4 + 1024;
        wider_grains(&g->sorted, (size_t)room * 16, 2, (size_t)g->count * 8, (size_t)g->room * 8, (size_t)room * 8);
        wider_grains(&g->loose, (size_t)room * 16, 0, 0, 0, 0);
        g->room = room;
    }
    const uint32_t blocks = block_count(&g->now), sums = GRAIN_HEAD + blocks + (blocks + GRAIN_GROUP - 1) / GRAIN_GROUP, words = (blocks + (sums + GRAIN_BLOCK - 1) / GRAIN_BLOCK) * GRAIN_BLOCK;
    if (words > g->cells) {
        const uint32_t wide = words + words / 2;
        wider_grains(&g->first, (size_t)wide * 4, 1, (size_t)g->cells * 4, 0, 0);
        wider_grains(&g->next, (size_t)wide * 4, 0, 0, 0, 0);
        g->cells = wide;
    }
    g->dice++;
    bind_grains(g);
    run_grains(g, GRAIN_CLEAR, words, GRAIN_BLOCK, 0);
    glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT);
    if (g->count) run_grains(g, GRAIN_MEET, g->count, 128, 0);
    if (fresh) run_grains(g, GRAIN_COME, fresh, 64, fresh);
    glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT);
    g->coming = g->count + fresh;
    g->open = true;
}

// The second half: all of them are put in order again.
static void grains_sort(FloddGrains *g) {
    const uint32_t blocks = block_count(&g->now);
    bind_grains(g);
    run_grains(g, GRAIN_SUM, blocks, 1, 0);
    glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT);
    run_grains(g, GRAIN_SUMS, (blocks + GRAIN_GROUP - 1) / GRAIN_GROUP, 64, 0);
    glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT);
    run_grains(g, GRAIN_PLACE, blocks, 1, 0);
    glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT);
    run_grains(g, GRAIN_SORT, g->coming, 128, 0);
    glMemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT | GL_VERTEX_ATTRIB_ARRAY_BARRIER_BIT);
    const GLuint first = g->first;
    g->first = g->next;
    g->next = first;
    g->count = g->coming;
    g->open = false;
}

// Takes in the words from the core and does the half steps that are due.
static void go_on_grains(FloddGrains *g, const uint32_t *words) {
    if (!g->ready) return;
    const uint32_t count = words[1], half = words[2];
    memcpy(&g->beyond, words + 3, 4);
    memcpy(g->kind, words + 8, 16);
    memcpy(&g->reach, words + 12, 4);
    memcpy(g->in, words + 13, sizeof g->in);
    if (count < g->count || !g->count) { // all of them start anew
        g->count = 0;
        g->radius = 0;
        g->open = false;
        if (count) { grains_meet(g, count); grains_sort(g); }
        g->half = half & ~1u;
    }
    // A picture that never came leaves some out, but never half of a step.
    uint32_t due = half - g->half;
    if (due > 2) due = 2 - (due & 1);
    for (; g->count && due; due--) if (g->open) grains_sort(g); else grains_meet(g, count);
    g->half = half;
}

// Draws all of them as `mesh`, or as points.
static bool draw_grains(struct FloddSpaces *s, FloddGrains *g, FloddSolid *mesh, const float frame[12], bool points) {
    if (!g->count) return true;
    const bool glows = s->now.pass == GLOW;
    FloddProgram *ball = &g->balls[mesh->extras >> 2 & 7];
    if (!points) {
        if (!ball->id) {
            char constants[SOLID_CONSTANTS];
            write_constants(constants, 0, (int)(mesh->extras >> 2 & 7));
            const GLuint vert = glCreateShader(GL_VERTEX_SHADER);
            glShaderSource(vert, 7, (const char *const[]){"#version 300 es\n", constants, SOLID_VERT, GRAINS_GLSL, g->text, "\n", GRAINS_VERT}, NULL);
            glCompileShader(vert);
            ball->id = start_link(vert, compile_solid(GL_FRAGMENT_SHADER, SPACE_FRAG, constants, ""));
        }
        if (!use_program(s, ball)) return false;
    } else glUseProgram(g->points);
    GLint at[9];
    memcpy(at, g->point_at, sizeof at);
    if (!points) for (int k = 0; k < 3; k++) at[k] = glGetUniformLocation(ball->id, (const char *const[]){"u_in", "u_kind", "u_grid"}[k]);
    glUniform1fv(at[0], 16, g->in);
    glUniform4f(at[1], g->now.radius, g->kind[1], g->kind[2], g->kind[3]);
    glUniform4f(at[2], g->now.side, g->now.each, 1.0f / GRAIN_BEAT, g->beyond);
    glUniformMatrix4x3fv(points ? at[3] : ball->frame, 1, GL_FALSE, frame);
    if (!points) {
        glUniform4f(ball->cover, 1, 1, 1, 0); // no picture lies on them, see space.frag
        glBindVertexArray(mesh->layout);
        glBindBuffer(GL_ARRAY_BUFFER, g->sorted);
        solid_words(mesh, 3, 2, 8, 0);
        solid_words(mesh, 4, 2, 8, (uintptr_t)g->room * 8);
        glDrawElementsInstanced(GL_TRIANGLES, mesh->count, GL_UNSIGNED_INT, NULL, (GLsizei)g->count);
        glDisableVertexAttribArray(3);
        glDisableVertexAttribArray(4);
        mesh->on &= ~(3u << 3);
        mesh->source = 0;
        return true;
    }
    // In the small picture of what glows many of them lie on each pixel, so that a few can stand for all.
    const float wide = 2 * g->now.radius * sqrtf(frame[0] * frame[0] + frame[1] * frame[1] + frame[2] * frame[2]) * (float)s->now.high * 0.5f * fabsf(s->now.lens[1]) / fmaxf(-frame[11], 0.001f);
    const uint32_t each = glows ? (uint32_t)fmaxf(1, fminf(16, 0.15f / (wide * wide))) : 1;
    glUniform3fv(at[4], 1, s->now.lens);
    glUniform2fv(at[5], 1, s->now.air);
    glUniform4fv(at[6], 30, s->now.more);
    glUniform4f(at[7], (float)s->now.high * 0.5f, glows, (float)each, 0);
    glUniform1i(at[8], s->now.pass);
    glBindVertexArray(g->layout);
    glBindBuffer(GL_ARRAY_BUFFER, g->sorted);
    for (GLuint k = 0; k < 2; k++) {
        glEnableVertexAttribArray(k);
        glVertexAttribIPointer(k, 2, GL_UNSIGNED_INT, (GLsizei)each * 8, (const void *)((uintptr_t)g->room * 8 * k));
    }
    glEnable(GL_BLEND);
    glDepthMask(GL_FALSE);
    // Light on light never gets brighter than white.
    glBlendFuncSeparate(GL_ONE, glows ? GL_ONE_MINUS_SRC_COLOR : GL_ONE_MINUS_SRC_ALPHA, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
    glDrawArrays(GL_POINTS, 0, (GLsizei)(g->count / each));
    glDepthMask(GL_TRUE);
    glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
    glDisable(GL_BLEND);
    return true;
}
