// Draws the layers of looks: gradients, soft shadows and borders. Part of gl.c when the app is built with LOOKS.
// packages/flodd/extras/look/look_gpu.blood describes the numbers from the core.
#pragma once

static bool looks_open(FloddGl *gl) {
    if (gl->looks.program) return true;
    gl->looks.program = link_program(LOOK_VERT, LOOK_FRAG);
    if (!gl->looks.program) return false;
    gl->looks.view = glGetUniformLocation(gl->looks.program, "u_view");
    glUseProgram(gl->looks.program);
    glUniform1i(glGetUniformLocation(gl->looks.program, "u_picture"), 1);
    glGenVertexArrays(1, &gl->looks.layout);
    glBindVertexArray(gl->looks.layout);
    glBindBuffer(GL_ARRAY_BUFFER, gl->boxes);
    for (GLuint at = 0; at < 6; at++) {
        glEnableVertexAttribArray(at);
        glVertexAttribDivisor(at, 1);
    }
    return true;
}

// Leaves another program and another layout than it found.
static void draw_looks(const FloddGl *gl, const FloddStep *step, int32_t width, int32_t height) {
    glUseProgram(gl->looks.program);
    glUniform2f(gl->looks.view, (float)width, (float)height);
    glBindVertexArray(gl->looks.layout);
    const uintptr_t first = (uintptr_t)step->a * FLODD_BOX;
    for (GLuint at = 0; at < 6; at++) {
        const void *from = (const void *)(first + at * 16);
        if (at < 2) glVertexAttribIPointer(at, 4, GL_UNSIGNED_INT, FLODD_BOX * 3, from);
        else glVertexAttribPointer(at, 4, GL_FLOAT, GL_FALSE, FLODD_BOX * 3, from);
    }
    glDrawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, (GLsizei)(step->b / 3));
}

static void looks_close(const FloddGl *gl) {
    glDeleteProgram(gl->looks.program);
    glDeleteVertexArrays(1, &gl->looks.layout);
}
