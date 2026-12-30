// The sensors for ../sensors.blood. The simulator has none of them.
#import "native.h"
#import <CoreMotion/CoreMotion.h>

enum { GYROSCOPE, ACCELEROMETER, COMPASS };

static NSString *thousandths(double n) { return @(llround(n * 1000)).stringValue; }

static NSString *reading(CMMotionManager *all, int kind) {
    // How far the picture on the screen is turned, by the number of UIInterfaceOrientation.
    static const int quarters[] = {0, 0, 2, 1, 3};
    double angle = quarters[window_view().window.windowScene.effectiveGeometry.interfaceOrientation] * M_PI_2, turn_sin = sin(angle), turn_cos = cos(angle);
    if (kind == COMPASS) {
        CMAttitude *is = all.deviceMotion.attitude;
        if (!is) return nil;
        // The upper edge of the screen and the back of the device, added up, seen from above. The first axis leads to the north here, and the second to the west.
        double a = is.yaw, b = is.pitch, c = is.roll;
        double north = turn_sin * (cos(a) * cos(c) - sin(a) * sin(b) * sin(c)) - turn_cos * cos(b) * sin(a) - cos(c) * sin(a) * sin(b) - cos(a) * sin(c);
        double west = turn_sin * (sin(a) * cos(c) + cos(a) * sin(b) * sin(c)) + turn_cos * cos(b) * cos(a) - sin(a) * sin(c) + cos(a) * cos(c) * sin(b);
        return thousandths(fmod(atan2(-west, north) * 180 / M_PI + 360, 360));
    }
    double x, y, z, unit;
    if (kind == GYROSCOPE) {
        if (!all.gyroData) return nil;
        CMRotationRate rate = all.gyroData.rotationRate;
        x = rate.x, y = rate.y, z = rate.z, unit = 180 / M_PI;
    } else {
        if (!all.accelerometerData) return nil;
        CMAcceleration pull = all.accelerometerData.acceleration;
        x = pull.x, y = pull.y, z = pull.z, unit = -9.80665; // Apple counts in gravities, downwards
    }
    return [NSString stringWithFormat:@"%@ %@ %@", thousandths((x * turn_cos - y * turn_sin) * unit), thousandths((x * turn_sin + y * turn_cos) * unit), thousandths(z * unit)];
}

void Sensors(FloddCall *call) {
    // One for the whole app, as Apple asks for. It runs while somebody follows.
    static CMMotionManager *all;
    static int followed[3];
    static double fastest[3];
    if (!all) all = [CMMotionManager new];
    int kind = [call.name isEqual:@"gyroscope"] ? GYROSCOPE : [call.name isEqual:@"compass"] ? COMPASS : ACCELEROMETER;
    CMAttitudeReferenceFrame north = CMAttitudeReferenceFrameXMagneticNorthZVertical;
    if (!(kind == GYROSCOPE ? all.gyroAvailable : kind == ACCELEROMETER ? all.accelerometerAvailable : (CMMotionManager.availableAttitudeReferenceFrames & north) != 0)) { [call missing]; return; }
    double every = MAX(call.text.doubleValue, 5) / 1000;
    fastest[kind] = followed[kind] ? MIN(fastest[kind], every) : every;
    if (kind == GYROSCOPE) { all.gyroUpdateInterval = fastest[kind]; [all startGyroUpdates]; }
    else if (kind == ACCELEROMETER) { all.accelerometerUpdateInterval = fastest[kind]; [all startAccelerometerUpdates]; }
    else { all.deviceMotionUpdateInterval = fastest[kind]; [all startDeviceMotionUpdatesUsingReferenceFrame:north]; }
    followed[kind]++;
    NSTimer *clock = [NSTimer scheduledTimerWithTimeInterval:every repeats:YES block:^(NSTimer *timer) {
        (void)timer;
        NSString *said = reading(all, kind);
        if (said) [call more:said];
    }];
    call.onCancel = ^{
        [clock invalidate];
        if (--followed[kind]) return;
        if (kind == GYROSCOPE) [all stopGyroUpdates];
        else if (kind == ACCELEROMETER) [all stopAccelerometerUpdates];
        else [all stopDeviceMotionUpdates];
    };
}
