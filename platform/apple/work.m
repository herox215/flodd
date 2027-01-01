// Requests with NSURLSession, pictures with Image I/O and words with Core Text, for desk.c.
#import "../desktop/desk.h"
#import <CoreText/CoreText.h>
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>

// Requests

static NSMutableDictionary<NSNumber *, NSURLSessionTask *> *running;

// The first result counts, and one that the app does not wait for any more is dropped.
static void finish(uint32_t id, NSURLSessionTask *task, uint32_t code, NSData *head, NSData *body) {
    if (!task || running[@(id)] != task) return;
    [running removeObjectForKey:@(id)];
    desk_answer(id, code, head.bytes, head.length, body.bytes, body.length);
}

static uint32_t code_of(NSError *error) {
    switch (error.code) {
    case NSURLErrorTimedOut: return RESULT_TIMEOUT;
    // Another try would not help: a wrong certificate, http where only https is allowed, or no address.
    case NSURLErrorServerCertificateHasBadDate: case NSURLErrorServerCertificateUntrusted: case NSURLErrorServerCertificateHasUnknownRoot:
    case NSURLErrorServerCertificateNotYetValid: case NSURLErrorAppTransportSecurityRequiresSecureConnection: case NSURLErrorUnsupportedURL: case NSURLErrorBadURL:
        return RESULT_REFUSED;
    default: return RESULT_OFFLINE;
    }
}

static NSData *headers_of(NSURLResponse *response) {
    NSMutableData *headers = [NSMutableData data];
    NSDictionary *fields = ((NSHTTPURLResponse *)response).allHeaderFields;
    for (NSString *name in fields) [headers appendData:[[NSString stringWithFormat:@"%@: %@\n", name, fields[name]] dataUsingEncoding:NSUTF8StringEncoding]];
    return headers;
}

static NSURLRequest *request_of(uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len) {
    NSURL *to = [NSURL URLWithString:@(url)];
    if (!to) return nil;
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:to];
    NSArray<NSString *> *lines = [@(head) componentsSeparatedByString:@"\n"];
    request.HTTPMethod = lines[0];
    request.timeoutInterval = ms / 1000.0;
    for (NSUInteger i = 1; i < lines.count; i++) {
        NSRange colon = [lines[i] rangeOfString:@":"];
        if (colon.length) [request addValue:[[lines[i] substringFromIndex:NSMaxRange(colon)] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet]
                         forHTTPHeaderField:[lines[i] substringToIndex:colon.location]];
    }
    if (len) request.HTTPBody = [NSData dataWithBytes:body length:len];
    return request;
}

void face_fetch(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len) {
    if (!running) running = [NSMutableDictionary dictionary];
    NSURLRequest *request = request_of(ms, url, head, body, len);
    if (!request) { fl_answer(desk_app, id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    __block __weak NSURLSessionTask *own;
    NSURLSessionTask *task = [NSURLSession.sharedSession dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (error) finish(id, own, code_of(error), nil, nil);
            else finish(id, own, (uint32_t)((NSHTTPURLResponse *)response).statusCode, headers_of(response), data);
        });
    }];
    running[@(id)] = own = task;
    // The system's own limit starts again with every byte.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)ms * (int64_t)NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        NSURLSessionTask *late = own;
        finish(id, late, RESULT_TIMEOUT, nil, nil);
        [late cancel];
    });
    [task resume];
}

#ifdef STREAMS
// Answers in pieces. A task has its order's number as its description, and all of this runs on the main thread.
@interface Pieces : NSObject <NSURLSessionDataDelegate>
@end

@implementation Pieces
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))go {
    (void)session;
    uint32_t id = (uint32_t)task.taskDescription.longLongValue;
    NSData *head = headers_of(response);
    if (running[@(id)] == task) desk_answer(id, (uint32_t)((NSHTTPURLResponse *)response).statusCode, head.bytes, head.length, NULL, 0);
    go(NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    (void)session;
    uint32_t id = (uint32_t)task.taskDescription.longLongValue;
    if (data.length && running[@(id)] == task) desk_answer(id, RESULT_PIECE, NULL, 0, data.bytes, data.length);
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    (void)session;
    finish((uint32_t)task.taskDescription.longLongValue, task, error ? code_of(error) : RESULT_DONE, nil, nil);
}
@end

// The system's own limit starts again with every byte, which is what an answer in pieces wants.
void face_stream(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len) {
    static NSURLSession *session;
    if (!session) session = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.defaultSessionConfiguration delegate:[Pieces new] delegateQueue:NSOperationQueue.mainQueue];
    if (!running) running = [NSMutableDictionary dictionary];
    NSURLRequest *request = request_of(ms, url, head, body, len);
    if (!request) { fl_answer(desk_app, id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    NSURLSessionTask *task = [session dataTaskWithRequest:request];
    task.taskDescription = @(id).stringValue;
    running[@(id)] = task;
    [task resume];
}
#endif

void face_hang_up(uint32_t id) {
    NSURLSessionTask *task = running[@(id)];
    [running removeObjectForKey:@(id)];
    [task cancel];
}

// Pictures, on threads of their own

static CGContextRef sheet(size_t w, size_t h, void *pixels) {
    CGColorSpaceRef color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef pen = CGBitmapContextCreate(pixels, w, h, 8, w * 4, color, (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
    CGColorSpaceRelease(color);
    return pen;
}

static uint32_t *read_picture(NSData *file, uint32_t w, uint32_t h) {
    if (file.length && *(const uint8_t *)file.bytes == '<') {
        uint32_t *pixels = calloc((size_t)w * h, 4);
        if (pixels && fl_svg(file.bytes, file.length, w, pixels, (size_t)w * h)) return pixels;
        free(pixels);
        return NULL;
    }
    CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)file, NULL);
    if (!source) return NULL;
    // The system averages all pixels when it makes one smaller, and turns a photo upright.
    NSDictionary *how = @{(id)kCGImageSourceCreateThumbnailFromImageAlways: @YES, (id)kCGImageSourceCreateThumbnailWithTransform: @YES,
                          (id)kCGImageSourceThumbnailMaxPixelSize: @(MAX(w, h))};
    CGImageRef image = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)how);
    CFRelease(source);
    uint32_t *pixels = image ? calloc((size_t)w * h, 4) : NULL;
    CGContextRef pen = pixels ? sheet(w, h, pixels) : NULL;
    if (pen) {
        CGContextSetInterpolationQuality(pen, kCGInterpolationHigh);
        CGContextDrawImage(pen, CGRectMake(0, 0, w, h), image);
        CGContextRelease(pen);
    }
    CGImageRelease(image);
    return pixels;
}

void face_decode(uint32_t id, uint32_t w, uint32_t h, uint8_t *file, size_t len) {
    NSData *data = [NSData dataWithBytesNoCopy:file length:len freeWhenDone:YES];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        uint32_t *pixels = read_picture(data, w, h);
        dispatch_async(dispatch_get_main_queue(), ^{
            desk_pixels(id, pixels, pixels ? (size_t)w * h : 0);
            free(pixels);
        });
    });
}

// Words

static CTFontRef font(float size, bool bold) {
    static CTFontRef last[2];
    if (last[bold] && CTFontGetSize(last[bold]) == size) return last[bold];
    if (last[bold]) CFRelease(last[bold]);
    return last[bold] = CTFontCreateUIFontForLanguage(bold ? kCTFontUIFontEmphasizedSystem : kCTFontUIFontSystem, size, NULL);
}

static CTLineRef lay(NSString *text, float size, uint32_t look) CF_RETURNS_RETAINED;
static CTLineRef lay(NSString *text, float size, uint32_t look) {
    CTWritingDirection way = look & WORD_BACK ? kCTWritingDirectionRightToLeft : kCTWritingDirectionLeftToRight;
    CTParagraphStyleSetting setting = {kCTParagraphStyleSpecifierBaseWritingDirection, sizeof way, &way};
    CTParagraphStyleRef style = CTParagraphStyleCreate(&setting, 1);
    NSDictionary *how = @{(id)kCTFontAttributeName: (__bridge id)font(size, look & WORD_BOLD), (id)kCTParagraphStyleAttributeName: (__bridge id)style};
    CFRelease(style);
    return CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)[[NSAttributedString alloc] initWithString:text attributes:how]);
}

// Where it has ink, from the left end of the baseline and upwards.
static CGRect ink_of(CTLineRef line) {
    static CGContextRef pen;
    if (!pen) pen = sheet(1, 1, NULL);
    CGContextSetTextPosition(pen, 0, 0);
    CGRect ink = CTLineGetImageBounds(line, pen);
    return CGRectIsNull(ink) ? CGRectZero : ink;
}

// Scripts of Southeast Asia have no spaces between their words.
static bool unspaced(unichar c) { return (c >= 0x0e00 && c < 0x0f00) || (c >= 0x1000 && c < 0x10a0) || (c >= 0x1780 && c < 0x1800) || (c >= 0x1950 && c < 0x1aae); }

static NSIndexSet *breaks(NSString *text) {
    NSMutableIndexSet *at = [NSMutableIndexSet indexSet];
    CFStringTokenizerRef words = CFStringTokenizerCreate(NULL, (__bridge CFStringRef)text, CFRangeMake(0, (CFIndex)text.length), kCFStringTokenizerUnitWord, NULL);
    while (CFStringTokenizerAdvanceToNextToken(words)) [at addIndex:(NSUInteger)CFStringTokenizerGetCurrentTokenRange(words).location];
    CFRelease(words);
    return at;
}

void face_measure(Bytes *out, float size, uint32_t look, const char *utf8, size_t len) {
    NSString *text = [[NSString alloc] initWithBytes:utf8 length:len encoding:NSUTF8StringEncoding] ?: @"";
    CTLineRef line = lay(text, size, look);
    double width = CTLineGetTypographicBounds(line, NULL, NULL, NULL);
    CGRect ink = ink_of(line);
    add_length(out, (float)width);
    add_length(out, (float)CGRectGetMaxY(ink));
    add_length(out, (float)-CGRectGetMinY(ink));
    NSIndexSet *cuts = text.length && unspaced([text characterAtIndex:0]) ? breaks(text) : nil;
    size_t marks_at = out->len;
    uint32_t marks = 0, first = 0;
    add_number(out, 0);
    for (NSUInteger at = 0; at < text.length; ) {
        NSRange letter = [text rangeOfComposedCharacterSequenceAtIndex:at];
        // A word that is a single letter needs no places inside it.
        if (!at && letter.length == text.length) break;
        double x = CTLineGetOffsetForStringIndex(line, (CFIndex)at, NULL);
        add_number(out, first | (at && [cuts containsIndex:at] ? WORD_CUT : 0));
        add_length(out, (float)(look & WORD_BACK ? width - x : x));
        first += (uint32_t)[[text substringWithRange:letter] lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
        at = NSMaxRange(letter);
        marks++;
    }
    memcpy(out->at + marks_at, &marks, 4);
    CFRelease(line);
}

void face_draw_word(Bytes *out, float size, uint32_t look, const char *utf8, size_t len, int32_t left, int32_t right) {
    NSString *text = [[NSString alloc] initWithBytes:utf8 length:len encoding:NSUTF8StringEncoding] ?: @"";
    CTLineRef line = lay(text, size, look);
    CGRect ink = ink_of(line);
    int32_t top = -(int32_t)ceil(CGRectGetMaxY(ink)) - 1, bottom = -(int32_t)floor(CGRectGetMinY(ink)) + 1;
    if (look & WORD_OPEN_LEFT) left = MIN(left, (int32_t)floor(CGRectGetMinX(ink)) - 1);
    if (look & WORD_OPEN_RIGHT) right = MAX(right, (int32_t)ceil(CGRectGetMaxX(ink)) + 1);
    size_t w = (size_t)MAX(1, right - left), h = (size_t)(bottom - top);
    uint8_t *pixels = calloc(w * h, 4);
    CGContextRef pen = pixels ? sheet(w, h, pixels) : NULL;
    if (pen) {
        CGContextSetShouldSmoothFonts(pen, false); // only grey edges, as those of the core
        CGContextSetTextPosition(pen, -left, bottom);
        CTLineDraw(line, pen);
        CGContextRelease(pen);
    }
    CFRelease(line);
    // Letters are black, so any colour comes from a picture such as an emoji.
    bool colored = false;
    for (size_t i = 0; pen && !colored && i < w * h * 4; i++) colored = i % 4 != 3 && pixels[i];
    uint32_t head[5] = {pen ? (uint32_t)w : 0, pen ? (uint32_t)h : 0, (uint32_t)left, (uint32_t)top, colored};
    for (int i = 0; i < 5; i++) add_number(out, head[i]);
    if (pen && colored) add_bytes(out, pixels, w * h * 4);
    else if (pen) for (size_t i = 0; i < w * h; i++) add_bytes(out, pixels + i * 4 + 3, 1);
    free(pixels);
}
