// `w.call("Text.backwards", ..)` on an iPhone.
#import "native.h"

void Text(FloddCall *call) {
    if (![call.name isEqual:@"backwards"]) { [call refuse]; return; }
    NSMutableString *turned = [NSMutableString new];
    NSString *text = call.text;
    [text enumerateSubstringsInRange:NSMakeRange(0, text.length) options:NSStringEnumerationByComposedCharacterSequences | NSStringEnumerationReverse
                          usingBlock:^(NSString *letter, NSRange at, NSRange around, BOOL *stop) { (void)at; (void)around; (void)stop; [turned appendString:letter]; }];
    [call answer:turned];
}
