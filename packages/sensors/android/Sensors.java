package dev.flodd.sensors;

import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import dev.flodd.Call;
import dev.flodd.Native;

/** The sensors for ../sensors.blood. */
public final class Sensors implements Native {
    @Override
    public void call(Call call) {
        SensorManager all = call.activity.getSystemService(SensorManager.class);
        int kind = call.name.equals("gyroscope") ? Sensor.TYPE_GYROSCOPE : call.name.equals("compass") ? Sensor.TYPE_ROTATION_VECTOR : Sensor.TYPE_ACCELEROMETER;
        Sensor sensor = all.getDefaultSensor(kind);
        if (sensor == null) { call.missing(); return; }
        SensorEventListener ear = new SensorEventListener() {
            @Override public void onSensorChanged(SensorEvent event) { call.more(read(call, kind, event.values)); }
            @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
        };
        // Below 5 ms Android wants a permission.
        int every = Math.max(Integer.parseInt(call.text()), 5) * 1000;
        call.whileShown(() -> all.registerListener(ear, sensor, every), () -> all.unregisterListener(ear));
    }

    private static String read(Call call, int kind, float[] v) {
        // How far the picture on the screen is turned.
        double angle = call.activity.getWindowManager().getDefaultDisplay().getRotation() * Math.PI / 2, sin = Math.sin(angle), cos = Math.cos(angle);
        if (kind == Sensor.TYPE_ROTATION_VECTOR) {
            float[] m = new float[9];
            SensorManager.getRotationMatrixFromVector(m, v);
            // The upper edge of the screen and the back of the device, added up, seen from above.
            double east = sin * m[0] + cos * m[1] - m[2], north = sin * m[3] + cos * m[4] - m[5];
            return thousandths((Math.toDegrees(Math.atan2(east, north)) + 360) % 360);
        }
        double unit = kind == Sensor.TYPE_GYROSCOPE ? Math.toDegrees(1) : 1;
        return thousandths((v[0] * cos - v[1] * sin) * unit) + " " + thousandths((v[0] * sin + v[1] * cos) * unit) + " " + thousandths(v[2] * unit);
    }

    private static String thousandths(double n) { return "" + Math.round(n * 1000); }
}
