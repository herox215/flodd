package dev.flodd;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingFlowParams.ProductDetailsParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.ProductDetails.PricingPhase;
import com.android.billingclient.api.ProductDetails.SubscriptionOfferDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;

/** Google Play for packages/flodd/extras/device/purchases.blood. Only an app that sells something has this file and the library that it needs. */
public final class Purchases implements Native {
    /** Another one stands in for it in a test. */
    BillingClient play;
    /** The call whose page to pay is open. */
    private Call buying;

    @Override
    public void call(Call call) {
        String about = call.text().trim();
        connected(call, () -> {
            switch (call.name) {
                case "products": products(call, List.of(about.split("\n")), all -> call.answer(shelf(all, List.of(about.split("\n"))))); break;
                case "buy": products(call, List.of(about), all -> buy(call, about, all)); break;
                case "owned": owned(call, all -> call.answer(list(all))); break;
                case "keep": play.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(about).build(), r -> { if (good(call, r)) call.answer(""); }); break;
                case "use": play.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(about).build(), (r, token) -> { if (good(call, r)) call.answer(""); }); break;
                default: call.refuse();
            }
        });
    }

    private void connected(Call call, Runnable then) {
        if (play == null) play = BillingClient.newBuilder(call.activity).setListener(this::bought).enableAutoServiceReconnection()
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()).build();
        if (play.isReady()) { then.run(); return; }
        play.startConnection(new BillingClientStateListener() {
            private boolean told;
            @Override public void onBillingSetupFinished(BillingResult result) {
                if (told) return; // it connects again by itself
                told = true;
                if (good(call, result)) call.activity.runOnUiThread(then);
            }
            @Override public void onBillingServiceDisconnected() { }
        });
    }

    /** Whether it went well. If not, the call has its answer. */
    private static boolean good(Call call, BillingResult result) {
        switch (result.getResponseCode()) {
            case BillingResponseCode.OK: return true;
            case BillingResponseCode.USER_CANCELED: call.dismiss(); break;
            case BillingResponseCode.SERVICE_UNAVAILABLE: case BillingResponseCode.SERVICE_DISCONNECTED: case BillingResponseCode.NETWORK_ERROR: call.offline(); break;
            case BillingResponseCode.ITEM_UNAVAILABLE: case BillingResponseCode.ITEM_NOT_OWNED: call.missing(); break;
            default:
                android.util.Log.w("Flodd", "the store refused: " + result);
                call.refuse();
        }
        return false;
    }

    /** What is bought once and what is subscribed to are two questions. */
    private void products(Call call, List<String> ids, Consumer<List<ProductDetails>> then) {
        Set<String> names = new LinkedHashSet<>();
        for (String id : ids) names.add(id.split(":")[0]);
        ask(call, names, ProductType.INAPP, once -> ask(call, names, ProductType.SUBS, often -> {
            List<ProductDetails> all = new ArrayList<>(once);
            all.addAll(often);
            then.accept(all);
        }));
    }

    private void ask(Call call, Set<String> names, String type, Consumer<List<ProductDetails>> then) {
        List<QueryProductDetailsParams.Product> wanted = new ArrayList<>();
        for (String name : names) wanted.add(QueryProductDetailsParams.Product.newBuilder().setProductId(name).setProductType(type).build());
        play.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(wanted).build(), (result, found) -> {
            if (good(call, result)) call.activity.runOnUiThread(() -> then.accept(found.getProductDetailsList()));
        });
    }

    /** The plan `monthly` of `pro:monthly`, or the first one. An offer such as a free week is taken when Google gives the person one. */
    private static SubscriptionOfferDetails plan(ProductDetails product, String id) {
        String wanted = id.contains(":") ? id.substring(id.indexOf(':') + 1) : null;
        SubscriptionOfferDetails best = null;
        if (product.getSubscriptionOfferDetails() != null) for (SubscriptionOfferDetails one : product.getSubscriptionOfferDetails())
            if ((wanted == null || wanted.equals(one.getBasePlanId())) && (best == null || best.getBasePlanId().equals(one.getBasePlanId()) && best.getOfferId() == null)) best = one;
        return best;
    }

    /** A line for each product, with the plans of a subscription that is asked for as a whole. */
    private static String shelf(List<ProductDetails> all, List<String> ids) {
        StringBuilder out = new StringBuilder();
        for (ProductDetails p : all) {
            if (p.getOneTimePurchaseOfferDetails() != null) { line(out, p.getProductId(), p.getName(), p.getDescription(), p.getOneTimePurchaseOfferDetails().getFormattedPrice(), ""); continue; }
            Set<String> plans = new LinkedHashSet<>();
            if (p.getSubscriptionOfferDetails() != null) for (SubscriptionOfferDetails one : p.getSubscriptionOfferDetails()) {
                String id = p.getProductId() + ":" + one.getBasePlanId();
                if (!(ids.contains(id) || ids.contains(p.getProductId())) || !plans.add(id)) continue;
                List<PricingPhase> phases = one.getPricingPhases().getPricingPhaseList();
                PricingPhase lasting = phases.get(phases.size() - 1); // after what is cheaper at the start
                line(out, id, p.getName(), p.getDescription(), lasting.getFormattedPrice(), lasting.getBillingPeriod());
            }
        }
        return out.toString();
    }

    private static void line(StringBuilder out, String... cells) {
        for (int i = 0; i < cells.length; i++) out.append(i == 0 ? "" : "\t").append(cells[i].replaceAll("[\t\n\r]+", " "));
        out.append('\n');
    }

    private void buy(Call call, String id, List<ProductDetails> all) {
        if (all.isEmpty()) { call.missing(); return; }
        ProductDetails product = all.get(0);
        ProductDetailsParams.Builder one = ProductDetailsParams.newBuilder().setProductDetails(product);
        if (product.getOneTimePurchaseOfferDetails() == null) {
            SubscriptionOfferDetails plan = plan(product, id);
            if (plan == null) { call.missing(); return; }
            one.setOfferToken(plan.getOfferToken());
        }
        if (buying != null) buying.dismiss();
        buying = call;
        call.onCancel(() -> { if (buying == call) buying = null; });
        BillingResult opened = play.launchBillingFlow(call.activity, BillingFlowParams.newBuilder().setProductDetailsParamsList(List.of(one.build())).build());
        if (opened.getResponseCode() != BillingResponseCode.OK) bought(opened, null);
    }

    /** Also comes without a call, when an earlier purchase is paid. The app finds that with `w.purchases`. */
    void bought(BillingResult result, List<Purchase> all) {
        Call call = buying;
        buying = null;
        if (call == null) return;
        if (result.getResponseCode() == BillingResponseCode.ITEM_ALREADY_OWNED) owned(call, own -> call.answer(list(own)));
        else if (good(call, result)) call.answer(list(all == null ? List.of() : all));
    }

    private void owned(Call call, Consumer<List<Purchase>> then) {
        play.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build(), (first, once) -> {
            if (!good(call, first)) return;
            play.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(ProductType.SUBS).build(), (second, often) -> {
                List<Purchase> all = new ArrayList<>(once);
                // A shop without subscriptions is no reason to hide the rest.
                if (second.getResponseCode() == BillingResponseCode.OK) all.addAll(often);
                call.activity.runOnUiThread(() -> then.accept(all));
            });
        });
    }

    private static String list(List<Purchase> all) {
        StringBuilder out = new StringBuilder();
        for (Purchase p : all) for (Purchase.Product one : p.getProductsList())
            line(out, one.getProductId(), p.getPurchaseToken(), p.getPurchaseState() == Purchase.PurchaseState.PURCHASED ? "paid" : "open", p.isAcknowledged() ? "finished" : "new");
        return out.toString();
    }
}
