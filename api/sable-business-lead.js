// SABLE business automation: "free 15-minute check" requests from sable.estate/business.
// Emails Robert when RESEND_API_KEY + SABLE_FROM_EMAIL are set; always logs to Vercel so nothing is silently lost.
import { json, sendEmail, normalizeEmail, alertEmail, ALERT_TO } from "./_sable.js";

const clean = (v, n = 120) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);

export async function POST(request) {
  let b = {};
  try { b = await request.json(); } catch {}
  if (b.website) return json(200, { ok: true, delivered: true }); // honeypot
  if (b.support) return support(b);
  const lead = {
    name: clean(b.name, 80),
    business: clean(b.business, 120),
    phone: clean(b.phone, 30),
    email: normalizeEmail(b.email),
    type: clean(b.type, 60),
    pain: clean(b.pain, 600),
  };
  if (!lead.name || !lead.business || (!lead.phone && !lead.email)) return json(400, { error: "Add your name, business, and a phone or email." });
  if (lead.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) return json(400, { error: "That email doesn't look right." });

  console.log("sable business lead", JSON.stringify(lead));
  let delivered = false;
  if (process.env.RESEND_API_KEY && process.env.SABLE_FROM_EMAIL) {
    try {
      await sendEmail({
        to: ALERT_TO(),
        subject: `SABLE check request · ${lead.business}`,
        html: alertEmail("business check request", { Name: lead.name, Business: lead.business, Type: lead.type, Phone: lead.phone, Email: lead.email, "What eats their day": lead.pain }),
      });
      delivered = true;
    } catch (err) { console.error(err); }
  }
  return json(200, { ok: true, delivered });
}

// Messages from sable.estate/support. The page only says "Got it" when delivered is true.
async function support(b) {
  const m = { name: clean(b.name, 80), contact: clean(b.contact, 120), message: String(b.message || "").trim().slice(0, 2000) };
  const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.contact);
  if (!m.name || !m.message) return json(400, { error: "Add your name and a message." });
  if (!email && m.contact.replace(/\D/g, "").length < 10) return json(400, { error: "Check your email or phone number so we can reach you." });
  let delivered = false;
  if (process.env.RESEND_API_KEY && process.env.SABLE_FROM_EMAIL) {
    try {
      await sendEmail({ to: ALERT_TO(), subject: `Sable support · ${m.name}`, html: alertEmail("support message", { Name: m.name, "Reach them at": m.contact, Message: m.message }) });
      delivered = true;
    } catch (err) { console.error("support message not delivered", err); }
  }
  return json(200, { ok: true, delivered });
}
