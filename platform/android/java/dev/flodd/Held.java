package dev.flodd;

import android.hardware.input.InputManager;
import android.os.Build;
import android.os.CombinedVibration;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.ViewTreeObserver;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Consumer;

/** What is held on a keyboard and on gamepads, for packages/flodd/core/input/held.blood. */
final class Held implements InputManager.InputDeviceListener, ViewTreeObserver.OnWindowFocusChangeListener {
    /** Of the keys by their number in Linux, which is the place of a key and not its letter. "_" has no name. */
    private static final String[] KEYS = ("_ Escape 1 2 3 4 5 6 7 8 9 0 - = Backspace Tab Q W E R T Y U I O P [ ] Enter Control A S D F G H J K L ; ' ` Shift \\"
            + " Z X C V B N M , . / Shift _ Alt Space _ F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 _ _ 7 8 9 _ 4 5 6 _ 1 2 3 0 _ _ _ _ F11 F12 _ _ _ _ _ _ _ Enter Control _ _ Alt"
            + " _ _ Up _ Left Right _ Down _ _ Delete").split(" ");
    private static final int PAD = InputDevice.SOURCE_GAMEPAD, STICKS = InputDevice.SOURCE_JOYSTICK;

    private static final class Pad {
        final TreeSet<String> pressed = new TreeSet<>();
        /** The sticks and what is pulled, in percent; `cross` is the part of the buttons that comes as a stick. */
        int[] ways = new int[6];
        float crossX, crossY;
    }

    private final FloddView view;
    private final InputManager devices;
    private final Consumer<String> tell;
    private final Map<Integer, String> keys = new TreeMap<>();
    /** By the number that Android gives a device. */
    private final Map<Integer, Pad> pads = new TreeMap<>();
    /** Its place here is the number of a gamepad for the app, also after it was gone for a while. */
    private final List<Integer> known = new ArrayList<>();
    private String said;

    /** It hears the keys before the view does, but after the shortcuts of the app. */
    Held(FloddView view, Jobs jobs, Consumer<String> tell) {
        this.view = view;
        this.tell = tell;
        view.setOnKeyListener((v, code, e) -> {
            boolean down = e.getAction() == KeyEvent.ACTION_DOWN, writes = view.onCheckIsTextEditor();
            return down && Has.KEYS && jobs.shortcut(e, writes) || key(e, down, writes);
        });
        view.setOnGenericMotionListener((v, e) -> moved(e));
        view.getViewTreeObserver().addOnWindowFocusChangeListener(this);
        view.requestFocus(); // or the first key would only bring the focus
        devices = view.getContext().getSystemService(InputManager.class);
        for (int id : devices.getInputDeviceIds()) add(id);
        devices.registerInputDeviceListener(this, null);
        tell();
    }

    void stop() {
        devices.unregisterInputDeviceListener(this);
        view.setOnKeyListener(null);
        view.setOnGenericMotionListener(null);
        view.getViewTreeObserver().removeOnWindowFocusChangeListener(this);
    }

    /** Another window has the keys now, and nobody says when they go up. */
    @Override
    public void onWindowFocusChanged(boolean front) {
        if (front) return;
        keys.clear();
        pads.replaceAll((id, pad) -> new Pad());
        tell();
    }

    private Pad add(int id) {
        InputDevice device = devices.getInputDevice(id);
        if (device == null || device.isVirtual() || !(device.supportsSource(PAD) || device.supportsSource(STICKS))) return null;
        if (!known.contains(id)) {
            int gone = 0;
            while (gone < known.size() && pads.containsKey(known.get(gone))) gone++;
            if (gone < known.size()) known.set(gone, id); else known.add(id);
        }
        return pads.computeIfAbsent(id, any -> new Pad());
    }

    @Override public void onInputDeviceAdded(int id) { add(id); tell(); }
    @Override public void onInputDeviceChanged(int id) { }
    @Override public void onInputDeviceRemoved(int id) { pads.remove(id); tell(); }

    /** Answers whether the key is for the app alone, so that it does nothing else. `writes` while a field has the cursor. */
    private boolean key(KeyEvent e, boolean down, boolean writes) {
        String button = button(e);
        if (button != null) {
            Pad pad = add(e.getDeviceId());
            if (pad == null) return false;
            if (down) pad.pressed.add(button); else pad.pressed.remove(button);
            tell();
            return true;
        }
        int code = e.getScanCode() != 0 ? e.getScanCode() : -e.getKeyCode();
        String name = name(e);
        if (name == null || (down && writes)) return false;
        if (down) keys.put(code, name); else keys.remove(code);
        tell();
        boolean other = name.equals("Tab") || name.equals("Enter") || name.equals("Escape") || (name.length() > 1 && name.charAt(0) == 'F');
        return !other && !(down && (e.isCtrlPressed() || e.isAltPressed() || e.isMetaPressed()));
    }

    /** Whether it came from a gamepad. */
    private boolean moved(MotionEvent e) {
        if (!e.isFromSource(STICKS) || e.getActionMasked() != MotionEvent.ACTION_MOVE) return false;
        Pad pad = add(e.getDeviceId());
        if (pad == null) return false;
        stick(pad.ways, 0, e.getAxisValue(MotionEvent.AXIS_X), e.getAxisValue(MotionEvent.AXIS_Y));
        stick(pad.ways, 2, e.getAxisValue(MotionEvent.AXIS_Z), e.getAxisValue(MotionEvent.AXIS_RZ));
        // Some call them the pedals of a car.
        pad.ways[4] = Math.round(100 * Math.max(e.getAxisValue(MotionEvent.AXIS_LTRIGGER), e.getAxisValue(MotionEvent.AXIS_BRAKE)));
        pad.ways[5] = Math.round(100 * Math.max(e.getAxisValue(MotionEvent.AXIS_RTRIGGER), e.getAxisValue(MotionEvent.AXIS_GAS)));
        pad.crossX = e.getAxisValue(MotionEvent.AXIS_HAT_X);
        pad.crossY = e.getAxisValue(MotionEvent.AXIS_HAT_Y);
        tell();
        return true;
    }

    /** One that nobody touches trembles a little, which is left out. Ahead is above 0. */
    private static void stick(int[] ways, int at, float x, float y) {
        boolean rests = Math.hypot(x, y) < 0.15;
        ways[at] = rests ? 0 : Math.round(x * 100);
        ways[at + 1] = rests ? 0 : Math.round(-y * 100);
    }

    /** Both from 0 to 1. Where a gamepad has one motor, or Android is too old to tell them apart, the stronger one counts. */
    @SuppressWarnings({"deprecation", "MissingPermission"}) // the motors of a gamepad need none
    void rumble(int pad, float strong, float light, int ms) {
        InputDevice device = pad < known.size() ? devices.getInputDevice(known.get(pad)) : null;
        if (device == null) return;
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager motors = device.getVibratorManager();
            int[] ids = motors.getVibratorIds();
            if (ids.length > 1) {
                motors.cancel();
                if (ms == 0 || strong + light == 0) return;
                CombinedVibration.ParallelCombination both = CombinedVibration.startParallel();
                if (strong > 0) both.addVibrator(ids[0], effect(strong, ms));
                if (light > 0) both.addVibrator(ids[1], effect(light, ms));
                motors.vibrate(both.combine());
                return;
            }
        }
        Vibrator motor = device.getVibrator();
        float most = Math.max(strong, light);
        if (ms > 0 && most > 0) motor.vibrate(effect(most, ms)); else motor.cancel();
    }

    private static VibrationEffect effect(float strength, int ms) { return VibrationEffect.createOneShot(ms, Math.max(1, Math.round(strength * 255))); }

    private void tell() {
        StringBuilder all = new StringBuilder(String.join(" ", new TreeSet<>(keys.values())));
        for (int i = 0; i < known.size(); i++) {
            Pad pad = pads.get(known.get(i));
            if (pad == null) continue;
            all.append('\n').append(i);
            for (int way : pad.ways) all.append(' ').append(way);
            TreeSet<String> pressed = new TreeSet<>(pad.pressed);
            if (pad.ways[4] >= 50) pressed.add("L2");
            if (pad.ways[5] >= 50) pressed.add("R2");
            if (pad.crossX < -0.5) pressed.add("Left");
            if (pad.crossX > 0.5) pressed.add("Right");
            if (pad.crossY < -0.5) pressed.add("Up");
            if (pad.crossY > 0.5) pressed.add("Down");
            for (String button : pressed) all.append(' ').append(button);
        }
        String now = all.toString();
        if (now.equals(said)) return;
        said = now;
        tell.accept(now);
    }

    /** Of a gamepad, or null for a key. */
    private static String button(KeyEvent e) {
        boolean pad = e.isFromSource(PAD) || e.isFromSource(STICKS);
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_BUTTON_A: return "A";
            case KeyEvent.KEYCODE_BUTTON_B: return "B";
            case KeyEvent.KEYCODE_BUTTON_X: return "X";
            case KeyEvent.KEYCODE_BUTTON_Y: return "Y";
            case KeyEvent.KEYCODE_BUTTON_L1: return "L";
            case KeyEvent.KEYCODE_BUTTON_R1: return "R";
            case KeyEvent.KEYCODE_BUTTON_L2: return "L2";
            case KeyEvent.KEYCODE_BUTTON_R2: return "R2";
            case KeyEvent.KEYCODE_BUTTON_SELECT: return "Select";
            case KeyEvent.KEYCODE_BUTTON_START: return "Start";
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return "L3";
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return "R3";
            case KeyEvent.KEYCODE_BUTTON_MODE: return "Home";
            case KeyEvent.KEYCODE_DPAD_UP: return pad ? "Up" : null;
            case KeyEvent.KEYCODE_DPAD_DOWN: return pad ? "Down" : null;
            case KeyEvent.KEYCODE_DPAD_LEFT: return pad ? "Left" : null;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return pad ? "Right" : null;
            default: return null;
        }
    }

    private static String name(KeyEvent e) {
        int place = e.getScanCode(), code = e.getKeyCode();
        if (place > 0) return place < KEYS.length && !KEYS[place].equals("_") ? KEYS[place] : null;
        // One that no keyboard sent, such as from adb.
        if (code >= KeyEvent.KEYCODE_A && code <= KeyEvent.KEYCODE_Z) return String.valueOf((char) ('A' + code - KeyEvent.KEYCODE_A));
        if (code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9) return String.valueOf((char) ('0' + code - KeyEvent.KEYCODE_0));
        switch (code) {
            case KeyEvent.KEYCODE_SPACE: return "Space";
            case KeyEvent.KEYCODE_DPAD_UP: return "Up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "Down";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "Left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "Right";
            default: return null;
        }
    }
}
