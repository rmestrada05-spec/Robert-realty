// Shared server helpers for the Sable paywall. Files starting with "_" are not routes on Vercel.
// Required env vars (set in Vercel, never in code):
//   STRIPE_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, SABLE_FROM_EMAIL
// For payment plans also:
//   STRIPE_SECRET_KEY (restricted key with write access to Subscriptions is enough)
//   SABLE_PLAN_PRICES  JSON map of Stripe price id -> number of payments, e.g. {"price_abc":2,"price_def":4}
import crypto from "node:crypto";

// Accept env names typed in lowercase or with a typo in Vercel (e.g. "spabase_anon_key").
for (const name of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWT_SECRET", "SABLE_WORKER_SECRET", "RENTCAST_API_KEY"]) {
  if (process.env[name]) continue;
  const want = name.toLowerCase().replace(/[^a-z]/g, "");
  const typo = want.replace("supabase", "spabase");
  const hit = Object.keys(process.env).find((k) => { const n = k.toLowerCase().replace(/[^a-z]/g, ""); return n === want || n === typo; });
  if (hit) process.env[name] = process.env[hit].trim();
}

export const SITE = "https://sable.estate";

export function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

// 20 chars from an unambiguous alphabet, grouped for readability: XXXXX-XXXXX-XXXXX-XXXXX (~99 bits).
export function newCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(20);
  let out = "";
  for (let i = 0; i < 20; i++) out += alphabet[bytes[i] % alphabet.length];
  return out.match(/.{5}/g).join("-");
}

export function normalizeCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").match(/.{1,5}/g)?.join("-") || "";
}

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

// Minimal Supabase REST client using the service role key (server only).
export async function db(path, { method = "GET", body, prefer } = {}) {
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`db ${method} ${path} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

export async function authAdmin(path, { method = "GET", body } = {}) {
  const res = await fetch(`${process.env.SUPABASE_URL}/auth/v1/admin/${path}`, {
    method,
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, data: text ? JSON.parse(text) : null };
}

export async function sendEmail({ to, subject, html }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.SABLE_FROM_EMAIL, to, subject, html }),
  });
  if (!res.ok) throw new Error(`email -> ${res.status} ${await res.text()}`);
}

// Stripe webhook signature check (no SDK). Rejects bad signatures and events older than 5 minutes.
export function verifyStripe(rawBody, header, secret, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(",").map((kv) => kv.split("=")).filter((p) => p.length === 2 && p[0] === "t")
  );
  const t = parts.t;
  const sigs = header.split(",").filter((kv) => kv.startsWith("v1=")).map((kv) => kv.slice(3));
  if (!t || sigs.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return sigs.some((s) => {
    const a = Buffer.from(s, "hex");
    const b = Buffer.from(expected, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

export function json(status, data) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export function welcomeEmail(code) {
  return `<!doctype html><html><body style="margin:0;background:#f4f3ef;font-family:Inter,Helvetica,Arial,sans-serif;color:#48453d">
<div style="max-width:480px;margin:0 auto;padding:56px 28px;text-align:center">
  <div style="width:2px;height:48px;background:#14130f;margin:0 auto 24px"></div>
  <div style="font-weight:200;font-size:30px;letter-spacing:-.035em;color:#14130f">sable</div>
  <p style="font-size:15px;line-height:1.6;margin:40px 0 8px">You're in. This is your access code. It works once, for the email you paid with.</p>
  <div style="font-family:'DM Mono',Menlo,monospace;font-size:18px;letter-spacing:.12em;color:#14130f;margin:24px 0;padding:16px;border:1px solid #e0ddd4">${code}</div>
  <a href="${SITE}/join" style="display:inline-block;background:#14130f;color:#f4f3ef;text-decoration:none;padding:14px 28px;font-size:14px;letter-spacing:.04em">Begin onboarding</a>
  <p style="font-size:12px;color:#8c887e;margin-top:40px">The code expires in 14 days. Didn't buy Sable? Reply to this email.</p>
</div></body></html>`;
}

// Stripe REST call (no SDK). Used to stop a payment-plan subscription after its last payment.
export async function stripe(path, { method = "GET", form } = {}) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`stripe ${method} ${path} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

export function planTotalFor(priceId) {
  try { return JSON.parse(process.env.SABLE_PLAN_PRICES || "{}")[priceId] || null; } catch { return null; }
}

// Where new-buyer, new-member and lead alerts go. team@sable.estate lands in Robert's Google Workspace.
export const ALERT_TO = () => process.env.SABLE_ALERT_EMAIL || "team@sable.estate";

export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function alertEmail(title, rows) {
  const body = Object.entries(rows).filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `<tr><td style="padding:6px 14px 6px 0;color:#8c887e;font-size:12px;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;font-size:14px;color:#14130f">${esc(v)}</td></tr>`).join("");
  return `<div style="font-family:Inter,Helvetica,Arial,sans-serif;max-width:520px;padding:24px"><div style="font-weight:200;font-size:22px;letter-spacing:-.03em;color:#14130f;margin-bottom:16px">sable · ${esc(title)}</div><table style="border-collapse:collapse">${body}</table></div>`;
}

// Sable plans. Amounts in cents. Checkout builds prices inline, so nothing has to be created in the Stripe dashboard.
export const PLANS = {
  full:    { name: "Sable — pay in full", today: 1000000, monthly: 0,     payments: 1 },
  // $2,000 today + 40 × $200 = $10,000. Stops on its own after payment 41.
  monthly: { name: "Sable Monthly",       today: 200000,  monthly: 20000, payments: 41 },
};
