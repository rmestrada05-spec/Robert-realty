// Redeem a one-time access code. Success creates the buyer's account; the page then
// emails them a sign-in link. Every failure returns the same message so codes can't be probed.
import { sha256, normalizeCode, normalizeEmail, db, authAdmin, json } from "./_sable.js";

const NOPE = { error: "That code and email don't match an active purchase." };

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json(400, NOPE); }
  const email = normalizeEmail(body.email);
  const code = normalizeCode(body.code);
  if (!email || code.length !== 23) return json(400, NOPE);

  try {
    // Claim the code in one conditional update so it can only be used once.
    const now = new Date().toISOString();
    const claimed = await db(
      `access_codes?code_hash=eq.${sha256(code)}&email=eq.${encodeURIComponent(email)}` +
        `&status=eq.active&expires_at=gt.${encodeURIComponent(now)}`,
      { method: "PATCH", body: { status: "redeemed", redeemed_at: now }, prefer: "return=representation" }
    );
    if (!claimed?.length) return json(400, NOPE);
    const row = claimed[0];

    // Create the login (or find it if this email already has one).
    await authAdmin("users", { method: "POST", body: { email, email_confirm: true } });
    const link = await authAdmin("generate_link", { method: "POST", body: { type: "magiclink", email } });
    const userId = link.data?.user?.id || link.data?.id;
    if (!userId) throw new Error(`no user id for ${email}`);

    await db("buyers", {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: { user_id: userId, email, payment_intent: row.payment_intent, subscription_id: row.subscription_id || null, status: "active" },
    });
    await db(`access_codes?id=eq.${row.id}`, { method: "PATCH", body: { user_id: userId } });

    return json(200, { ok: true });
  } catch (err) {
    console.error(err);
    return json(500, { error: "Something went wrong. Email support and we'll sort it out." });
  }
}
