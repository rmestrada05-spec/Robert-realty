// Redeem a one-time access code. One step for the buyer: code in, signed in, onboarding opens.
// The code alone identifies the purchase (it's ~99 random bits, stored hashed, usable once).
// Every failure returns the same message so codes can't be probed.
//
// Preview / test code: set SABLE_TEST_CODE in Vercel. It is checked here on the server only and never
// appears in the site's code. It opens the onboarding preview (only until the database is connected),
// which holds no system prompt.
import crypto from "node:crypto";
import { sha256, normalizeCode, db, authAdmin, json, SITE } from "./_sable.js";

const NOPE = { error: "That code didn't work." };
const live = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

function sameText(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json(400, NOPE); }
  const raw = String(body.code || "").trim();
  const next = body.next === "/sable/onboard/" ? "/sable/onboard/" : "/onboard";

  // Test code: server-side only. Slow every miss a little to blunt guessing.
  const test = process.env.SABLE_TEST_CODE;
  if (test && !live() && sameText(raw.toUpperCase(), test.toUpperCase())) return json(200, { preview: true });
  if (!live()) { await new Promise((r) => setTimeout(r, 600)); return json(400, NOPE); }

  const code = normalizeCode(raw);
  if (code.length !== 23) { await new Promise((r) => setTimeout(r, 600)); return json(400, NOPE); }

  try {
    // Claim the code in one conditional update so it can only be used once.
    const now = new Date().toISOString();
    const claimed = await db(
      `access_codes?code_hash=eq.${sha256(code)}&status=eq.active&expires_at=gt.${encodeURIComponent(now)}`,
      { method: "PATCH", body: { status: "redeemed", redeemed_at: now }, prefer: "return=representation" }
    );
    if (!claimed?.length) { await new Promise((r) => setTimeout(r, 600)); return json(400, NOPE); }
    const row = claimed[0];
    const email = row.email;

    // Create the login (or reuse it), then hand back a one-time sign-in link so the buyer lands
    // in onboarding already signed in. No second email, no second code.
    await authAdmin("users", { method: "POST", body: { email, email_confirm: true } });
    const link = await authAdmin("generate_link", {
      method: "POST", body: { type: "magiclink", email, options: { redirect_to: `${SITE}${next}` }, redirect_to: `${SITE}${next}` },
    });
    const userId = link.data?.user?.id || link.data?.id;
    const actionLink = link.data?.action_link || link.data?.properties?.action_link;
    if (!userId || !actionLink) throw new Error(`no sign-in link for ${email}`);

    await db("buyers", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: { user_id: userId, email, payment_intent: row.payment_intent, subscription_id: row.subscription_id || null, status: "active" },
    });
    await db(`access_codes?id=eq.${row.id}`, { method: "PATCH", body: { user_id: userId } });

    return json(200, { ok: true, link: actionLink });
  } catch (err) {
    console.error(err);
    return json(500, { error: "Something went wrong. Email support@sable.estate and we'll sort it out." });
  }
}
