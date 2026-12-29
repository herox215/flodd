// Draws spaces into textures of their own, which then lie on the page like pictures: solids with a depth buffer and four samples a pixel.
// Part of gl.c when the app is built with SPACE. packages/flodd/space_gpu.blood describes the numbers from the core.
#pragma once

#include <EGL/egl.h>
#include <GLES2/gl2ext.h>
#include <string.h>

typedef struct {
    GLuint layout, corners, faces; // of a mesh
    GLsizei count;
    GLuint target, texture; // of a space
    uint32_t w, h;
    uint32_t *words; // waits until all meshes are there
} FloddSolid;

struct FloddSpaces {
    FloddSolid *all; // by the number the core gives them
    uint32_t room, w, h; // `w` by `h` is the size of the two buffers, which serve all spaces
    GLuint program, bodies, frame, buffers[2];
    GLint lens, sun, air;
    // Phones keep the samples in the memory of the chip and write only the finished pixels. That saves 8 bytes of memory for each sample of
    // each frame. NULL where the driver cannot.
    PFNGLFRAMEBUFFERTEXTURE2DMULTISAMPLEEXTPROC attach;
    PFNGLRENDERBUFFERSTORAGEMULTISAMPLEEXTPROC store;
};

static void solid_field(GLuint at, GLint size, GLenum type, GLboolean normal, GLsizei step, uintptr_t offset, GLuint each) {
    glEnableVertexAttribArray(at);
    glVertexAttribPointer(at, size, type, normal, step, (const void *)offset);
    glVertexAttribDivisor(at, each);
}

static struct FloddSpaces *spaces_open(void) {
    struct FloddSpaces *s = calloc(1, sizeof *s);
    if (!s) return NULL;
    s->program = link_program(SPACE_VERT, SPACE_FRAG);
    if (!s->program) { free(s); return NULL; }
    s->lens = glGetUniformLocation(s->program, "u_lens");
    s->sun = glGetUniformLocation(s->program, "u_sun");
    s->air = glGetUniformLocation(s->program, "u_air");
    glGenBuffers(1, &s->bodies);
    glGenFramebuffers(1, &s->frame);
    glGenRenderbuffers(2, s->buffers);
    const char *can = (const char *)glGetString(GL_EXTENSIONS);
    if (can && strstr(can, "GL_EXT_multisampled_render_to_texture")) {
        s->attach = (PFNGLFRAMEBUFFERTEXTURE2DMULTISAMPLEEXTPROC)eglGetProcAddress("glFramebufferTexture2DMultisampleEXT");
        s->store = (PFNGLRENDERBUFFERSTORAGEMULTISAMPLEEXTPROC)eglGetProcAddress("glRenderbufferStorageMultisampleEXT");
        if (!s->store) s->attach = NULL;
    }
    return s;
}

static void size_buffers(struct FloddSpaces *s, uint32_t w, uint32_t h) {
    glBindFramebuffer(GL_FRAMEBUFFER, s->frame);
    if (s->w == w && s->h == h) return;
    s->w = w;
    s->h = h;
    static const GLenum formats[] = {GL_RGBA8, GL_DEPTH_COMPONENT24}, parts[] = {GL_COLOR_ATTACHMENT0, GL_DEPTH_ATTACHMENT};
    for (int i = 0; i < 2; i++) {
        glBindRenderbuffer(GL_RENDERBUFFER, s->buffers[i]);
        glRenderbufferStorageMultisample(GL_RENDERBUFFER, 4, formats[i], (GLsizei)w, (GLsizei)h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, parts[i], GL_RENDERBUFFER, s->buffers[i]);
    }
}

// Lets the chip draw right into the texture. False: it does not want to, and never again.
static bool draw_into(struct FloddSpaces *s, const FloddSolid *to) {
    if (!s->attach) return false;
    glBindFramebuffer(GL_FRAMEBUFFER, s->frame);
    s->attach(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, to->texture, 0, 4);
    if (s->w != to->w || s->h != to->h) {
        s->w = to->w;
        s->h = to->h;
        glBindRenderbuffer(GL_RENDERBUFFER, s->buffers[1]);
        s->store(GL_RENDERBUFFER, 4, GL_DEPTH_COMPONENT24, (GLsizei)to->w, (GLsizei)to->h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_RENDERBUFFER, s->buffers[1]);
        if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) { s->attach = NULL; s->w = 0; }
    }
    return s->attach != NULL;
}

static void drop_solid(struct FloddSpaces *s, FloddSolid *one) {
    if (one->target && s->attach) {
        glBindRenderbuffer(GL_RENDERBUFFER, s->buffers[1]);
        s->store(GL_RENDERBUFFER, 4, GL_DEPTH_COMPONENT24, 1, 1);
        s->w = s->h = 1;
    } else if (one->target) size_buffers(s, 1, 1); // they are large
    glDeleteVertexArrays(1, &one->layout);
    glDeleteBuffers(1, &one->corners);
    glDeleteBuffers(1, &one->faces);
    glDeleteFramebuffers(1, &one->target);
    glDeleteTextures(1, &one->texture);
    *one = (FloddSolid){0};
}

static void load_mesh(FloddSolid *m, const uint32_t *words) {
    glGenVertexArrays(1, &m->layout);
    glGenBuffers(1, &m->corners);
    glGenBuffers(1, &m->faces);
    m->count = (GLsizei)words[2];
    glBindVertexArray(m->layout);
    glBindBuffer(GL_ARRAY_BUFFER, m->corners);
    glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)words[1] * 28, words + 4, GL_STATIC_DRAW);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, m->faces);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, (GLsizeiptr)words[2] * 4, words + 4 + (size_t)words[1] * 7, GL_STATIC_DRAW);
    solid_field(0, 3, GL_FLOAT, GL_FALSE, 28, 0, 0);
    solid_field(1, 3, GL_FLOAT, GL_FALSE, 28, 12, 0);
    solid_field(2, 4, GL_UNSIGNED_BYTE, GL_TRUE, 28, 24, 0);
}

static void draw_space(struct FloddSpaces *s, FloddSolid *to, const uint32_t *words, size_t len) {
    const uint32_t w = words[1], h = words[2], runs = words[3], opaque = words[10], *run = words + 12;
    float light[6];
    memcpy(light, words + 4, sizeof light);
    if (to->w != w || to->h != h) {
        drop_solid(s, to);
        glGenTextures(1, &to->texture);
        glGenFramebuffers(1, &to->target);
        glBindTexture(GL_TEXTURE_2D, to->texture);
        glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA8, (GLsizei)w, (GLsizei)h);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
        glBindFramebuffer(GL_FRAMEBUFFER, to->target);
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, to->texture, 0);
        to->w = w;
        to->h = h;
    }
    const bool direct = draw_into(s, to);
    if (!direct) size_buffers(s, w, h);
    glViewport(0, 0, (GLsizei)w, (GLsizei)h);
    glClearColor(0, 0, 0, 0);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    glFrontFace(GL_CW); // the picture stands on its head
    glDisable(GL_BLEND);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
    glUseProgram(s->program);
    glUniform2f(s->lens, light[0] * (float)h / (float)w, light[0]);
    glUniform3f(s->sun, light[1], light[2], light[3]);
    glUniform2f(s->air, light[4], light[5]);
    glBindBuffer(GL_ARRAY_BUFFER, s->bodies);
    glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)(len - 12 - (size_t)runs * 4) * 4, run + (size_t)runs * 4, GL_STREAM_DRAW);
    for (uint32_t i = 0; i < runs; i++, run += 4) {
        const FloddSolid *mesh = &s->all[run[0]];
        const uintptr_t first = (uintptr_t)run[1] * 64;
        if (i == opaque) glEnable(GL_BLEND);
        glBindVertexArray(mesh->layout);
        for (GLuint k = 0; k < 4; k++) solid_field(3 + k, 3, GL_FLOAT, GL_FALSE, 64, first + k * 12, 1);
        solid_field(7, 4, GL_UNSIGNED_BYTE, GL_TRUE, 64, first + 48, 1);
        solid_field(8, 2, GL_FLOAT, GL_FALSE, 64, first + 52, 1);
        glDrawElementsInstanced(GL_TRIANGLES, mesh->count, GL_UNSIGNED_INT, NULL, (GLsizei)run[2]);
    }
    glEnable(GL_BLEND);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_CULL_FACE);
    glClearColor(1, 1, 1, 1);
    if (direct) { glInvalidateFramebuffer(GL_FRAMEBUFFER, 1, (const GLenum[]){GL_DEPTH_ATTACHMENT}); return; }
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, to->target);
    glBlitFramebuffer(0, 0, (GLint)w, (GLint)h, 0, 0, (GLint)w, (GLint)h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
    // The chip need not write these to memory.
    glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 2, (const GLenum[]){GL_COLOR_ATTACHMENT0, GL_DEPTH_ATTACHMENT});
}

static bool solid_room(struct FloddSpaces *s, uint32_t place) {
    if (place < s->room) return true;
    const uint32_t room = place * 2 + 8;
    FloddSolid *all = realloc(s->all, room * sizeof *all);
    if (!all) return false;
    memset(all + s->room, 0, (room - s->room) * sizeof *all);
    s->all = all;
    s->room = room;
    return true;
}

// Does the steps that concern spaces, before the page is drawn: first the meshes, which the spaces need.
static bool do_spaces(struct FloddSpaces **spaces, uint64_t app, const FloddBatch *b) {
    struct FloddSpaces *s = *spaces;
    GLint before = 0;
    bool ok = true, any = false;
    for (int round = 0; ok && round < 2; round++) for (uint32_t i = 0; ok && i < b->step_count; i++) {
        const FloddStep *step = &b->steps[i];
        if (step->op >= FLODD_BIND) break;
        const bool ours = step->op == FLODD_LOAD && !step->b && !(step->a >> 31);
        if (!ours && (round || !s || step->texture >= s->room)) continue;
        if (!any) glGetIntegerv(GL_FRAMEBUFFER_BINDING, &before); // GTK draws into one of its own
        any = true;
        if (!ours) { drop_solid(s, &s->all[step->texture]); continue; }
        if (!s) s = *spaces = spaces_open();
        ok = s && solid_room(s, step->texture);
        if (!ok) break;
        FloddSolid *one = &s->all[step->texture];
        // Whether it is a mesh shows only in its words, which the core hands over once.
        uint32_t *words = round ? one->words : flodd_batch_pixels(app, step);
        one->words = NULL;
        if (round && !words) continue;
        ok = words;
        if (ok && round) draw_space(s, one, words, step->a);
        else if (ok && words[0]) { one->words = words; continue; }
        else if (ok) { drop_solid(s, one); load_mesh(one, words); }
        free(words);
    }
    if (any) glBindFramebuffer(GL_FRAMEBUFFER, (GLuint)before);
    return ok;
}

static void spaces_close(struct FloddSpaces *s) {
    if (!s) return;
    for (uint32_t i = 0; i < s->room; i++) drop_solid(s, &s->all[i]);
    glDeleteProgram(s->program);
    glDeleteBuffers(1, &s->bodies);
    glDeleteFramebuffers(1, &s->frame);
    glDeleteRenderbuffers(2, s->buffers);
    free(s->all);
    free(s);
}
