// Draws the shaders that an app brings into the textures of their places, which then lie on the page like pictures.
// Part of gl.c when the app is built with EFFECT. packages/flodd/extras/effect/effect.blood describes the words from the core.
#pragma once

#include <stdio.h>
#include <string.h>

enum { EFFECT_HEAD = 9 }; // words before the inputs

typedef struct {
    uint32_t id[2];
    GLuint program; // 0 when the driver does not take it; then the box stays empty
    GLint in, size;
    uint32_t most; // members of u_in that the driver kept
} FloddEffect;

struct FloddEffects {
    FloddEffect *all;
    uint32_t count;
    uint32_t (*sizes)[2]; // of the textures by their places, 0 for those of others
    uint32_t room;
    GLuint layout, frame;
};

// The steps that load an effect, and no picture, mesh or space.
static bool is_effect(const FloddStep *step) { return step->op == FLODD_LOAD && !step->b && step->a >> 31; }

// Drivers leave out the last members of an array that nobody reads. Some then refuse to set more than they kept.
static uint32_t kept_inputs(GLuint program) {
    GLuint at = GL_INVALID_INDEX;
    GLint size = 0;
    glGetUniformIndices(program, 1, (const GLchar *const[]){"u_in[0]"}, &at);
    if (at != GL_INVALID_INDEX) glGetActiveUniformsiv(program, 1, &at, GL_UNIFORM_SIZE, &size);
    return (uint32_t)size;
}

static FloddEffect *find_effect(struct FloddEffects *s, const uint32_t *words) {
    for (uint32_t i = 0; i < s->count; i++) if (!memcmp(s->all[i].id, words + 1, 8)) return &s->all[i];
    if (!words[8]) return NULL;
    FloddEffect *all = realloc(s->all, (s->count + 1) * sizeof *all);
    if (!all) return NULL;
    s->all = all;
    FloddEffect *one = &all[s->count++];
    char head[64];
    snprintf(head, sizeof head, "#version 300 es\n#define INPUTS %u\n", (words[7] + 3) / 4 + !words[7]);
    const char *text = (const char *)(words + EFFECT_HEAD + words[7]);
    char *whole = malloc(strlen(head) + sizeof EFFECT_FRAG + words[8]);
    if (!whole) { s->count--; return NULL; }
    sprintf(whole, "%s%s%.*s", head, EFFECT_FRAG, (int)words[8], text);
    *one = (FloddEffect){.id = {words[1], words[2]}, .program = link_program(EFFECT_VERT, whole)};
    free(whole);
    if (!one->program) return one;
    one->in = glGetUniformLocation(one->program, "u_in");
    one->size = glGetUniformLocation(one->program, "u_size");
    one->most = kept_inputs(one->program);
#ifdef SAMPLES
    // The units of its pictures, which belong to nobody else.
    glUseProgram(one->program);
    for (GLint i = 0; i < 4; i++) glUniform1i(glGetUniformLocation(one->program, (const char[]){'u', '_', 'p', '[', (char)('0' + i), ']', 0}), 8 + i);
#endif
    return one;
}

static GLuint effect_texture(uint32_t w, uint32_t h) {
    GLuint texture;
    glGenTextures(1, &texture);
    glBindTexture(GL_TEXTURE_2D, texture);
    glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA8, (GLsizei)w, (GLsizei)h);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    return texture;
}

static bool draw_effect(FloddGl *gl, struct FloddEffects *s, uint32_t place, const uint32_t *words, uint32_t count) {
    const uint32_t w = words[3], h = words[4], inputs = words[7];
    if (!s->sizes[place][0] || s->sizes[place][0] != w || s->sizes[place][1] != h) {
        if (!keep(gl, place, effect_texture(w, h))) return false;
        s->sizes[place][0] = w;
        s->sizes[place][1] = h;
    }
    glBindFramebuffer(GL_FRAMEBUFFER, s->frame);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, gl->pictures[place], 0);
    glViewport(0, 0, (GLsizei)w, (GLsizei)h);
    const FloddEffect *one = find_effect(s, words);
    if (!one || !one->program) {
        glClearColor(0, 0, 0, 0);
        glClear(GL_COLOR_BUFFER_BIT);
        glClearColor(1, 1, 1, 1);
        return true;
    }
    float size[2], in[4];
    memcpy(size, words + 5, sizeof size);
    glInvalidateFramebuffer(GL_FRAMEBUFFER, 1, (const GLenum[]){GL_COLOR_ATTACHMENT0});
    glUseProgram(one->program);
    glUniform4f(one->size, size[0] / (float)w, size[1] / (float)h, size[0], size[1]);
    const uint32_t full = inputs / 4 < one->most ? inputs / 4 : one->most;
    if (full) glUniform4fv(one->in, (GLsizei)full, (const GLfloat *)(words + EFFECT_HEAD));
    if (inputs % 4 && full < one->most) {
        memset(in, 0, sizeof in);
        memcpy(in, words + EFFECT_HEAD + full * 4, inputs % 4 * 4);
        // The places of the elements follow each other.
        glUniform4fv(one->in + (GLint)full, 1, in);
    }
#ifdef SAMPLES
    // The places of its pictures come last.
    const uint32_t from = EFFECT_HEAD + inputs + (words[8] + 3) / 4;
    for (uint32_t i = from; i < count; i++) {
        glActiveTexture(GL_TEXTURE8 + i - from);
        GLuint shown = words[i] < gl->picture_room ? gl->pictures[words[i]] : 0;
#ifdef SPACE
        if (!shown && gl->spaces && words[i] < gl->spaces->room) shown = gl->spaces->all[words[i]].texture;
#endif
        glBindTexture(GL_TEXTURE_2D, shown);
    }
    glActiveTexture(GL_TEXTURE0);
#endif
    (void)count;
    glEnable(GL_SCISSOR_TEST);
    glScissor(0, (GLint)(words[0] & 0xffff), (GLsizei)w, (GLsizei)((words[0] >> 16) - (words[0] & 0xffff)));
    glDrawArrays(GL_TRIANGLES, 0, 3);
    glDisable(GL_SCISSOR_TEST);
    return true;
}

static bool effect_room(struct FloddEffects *s, uint32_t place) {
    if (place < s->room) return true;
    const uint32_t room = place * 2 + 8;
    uint32_t (*sizes)[2] = realloc(s->sizes, room * sizeof *sizes);
    if (!sizes) return false;
    memset(sizes + s->room, 0, (room - s->room) * sizeof *sizes);
    s->sizes = sizes;
    s->room = room;
    return true;
}

// Draws what changed, before the page.
static bool do_effects(FloddGl *gl, uint64_t app) {
    struct FloddEffects *s = gl->effects;
    GLint before = 0;
    bool ok = true, any = false;
    for (uint32_t i = 0; ok && i < gl->batch.step_count; i++) {
        const FloddStep *step = &gl->batch.steps[i];
        if (step->op >= FLODD_BIND && step->op != FLODD_DONE) break;
        if (!is_effect(step)) {
            if (s && step->texture < s->room) s->sizes[step->texture][0] = 0;
            continue;
        }
        if (!s) {
            s = gl->effects = calloc(1, sizeof *s);
            if (!s) return false;
            glGenVertexArrays(1, &s->layout);
            glGenFramebuffers(1, &s->frame);
        }
        if (!any) {
            glGetIntegerv(GL_FRAMEBUFFER_BINDING, &before); // GTK draws into one of its own
            glBindVertexArray(s->layout);
            glDisable(GL_BLEND);
        }
        any = true;
        uint32_t *words = effect_room(s, step->texture) ? flodd_batch_pixels(app, step) : NULL;
        ok = words && draw_effect(gl, s, step->texture, words, step->a & 0x7fffffff);
        free(words);
    }
    if (any) {
        glEnable(GL_BLEND);
        glBindFramebuffer(GL_FRAMEBUFFER, (GLuint)before);
    }
    return ok;
}

static void effects_close(struct FloddEffects *s) {
    if (!s) return;
    for (uint32_t i = 0; i < s->count; i++) glDeleteProgram(s->all[i].program);
    glDeleteVertexArrays(1, &s->layout);
    glDeleteFramebuffers(1, &s->frame);
    free(s->all);
    free(s->sizes);
    free(s);
}
