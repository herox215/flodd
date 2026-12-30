// What `w.call("Battery.level", ..)` and `w.call("Battery.follow", ..)` do on an iPhone. The simulator has no battery.
#import "native.h"

static NSString *percent(void) { return @(lroundf(UIDevice.currentDevice.batteryLevel * 100)).stringValue; }

void Battery(FloddCall *call) {
    UIDevice.currentDevice.batteryMonitoringEnabled = YES;
    if (UIDevice.currentDevice.batteryLevel < 0) { [call missing]; return; }
    if ([call.name isEqual:@"level"]) { [call answer:percent()]; return; }
    if (![call.name isEqual:@"follow"]) { [call refuse]; return; }
    NSNotificationCenter *news = NSNotificationCenter.defaultCenter;
    id ear = [news addObserverForName:UIDeviceBatteryLevelDidChangeNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) { (void)note; [call more:percent()]; }];
    call.onCancel = ^{ [news removeObserver:ear]; };
    [call more:percent()];
}
