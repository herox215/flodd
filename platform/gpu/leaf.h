// Parts of the page with a texture of their own, which are drawn into it as the page is into the window. Part of gl.c when the app is built
// with BEHIND. packages/flodd/leaf_gpu.blood says when.
#pragma once

static bool starts_with_leaf(const FloddBatch *b) {
    for (uint32_t i = 0; i < b->step_count; i++) {
        const uint32_t op = b->steps[i].op;
        if (op != FLODD_LOAD && op != FLODD_DROP && op != FLODD_DONE) return op == FLODD_INTO;
    }
    return false;
}

// From now on everything goes into the texture of this step, which is empty. Its first row is the lowest one.
static bool into_leaf(FloddGl *gl, const FloddStep *step, int32_t w, int32_t h) {
    if (step->b >> 31) {
        GLuint texture;
        glGenTextures(1, &texture);
        glBindTexture(GL_TEXTURE_2D, texture);
        flodd_fill_texture(NULL, (uint32_t)w, (uint32_t)h);
        if (!keep(gl, step->texture, texture)) return false;
    }
    if (!gl->behind.leaf) glGenFramebuffers(1, &gl->behind.leaf);
    glBindFramebuffer(GL_FRAMEBUFFER, gl->behind.leaf);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, gl->pictures[step->texture], 0);
    glBindTexture(GL_TEXTURE_2D, 0); // nothing may read it while it is drawn
    glDisable(GL_SCISSOR_TEST);
    glViewport(0, 0, w, h);
    glUniform2f(gl->view, (float)w, (float)h);
    glClearColor(0, 0, 0, 0);
    glClear(GL_COLOR_BUFFER_BIT);
    glClearColor(1, 1, 1, 1);
    return true;
}
