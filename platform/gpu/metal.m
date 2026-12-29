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
#ifdef SPACE
@property(nonatomic, strong) id<MTLRenderPipelineState> solids, clear; // `clear` mixes with what lies behind
@property(nonatomic, strong) id<MTLDepthStencilState> depth;
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, NSData *> *spaces; // that wait to be drawn, by their pictures
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLBuffer>> *meshes;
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
    layer.framebufferOnly = YES;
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
    [self.atlas replaceRegion:MTLRegionMake2D(0, b->from, b->side, b->to - b->from)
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
    return self.solids && self.clear && self.depth;
}

- (bool)loadWords:(const FloddStep *)step app:(uint64_t)app {
    uint32_t *words = [self openSpaces] ? flodd_batch_pixels(app, step) : NULL;
    if (!words) return false;
    NSNumber *place = @(step->texture);
    const NSUInteger size = (NSUInteger)step->a * 4;
    if (words[0]) self.spaces[place] = [NSData dataWithBytes:words length:size];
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
        const uint32_t *words = self.spaces[place].bytes, w = words[1], h = words[2], runs = words[3], *run = words + 12;
        const NSUInteger start = 12 + (NSUInteger)runs * 4, size = self.spaces[place].length - start * 4;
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
        if (runs) {
            const float wide = (float)w / (float)h;
            [encoder setRenderPipelineState:self.solids];
            [encoder setDepthStencilState:self.depth];
            [encoder setCullMode:MTLCullModeBack];
            [encoder setFrontFacingWinding:MTLWindingCounterClockwise];
            [encoder setVertexBuffer:[self.device newBufferWithBytes:words + start length:size options:MTLResourceStorageModeShared] offset:0 atIndex:1];
            [encoder setVertexBytes:words + 4 length:24 atIndex:2];
            [encoder setVertexBytes:&wide length:sizeof wide atIndex:3];
            [encoder setFragmentBytes:words + 4 length:24 atIndex:0];
        }
        for (uint32_t i = 0; i < runs; i++, run += 4) {
            id<MTLBuffer> mesh = self.meshes[@(run[0])];
            const uint32_t *head = mesh.contents;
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

- (bool)loadPictures:(const FloddBatch *)b app:(uint64_t)app {
    for (uint32_t i = 0; i < b->step_count; i++) {
        const FloddStep *step = &b->steps[i];
        if (step->op == FLODD_DROP) [self.pictures removeObjectForKey:@(step->texture)];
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
#ifdef SPACE
    if (![self drawSpaces:commands]) { dispatch_semaphore_signal(slots); return false; }
#endif

    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture = target ?: drawable.texture;
    pass.colorAttachments[0].loadAction = MTLLoadActionClear;
    float c[3];
    bool page = flodd_batch_page(b, width, height, c);
    pass.colorAttachments[0].clearColor = page ? MTLClearColorMake(c[0], c[1], c[2], 1) : self.layer.opaque ? MTLClearColorMake(1, 1, 1, 1) : MTLClearColorMake(0, 0, 0, 0);
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:pass];
    if (b->count) {
        const float view[2] = {(float)width, (float)height};
        [encoder setViewport:(MTLViewport){0, 0, width, height, 0, 1}];
        [encoder setRenderPipelineState:self.pipeline];
        [encoder setVertexBuffer:boxes offset:0 atIndex:0];
        [encoder setVertexBytes:view length:sizeof view atIndex:1];
        [encoder setFragmentTexture:self.atlas atIndex:0];
        [encoder setFragmentTexture:self.atlas atIndex:1]; // unused until a picture takes its place
        uint32_t drawn = page;
        for (uint32_t i = 0; i < b->step_count; i++) {
            const FloddStep *step = &b->steps[i];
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
        want.usage = MTLTextureUsageRenderTarget;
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
