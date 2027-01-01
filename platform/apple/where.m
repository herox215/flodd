// Where the Mac, iPhone or iPad is, for the order PLACE. The system asks the person once.
#import "../desktop/desk.h"
#import "window.h"
#import <CoreLocation/CoreLocation.h>

@interface FloddWhere : NSObject <CLLocationManagerDelegate>
@property(nonatomic) CLLocationManager *manager;
@property(nonatomic) NSMutableArray<NSNumber *> *orders;
@property(nonatomic) NSTimer *clock;
@end

@implementation FloddWhere

- (void)end:(uint32_t)code at:(CLLocation *)spot {
    [self.manager stopUpdatingLocation];
    [self.clock invalidate];
    self.clock = nil;
    NSArray *orders = self.orders.copy;
    [self.orders removeAllObjects];
    double found[] = {spot.coordinate.latitude, spot.coordinate.longitude, spot.horizontalAccuracy};
    for (NSNumber *id_ in orders) desk_answer(id_.unsignedIntValue, code, NULL, 0, found, spot ? sizeof found : 0);
}

// Also called right after the manager is made.
- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
    if (!self.orders.count) return;
    CLAuthorizationStatus status = manager.authorizationStatus;
    if (status == kCLAuthorizationStatusDenied || status == kCLAuthorizationStatusRestricted) { [self end:RESULT_DISMISSED at:nil]; return; }
    if (status == kCLAuthorizationStatusNotDetermined) { [manager requestWhenInUseAuthorization]; return; }
    [manager startUpdatingLocation];
    __weak FloddWhere *me = self;
    // The time runs only once the person has answered.
    if (!self.clock) self.clock = [NSTimer scheduledTimerWithTimeInterval:20 repeats:NO block:^(NSTimer *t) { (void)t; [me end:RESULT_TIMEOUT at:nil]; }];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray<CLLocation *> *)spots {
    (void)manager;
    CLLocation *last = spots.lastObject;
    if (last.horizontalAccuracy >= 0) [self end:RESULT_DONE at:last];
}

- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error {
    (void)manager;
    if (error.code == kCLErrorLocationUnknown) return; // it goes on looking
    [self end:error.code == kCLErrorDenied ? RESULT_DISMISSED : RESULT_MISSING at:nil];
}

@end

void face_place(uint32_t id, bool exact) {
    static FloddWhere *where;
    if (!where) {
        where = [FloddWhere new];
        where.orders = [NSMutableArray array];
        where.manager = [CLLocationManager new];
    }
    [where.orders addObject:@(id)];
    where.manager.desiredAccuracy = exact ? kCLLocationAccuracyBest : kCLLocationAccuracyKilometer;
    if (where.manager.delegate) [where locationManagerDidChangeAuthorization:where.manager];
    else where.manager.delegate = where;
}
