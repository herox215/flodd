package dev.flodd;

import android.app.Activity;
import android.hardware.biometrics.BiometricManager.Authenticators;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import java.util.function.IntConsumer;

/** Asks for a finger, the face or the code of the phone, for packages/flodd/extras/device/safe.blood. */
final class Proof {
    static final int YES = 0, NO = 1, CANNOT = 2;

    /** Answers how to stop asking. */
    @SuppressWarnings("deprecation") // Android 10 knows only the older way to allow the code, and Android 9 none
    static Runnable ask(Activity activity, String why, IntConsumer then) {
        BiometricPrompt.Builder ask = new BiometricPrompt.Builder(activity).setTitle(why);
        if (Build.VERSION.SDK_INT >= 30) ask.setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK | Authenticators.DEVICE_CREDENTIAL);
        else if (Build.VERSION.SDK_INT == 29) ask.setDeviceCredentialAllowed(true);
        else ask.setNegativeButton(activity.getText(android.R.string.cancel), activity.getMainExecutor(), (dialog, which) -> then.accept(NO));
        CancellationSignal stop = new CancellationSignal();
        ask.build().authenticate(stop, activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) { then.accept(YES); }

            @Override
            public void onAuthenticationError(int code, CharSequence text) { then.accept(meaning(code)); }
        });
        return stop::cancel;
    }

    static int meaning(int code) {
        switch (code) {
            case BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE:
            case BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT:
            case BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS:
            case BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL: return CANNOT;
            default: return NO;
        }
    }

    private Proof() { }
}
