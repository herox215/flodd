// Copies what is drawn so far, for glass and for layers that mix with it. Part of gl.c when the app is built with BEHIND.
// packages/flodd/behind.blood has the same blur.
#pragma once

static bool behind_open(FloddGl *gl) {
    if (gl->behind.program) return true;
    gl->behind.program = link_program(BEHIND_VERT, BEHIND_FRAG);
    if (!gl->behind.program) return false;
    glUseProgram(gl->behind.program);
    glUniform1i(glGetUniformLocation(gl->behind.program, "u_from"), 2);
    gl->behind.how = glGetUniformLocation(gl->behind.program, "u_how");
    gl->behind.sigma = glGetUniformLocation(gl->behind.program, "u_sigma");
    glGenVertexArrays(1, &gl->behind.layout);
    glGenFramebuffers(1, &gl->behind.target);
    glUseProgram(gl->looks.program);
    glUniform1i(glGetUniformLocation(gl->looks.program, "u_behind"), 2);
    gl->behind.spot = glGetUniformLocation(gl->looks.program, "u_spot");
    return true;
}

// The texture of pass `n`, bound. It keeps its size from frame to frame as long as the glass does.
static GLuint behind_copy(FloddGl *gl, int n, GLsizei w, GLsizei h) {
    struct FloddCopy *c = &gl->behind.copies[n];
    if (!c->texture) {
        glGenTextures(1, &c->texture);
        glBindTexture(GL_TEXTURE_2D, c->texture);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    }
    glBindTexture(GL_TEXTURE_2D, c->texture);
    if (c->w != w || c->h != h) {
        // The first is only a copy, and the window may have no opacity to copy.
        glTexImage2D(GL_TEXTURE_2D, 0, n ? GL_RGBA8 : GL_RGB8, w, h, 0, n ? GL_RGBA : GL_RGB, GL_UNSIGNED_BYTE, NULL);
        c->w = w;
        c->h = h;
    }
    return c->texture;
}

// Leaves the copy on texture unit 2, and another program and another layout than it found.
static void look_behind(FloddGl *gl, const FloddStep *step, int32_t width, int32_t height) {
    const GLint x0 = (GLint)(step->texture & 0xffff), y0 = (GLint)(step->texture >> 16), x1 = (GLint)(step->a & 0xffff), y1 = (GLint)(step->a >> 16);
    const int halves = (int)(step->b & 0xff), passes = halves + (step->b >> 8 ? 2 : 0);
    GLsizei w = x1 - x0, h = y1 - y0;
    glActiveTexture(GL_TEXTURE2);
    behind_copy(gl, 0, w, h);
    glCopyTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, x0, height - y1, w, h);
    if (passes) {
        GLint window = 0;
        const GLboolean part = glIsEnabled(GL_SCISSOR_TEST);
        glGetIntegerv(GL_FRAMEBUFFER_BINDING, &window);
        glDisable(GL_SCISSOR_TEST);
        glDisable(GL_BLEND);
        glBindFramebuffer(GL_FRAMEBUFFER, gl->behind.target);
        glBindVertexArray(gl->behind.layout);
        glUseProgram(gl->behind.program);
        glUniform1f(gl->behind.sigma, (float)(step->b >> 8) / 4096.0f);
        for (int n = 1; n <= passes; n++) {
            if (n <= halves) { w = (w + 1) / 2; h = (h + 1) / 2; }
            const GLuint to = behind_copy(gl, n, w, h);
            glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, to, 0);
            glBindTexture(GL_TEXTURE_2D, gl->behind.copies[n - 1].texture);
            glViewport(0, 0, w, h);
            glUniform3i(gl->behind.how, n == halves + 1, n == halves + 2, n == 1);
            glDrawArrays(GL_TRIANGLES, 0, 3);
        }
        glBindTexture(GL_TEXTURE_2D, gl->behind.copies[passes].texture);
        glBindFramebuffer(GL_FRAMEBUFFER, (GLuint)window);
        glViewport(0, 0, width, height);
        glEnable(GL_BLEND);
        if (part) glEnable(GL_SCISSOR_TEST);
    }
    // From a pixel of the window to a place in the copy. The lowest row of a plain copy is the first one.
    const float sx = (float)(w << halves), sy = (float)(h << halves);
    glUseProgram(gl->looks.program);
    if (passes) glUniform4f(gl->behind.spot, 1 / sx, 1 / sy, (float)-x0 / sx, (float)-y0 / sy);
    else glUniform4f(gl->behind.spot, 1 / sx, -1 / sy, (float)-x0 / sx, (float)y1 / sy);
    glActiveTexture(GL_TEXTURE1);
}

static void behind_close(const FloddGl *gl) {
    for (int i = 0; i < FLODD_COPIES; i++) glDeleteTextures(1, &gl->behind.copies[i].texture);
    glDeleteFramebuffers(1, &gl->behind.target);
    glDeleteFramebuffers(1, &gl->behind.leaf);
    glDeleteVertexArrays(1, &gl->behind.layout);
    glDeleteProgram(gl->behind.program);
}
