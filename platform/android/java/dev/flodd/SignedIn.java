package dev.flodd;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Where a page to sign in leads back to. It hands the address to the app, which closes the page by coming to the front. */
public final class SignedIn extends Activity {
    static final String ACTION = "dev.flodd.SIGNED_IN";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        startActivity(new Intent(this, FloddActivity.class).setAction(ACTION).setData(getIntent().getData())
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        finish();
    }
}
