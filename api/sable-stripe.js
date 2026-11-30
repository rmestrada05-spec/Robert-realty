// Stripe webhook for the Sable paywall.
// Paid checkout -> one-time access code (stored hashed) -> welcome email.
// Refund or dispute -> code revoked and buyer account disabled.
// Payment plans: each paid installment is counted; after the last one the subscription is
// cancelled (no more charges). If Stripe gives up on a missed payment, access is shut off.
import { verifyStripe, sha256, newCode, normalizeEmail, db, sendEmail, welcomeEmail, json, stripe, planTotalFor, alertEmail, ALERT_TO } from "./_sable.js";

// Invoices moved the subscription id under parent.subscription_details in newer Stripe API versions.
const subOf = (inv) => inv.subscription || inv.parent?.subscription_details?.subscription || null;

// How many payments a plan has: subscription metadata (set by /api/sable-checkout) or the legacy price map.
async function paymentsFor(subId, inv) {
  try {
    const sub = await stripe(`subscriptions/${encodeURIComponent(subId)}`);
    const n = Number(sub?.metadata?.sable_payments);
    if (n > 0) return n;
    for (const it of sub?.items?.data || []) { const t = planTotalFor(it.price?.id); if (t) return t; }
  } catch (err) { console.error(err); }
  for (const l of inv?.lines?.data || []) { const t = planTotalFor(l.price?.id || l.pricing?.price_details?.price); if (t) return t; }
  return null;
}

async function disableBySubscription(sub) {
  const q = `subscription_id=eq.${encodeURIComponent(sub)}`;
  await db(`access_codes?${q}&status=eq.active`, { method: "PATCH", body: { status: "revoked" } });
  await db(`buyers?${q}`, { method: "PATCH", body: { status: "disabled" } });
}

export async function POST(request) {
  const raw = await request.text();
  if (!verifyStripe(raw, request.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET)) {
    return json(400, { error: "bad signature" });
  }
  const event = JSON.parse(raw);
  const obj = event.data?.object || {};

  try {
    if (
      (event.type === "checkout.session.completed" && obj.payment_status === "paid") ||
      event.type === "checkout.session.async_payment_succeeded"
    ) {
      const email = normalizeEmail(obj.customer_details?.email || obj.customer_email);
      if (!email) return json(200, { skipped: "no email" });

      // Stripe can resend events; one code per checkout session.
      const existing = await db(`access_codes?stripe_session=eq.${encodeURIComponent(obj.id)}&select=id`);
      if (existing.length) return json(200, { ok: true, duplicate: true });

      const code = newCode();
      await db("access_codes", {
        method: "POST",
        body: { code_hash: sha256(code), email, stripe_session: obj.id, payment_intent: obj.payment_intent || null, subscription_id: obj.subscription || null },
      });
      await sendEmail({ to: email, subject: "Your Sable access code", html: welcomeEmail(code) });
      try {
        await sendEmail({ to: ALERT_TO(), subject: `New Sable sale · $${((obj.amount_total || 0) / 100).toLocaleString()}`, html: alertEmail("new sale", {
          Plan: obj.metadata?.sable_plan || (obj.subscription ? "payment plan" : "pay in full"),
          "Paid today": `$${((obj.amount_total || 0) / 100).toLocaleString()}`,
          Name: obj.customer_details?.name, Email: email, Phone: obj.customer_details?.phone,
          Next: "Access code emailed. They onboard at sable.estate/join.",
        }) });
      } catch (err) { console.error(err); }
      return json(200, { ok: true });
    }

    if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
      const pi = obj.payment_intent;
      // Refund/dispute on a payment-plan charge: shut off by subscription.
      // Newer Stripe API versions dropped charge.invoice; look the invoice up from the payment instead.
      let invId = obj.invoice || null;
      if (!invId && pi) {
        try {
          const ips = await stripe(`invoice_payments?payment[type]=payment_intent&payment[payment_intent]=${encodeURIComponent(pi)}&limit=1`);
          invId = ips?.data?.[0]?.invoice || null;
        } catch (err) { console.error(err); }
      }
      if (invId) {
        const inv = await stripe(`invoices/${encodeURIComponent(invId)}`);
        if (subOf(inv)) await disableBySubscription(subOf(inv));
      }
      if (pi) {
        const q = `payment_intent=eq.${encodeURIComponent(pi)}`;
        await db(`access_codes?${q}`, { method: "PATCH", body: { status: "revoked" } });
        await db(`buyers?${q}`, { method: "PATCH", body: { status: "disabled" } });
      }
      return json(200, { ok: true });
    }

    // Payment plan installment paid.
    if (event.type === "invoice.paid" && subOf(obj)) {
      const sub = subOf(obj);
      const total = await paymentsFor(sub, obj);
      if (!total) return json(200, { ignored: "not a payment plan" });
      const existing = await db(`payment_plans?subscription_id=eq.${encodeURIComponent(sub)}&select=paid,total`);
      // Count from Stripe's own record of paid invoices so retries and resent events can't double count.
      const invoices = await stripe(`invoices?subscription=${encodeURIComponent(sub)}&status=paid&limit=100`);
      const paid = invoices.data.length;
      const status = paid >= total ? "paid_in_full" : "active";
      await db("payment_plans", {
        method: "POST", prefer: "resolution=merge-duplicates",
        body: { subscription_id: sub, email: normalizeEmail(obj.customer_email), total, paid, status, updated_at: new Date().toISOString() },
      });
      if (paid >= total) await stripe(`subscriptions/${encodeURIComponent(sub)}`, { method: "DELETE" });
      return json(200, { ok: true, paid, total, was: existing?.[0] || null });
    }

    // Stripe stopped retrying a missed payment, or the plan ended early.
    // Only a payment failure shuts access off. If you cancel a plan yourself in Stripe (e.g. they paid it off early
    // with a payoff link), access stays on; to cut someone off, refund them or set their buyers row to disabled.
    const failed = obj.status === "unpaid" || obj.cancellation_details?.reason === "payment_failed";
    if ((event.type === "customer.subscription.updated" && ["unpaid", "canceled"].includes(obj.status) && failed) ||
        (event.type === "customer.subscription.deleted" && failed)) {
      const plan = await db(`payment_plans?subscription_id=eq.${encodeURIComponent(obj.id)}&select=status`);
      if (plan?.[0]?.status === "paid_in_full") return json(200, { ok: true, note: "plan complete" });
      if (!plan?.length && !obj.metadata?.sable_payments && !planTotalFor(obj.items?.data?.[0]?.price?.id)) return json(200, { ignored: "not a payment plan" });
      await db(`payment_plans?subscription_id=eq.${encodeURIComponent(obj.id)}`, { method: "PATCH", body: { status: "defaulted", updated_at: new Date().toISOString() } });
      await disableBySubscription(obj.id);
      return json(200, { ok: true, disabled: true });
    }

    return json(200, { ignored: event.type });
  } catch (err) {
    console.error(err);
    return json(500, { error: "server" }); // Stripe retries on 5xx
  }
}
