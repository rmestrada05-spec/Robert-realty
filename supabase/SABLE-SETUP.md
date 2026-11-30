# Sable paywall — setup

Flow: Stripe checkout → webhook emails a one-time code → buyer redeems at `/sable/start/` → sign-in link → `/sable/onboard/` (license + questionnaire + branding + optional headshot).

## 1. Supabase (free tier is fine)
1. Create a project. Run `supabase/sable-schema.sql` in the SQL editor.
2. Authentication → URL Configuration: add `https://sable.estate/sable/onboard/` and `https://www.sable.estate/sable/onboard/` to Redirect URLs.
3. Copy the project URL and **anon** key into `public/sable/config.js`.
4. Copy the **service role** key into Vercel only (step 3). Never commit it — this repo is public.

## 2. Resend
1. Add and verify a sending domain (e.g. `mail.sable.estate`).
2. Create an API key.

## 3. Vercel environment variables (Production)
| Name | Value |
| --- | --- |
| `STRIPE_WEBHOOK_SECRET` | from step 4 |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key |
| `RESEND_API_KEY` | Resend key |
| `SABLE_FROM_EMAIL` | e.g. `Sable <welcome@mail.sable.estate>` |

## 4. Stripe
1. Create the product and a Payment Link or Checkout (collect email).
2. Developers → Webhooks → add endpoint `https://sable.estate/api/sable-stripe` with events:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`.
3. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.

## 5. Test before launch
Use Stripe test mode with a test card, confirm the email arrives, redeem the code, sign in, submit onboarding, then refund the test payment and confirm the account disables.

## Before taking real money
- Replace the license placeholder in `public/sable/onboard/index.html` with the attorney-approved text.
- Swap the questionnaire fields for Merlin's final list if it changes.


## Added Nov 30

### Payment plans
1. In Stripe, create a recurring price for each plan (e.g. $5,000/month for 2 payments, $2,600/month for 4) and a Payment Link for each.
2. In Vercel, add `STRIPE_SECRET_KEY` (a restricted key with write access to Subscriptions and read access to Invoices) and `SABLE_PLAN_PRICES` = `{"price_xxx":2,"price_yyy":4}` using your real price IDs.
3. Add these events to the Stripe webhook: `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted` (on top of the existing ones).
The webhook counts paid installments, cancels the subscription after the last one, and shuts off access if Stripe gives up on a missed payment.

### Sable Brain (v3, hosted system)
1. In Vercel, add `ANTHROPIC_API_KEY` (optional: `SABLE_MODEL`, `SABLE_DAILY_CALLS`, default 300).
2. In `public/sable/config.js`, set `brain: true`. New buyers then get a Sable key and the short v3 prompt instead of the full paste-in prompt.
3. Revoke a buyer: in Supabase run `update brain_keys set status='revoked' where user_id='...'` (or set the buyer to disabled).
4. Usage per buyer per day is in the `brain_usage` table.

### Muse invite code
Put your Muse invite code in `public/sable/config.js` (`museInvite`). It shows on the reveal page.

### Leak tracing
In the Supabase SQL editor: `select * from trace_leak($$ paste the leaked text here $$) order by matched desc;`

## Launch checklist (public site, Nov 30 2026)

sable.estate = landing page · /join = code entry · /onboard · /welcome = after checkout · /policies

**Stripe (checkout + payment plans, no products to create):**
1. Vercel env: `STRIPE_SECRET_KEY` (live secret key, or a restricted key with write on Checkout Sessions + Subscriptions and read on Invoices), `STRIPE_WEBHOOK_SECRET`.
2. Stripe → Developers → Webhooks → endpoint `https://sable.estate/api/sable-stripe`, events:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`.
3. Stripe → Settings → Public details: business name **Sable**, statement descriptor **SABLE.ESTATE**, support email support@sable.estate, support phone (629) 247-3320, website sable.estate, terms + refund URL https://sable.estate/policies.
4. Payment methods: turn on Klarna / Affirm if you want buy-now-pay-later on the $10K pay-in-full option (they decide per buyer).
5. Customer emails: Settings → Emails → turn on successful payment receipts and failed-payment emails (Billing → Revenue recovery → retries + emails).

Plans live in `api/_sable.js` (`PLANS`). Pay in full = $10,000. Sable Monthly = $2,000 today + 40 × $200 = $10,000. Early payoff: send a one-off Stripe payment link for the remaining balance, then cancel their subscription in the Stripe dashboard. Cancelling it yourself never shuts off access; only a failed payment does. The webhook cancels the subscription after the last payment and shuts access off if Stripe gives up on a missed one.

**Alerts:** every sale, county lead, and finished onboarding emails `SABLE_ALERT_EMAIL` (default team@sable.estate).

**Supabase:** run the bottom of `sable-schema.sql` again for `sable_leads` and `onboarding.alerted_at`. Fill `territories` with counties for the county checker to say open / taken (anything not in the table says "not on the map yet").
