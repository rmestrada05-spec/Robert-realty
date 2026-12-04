// SABLE realty: onboarding requests from the sable.estate "Press to onboard" overlay.
// Texts Robert through Quo when QUO_API_KEY is set, emails team@ when Resend is set, and always logs to Vercel.
// Env: QUO_API_KEY, QUO_FROM (default Robert's Quo line), SABLE_ALERT_PHONE (default Robert's cell),
//      RESEND_API_KEY + SABLE_FROM_EMAIL (optional email copy).
import { json, normalizeEmail, sendEmail, alertEmail, ALERT_TO } from "./_sable.js";

const clean = (v, n = 120) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
const FROM = () => process.env.QUO_FROM || "+16292473320";
const TO = () => process.env.SABLE_ALERT_PHONE || "+16617139667";
const METHODS = ["Call", "Text", "Email"];

function e164(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d.startsWith("1")) return "+" + d;
  return "";
}
function pretty(p) {
  const d = p.replace(/\D/g, "").slice(-10);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

export async function POST(request) {
  let b = {};
  try { b = await request.json(); } catch {}
  if (b.website) return json(200, { ok: true, delivered: true }); // honeypot

  const company = clean(b.company, 120);
  const method = METHODS.includes(b.method) ? b.method : "Call";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || "")) ? b.date : "";
  const time = clean(b.time, 12);
  const tz = ["ET", "CT", "MT", "PT", "AKT", "HT"].includes(b.tz) ? b.tz : "CT";
  let contact = clean(b.contact, 120);

  if (!company || !contact || !date || !time) return json(400, { error: "Add your company, contact, date and time." });
  if (method === "Email") {
    contact = normalizeEmail(contact);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) return json(400, { error: "That email doesn't look right." });
  } else {
    const p = e164(contact);
    if (!p) return json(400, { error: "That phone number doesn't look right." });
    contact = pretty(p);
  }

  const [y, m, d] = date.split("-");
  const when = `${Number(m)}/${Number(d)}/${y} at ${time} ${tz}`;
  const lead = { company, method, contact, when };
  console.log("sable onboarding request", JSON.stringify(lead));

  const text = [
    "SABLE · onboarding booked",
    "",
    `Company: ${company}`,
    `When: ${when}`,
    `${method}: ${contact}`,
  ].join("\n");

  let delivered = false;
  if (process.env.QUO_API_KEY) {
    try {
      const r = await fetch("https://api.openphone.com/v1/messages", {
        method: "POST",
        headers: { Authorization: process.env.QUO_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ content: text, from: FROM(), to: [TO()] }),
      });
      if (r.ok) delivered = true; else console.error("quo send failed", r.status, await r.text());
    } catch (err) { console.error("quo send error", err); }
  }
  if (process.env.RESEND_API_KEY && process.env.SABLE_FROM_EMAIL) {
    try {
      await sendEmail({
        to: ALERT_TO(),
        subject: `SABLE onboarding · ${company} · ${when}`,
        html: alertEmail("onboarding booked", { Company: company, When: when, [method]: contact }),
      });
      delivered = true;
    } catch (err) { console.error(err); }
  }
  return json(200, { ok: true, delivered });
}
