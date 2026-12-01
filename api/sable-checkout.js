// Starts a Stripe Checkout for a Sable plan and returns its URL.
// Pay in full = one payment. Sable Monthly = a monthly subscription the webhook cancels after the last payment.
// Needs STRIPE_SECRET_KEY in Vercel. No products or prices have to exist in Stripe.
import { json, stripe, SITE, PLANS } from "./_sable.js";

const PRODUCT = "Sable — Real Estate Investor Education Program";
const DESC = "Digital education program, automated workflow license, and support.";

export async function POST(request) {
  if (!process.env.STRIPE_SECRET_KEY) return json(503, { error: "checkout not set up yet" });
  let body = {};
  try { body = await request.json(); } catch {}
  const key = String(body.plan || "full");
  const plan = PLANS[key];
  if (!plan) return json(400, { error: "unknown plan" });

  const f = {
    success_url: `${SITE}/welcome?s={CHECKOUT_SESSION_ID}`,
    cancel_url: `${SITE}/realty#pricing`,
    billing_address_collection: "required",
    "phone_number_collection[enabled]": "true",
    allow_promotion_codes: "true",
    "metadata[sable_plan]": key,
    "custom_text[submit][message]": key === "full"
      ? "By paying you agree to the Sable policies at sable.estate/policies. You'll sign the Sable System License during onboarding."
      : `By paying you agree to $${plan.today / 100} today, then ${plan.payments - 1} monthly payments of $${plan.monthly / 100}, and the Sable policies at sable.estate/policies. You'll sign the Sable System License during onboarding.`,
  };

  if (key === "full") {
    Object.assign(f, {
      mode: "payment",
      customer_creation: "always",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(plan.today),
      "line_items[0][price_data][product_data][name]": PRODUCT,
      "line_items[0][price_data][product_data][description]": DESC,
      "payment_intent_data[description]": "Sable — pay in full",
      "payment_intent_data[metadata][sable_plan]": key,
    });
  } else {
    Object.assign(f, {
      mode: "subscription",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(plan.monthly),
      "line_items[0][price_data][recurring][interval]": "month",
      "line_items[0][price_data][product_data][name]": `${PRODUCT} · ${plan.name} (${plan.payments} payments)`,
      "subscription_data[description]": `${plan.name}: ${plan.payments} payments, then it stops.`,
      "subscription_data[metadata][sable_plan]": key,
      "subscription_data[metadata][sable_payments]": String(plan.payments),
    });
    // Larger first payment ($2,000 down on Sable Monthly): the difference rides on the first invoice as a one-time line.
    const extra = plan.today - plan.monthly;
    if (extra > 0) Object.assign(f, {
      "line_items[1][quantity]": "1",
      "line_items[1][price_data][currency]": "usd",
      "line_items[1][price_data][unit_amount]": String(extra),
      "line_items[1][price_data][product_data][name]": `${plan.name} · first-payment balance`,
    });
  }

  try {
    const session = await stripe("checkout/sessions", { method: "POST", form: f });
    return json(200, { url: session.url });
  } catch (err) {
    console.error(err);
    // Surface Stripe's reason (type/code/message) so setup problems are fixable; never echo key material.
    let detail = {};
    try { const e = JSON.parse(String(err.message).replace(/^[^{]*/, "")).error || {}; detail = { type: e.type, code: e.code, param: e.param, message: String(e.message || "").replace(/(sk|rk)_(live|test)_\S+/g, "[key]") }; } catch {}
    return json(502, { error: "stripe", ...detail });
  }
}
