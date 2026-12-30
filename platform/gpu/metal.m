// Metal renderer for a CAMetalLayer on iOS and macOS. The host sets the layer's drawableSize and contentsScale, and its
// presentsWithTransaction while a person resizes the window, so that the picture and the window's edge move as one. What lies
// behind a layer that is not `opaque` shows where the app paints nothing.
#import "flodd_gpu.h"
#import "batch.h"
#import "shaders.h" // made from box.metal by shaders.sh
#import <Metal/Metal.h>
#import <QuartzCore/CAMetalLayer.h>
#include <stdlib.h>
#include <string.h>

enum { IN_FLIGHT = 3 }; // frames the GPU may still read while the next one is written

struct FloddGpu {
    FloddBatch batch;
    CFTypeRef renderer; // a retained FloddRenderer
};

@interface FloddRenderer : NSObject
@property(nonatomic, strong) CAMetalLayer *layer;
@property(nonatomic, strong) id<MTLDevice> device;
@property(nonatomic, strong) id<MTLCommandQueue> queue;
@property(nonatomic, strong) id<MTLRenderPipelineState> pipeline;
@property(nonatomic, strong) id<MTLTexture> atlas;
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLTexture>> *pictures;
@property(nonatomic, strong) NSMutableArray<id<MTLBuffer>> *boxes;
@property(nonatomic, strong) dispatch_semaphore_t slots;
@property(nonatomic) NSUInteger turn;
#ifdef EFFECT
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, NSData *> *waiting; // effects to draw, by their pictures
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id> *effects; // their pipelines, or an NSNull where Metal does not take one
#endif
#ifdef SPACE
@property(nonatomic, strong) id<MTLRenderPipelineState> solids, clear, swarms; // `clear` mixes with what lies behind
@property(nonatomic, strong) id<MTLDepthStencilState> depth;
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, NSData *> *spaces; // that wait to be drawn, by their pictures
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLBuffer>> *meshes; // and swarms
#endif
#ifdef LOOKS
@property(nonatomic, strong) id<MTLRenderPipelineState> looks;
#endif
#ifdef BEHIND
@property(nonatomic, strong) id<MTLRenderPipelineState> blur;
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLTexture>> *copies; // by their pass, as large as the last glass needed them
#endif
@end

@implementation FloddRenderer

- (instancetype)initWithLayer:(CAMetalLayer *)layer {
    if (!(self = [super init])) return nil;
    _layer = layer;
    _device = MTLCreateSystemDefaultDevice();
    _queue = [_device newCommandQueue];
    _slots = dispatch_semaphore_create(IN_FLIGHT);
    _boxes = [NSMutableArray array];
    _pictures = [NSMutableDictionary dictionary];
    NSError *error = nil;
    id<MTLLibrary> library = [_device newLibraryWithSource:@(BOX_METAL) options:nil error:&error];
    if (!_queue || !library) { NSLog(@"Flodd: no Metal: %@", error); return nil; }

    MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
    want.vertexFunction = [library newFunctionWithName:@"box_vertex"];
    want.fragmentFunction = [library newFunctionWithName:@"box_fragment"];
    MTLRenderPipelineColorAttachmentDescriptor *color = want.colorAttachments[0];
    color.pixelFormat = MTLPixelFormatBGRA8Unorm;
    color.blendingEnabled = YES;
    color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
    _pipeline = [_device newRenderPipelineStateWithDescriptor:want error:&error];
    if (!_pipeline) { NSLog(@"Flodd: no Metal pipeline: %@", error); return nil; }

    // Only now, so that a host can still use the layer when Metal fails.
    layer.device = _device;
    layer.pixelFormat = MTLPixelFormatBGRA8Unorm;
#ifdef BEHIND
    _copies = [NSMutableDictionary dictionary];
    layer.framebufferOnly = NO; // glass reads what is under it
#else
    layer.framebufferOnly = YES;
#endif
    return self;
}

- (bool)uploadAtlas:(const FloddBatch *)b {
    if (b->to <= b->from) return true;
    // From row 0 on, places may have a new meaning while the GPU still draws an earlier frame.
    if (b->from == 0) {
        MTLTextureDescriptor *want = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatR8Unorm
                                                                                        width:b->side
                                                                                       height:b->side
                                                                                    mipmapped:NO];
        want.storageMode = MTLStorageModeShared;
        want.usage = MTLTextureUsageShaderRead;
        self.atlas = [self.device newTextureWithDescriptor:want];
    }
    uint32_t to = b->from ? b->to : b->side; // a new texture has nothing yet
    [self.atlas replaceRegion:MTLRegionMake2D(0, b->from, b->side, to - b->from)
                  mipmapLevel:0
                    withBytes:b->atlas + (size_t)b->from * b->side
                  bytesPerRow:b->side];
    return self.atlas != nil;
}

// Always a new texture, because the GPU may still draw an earlier frame with the old one.
- (bool)loadPicture:(const FloddStep *)step app:(uint64_t)app {
    uint32_t *pixels = flodd_batch_pixels(app, step);
    if (!pixels) return false;
    MTLTextureDescriptor *want = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm
                                                                                    width:step->a
                                                                                   height:step->b
                                                                                mipmapped:NO];
    want.storageMode = MTLStorageModeShared;
    want.usage = MTLTextureUsageShaderRead;
    id<MTLTexture> texture = [self.device newTextureWithDescriptor:want];
    [texture replaceRegion:MTLRegionMake2D(0, 0, step->a, step->b)
               mipmapLevel:0
                 withBytes:pixels
               bytesPerRow:(NSUInteger)step->a * 4];
    free(pixels);
    self.pictures[@(step->texture)] = texture;
    return texture != nil;
}

#ifdef LOOKS
// The layers of looks, see packages/flodd/look_gpu.blood. `boxes` holds them among all others, three places for each.
- (bool)openLooks {
    if (self.looks) return true;
    NSError *error = nil;
    id<MTLLibrary> library = [self.device newLibraryWithSource:@(LOOK_METAL) options:nil error:&error];
    if (!library) { NSLog(@"Flodd: no looks: %@", error); return false; }
    MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
    want.vertexFunction = [library newFunctionWithName:@"look_vertex"];
    want.fragmentFunction = [library newFunctionWithName:@"look_fragment"];
    MTLRenderPipelineColorAttachmentDescriptor *color = want.colorAttachments[0];
    color.pixelFormat = MTLPixelFormatBGRA8Unorm;
    color.blendingEnabled = YES;
    color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
    self.looks = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
    if (!self.looks) NSLog(@"Flodd: no looks: %@", error);
    return self.looks != nil;
}
#endif

#ifdef BEHIND
// Copies what is drawn so far, for glass and for layers that mix with it, see packages/flodd/behind.blood.
- (bool)openBlur {
    if (self.blur) return true;
    NSError *error = nil;
    id<MTLLibrary> library = [self.device newLibraryWithSource:@(BEHIND_METAL) options:nil error:&error];
    if (!library) { NSLog(@"Flodd: no blur: %@", error); return false; }
    MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
    want.vertexFunction = [library newFunctionWithName:@"behind_vertex"];
    want.fragmentFunction = [library newFunctionWithName:@"behind_fragment"];
    want.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm;
    self.blur = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
    if (!self.blur) NSLog(@"Flodd: no blur: %@", error);
    return self.blur != nil;
}

// The texture of pass `n`. It stays from frame to frame as long as the glass keeps its size.
- (id<MTLTexture>)copy:(uint32_t)n width:(NSUInteger)w height:(NSUInteger)h {
    id<MTLTexture> old = self.copies[@(n)];
    if (old && old.width == w && old.height == h) return old;
    MTLTextureDescriptor *want = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm width:w height:h mipmapped:NO];
    want.storageMode = MTLStorageModePrivate;
    want.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
    id<MTLTexture> texture = [self.device newTextureWithDescriptor:want];
    self.copies[@(n)] = texture;
    return texture;
}

// Nothing else may be encoding. Answers the copy, and in `spot` how a pixel of the window finds its place there.
- (id<MTLTexture>)behind:(const FloddStep *)step of:(id<MTLTexture>)window in:(id<MTLCommandBuffer>)commands spot:(float[4])spot {
    const uint32_t x0 = step->texture & 0xffff, y0 = step->texture >> 16, halves = step->b & 0xff, passes = halves + (step->b >> 8 ? 2 : 0);
    uint32_t w = (step->a & 0xffff) - x0, h = (step->a >> 16) - y0;
    id<MTLTexture> last = [self copy:0 width:w height:h];
    if (!last || ![self openBlur]) return nil;
    id<MTLBlitCommandEncoder> blit = [commands blitCommandEncoder];
    [blit copyFromTexture:window sourceSlice:0 sourceLevel:0 sourceOrigin:MTLOriginMake(x0, y0, 0) sourceSize:MTLSizeMake(w, h, 1)
                toTexture:last destinationSlice:0 destinationLevel:0 destinationOrigin:MTLOriginMake(0, 0, 0)];
    [blit endEncoding];
    for (uint32_t n = 1; n <= passes; n++) {
        if (n <= halves) { w = (w + 1) / 2; h = (h + 1) / 2; }
        id<MTLTexture> next = [self copy:n width:w height:h];
        if (!next) return nil;
        MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
        pass.colorAttachments[0].texture = next;
        pass.colorAttachments[0].loadAction = MTLLoadActionDontCare;
        pass.colorAttachments[0].storeAction = MTLStoreActionStore;
        id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:pass];
        // The `Way` of behind.metal.
        const struct { int32_t next[2]; float sigma, unused; } way = {{n == halves + 1, n == halves + 2}, (float)(step->b >> 8) / 4096, 0};
        [encoder setRenderPipelineState:self.blur];
        [encoder setFragmentTexture:last atIndex:0];
        [encoder setFragmentBytes:&way length:sizeof way atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [encoder endEncoding];
        last = next;
    }
    const float sx = (float)(w << halves), sy = (float)(h << halves);
    spot[0] = 1 / sx; spot[1] = 1 / sy; spot[2] = -(float)x0 / sx; spot[3] = -(float)y0 / sy;
    return last;
}
#endif

#ifdef SPACE
// Spaces, see packages/flodd/space_gpu.blood: drawn into pictures of their own, with a depth buffer and four samples a pixel.
- (bool)openSpaces {
    if (self.solids) return true;
    NSError *error = nil;
    id<MTLLibrary> library = [self.device newLibraryWithSource:@(SPACE_METAL) options:nil error:&error];
    if (!library) { NSLog(@"Flodd: no spaces: %@", error); return false; }
    MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
    want.vertexFunction = [library newFunctionWithName:@"space_vertex"];
    want.fragmentFunction = [library newFunctionWithName:@"space_fragment"];
    want.rasterSampleCount = 4;
    want.depthAttachmentPixelFormat = MTLPixelFormatDepth32Float;
    MTLRenderPipelineColorAttachmentDescriptor *color = want.colorAttachments[0];
    color.pixelFormat = MTLPixelFormatRGBA8Unorm;
    self.solids = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
    want.vertexFunction = [library newFunctionWithName:@"swarm_vertex"];
    self.swarms = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
    want.vertexFunction = [library newFunctionWithName:@"space_vertex"];
    color.blendingEnabled = YES;
    color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
    self.clear = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
    MTLDepthStencilDescriptor *near = [MTLDepthStencilDescriptor new];
    near.depthCompareFunction = MTLCompareFunctionLess;
    near.depthWriteEnabled = YES;
    self.depth = [self.device newDepthStencilStateWithDescriptor:near];
    self.spaces = [NSMutableDictionary dictionary];
    self.meshes = [NSMutableDictionary dictionary];
    return self.solids && self.clear && self.swarms && self.depth;
}

- (bool)loadWords:(const FloddStep *)step app:(uint64_t)app {
    uint32_t *words = [self openSpaces] ? flodd_batch_pixels(app, step) : NULL;
    if (!words) return false;
    NSNumber *place = @(step->texture);
    const NSUInteger size = (NSUInteger)step->a * 4;
    if (words[0] == 1) self.spaces[place] = [NSData dataWithBytes:words length:size];
    else self.meshes[place] = [self.device newBufferWithBytes:words length:size options:MTLResourceStorageModeShared];
    free(words);
    return true;
}

- (id<MTLTexture>)textureOf:(MTLPixelFormat)format wide:(uint32_t)w high:(uint32_t)h samples:(NSUInteger)samples {
    MTLTextureDescriptor *want = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:format width:w height:h mipmapped:NO];
    if (samples > 1) want.textureType = MTLTextureType2DMultisample;
    want.sampleCount = samples;
    // What has several samples lives only on the chip.
    want.storageMode = samples > 1 ? MTLStorageModeMemoryless : MTLStorageModePrivate;
    want.usage = samples > 1 ? MTLTextureUsageRenderTarget : MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
    return [self.device newTextureWithDescriptor:want];
}

- (bool)drawSpaces:(id<MTLCommandBuffer>)commands {
    for (NSNumber *place in self.spaces) {
        const uint32_t *words = self.spaces[place].bytes, w = words[1] >> 16, h = words[1] & 65535, runs = words[3], *run = words + 12, *swarms = run + (size_t)runs * 4;
        const NSUInteger start = 12 + (NSUInteger)runs * 4 + (NSUInteger)words[11] * 16, size = self.spaces[place].length - start * 4;
        id<MTLTexture> into = self.pictures[place];
        if (!into || into.width != w || into.height != h || !(into.usage & MTLTextureUsageRenderTarget)) into = [self textureOf:MTLPixelFormatRGBA8Unorm wide:w high:h samples:1];
        self.pictures[place] = into;
        MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
        pass.colorAttachments[0].texture = [self textureOf:MTLPixelFormatRGBA8Unorm wide:w high:h samples:4];
        pass.colorAttachments[0].resolveTexture = into;
        pass.colorAttachments[0].loadAction = MTLLoadActionClear;
        pass.colorAttachments[0].clearColor = MTLClearColorMake(0, 0, 0, 0);
        pass.colorAttachments[0].storeAction = MTLStoreActionMultisampleResolve;
        pass.depthAttachment.texture = [self textureOf:MTLPixelFormatDepth32Float wide:w high:h samples:4];
        pass.depthAttachment.loadAction = MTLLoadActionClear;
        pass.depthAttachment.clearDepth = 1;
        pass.depthAttachment.storeAction = MTLStoreActionDontCare;
        id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:pass];
        if (!into || !encoder) return false;
        // Metal has no empty buffers, and a space can be nothing but swarms.
        id<MTLBuffer> bodies = size ? [self.device newBufferWithBytes:words + start length:size options:MTLResourceStorageModeShared] : nil;
        if (runs) {
            float lens[2] = {(float)w / (float)h};
            memcpy(&lens[1], words + 2, 4);
            [encoder setDepthStencilState:self.depth];
            [encoder setCullMode:MTLCullModeBack];
            [encoder setFrontFacingWinding:MTLWindingCounterClockwise];
            [encoder setVertexBytes:words + 4 length:24 atIndex:2];
            [encoder setVertexBytes:lens length:sizeof lens atIndex:3];
            [encoder setFragmentBytes:words + 4 length:24 atIndex:0];
        }
        for (uint32_t i = 0, now = UINT32_MAX; i < runs; i++, run += 4) {
            id<MTLBuffer> mesh = self.meshes[@(run[0])];
            const uint32_t *head = mesh.contents;
            if (run[3] != now) {
                now = run[3];
                const uint32_t *swarm = swarms + (size_t)(now ? now - 1 : 0) * 16;
                if (now) [encoder setVertexBytes:swarm length:52 atIndex:4];
                [encoder setRenderPipelineState:now ? self.swarms : self.solids];
                [encoder setVertexBuffer:now ? self.meshes[@(swarm[13])] : bodies offset:now ? 48 : 0 atIndex:1];
            }
            if (i == words[10]) [encoder setRenderPipelineState:self.clear];
            [encoder setVertexBuffer:mesh offset:16 atIndex:0];
            [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:head[2] indexType:MTLIndexTypeUInt32 indexBuffer:mesh
                         indexBufferOffset:16 + (NSUInteger)head[1] * 28 instanceCount:run[2] baseVertex:0 baseInstance:run[1]];
        }
        [encoder endEncoding];
    }
    [self.spaces removeAllObjects];
    return true;
}
#endif

#ifdef EFFECT
// Shaders that the app brings, see packages/flodd/effect.blood: drawn into pictures of their own.
- (bool)loadEffect:(const FloddStep *)step app:(uint64_t)app {
    uint32_t *words = flodd_batch_pixels(app, step);
    if (!words) return false;
    if (!self.waiting) {
        self.waiting = [NSMutableDictionary dictionary];
        self.effects = [NSMutableDictionary dictionary];
    }
    self.waiting[@(step->texture)] = [NSData dataWithBytesNoCopy:words length:(NSUInteger)(step->a & 0x7fffffff) * 4];
    return true;
}

- (id<MTLRenderPipelineState>)pipelineOf:(const uint32_t *)words {
    NSNumber *name = @((uint64_t)words[2] << 32 | words[1]);
    id known = self.effects[name];
    if (!known && words[8]) {
        NSString *text = [[NSString alloc] initWithBytes:words + 9 + words[7] length:words[8] encoding:NSUTF8StringEncoding];
        NSError *error = nil;
        id<MTLLibrary> library = [self.device newLibraryWithSource:[@(EFFECT_METAL) stringByAppendingString:text] options:nil error:&error];
        MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
        want.vertexFunction = [library newFunctionWithName:@"effect_vertex"];
        want.fragmentFunction = [library newFunctionWithName:@"effect_fragment"];
        want.colorAttachments[0].pixelFormat = MTLPixelFormatRGBA8Unorm;
        known = library ? [self.device newRenderPipelineStateWithDescriptor:want error:&error] : nil;
        if (!known) NSLog(@"Flodd: no effect: %@", error);
        self.effects[name] = known ?: [NSNull null];
    }
    return [known isKindOfClass:[NSNull class]] ? nil : known;
}

- (bool)drawEffects:(id<MTLCommandBuffer>)commands {
    for (NSNumber *place in self.waiting) {
        const uint32_t *words = self.waiting[place].bytes, w = words[3], h = words[4], inputs = words[7];
        id<MTLTexture> into = self.pictures[place];
        if (!into || into.width != w || into.height != h || !(into.usage & MTLTextureUsageRenderTarget)) {
            MTLTextureDescriptor *want = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm width:w height:h mipmapped:NO];
            want.storageMode = MTLStorageModePrivate;
            want.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
            into = [self.device newTextureWithDescriptor:want];
        }
        self.pictures[place] = into;
        MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
        pass.colorAttachments[0].texture = into;
        pass.colorAttachments[0].loadAction = MTLLoadActionClear;
        pass.colorAttachments[0].clearColor = MTLClearColorMake(0, 0, 0, 0);
        pass.colorAttachments[0].storeAction = MTLStoreActionStore;
        id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:pass];
        if (!into || !encoder) return false;
        id<MTLRenderPipelineState> pipeline = [self pipelineOf:words];
        if (pipeline) { // else the box stays empty
            float box[2], none[4] = {0};
            memcpy(box, words + 5, sizeof box);
            const float size[4] = {box[0] / (float)w, box[1] / (float)h, box[0], box[1]};
            [encoder setRenderPipelineState:pipeline];
            [encoder setFragmentBytes:size length:sizeof size atIndex:0];
            // In whole rows of four, as the shader reads them.
            NSMutableData *rows = [NSMutableData dataWithBytes:none length:sizeof none];
            rows.length = MAX((NSUInteger)(inputs + 3) / 4, 1u) * 16;
            memcpy(rows.mutableBytes, words + 9, (size_t)inputs * 4);
            [encoder setFragmentBuffer:[self.device newBufferWithBytes:rows.bytes length:rows.length options:MTLResourceStorageModeShared] offset:0 atIndex:1];
            [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        }
        [encoder endEncoding];
    }
    [self.waiting removeAllObjects];
    return true;
}
#endif

- (bool)loadPictures:(const FloddBatch *)b app:(uint64_t)app {
    for (uint32_t i = 0; i < b->step_count; i++) {
        const FloddStep *step = &b->steps[i];
        if (step->op == FLODD_DROP) [self.pictures removeObjectForKey:@(step->texture)];
#ifdef EFFECT
        if (step->op == FLODD_LOAD && !step->b && step->a >> 31) { if (![self loadEffect:step app:app]) return false; continue; }
#endif
#ifdef SPACE
        if (step->op == FLODD_DROP) [self.meshes removeObjectForKey:@(step->texture)];
        if (step->op == FLODD_LOAD && !step->b) { if (![self loadWords:step app:app]) return false; continue; }
#endif
        if (step->op == FLODD_LOAD && ![self loadPicture:step app:app]) return false;
    }
    return true;
}

- (void)drawBoxesFrom:(uint32_t)from to:(uint32_t)to with:(id<MTLRenderCommandEncoder>)encoder {
    if (to <= from) return;
    [encoder drawPrimitives:MTLPrimitiveTypeTriangleStrip vertexStart:0 vertexCount:4 instanceCount:to - from baseInstance:from];
}

// Boxes can be drawn with this from now on.
- (id<MTLRenderCommandEncoder>)encode:(MTLRenderPassDescriptor *)pass in:(id<MTLCommandBuffer>)commands boxes:(id<MTLBuffer>)boxes width:(int32_t)width height:(int32_t)height {
    id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:pass];
    const float view[2] = {(float)width, (float)height};
    [encoder setViewport:(MTLViewport){0, 0, width, height, 0, 1}];
    [encoder setRenderPipelineState:self.pipeline];
    [encoder setVertexBuffer:boxes offset:0 atIndex:0];
    [encoder setVertexBytes:view length:sizeof view atIndex:1];
    [encoder setFragmentTexture:self.atlas atIndex:0];
    [encoder setFragmentTexture:self.atlas atIndex:1]; // unused until a picture takes its place
#ifdef BEHIND
    const float spot[4] = {0};
    [encoder setVertexBytes:spot length:sizeof spot atIndex:2];
    [encoder setFragmentTexture:self.atlas atIndex:2]; // unused until there is a copy
#endif
    return encoder;
}

- (id<MTLBuffer>)fillBoxes:(const FloddBatch *)b {
    NSUInteger size = MAX((NSUInteger)b->count, 1024u) * FLODD_BOX, turn = self.turn++ % IN_FLIGHT;
    if (turn == self.boxes.count || self.boxes[turn].length < size) {
        id<MTLBuffer> buffer = [self.device newBufferWithLength:size * 3 / 2 options:MTLResourceStorageModeShared];
        if (!buffer) return nil;
        self.boxes[turn] = buffer; // setting the element after the last one appends it
    }
    memcpy(self.boxes[turn].contents, b->boxes, (size_t)b->count * FLODD_BOX);
    return self.boxes[turn];
}

// Into the layer, or into `target`, which has its pixels when this returns.
- (bool)draw:(const FloddBatch *)b app:(uint64_t)app width:(int32_t)width height:(int32_t)height into:(id<MTLTexture>)target {
    if (![self uploadAtlas:b] || ![self loadPictures:b app:app]) return false;
    id<CAMetalDrawable> drawable = target ? nil : [self.layer nextDrawable];
    if (!drawable && !target) return false;
    dispatch_semaphore_t slots = self.slots;
    dispatch_semaphore_wait(slots, DISPATCH_TIME_FOREVER);
    id<MTLBuffer> boxes = [self fillBoxes:b];
    id<MTLCommandBuffer> commands = [self.queue commandBuffer];
    if (!boxes || !commands) { dispatch_semaphore_signal(slots); return false; }
#ifdef EFFECT
    if (![self drawEffects:commands]) { dispatch_semaphore_signal(slots); return false; }
#endif
#ifdef SPACE
    if (![self drawSpaces:commands]) { dispatch_semaphore_signal(slots); return false; }
#endif

    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture = target ?: drawable.texture;
    pass.colorAttachments[0].loadAction = MTLLoadActionClear;
    float c[3];
    bool page = flodd_batch_page(b, 0, width, height, c);
    pass.colorAttachments[0].clearColor = page ? MTLClearColorMake(c[0], c[1], c[2], 1) : self.layer.opaque ? MTLClearColorMake(1, 1, 1, 1) : MTLClearColorMake(0, 0, 0, 0);
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    id<MTLRenderCommandEncoder> encoder = [self encode:pass in:commands boxes:boxes width:width height:height];
    if (b->count) {
        uint32_t drawn = page;
        for (uint32_t i = 0; i < b->step_count; i++) {
            const FloddStep *step = &b->steps[i];
#ifdef BEHIND
            if (step->op == FLODD_BEHIND) {
                // The look after it needs all that is under it.
                [self drawBoxesFrom:drawn to:step[1].a with:encoder];
                drawn = step[1].a;
                [encoder endEncoding];
                float spot[4] = {0};
                id<MTLTexture> copy = [self behind:step of:pass.colorAttachments[0].texture in:commands spot:spot];
                pass.colorAttachments[0].loadAction = MTLLoadActionLoad;
                encoder = [self encode:pass in:commands boxes:boxes width:width height:height];
                [encoder setVertexBytes:spot length:sizeof spot atIndex:2];
                if (copy) [encoder setFragmentTexture:copy atIndex:2];
                continue;
            }
#endif
#ifdef LOOKS
            if (step->op == FLODD_LOOK) {
                [self drawBoxesFrom:drawn to:step->a with:encoder];
                drawn = step->a + step->b;
                if (![self openLooks]) continue;
                if (step->texture != FLODD_NO_TEXTURE) [encoder setFragmentTexture:self.pictures[@(step->texture)] atIndex:1];
                [encoder setRenderPipelineState:self.looks];
                [encoder setVertexBufferOffset:(NSUInteger)step->a * FLODD_BOX atIndex:0];
                [encoder drawPrimitives:MTLPrimitiveTypeTriangleStrip vertexStart:0 vertexCount:4 instanceCount:step->b / 3];
                [encoder setVertexBufferOffset:0 atIndex:0];
                [encoder setRenderPipelineState:self.pipeline];
                continue;
            }
#endif
            if (step->op != FLODD_BIND) continue;
            [self drawBoxesFrom:drawn to:step->a with:encoder];
            [encoder setFragmentTexture:self.pictures[@(step->texture)] atIndex:1];
            drawn = step->a;
        }
        [self drawBoxesFrom:drawn to:b->count with:encoder];
    }
    [encoder endEncoding];
    [commands addCompletedHandler:^(id<MTLCommandBuffer> done) { (void)done; dispatch_semaphore_signal(slots); }];
    if (target) {
        [commands commit];
        [commands waitUntilCompleted];
        return commands.status == MTLCommandBufferStatusCompleted;
    }
    if (self.layer.presentsWithTransaction) {
        [commands commit];
        [commands waitUntilScheduled];
        [drawable present];
        return true;
    }
    [commands presentDrawable:drawable];
    [commands commit];
    return true;
}

@end

FloddGpu *flodd_gpu_open(void *layer) {
    FloddRenderer *renderer = [[FloddRenderer alloc] initWithLayer:(__bridge CAMetalLayer *)layer];
    FloddGpu *g = renderer ? calloc(1, sizeof *g) : NULL;
    if (!g) return NULL;
    // 8192 is the smallest texture limit of the devices that run iOS 17.
    if (!flodd_batch_open(&g->batch, 8192)) { free(g); return NULL; }
    g->renderer = CFBridgingRetain(renderer);
    return g;
}

bool flodd_gpu_draw(FloddGpu *g, uint64_t app, int32_t width, int32_t height, const int32_t *part) {
    (void)part;
    @autoreleasepool {
        FloddRenderer *renderer = (__bridge FloddRenderer *)g->renderer;
        return flodd_batch_fetch(&g->batch, app) && [renderer draw:&g->batch app:app width:width height:height into:nil];
    }
}

#ifdef RELOAD
uint8_t *flodd_gpu_pixels(FloddGpu *g, uint64_t app, int32_t width, int32_t height) {
    @autoreleasepool {
        FloddRenderer *renderer = (__bridge FloddRenderer *)g->renderer;
        MTLTextureDescriptor *want = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm
                                                                                        width:(NSUInteger)width
                                                                                       height:(NSUInteger)height
                                                                                    mipmapped:NO];
        want.storageMode = MTLStorageModeShared;
        want.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;
        id<MTLTexture> target = [renderer.device newTextureWithDescriptor:want];
        if (!target || !flodd_batch_fetch(&g->batch, app) || ![renderer draw:&g->batch app:app width:width height:height into:target]) return NULL;
        uint8_t *pixels = malloc((size_t)width * (size_t)height * 4);
        if (pixels) [target getBytes:pixels bytesPerRow:(NSUInteger)width * 4 fromRegion:MTLRegionMake2D(0, 0, (NSUInteger)width, (NSUInteger)height) mipmapLevel:0];
        return pixels;
    }
}
#endif

void flodd_gpu_close(FloddGpu *g) {
    if (!g) return;
    CFRelease(g->renderer);
    flodd_batch_close(&g->batch);
    free(g);
}
