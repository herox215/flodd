package dev.flodd;

import static dev.flodd.Numbers.*;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.hardware.Sensor;
import android.hardware.SensorManager;
import android.view.Surface;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.SensorEventBuilder;
import org.robolectric.shadows.ShadowSensor;
import org.robolectric.shadows.ShadowSensorManager;

/** The package `sensors`, with Android's own arithmetic. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class SensorsTest {
    private final Activity activity = Robolectric.buildActivity(Activity.class).setup().get();
    private final ShadowSensorManager phone = shadowOf(activity.getSystemService(SensorManager.class));
    private final Heard jobs = new Heard(activity);

    private Sensor has(int kind) {
        Sensor one = ShadowSensor.newInstance(kind);
        phone.addSensor(one);
        return one;
    }

    private String feel(Sensor sensor, double... values) {
        float[] all = new float[values.length];
        for (int i = 0; i < all.length; i++) all[i] = (float) values[i];
        phone.sendSensorEventToListeners(SensorEventBuilder.newBuilder().setSensor(sensor).setValues(all).build());
        return new String(jobs.last().body, StandardCharsets.UTF_8);
    }

    private void turn(int rotation) { shadowOf(activity.getWindowManager().getDefaultDisplay()).setRotation(rotation); }

    /** The phone lies flat and points to so many degrees. */
    private String point(Sensor compass, double degrees) { return feel(compass, 0, 0, Math.sin(-Math.toRadians(degrees) / 2), Math.cos(Math.toRadians(degrees) / 2)); }

    @Test
    public void theAxesAreThoseOfTheScreenHoweverItIsTurned() {
        Sensor pull = has(Sensor.TYPE_ACCELEROMETER), spin = has(Sensor.TYPE_GYROSCOPE);
        jobs.send(1, "Sensors.accelerometer", "20");
        String[] seen = {"1000 2000 9807", "-2000 1000 9807", "-1000 -2000 9807", "2000 -1000 9807"};
        for (int rotation = Surface.ROTATION_0; rotation <= Surface.ROTATION_270; rotation++) {
            turn(rotation);
            assertEquals(seen[rotation], feel(pull, 1, 2, 9.807));
        }
        jobs.cancel(1);
        turn(Surface.ROTATION_0);
        jobs.send(2, "Sensors.gyroscope", "1");
        assertEquals("180000 0 -90000", feel(spin, Math.PI, 0, -Math.PI / 2));
    }

    @Test
    public void theCompassFollowsTheScreenFlatAndUpright() {
        Sensor compass = has(Sensor.TYPE_ROTATION_VECTOR);
        jobs.send(1, "Sensors.compass", "100");
        for (int degrees = 0; degrees < 360; degrees += 45) assertEquals(degrees * 1000, Integer.parseInt(point(compass, degrees)) % 360000, 100);
        // Upright, with its back to the south.
        assertEquals(180000, Integer.parseInt(feel(compass, 0, Math.sqrt(0.5), Math.sqrt(0.5), 0)), 100);
        turn(Surface.ROTATION_90);
        assertEquals(90000, Integer.parseInt(point(compass, 0)), 100);
    }

    @Test
    public void aSensorRestsWhileNobodySeesTheApp() {
        has(Sensor.TYPE_ACCELEROMETER);
        jobs.send(1, "Sensors.accelerometer", "20");
        assertFalse(phone.getListeners().isEmpty());
        jobs.shown(false);
        assertTrue(phone.getListeners().isEmpty());
        jobs.shown(true);
        assertFalse(phone.getListeners().isEmpty());
        jobs.cancel(1);
        assertTrue(phone.getListeners().isEmpty());
        jobs.shown(true);
        assertTrue(phone.getListeners().isEmpty());
    }

    @Test
    public void aDeviceWithoutTheSensorSaysSo() {
        jobs.send(1, "Sensors.compass", "100");
        assertEquals(Result.MISSING, jobs.last().code);
    }
}
