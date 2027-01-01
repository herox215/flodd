package dev.flodd;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.companion.AssociationInfo;
import android.companion.AssociationRequest;
import android.companion.BluetoothLeDeviceFilter;
import android.companion.CompanionDeviceManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Bluetooth Low Energy, for packages/flodd/extras/device/bluetooth.blood. The system's own dialog finds a device, and one connection for each carries out one thing after the other. */
@SuppressLint("MissingPermission")
final class Bluetooth implements Native {
    private static final long REST = 10_000;
    private static final UUID SWITCH = uuid("2902");
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, Link> links = new HashMap<>();

    @Override
    public void call(Call call) {
        BluetoothManager manager = call.activity.getSystemService(BluetoothManager.class);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null) { call.refuse(); return; }
        // The device and the value stand before the bytes, each in a line.
        int first = after(call.body, 0), second = after(call.body, first);
        String device = text(call.body, 0, first), value = text(call.body, first, second);
        byte[] bytes = Arrays.copyOfRange(call.body, second, call.body.length);
        Runnable then = () -> on(call, adapter, () -> {
            if (call.name.equals("find")) find(call, device); else use(call, adapter, device, value, bytes);
        });
        if (Build.VERSION.SDK_INT >= 31) call.allow(then, Manifest.permission.BLUETOOTH_CONNECT); else then.run();
    }

    private static int after(byte[] all, int at) {
        while (all[at] != '\n') at++;
        return at + 1;
    }

    private static String text(byte[] all, int from, int end) { return new String(all, from, end - 1 - from, StandardCharsets.UTF_8); }

    /** `180d` is short for a whole UUID. */
    static UUID uuid(String text) { return UUID.fromString(text.length() == 4 ? "0000" + text + "-0000-1000-8000-00805f9b34fb" : text); }

    /** Asks the person to turn Bluetooth on, if it is off. */
    private static void on(Call call, BluetoothAdapter adapter, Runnable then) {
        if (adapter.isEnabled()) then.run();
        else call.start(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), (ok, data) -> { if (ok) then.run(); else call.dismiss(); });
    }

    private void find(Call call, String services) {
        CompanionDeviceManager finder = call.activity.getSystemService(CompanionDeviceManager.class);
        if (finder == null) { call.refuse(); return; }
        BluetoothLeDeviceFilter.Builder filter = new BluetoothLeDeviceFilter.Builder();
        if (!services.isEmpty()) filter.setScanFilter(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(uuid(services.split(" ")[0]))).build());
        finder.associate(new AssociationRequest.Builder().addDeviceFilter(filter.build()).build(), new CompanionDeviceManager.Callback() {
            @Override @SuppressWarnings("deprecation") // Newer ones call this too.
            public void onDeviceFound(IntentSender dialog) { call.start(dialog, (ok, data) -> { if (ok && data != null) found(call, data); else call.dismiss(); }); }
            @Override public void onFailure(CharSequence error) { call.dismiss(); }
        }, main);
    }

    @SuppressWarnings("deprecation") // The other way to read them came with Android 13.
    static void found(Call call, Intent data) {
        Object one = data.getParcelableExtra(CompanionDeviceManager.EXTRA_DEVICE);
        String id = null, name = null;
        if (one instanceof ScanResult) {
            ScanResult heard = (ScanResult) one;
            id = heard.getDevice().getAddress();
            name = heard.getScanRecord() == null ? null : heard.getScanRecord().getDeviceName();
        } else if (one instanceof BluetoothDevice) id = ((BluetoothDevice) one).getAddress();
        else if (Build.VERSION.SDK_INT >= 33) {
            AssociationInfo made = data.getParcelableExtra(CompanionDeviceManager.EXTRA_ASSOCIATION);
            if (made != null && made.getDeviceMacAddress() != null) {
                id = made.getDeviceMacAddress().toString().toUpperCase(java.util.Locale.ROOT);
                name = made.getDisplayName() == null ? null : made.getDisplayName().toString();
            }
        }
        if (id == null) call.missing(); else call.answer(id, name == null ? "" : "Name: " + name.replace('\n', ' '));
    }

    private void use(Call call, BluetoothAdapter adapter, String device, String value, byte[] bytes) {
        if (!BluetoothAdapter.checkBluetoothAddress(device)) { call.missing(); return; }
        Link link = links.get(device);
        if (link == null) {
            links.put(device, link = new Link(device));
            link.gatt = adapter.getRemoteDevice(device).connectGatt(call.activity.getApplicationContext(), false, link, BluetoothDevice.TRANSPORT_LE, BluetoothDevice.PHY_LE_1M_MASK, main);
            if (link.gatt == null) { links.remove(device); call.refuse(); return; }
        }
        link.add(new Step(call, value, bytes));
    }

    /** One thing to do. One without a call turns off what nobody follows any more. */
    private static final class Step {
        final Call call;
        final String value;
        final byte[] bytes;
        Step(Call call, String value, byte[] bytes) { this.call = call; this.value = value; this.bytes = bytes; }
    }

    /** The connection to one device. Bluetooth takes one order at a time, so the others wait. Everything here runs on the main thread. */
    private final class Link extends BluetoothGattCallback {
        final String device;
        BluetoothGatt gatt;
        private final ArrayDeque<Step> steps = new ArrayDeque<>();
        private final Map<BluetoothGattCharacteristic, List<Call>> ears = new HashMap<>();
        private Step now;
        private boolean ready, looking;
        private final Runnable rest = () -> end(Call::offline);

        Link(String device) { this.device = device; }

        void add(Step step) { steps.add(step); next(); }

        private void next() {
            main.removeCallbacks(rest);
            if (!ready || now != null) return;
            now = steps.poll();
            if (now == null) { if (ears.isEmpty()) main.postDelayed(rest, REST); return; }
            BluetoothGattCharacteristic value = find(now.value);
            if (value == null) { done(Call::missing); return; }
            if (!begin(value)) done(Call::refuse);
        }

        private BluetoothGattCharacteristic find(String value) {
            int cut = value.indexOf('/');
            try {
                BluetoothGattService service = gatt.getService(uuid(value.substring(0, Math.max(cut, 0))));
                return service == null ? null : service.getCharacteristic(uuid(value.substring(cut + 1)));
            } catch (IllegalArgumentException e) { return null; }
        }

        /** Whether the phone took the order. The answer comes below. */
        @SuppressWarnings("deprecation") // The other way to write came with Android 13.
        private boolean begin(BluetoothGattCharacteristic value) {
            Call call = now.call;
            if (call == null) return !ears.containsKey(value) && listen(value, false);
            switch (call.name) {
                case "read": return gatt.readCharacteristic(value);
                case "write":
                    int way = (value.getProperties() & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0 ? BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT : BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE;
                    if (Build.VERSION.SDK_INT >= 33) return gatt.writeCharacteristic(value, now.bytes, way) == BluetoothStatusCodes.SUCCESS;
                    value.setWriteType(way);
                    return value.setValue(now.bytes) && gatt.writeCharacteristic(value);
                case "follow":
                    if (!ears.containsKey(value)) return listen(value, true);
                    hear(value);
                    main.post(() -> done(null));
                    return true;
                default: return false;
            }
        }

        @SuppressWarnings("deprecation")
        private boolean listen(BluetoothGattCharacteristic value, boolean on) {
            BluetoothGattDescriptor lever = value.getDescriptor(SWITCH);
            if (lever == null || !gatt.setCharacteristicNotification(value, on)) return false;
            byte[] how = !on ? BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
                    : (value.getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0 ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE : BluetoothGattDescriptor.ENABLE_INDICATION_VALUE;
            if (Build.VERSION.SDK_INT >= 33) return gatt.writeDescriptor(lever, how) == BluetoothStatusCodes.SUCCESS;
            return lever.setValue(how) && gatt.writeDescriptor(lever);
        }

        /** The call of this step hears the value from now on. */
        private void hear(BluetoothGattCharacteristic value) {
            Call call = now.call;
            String name = now.value;
            ears.computeIfAbsent(value, v -> new ArrayList<>()).add(call);
            call.onCancel(() -> {
                List<Call> all = ears.get(value);
                if (all == null || !all.remove(call) || !all.isEmpty()) return;
                ears.remove(value);
                add(new Step(null, name, null));
            });
        }

        private void done(java.util.function.Consumer<Call> how) {
            Step step = now;
            now = null;
            if (step != null && step.call != null && how != null) how.accept(step.call);
            next();
        }

        /** What the device said, as an answer. */
        private void done(int status, java.util.function.Consumer<Call> how) { done(status == BluetoothGatt.GATT_SUCCESS ? how : Call::refuse); }

        private void end(java.util.function.Consumer<Call> how) {
            main.removeCallbacks(rest);
            links.remove(device, this);
            ready = false;
            gatt.disconnect();
            gatt.close();
            if (now != null) steps.addFirst(now);
            for (Step step : steps) if (step.call != null) how.accept(step.call);
            for (List<Call> all : ears.values()) for (Call call : all) how.accept(call);
            now = null;
            steps.clear();
            ears.clear();
        }

        @Override
        public void onConnectionStateChange(BluetoothGatt gatt, int status, int state) {
            if (links.get(device) != this) return;
            if (state != BluetoothProfile.STATE_CONNECTED) end(Call::offline);
            // More fits into one value then. Devices that know nothing of it answer too.
            else if (!gatt.requestMtu(517)) look();
        }

        @Override public void onMtuChanged(BluetoothGatt gatt, int size, int status) { look(); }

        private void look() {
            if (looking) return;
            looking = true;
            if (!gatt.discoverServices()) end(Call::offline);
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt gatt, int status) {
            if (links.get(device) != this) return;
            if (status != BluetoothGatt.GATT_SUCCESS) { end(Call::offline); return; }
            ready = true;
            next();
        }

        @Override @SuppressWarnings("deprecation") // Before Android 13.
        public void onCharacteristicRead(BluetoothGatt gatt, BluetoothGattCharacteristic value, int status) { onCharacteristicRead(gatt, value, value.getValue(), status); }
        @Override
        public void onCharacteristicRead(BluetoothGatt gatt, BluetoothGattCharacteristic value, byte[] bytes, int status) { done(status, call -> call.answer(bytes)); }

        @Override
        public void onCharacteristicWrite(BluetoothGatt gatt, BluetoothGattCharacteristic value, int status) { done(status, call -> call.answer("")); }

        @Override
        public void onDescriptorWrite(BluetoothGatt gatt, BluetoothGattDescriptor lever, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS && now != null && now.call != null) { hear(lever.getCharacteristic()); done(null); } else done(status, null);
        }

        @Override @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic value) { onCharacteristicChanged(gatt, value, value.getValue()); }
        @Override
        public void onCharacteristicChanged(BluetoothGatt gatt, BluetoothGattCharacteristic value, byte[] bytes) {
            for (Call call : ears.getOrDefault(value, List.of())) call.more(bytes);
        }
    }
}
