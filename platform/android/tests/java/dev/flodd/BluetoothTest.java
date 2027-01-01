package dev.flodd;

import static dev.flodd.Numbers.*;
import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothStatusCodes;
import android.bluetooth.le.ScanResult;
import android.companion.CompanionDeviceManager;
import android.content.Intent;
import android.os.Looper;
import java.time.Duration;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.shadows.ShadowBluetoothGatt;

/** Bluetooth.java with a belt that counts beats, on a phone with and without the newer orders of Android 13. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = {30, 34}, shadows = BluetoothTest.Belt.class)
public class BluetoothTest {
    /** What Robolectric's own has not yet. */
    @Implements(BluetoothGatt.class)
    public static class Belt extends ShadowBluetoothGatt {
        @Implementation
        protected boolean readCharacteristic(BluetoothGattCharacteristic value) { return true; }
        @Implementation(minSdk = 33)
        protected int writeDescriptor(BluetoothGattDescriptor lever, byte[] value) { return BluetoothStatusCodes.SUCCESS; }
    }

    private static final String BELT = "AA:BB:CC:DD:EE:FF", BEATS = BELT + "\n180d/2a37\n", CHARGE = BELT + "\n180f/2a19\n";
    private final Activity activity = Robolectric.buildActivity(Activity.class).setup().get();
    private final BluetoothAdapter adapter = activity.getSystemService(BluetoothManager.class).getAdapter();
    private final BluetoothGattCharacteristic beats = new BluetoothGattCharacteristic(Bluetooth.uuid("2a37"), BluetoothGattCharacteristic.PROPERTY_NOTIFY, 0);
    private final BluetoothGattCharacteristic charge = new BluetoothGattCharacteristic(Bluetooth.uuid("2a19"), BluetoothGattCharacteristic.PROPERTY_READ | BluetoothGattCharacteristic.PROPERTY_WRITE, BluetoothGattCharacteristic.PERMISSION_READ | BluetoothGattCharacteristic.PERMISSION_WRITE);
    private final Heard app = new Heard(activity);

    @Before
    public void on() {
        shadowOf(activity.getApplication()).grantPermissions(Manifest.permission.BLUETOOTH_CONNECT);
        shadowOf(adapter).setEnabled(true);
        app.use("Bluetooth", new Bluetooth());
        beats.addDescriptor(new BluetoothGattDescriptor(Bluetooth.uuid("2902"), BluetoothGattDescriptor.PERMISSION_WRITE));
    }

    private void idle() { shadowOf(Looper.getMainLooper()).idle(); }

    /** The belt answers: it is connected, and tells its services. */
    private BluetoothGatt connect() {
        List<BluetoothGatt> all = shadowOf(adapter.getRemoteDevice(BELT)).getBluetoothGatts();
        BluetoothGatt gatt = all.get(all.size() - 1);
        ShadowBluetoothGatt belt = shadowOf(gatt);
        for (BluetoothGattCharacteristic one : List.of(beats, charge)) {
            BluetoothGattService service = new BluetoothGattService(Bluetooth.uuid(one == beats ? "180d" : "180f"), BluetoothGattService.SERVICE_TYPE_PRIMARY);
            service.addCharacteristic(one);
            belt.addDiscoverableService(service);
            belt.allowCharacteristicNotification(one);
        }
        belt.getGattCallback().onConnectionStateChange(gatt, BluetoothGatt.GATT_SUCCESS, BluetoothProfile.STATE_CONNECTED);
        idle();
        return gatt;
    }

    @Test
    public void ordersWaitForTheConnectionAndForEachOther() {
        app.send(1, "Bluetooth.read", BELT + "\n180f/ffff\n");
        app.send(2, "Bluetooth.read", BELT + "\nnonsense\n");
        assertNull(app.last());
        connect();
        assertEquals(Result.MISSING, app.last().code);
        assertEquals(2, app.answers.size());
        app.send(3, "Bluetooth.read", "nobody\n180f/2a19\n");
        assertEquals(Result.MISSING, app.last().code);
    }

    @Test
    public void aValueIsReadAndWritten() {
        charge.setValue(new byte[] {80});
        app.send(1, "Bluetooth.read", CHARGE);
        app.send(2, "Bluetooth.write", CHARGE + "\n7");
        BluetoothGatt gatt = connect();
        var hears = shadowOf(gatt).getGattCallback();
        if (app.answers.isEmpty()) hears.onCharacteristicRead(gatt, charge, BluetoothGatt.GATT_SUCCESS);
        assertEquals(Result.DONE, app.last().code);
        if (app.answers.size() == 1) hears.onCharacteristicWrite(gatt, charge, BluetoothGatt.GATT_SUCCESS);
        idle();
        assertEquals(2, app.answers.size());
        // The bytes may hold line breaks.
        assertArrayEquals(new byte[] {'\n', '7'}, shadowOf(gatt).getLatestWrittenBytes());
        assertArrayEquals(new byte[] {80}, app.answers.get(0).body);
    }

    @Test
    public void aLostConnectionEndsAllThatWaitAndTheNextOrderOpensAnother() {
        app.send(1, "Bluetooth.read", CHARGE);
        app.send(2, "Bluetooth.follow", BEATS);
        BluetoothGatt gatt = shadowOf(adapter.getRemoteDevice(BELT)).getBluetoothGatts().get(0);
        shadowOf(gatt).getGattCallback().onConnectionStateChange(gatt, 133, BluetoothProfile.STATE_DISCONNECTED);
        assertEquals(Result.OFFLINE, app.last().code);
        assertEquals(2, app.answers.size());
        app.send(3, "Bluetooth.read", CHARGE);
        assertEquals(2, shadowOf(adapter.getRemoteDevice(BELT)).getBluetoothGatts().size());
    }

    @Test
    public void aFollowedValueComesUntilItIsCancelledAndThenTheConnectionRests() {
        app.send(1, "Bluetooth.follow", BEATS);
        BluetoothGatt gatt = connect();
        var hears = shadowOf(gatt).getGattCallback();
        hears.onDescriptorWrite(gatt, beats.getDescriptor(Bluetooth.uuid("2902")), BluetoothGatt.GATT_SUCCESS);
        beats.setValue(new byte[] {0, 71});
        hears.onCharacteristicChanged(gatt, beats);
        assertEquals(Result.PIECE, app.last().code);
        assertArrayEquals(new byte[] {0, 71}, app.last().body);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(60));
        assertTrue(!shadowOf(gatt).isClosed());
        app.cancel(1);
        hears.onDescriptorWrite(gatt, beats.getDescriptor(Bluetooth.uuid("2902")), BluetoothGatt.GATT_SUCCESS);
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(11));
        assertTrue(shadowOf(gatt).isClosed());
        assertEquals(1, app.answers.size());
    }

    @Test
    public void whoSaysNoToBluetoothHasAnAnswer() {
        shadowOf(adapter).setEnabled(false);
        app.send(1, "Bluetooth.find", "180d\n\n");
        assertEquals(BluetoothAdapter.ACTION_REQUEST_ENABLE, shadowOf(activity).getNextStartedActivity().getAction());
        assertTrue(app.brought(1, false, null));
        assertEquals(Result.DISMISSED, app.last().code);
    }

    @Test
    public void thePickedDeviceHasAnAddress() {
        Bluetooth.found(app.open(1), new Intent().putExtra(CompanionDeviceManager.EXTRA_DEVICE, new ScanResult(adapter.getRemoteDevice(BELT), null, -50, 0)));
        assertEquals(BELT, new String(app.last().body));
    }
}
