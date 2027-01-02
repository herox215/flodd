// Metal renderer for a CAMetalLayer on iOS and macOS. The host sets the layer's drawableSize and contentsScale, and its
// presentsWithTransaction while a person resizes the window, so that the picture and the window's edge move as one. What lies
// behind a layer that is not `opaque` shows where the app paints nothing.
#import "flodd_gpu.h"
#import "batch.h"
#import "shaders.h" // made from box.metal by shaders.sh
#import <Metal/Metal.h>
#import <QuartzCore/CAMetalLayer.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

enum { IN_FLIGHT = 3 }; // frames the GPU may still read while the next one is written

#ifdef SPACE
// How many words come before the runs of a space and the solids of a swarm.
enum { SPACE_HEAD = 16 };
// Solids, those that move on their own, those with bones, and crowds; each as it is, mixed with what lies behind, and as the light sees it.
// All of them come once for corners that lie where they are, once for blocks with three sides and once for caps, see `Mesh.seen`.
enum { SOLIDS, SWARMS, HELD, CROWDED, GLASS = 4, CASTS = 8, SEEN = 12, SPREAD = 5 * SEEN, LAY, SPRAYED, SPARKS };
// What is drawn of a space: itself, what its mirror shows, and what glows. SPARE is where the glow spreads through.
enum { WHOLE, MIRRORED, GLOW, SPARE };
// `More` in space.metal.
struct More { float all[120], eye[3]; int pass; };
#endif

// What Metal compiles when an app starts for the first time. From source that takes most of a second, from the library of a build half of that
// or less, and Metal remembers the result. So everything is compiled at once, each on a thread of its own, and a frame waits only for what it shows.
enum { OF_BOXES, OF_LOOKS, OF_GLASS, OF_SPACES, KINDS };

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
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLRenderPipelineState>> *programs; // by SOLIDS and so on
@property(nonatomic, strong) id<MTLDepthStencilState> depth;
#ifdef SPRAYS
@property(nonatomic, strong) id<MTLDepthStencilState> over; // for what solids hide and what hides nothing
#endif
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, NSData *> *spaces; // that wait to be drawn, by their pictures
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLBuffer>> *meshes; // and swarms
#ifdef LIT
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLTexture>> *seen; // what the effects draw first, by MIRRORED and so on
#endif
#ifdef SHADE
@property(nonatomic, strong) id<MTLTexture> depths; // the picture of the light
#endif
#endif
#ifdef LOOKS
@property(nonatomic, strong) id<MTLRenderPipelineState> looks;
#endif
#ifdef BEHIND
@property(nonatomic, strong) id<MTLRenderPipelineState> blur;
@property(nonatomic, strong) NSMutableDictionary<NSNumber *, id<MTLTexture>> *copies; // by their pass, as large as the last glass needed them
#endif
@end

@implementation FloddRenderer {
    dispatch_group_t compiled[KINDS];
}

- (void)compile:(int)kind with:(void (^)(void))work {
    compiled[kind] = dispatch_group_create();
    dispatch_group_async(compiled[kind], dispatch_get_global_queue(QOS_CLASS_USER_INTERACTIVE, 0), work);
}

- (void)waitFor:(int)kind { dispatch_group_wait(compiled[kind], DISPATCH_TIME_FOREVER); }

// The functions of a file. With LIBRARY the app brings all of them along, compiled for this system by library.sh.
#ifdef LIBRARY
#define SHADERS(source) [self.device newLibraryWithURL:[NSBundle.mainBundle URLForResource:@"shaders" withExtension:@"metallib"] error:&error]
#else
#define SHADERS(source) [self.device newLibraryWithSource:@(source) options:nil error:&error]
#endif

- (instancetype)init {
    if (!(self = [super init])) return nil;
    _device = MTLCreateSystemDefaultDevice();
    _queue = [_device newCommandQueue];
    _slots = dispatch_semaphore_create(IN_FLIGHT);
    _boxes = [NSMutableArray array];
    _pictures = [NSMutableDictionary dictionary];
#ifdef BEHIND
    _copies = [NSMutableDictionary dictionary];
#endif
    if (!_queue) { NSLog(@"Flodd: no Metal"); return nil; }
    [self compile:OF_BOXES with:^{ [self compileBoxes]; }];
#ifdef LOOKS
    [self compile:OF_LOOKS with:^{ [self compileLooks]; }];
#endif
#ifdef BEHIND
    [self compile:OF_GLASS with:^{ [self compileBlur]; }];
#endif
#ifdef SPACE
    [self compile:OF_SPACES with:^{ [self compileSpaces]; }];
#endif
    return self;
}

- (void)compileBoxes {
    NSError *error = nil;
    id<MTLLibrary> library = SHADERS(BOX_METAL);
    if (!library) { NSLog(@"Flodd: no Metal: %@", error); return; }
    MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
    want.vertexFunction = [library newFunctionWithName:@"box_vertex"];
    want.fragmentFunction = [library newFunctionWithName:@"box_fragment"];
    MTLRenderPipelineColorAttachmentDescriptor *color = want.colorAttachments[0];
    color.pixelFormat = MTLPixelFormatBGRA8Unorm;
    color.blendingEnabled = YES;
    color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorOne;
    color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
    self.pipeline = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
    if (!self.pipeline) NSLog(@"Flodd: no Metal pipeline: %@", error);
}

- (bool)showIn:(CAMetalLayer *)layer {
    [self waitFor:OF_BOXES];
    // The layer stays as it is when Metal fails, so that a host can still use it.
    if (!self.pipeline) return false;
    self.layer = layer;
    layer.device = self.device;
    layer.pixelFormat = MTLPixelFormatBGRA8Unorm;
#ifdef BEHIND
    layer.framebufferOnly = NO; // glass reads what is under it
#else
    layer.framebufferOnly = YES;
#endif
    return true;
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
// The layers of looks, see packages/flodd/extras/look/look_gpu.blood. `boxes` holds them among all others, three places for each.
- (bool)openLooks { [self waitFor:OF_LOOKS]; return self.looks != nil; }

- (void)compileLooks {
    NSError *error = nil;
    id<MTLLibrary> library = SHADERS(LOOK_METAL);
    if (!library) { NSLog(@"Flodd: no looks: %@", error); return; }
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
}
#endif

#ifdef BEHIND
// Copies what is drawn so far, for glass and for layers that mix with it, see packages/flodd/extras/look/behind.blood.
- (bool)openBlur { [self waitFor:OF_GLASS]; return self.blur != nil; }

- (void)compileBlur {
    NSError *error = nil;
    id<MTLLibrary> library = SHADERS(BEHIND_METAL);
    if (!library) { NSLog(@"Flodd: no blur: %@", error); return; }
    MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
    want.vertexFunction = [library newFunctionWithName:@"behind_vertex"];
    want.fragmentFunction = [library newFunctionWithName:@"behind_fragment"];
    want.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm;
    self.blur = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
    if (!self.blur) NSLog(@"Flodd: no blur: %@", error);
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
// Spaces, see packages/flodd/extras/space/space_gpu.blood: drawn into pictures of their own, with a depth buffer and four samples a pixel.
- (bool)openSpaces { [self waitFor:OF_SPACES]; return self.depth != nil; }

- (void)compileSpaces {
    NSError *error = nil;
    id<MTLLibrary> library = SHADERS(SPACE_METAL);
    if (!library) { NSLog(@"Flodd: no spaces: %@", error); return; }
    self.programs = [NSMutableDictionary dictionary];
    for (int which = SOLIDS; which < 5 * SEEN; which++) {
        const int part = which % GLASS;
        bool held = part == HELD, cast = which % SEEN >= CASTS;
        const bool glass = !cast && which % SEEN >= GLASS;
        int seen = which / SEEN;
        if ((glass && (part == SWARMS || part == CROWDED)) || (held && seen && seen != 4) || (part == CROWDED && seen == 3)) continue;
#ifndef BUILT
        if (seen == 3) continue;
#endif
#ifndef FIGURES
        if (held) continue;
#endif
#ifndef CROWDS
        if (part == CROWDED) continue;
#endif
#ifndef SHADE
        if (cast) continue;
#endif
        MTLFunctionConstantValues *constants = [MTLFunctionConstantValues new];
        [constants setConstantValue:&cast type:MTLDataTypeBool atIndex:0];
        [constants setConstantValue:&held type:MTLDataTypeBool atIndex:1];
        [constants setConstantValue:&seen type:MTLDataTypeInt atIndex:2];
        MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
        want.vertexFunction = [library newFunctionWithName:part == SWARMS ? @"swarm_vertex" : part == CROWDED ? @"crowd_vertex" : @"space_vertex" constantValues:constants error:&error];
        want.depthAttachmentPixelFormat = cast ? MTLPixelFormatDepth16Unorm : MTLPixelFormatDepth32Float;
        if (!cast) {
            want.fragmentFunction = [library newFunctionWithName:@"space_fragment" constantValues:constants error:&error];
            want.rasterSampleCount = 4;
            MTLRenderPipelineColorAttachmentDescriptor *color = want.colorAttachments[0];
            color.pixelFormat = MTLPixelFormatRGBA8Unorm;
            color.blendingEnabled = glass;
            color.sourceRGBBlendFactor = color.sourceAlphaBlendFactor = MTLBlendFactorOne;
            color.destinationRGBBlendFactor = color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
        }
        id<MTLRenderPipelineState> program = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
        if (!program) { NSLog(@"Flodd: no spaces: %@", error); return; }
        self.programs[@(which)] = program;
    }
#ifdef BLOOM
    for (int which = SPREAD; which <= LAY; which++) {
        MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
        want.vertexFunction = [library newFunctionWithName:@"glow_vertex"];
        want.fragmentFunction = [library newFunctionWithName:@"glow_fragment"];
        MTLRenderPipelineColorAttachmentDescriptor *color = want.colorAttachments[0];
        color.pixelFormat = MTLPixelFormatRGBA8Unorm;
        if (which == LAY) {
            want.depthAttachmentPixelFormat = MTLPixelFormatDepth32Float;
            want.rasterSampleCount = 4;
            color.blendingEnabled = YES;
            color.destinationRGBBlendFactor = MTLBlendFactorOneMinusSourceColor;
            color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
        }
        id<MTLRenderPipelineState> program = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
        if (!program) { NSLog(@"Flodd: no glow: %@", error); return; }
        self.programs[@(which)] = program;
    }
#endif
#ifdef SPRAYS
    for (int which = SPRAYED; which <= SPARKS; which++) {
        MTLRenderPipelineDescriptor *want = [MTLRenderPipelineDescriptor new];
        want.vertexFunction = [library newFunctionWithName:@"spray_vertex"];
        want.fragmentFunction = [library newFunctionWithName:@"spray_fragment"];
        want.depthAttachmentPixelFormat = MTLPixelFormatDepth32Float;
        want.rasterSampleCount = 4;
        MTLRenderPipelineColorAttachmentDescriptor *color = want.colorAttachments[0];
        color.pixelFormat = MTLPixelFormatRGBA8Unorm;
        color.blendingEnabled = YES;
        color.destinationRGBBlendFactor = which == SPARKS ? MTLBlendFactorOneMinusSourceColor : MTLBlendFactorOneMinusSourceAlpha; // light on light never gets brighter than white
        color.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
        id<MTLRenderPipelineState> program = [self.device newRenderPipelineStateWithDescriptor:want error:&error];
        if (!program) { NSLog(@"Flodd: no sprays: %@", error); return; }
        self.programs[@(which)] = program;
    }
    MTLDepthStencilDescriptor *over = [MTLDepthStencilDescriptor new];
    over.depthCompareFunction = MTLCompareFunctionLess;
    self.over = [self.device newDepthStencilStateWithDescriptor:over];
#endif
#ifdef LIT
    self.seen = [NSMutableDictionary dictionary];
#endif
    MTLDepthStencilDescriptor *near = [MTLDepthStencilDescriptor new];
    near.depthCompareFunction = MTLCompareFunctionLess;
    near.depthWriteEnabled = YES;
    self.depth = [self.device newDepthStencilStateWithDescriptor:near];
    self.spaces = [NSMutableDictionary dictionary];
    self.meshes = [NSMutableDictionary dictionary];
}

- (bool)loadWords:(const FloddStep *)step app:(uint64_t)app {
    uint32_t *words = [self openSpaces] ? flodd_batch_pixels(app, step) : NULL;
    if (!words) return false;
    NSNumber *place = @(step->texture);
    const NSUInteger size = (NSUInteger)step->a * 4;
    // The last corner of a face has what the whole face takes, and Metal wants that first.
    if (!words[0] && ((words[3] >> 2 & 7) == 1 || (words[3] >> 2 & 7) == 4)) for (uint32_t *f = words + 4 + words[1] * 7, *end = f + words[2]; f < end; f += 3) { const uint32_t last = f[2]; f[2] = f[1]; f[1] = f[0]; f[0] = last; }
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

#ifdef SURFACES
// Pictures that lie on a surface need their halves.
- (void)halve:(const uint32_t *)words in:(id<MTLCommandBuffer>)commands {
    id<MTLBlitCommandEncoder> blit = nil;
    for (uint32_t i = 0; i < words[3]; i++) {
        const uint32_t place = words[SPACE_HEAD + i * 4 + 3] >> 16;
        id<MTLTexture> old = place ? self.pictures[@(place - 1)] : nil;
        if (!old || old.mipmapLevelCount > 1 || MAX(old.width, old.height) == 1) continue;
        MTLTextureDescriptor *want = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:old.pixelFormat width:old.width height:old.height mipmapped:YES];
        want.storageMode = MTLStorageModePrivate;
        want.usage = MTLTextureUsageShaderRead;
        id<MTLTexture> next = [self.device newTextureWithDescriptor:want];
        if (!next) continue;
        if (!blit) blit = [commands blitCommandEncoder];
        const MTLOrigin corner = {0, 0, 0};
        [blit copyFromTexture:old sourceSlice:0 sourceLevel:0 sourceOrigin:corner sourceSize:MTLSizeMake(old.width, old.height, 1)
                    toTexture:next destinationSlice:0 destinationLevel:0 destinationOrigin:corner];
        [blit generateMipmapsForTexture:next];
        self.pictures[@(place - 1)] = next;
    }
    [blit endEncoding];
}
#endif

// Draws all solids, or with `cast` the opaque ones as the light sees them.
- (void)drawRuns:(const uint32_t *)words bodies:(id<MTLBuffer>)bodies cast:(bool)cast more:(const struct More *)more with:(id<MTLRenderCommandEncoder>)encoder {
    const uint32_t runs = cast ? words[10] : words[3], *run = words + SPACE_HEAD, *swarms = run + (size_t)words[3] * 4, *shade = swarms + (size_t)words[11] * 16;
    if (!runs) return;
    static const float none[16] = {0};
    float lens[2] = {(float)(words[1] >> 16) / (float)(words[1] & 65535)};
    memcpy(&lens[1], words + 2, 4);
    lens[1] = fabsf(lens[1]); // see Camera.coarse_if_slow
    [encoder setDepthStencilState:self.depth];
    [encoder setCullMode:cast ? MTLCullModeNone : MTLCullModeBack]; // a sheet is dark behind whichever side it shows
    [encoder setFrontFacingWinding:more->pass == MIRRORED ? MTLWindingClockwise : MTLWindingCounterClockwise]; // a mirror shows it the other way round
    [encoder setVertexBytes:words + 4 length:24 atIndex:2];
    [encoder setVertexBytes:lens length:sizeof lens atIndex:3];
    [encoder setVertexBytes:words[13] ? (const void *)shade : none length:64 atIndex:7];
    [encoder setVertexBytes:more length:sizeof *more atIndex:12];
    if (!cast) {
        [encoder setFragmentBytes:words + 4 length:24 atIndex:0];
        [encoder setFragmentBytes:words[13] ? (const void *)shade : none length:64 atIndex:2];
#ifdef LIT
        [encoder setFragmentBytes:more length:sizeof *more atIndex:3];
#endif
    }
#if defined(FIGURES) || defined(LAMPS)
    if (words[12]) {
        id<MTLBuffer> rows = [self.device newBufferWithBytes:shade + (words[13] ? 16 : 0) length:(NSUInteger)words[12] * 48 options:MTLResourceStorageModeShared];
        [encoder setVertexBuffer:rows offset:0 atIndex:9];
        if (!cast) [encoder setFragmentBuffer:rows offset:0 atIndex:4];
    } else if (!cast) [encoder setFragmentBytes:none length:16 atIndex:4];
#endif
    uint32_t group = 0;
    int now = -1;
    for (uint32_t i = 0; i < runs; i++, run += 4) {
        if (run[2] >> (cast ? 30 : 31) & 1) continue; // see NOT_SEEN in packages/flodd/extras/space/swarm.blood
        id<MTLBuffer> mesh = self.meshes[@(run[0])];
        const uint32_t *head = mesh.contents, next = run[3] & 0x7fff, extras = head[3];
        const uint32_t *swarm = swarms + (size_t)(next ? next - 1 : 0) * 16;
        const bool loose = next && swarm[13] == 0xffffffff, own = next && !loose; // space_vertex does both kinds of solids
        const int kind = own ? swarm[14] ? CROWDED : SWARMS : extras & 2 ? HELD : SOLIDS, which = kind + (cast ? CASTS : i >= words[10] ? GLASS : 0) + (int)(extras >> 2 & 7) * SEEN;
        if (which != now) [encoder setRenderPipelineState:self.programs[@(which)]];
        if (which != now || next != group) [encoder setVertexBytes:next ? (const void *)swarm : none length:52 atIndex:4];
        if (which != now || next != group) [encoder setVertexBuffer:own ? self.meshes[@(swarm[13])] : bodies offset:own ? SPACE_HEAD * 4 : 0 atIndex:1];
        if (kind == SWARMS) { // each run says where its solids begin, and how long they are
            [encoder setVertexBufferOffset:(SPACE_HEAD + (NSUInteger)run[1]) * 4 atIndex:1];
            [encoder setVertexBytes:(const uint32_t[]){run[3] & 0x8000 ? 23 : 18} length:4 atIndex:13];
        }
        if (kind == CROWDED && (which != now || next != group)) for (NSUInteger k = 0; k < 2; k++) [encoder setVertexBuffer:self.meshes[@(swarm[14 + k] - 1)] offset:SPACE_HEAD * 4 atIndex:10 + k];
        now = which;
        group = next;
        const bool built = (extras >> 2 & 7) == 3, small = built && head[1] <= 65536; // see `Mesh.build`
        const NSUInteger faces = 16 + (NSUInteger)head[1] * (built ? 16 : 28), spots = faces + (small ? ((NSUInteger)head[2] + 1) / 2 : head[2]) * 4;
        [encoder setVertexBuffer:mesh offset:16 atIndex:0];
        [encoder setVertexBytes:&extras length:4 atIndex:5];
        [encoder setVertexBuffer:mesh offset:extras & 1 ? spots : 0 atIndex:6];
        if (extras & 2) [encoder setVertexBuffer:mesh offset:spots + (extras & 1 ? (NSUInteger)head[1] * 8 : 0) atIndex:8];
#ifdef SURFACES
        if (!cast) {
            id<MTLTexture> picture = run[3] >> 16 ? self.pictures[@((run[3] >> 16) - 1)] : nil;
            const float cover[4] = {(float)(extras >> 8 & 255) / 255, (float)(extras >> 16 & 255) / 255, (float)(extras >> 24) / 255, picture ? 1 : 0};
            [encoder setFragmentBytes:cover length:sizeof cover atIndex:1];
            [encoder setFragmentTexture:picture ?: self.atlas atIndex:0];
        }
#endif
        [encoder drawIndexedPrimitives:MTLPrimitiveTypeTriangle indexCount:head[2] indexType:small ? MTLIndexTypeUInt16 : MTLIndexTypeUInt32 indexBuffer:mesh
                     indexBufferOffset:faces instanceCount:run[2] & 0x3fffffff baseVertex:0 baseInstance:kind == SWARMS ? 0 : run[1]];
    }
}

// Draws the space into a picture, for one of WHOLE, MIRRORED and GLOW.
- (bool)drawPass:(int)pass of:(const uint32_t *)words bodies:(id<MTLBuffer>)bodies more:(struct More)more into:(id<MTLTexture>)into in:(id<MTLCommandBuffer>)commands {
    const uint32_t w = (uint32_t)into.width, h = (uint32_t)into.height;
    MTLRenderPassDescriptor *want = [MTLRenderPassDescriptor renderPassDescriptor];
    want.colorAttachments[0].texture = [self textureOf:MTLPixelFormatRGBA8Unorm wide:w high:h samples:4];
    want.colorAttachments[0].resolveTexture = into;
    want.colorAttachments[0].loadAction = MTLLoadActionClear;
    want.colorAttachments[0].clearColor = MTLClearColorMake(0, 0, 0, 0);
    want.colorAttachments[0].storeAction = MTLStoreActionMultisampleResolve;
    want.depthAttachment.texture = [self textureOf:MTLPixelFormatDepth32Float wide:w high:h samples:4];
    want.depthAttachment.loadAction = MTLLoadActionClear;
    want.depthAttachment.clearDepth = 1;
    want.depthAttachment.storeAction = MTLStoreActionDontCare;
    id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:want];
    if (!into || !encoder) return false;
#ifdef SHADE
    [encoder setFragmentTexture:self.depths atIndex:1];
#endif
#ifdef MIRRORS
    [encoder setFragmentTexture:pass == WHOLE && more.all[20] > 0 ? self.seen[@(MIRRORED)] : self.atlas atIndex:2]; // without a mirror nobody looks at it
#endif
    more.pass = pass;
    if (pass == MIRRORED) memcpy(more.eye, more.all + 52, sizeof more.eye);
    [self drawRuns:words bodies:bodies cast:false more:&more with:encoder];
#ifdef SPRAYS
    [self drawSprays:words more:&more with:encoder];
#endif
#ifdef BLOOM
    if (pass == WHOLE && words[15]) [self drawGlow:LAY from:self.seen[@(GLOW)] x:0 y:0 much:sqrtf(more.all[51]) with:encoder];
#endif
    [encoder endEncoding];
    return true;
}

#ifdef SPRAYS
// Draws what flies over the solids.
- (void)drawSprays:(const uint32_t *)words more:(const struct More *)more with:(id<MTLRenderCommandEncoder>)encoder {
    if (words[14] <= 120) return;
    const float *one = (const float *)(words + SPACE_HEAD + (size_t)words[3] * 4 + (size_t)words[11] * 16 + (words[13] ? 16 : 0) + (size_t)words[12] * 12 + 120), *end = one + words[14] - 120;
    float lens[2] = {(float)(words[1] >> 16) / (float)(words[1] & 65535)};
    memcpy(&lens[1], words + 2, 4);
    lens[1] = fabsf(lens[1]); // see Camera.coarse_if_slow
    [encoder setDepthStencilState:self.over];
    [encoder setCullMode:MTLCullModeNone];
    [encoder setVertexBytes:words + 4 length:24 atIndex:2];
    [encoder setVertexBytes:lens length:sizeof lens atIndex:3];
    [encoder setVertexBytes:more length:sizeof *more atIndex:12];
    for (; one < end; one += 40) {
        [encoder setRenderPipelineState:self.programs[@(one[33] > 0 ? SPARKS : SPRAYED)]];
        [encoder setVertexBytes:one length:160 atIndex:0];
        [encoder drawPrimitives:MTLPrimitiveTypeTriangleStrip vertexStart:0 vertexCount:4 instanceCount:(NSUInteger)one[23]];
    }
}
#endif

#ifdef LIT
- (id<MTLTexture>)seen:(int)which wide:(uint32_t)w high:(uint32_t)h {
    id<MTLTexture> old = self.seen[@(which)];
    if (!old || old.width != w || old.height != h) self.seen[@(which)] = old = [self textureOf:MTLPixelFormatRGBA8Unorm wide:w high:h samples:1];
    return old;
}
#endif

#ifdef BLOOM
- (void)drawGlow:(int)which from:(id<MTLTexture>)from x:(float)x y:(float)y much:(float)much with:(id<MTLRenderCommandEncoder>)encoder {
    [encoder setRenderPipelineState:self.programs[@(which)]];
    [encoder setCullMode:MTLCullModeNone];
    [encoder setFragmentBytes:(const float[4]){x, y, much} length:16 atIndex:0];
    [encoder setFragmentTexture:from atIndex:0];
    [encoder drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
}

- (void)spread:(id<MTLTexture>)from into:(id<MTLTexture>)into x:(float)x y:(float)y in:(id<MTLCommandBuffer>)commands {
    MTLRenderPassDescriptor *want = [MTLRenderPassDescriptor renderPassDescriptor];
    want.colorAttachments[0].texture = into;
    want.colorAttachments[0].loadAction = MTLLoadActionDontCare;
    want.colorAttachments[0].storeAction = MTLStoreActionStore;
    id<MTLRenderCommandEncoder> encoder = [commands renderCommandEncoderWithDescriptor:want];
    [self drawGlow:SPREAD from:from x:x y:y much:1 with:encoder];
    [encoder endEncoding];
}
#endif

- (bool)drawSpaces:(id<MTLCommandBuffer>)commands {
    for (NSNumber *place in self.spaces) {
        const uint32_t *words = self.spaces[place].bytes, w = words[1] >> 16, h = words[1] & 65535;
        // The numbers for shadows, the bones and the effects come before the solids.
        const NSUInteger start = SPACE_HEAD + (NSUInteger)words[3] * 4 + (NSUInteger)words[11] * 16 + (words[13] ? 16 : 0) + (NSUInteger)words[12] * 12 + words[14], size = self.spaces[place].length - start * 4;
        id<MTLTexture> into = self.pictures[place];
        if (!into || into.width != w || into.height != h || !(into.usage & MTLTextureUsageRenderTarget)) into = [self textureOf:MTLPixelFormatRGBA8Unorm wide:w high:h samples:1];
        self.pictures[place] = into;
        struct More more = {0};
        if (words[14]) memcpy(more.all, words + start - words[14], sizeof more.all);
        // Metal has no empty buffers, and a space can be nothing but swarms.
        id<MTLBuffer> bodies = size ? [self.device newBufferWithBytes:words + start length:size options:MTLResourceStorageModeShared] : nil;
#ifdef SURFACES
        [self halve:words in:commands];
#endif
#ifdef SHADE
        const uint32_t side = MAX(words[13], 1u); // a texture that nobody looks at stands in for no shadows
        if (!self.depths || self.depths.width != side) self.depths = [self textureOf:MTLPixelFormatDepth16Unorm wide:side high:side samples:1];
        MTLRenderPassDescriptor *light = [MTLRenderPassDescriptor renderPassDescriptor];
        light.depthAttachment.texture = self.depths;
        light.depthAttachment.loadAction = MTLLoadActionClear;
        light.depthAttachment.clearDepth = 1;
        light.depthAttachment.storeAction = MTLStoreActionStore;
        id<MTLRenderCommandEncoder> caster = [commands renderCommandEncoderWithDescriptor:light];
        if (words[13]) [self drawRuns:words bodies:bodies cast:true more:&more with:caster];
        [caster endEncoding];
#endif
#ifdef BLOOM
        if (words[15]) {
            const uint32_t gw = words[15] >> 16, gh = words[15] & 65535;
            id<MTLTexture> glow = [self seen:GLOW wide:gw high:gh], spare = [self seen:SPARE wide:gw high:gh];
            if (![self drawPass:GLOW of:words bodies:bodies more:more into:glow in:commands]) return false;
            [self spread:glow into:spare x:1 / (float)gw y:0 in:commands];
            [self spread:spare into:glow x:0 y:1 / (float)gh in:commands];
        }
#endif
#ifdef MIRRORS
        if (more.all[20] > 0 && ![self drawPass:MIRRORED of:words bodies:bodies more:more into:[self seen:MIRRORED wide:(w + 1) / 2 high:(h + 1) / 2] in:commands]) return false;
#endif
        if (![self drawPass:WHOLE of:words bodies:bodies more:more into:into in:commands]) return false;
    }
    [self.spaces removeAllObjects];
    return true;
}
#endif

#ifdef EFFECT
// Shaders that the app brings, see packages/flodd/extras/effect/effect.blood: drawn into pictures of their own.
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
#ifdef SAMPLES
        // Metal gives the pictures to the function instead.
        text = [text stringByReplacingOccurrencesOfString:@"uniform sampler2D u_p[4];\n" withString:@""];
#endif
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
            [encoder setScissorRect:(MTLScissorRect){0, words[0] & 0xffff, w, (words[0] >> 16) - (words[0] & 0xffff)}];
            [encoder setFragmentBytes:size length:sizeof size atIndex:0];
            // In whole rows of four, as the shader reads them.
            NSMutableData *rows = [NSMutableData dataWithBytes:none length:sizeof none];
            rows.length = MAX((NSUInteger)(inputs + 3) / 4, 1u) * 16;
            memcpy(rows.mutableBytes, words + 9, (size_t)inputs * 4);
            [encoder setFragmentBuffer:[self.device newBufferWithBytes:rows.bytes length:rows.length options:MTLResourceStorageModeShared] offset:0 atIndex:1];
#ifdef SAMPLES
            // The places of its pictures come last.
            const uint32_t from = 9 + inputs + (words[8] + 3) / 4;
            for (uint32_t i = from; i < self.waiting[place].length / 4; i++) [encoder setFragmentTexture:self.pictures[@(words[i])] atIndex:i - from];
#endif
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
#ifdef SPACE
    if (![self drawSpaces:commands]) { dispatch_semaphore_signal(slots); return false; }
#endif
#ifdef EFFECT
    // They can read a space.
    if (![self drawEffects:commands]) { dispatch_semaphore_signal(slots); return false; }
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
#ifdef SPRITES
            if (step->op == FLODD_CLIP) {
                [self drawBoxesFrom:drawn to:step->a with:encoder];
                drawn = step->a;
                const NSUInteger x = step->texture & 0xffff, y = step->texture >> 16, right = step->b & 0xffff, low = step->b >> 16;
                [encoder setScissorRect:step->b ? (MTLScissorRect){x, y, right - x, low - y} : (MTLScissorRect){0, 0, (NSUInteger)width, (NSUInteger)height}];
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

static FloddRenderer *early;
static dispatch_group_t warming;

// On a thread of its own: the driver first reads a large file, and the system builds up the program meanwhile.
void flodd_gpu_warm(void) {
    warming = dispatch_group_create();
    dispatch_group_async(warming, dispatch_get_global_queue(QOS_CLASS_USER_INTERACTIVE, 0), ^{ early = [FloddRenderer new]; });
}

FloddGpu *flodd_gpu_open(void *layer) {
    if (warming) dispatch_group_wait(warming, DISPATCH_TIME_FOREVER);
    FloddRenderer *renderer = early ?: [FloddRenderer new];
    early = nil;
    FloddGpu *g = [renderer showIn:(__bridge CAMetalLayer *)layer] ? calloc(1, sizeof *g) : NULL;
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
