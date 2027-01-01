package dev.flodd;

import static dev.flodd.Numbers.*;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.app.Activity;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.AcknowledgePurchaseResponseListener;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.ConsumeResponseListener;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.ProductDetailsResponseListener;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesResponseListener;
import com.android.billingclient.api.QueryProductDetailsResult;
import java.lang.reflect.Constructor;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.mockito.Mockito;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** Purchases.java with the library of Google Play, but another store behind it. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class PurchasesTest {
    private final Activity activity = Robolectric.buildActivity(Activity.class).setup().get();
    private final List<String> done = new ArrayList<>();
    private int opens = BillingResponseCode.OK;

    private static BillingResult result(int code) { return BillingResult.newBuilder().setResponseCode(code).build(); }

    private static ProductDetails product(String json) throws Exception {
        Constructor<ProductDetails> make = ProductDetails.class.getDeclaredConstructor(String.class);
        make.setAccessible(true);
        return make.newInstance(json);
    }

    private static Purchase purchase(String id, int state, boolean finished) throws Exception {
        return new Purchase("{\"productIds\":[\"" + id + "\"],\"purchaseToken\":\"token-" + id + "\",\"purchaseState\":" + state + ",\"acknowledged\":" + finished + "}", "");
    }

    private BillingClient store() throws Exception {
        ProductDetails coffee = product("{\"productId\":\"coffee\",\"type\":\"inapp\",\"title\":\"Coffee (App)\",\"name\":\"Coffee\",\"description\":\"Hot\\nand black\","
                + "\"oneTimePurchaseOfferDetails\":{\"formattedPrice\":\"2,00 €\",\"priceAmountMicros\":2000000,\"priceCurrencyCode\":\"EUR\",\"offerIdToken\":\"o\"}}");
        String phases = "\"pricingPhases\":[{\"formattedPrice\":\"Free\",\"priceAmountMicros\":0,\"priceCurrencyCode\":\"EUR\",\"billingPeriod\":\"P1W\"},"
                + "{\"formattedPrice\":\"5,00 €\",\"priceAmountMicros\":5000000,\"priceCurrencyCode\":\"EUR\",\"billingPeriod\":\"PERIOD\"}]";
        ProductDetails pro = product("{\"productId\":\"pro\",\"type\":\"subs\",\"title\":\"Pro (App)\",\"name\":\"Pro\",\"description\":\"All\",\"subscriptionOfferDetails\":["
                + "{\"basePlanId\":\"monthly\",\"offerIdToken\":\"m\"," + phases.replace("PERIOD", "P1M") + "},{\"basePlanId\":\"yearly\",\"offerIdToken\":\"y\"," + phases.replace("PERIOD", "P1Y") + "}]}");
        BillingClient play = Mockito.mock(BillingClient.class);
        Mockito.when(play.isReady()).thenReturn(true);
        int[] asked = {0}, owned = {0};
        // Once for what is bought once, and then for subscriptions.
        Mockito.doAnswer(call -> {
            call.<ProductDetailsResponseListener>getArgument(1).onProductDetailsResponse(result(BillingResponseCode.OK), QueryProductDetailsResult.create(List.of(asked[0]++ % 2 == 0 ? coffee : pro), List.of()));
            return null;
        }).when(play).queryProductDetailsAsync(Mockito.any(), Mockito.any());
        Mockito.doAnswer(call -> {
            call.<PurchasesResponseListener>getArgument(1).onQueryPurchasesResponse(result(BillingResponseCode.OK), List.of(owned[0]++ % 2 == 0 ? purchase("coffee", 4, false) : purchase("pro", 0, true)));
            return null;
        }).when(play).queryPurchasesAsync(Mockito.any(), Mockito.any());
        Mockito.doAnswer(call -> {
            done.add("keep " + call.<AcknowledgePurchaseParams>getArgument(0).getPurchaseToken());
            call.<AcknowledgePurchaseResponseListener>getArgument(1).onAcknowledgePurchaseResponse(result(BillingResponseCode.OK));
            return null;
        }).when(play).acknowledgePurchase(Mockito.any(), Mockito.any());
        Mockito.doAnswer(call -> {
            String token = call.<ConsumeParams>getArgument(0).getPurchaseToken();
            done.add("use " + token);
            call.<ConsumeResponseListener>getArgument(1).onConsumeResponse(result(BillingResponseCode.ITEM_NOT_OWNED), token);
            return null;
        }).when(play).consumeAsync(Mockito.any(), Mockito.any());
        Mockito.when(play.launchBillingFlow(Mockito.any(), Mockito.any(BillingFlowParams.class))).thenAnswer(call -> { done.add("open"); return result(opens); });
        return play;
    }

    private static String text(Heard app) { return new String(app.last().body, StandardCharsets.UTF_8); }

    @Test
    public void aShopShowsSellsAndFinishes() throws Exception {
        Heard app = new Heard(activity);
        Purchases shop = new Purchases();
        shop.play = store();
        app.use("Purchases", shop);
        app.send(1, "Purchases.products", "coffee\npro\n");
        assertEquals("coffee\tCoffee\tHot and black\t2,00 €\t\npro:monthly\tPro\tAll\t5,00 €\tP1M\npro:yearly\tPro\tAll\t5,00 €\tP1Y\n", text(app));
        app.send(2, "Purchases.products", "pro:yearly");
        assertEquals("coffee\tCoffee\tHot and black\t2,00 €\t\npro:yearly\tPro\tAll\t5,00 €\tP1Y\n", text(app));
        app.send(3, "Purchases.owned", "");
        assertEquals("coffee\ttoken-coffee\topen\tnew\npro\ttoken-pro\tpaid\tfinished\n", text(app));
        app.send(4, "Purchases.keep", "token-pro");
        assertEquals(Result.DONE, app.last().code);
        app.send(5, "Purchases.use", "gone");
        assertEquals(Result.MISSING, app.last().code);
        assertEquals(List.of("keep token-pro", "use gone"), done);
    }

    @Test
    public void aPurchaseEndsWhenThePageIsLeft() throws Exception {
        Heard app = new Heard(activity);
        Purchases shop = new Purchases();
        shop.play = store();
        app.use("Purchases", shop);
        app.send(1, "Purchases.buy", "coffee");
        assertNull(app.last());
        assertEquals(List.of("open"), done);
        shop.bought(result(BillingResponseCode.USER_CANCELED), null);
        assertEquals(Result.DISMISSED, app.last().code);
        app.send(2, "Purchases.buy", "coffee");
        shop.bought(result(BillingResponseCode.OK), List.of(purchase("coffee", 0, false)));
        assertEquals("coffee\ttoken-coffee\tpaid\tnew\n", text(app));
        // What is owned already is as good as bought.
        opens = BillingResponseCode.ITEM_ALREADY_OWNED;
        app.send(3, "Purchases.buy", "coffee");
        assertEquals("coffee\ttoken-coffee\topen\tnew\npro\ttoken-pro\tpaid\tfinished\n", text(app));
        opens = BillingResponseCode.NETWORK_ERROR;
        app.send(4, "Purchases.buy", "coffee");
        assertEquals(Result.OFFLINE, app.last().code);
        assertEquals(4, app.answers.size());
    }
}
