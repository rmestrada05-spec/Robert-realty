// SABLE realty: "Start my 3 weeks" requests from the sable.estate homepage.
// Texts Robert through Quo (formerly OpenPhone) when QUO_API_KEY is set; always logs to Vercel so nothing is lost.
// Env: QUO_API_KEY (required to text), QUO_FROM (default Robert's Quo line), SABLE_ALERT_PHONE (default Robert's cell).
import { json, normalizeEmail } from "./_sable.js";

const clean = (v, n = 120) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
const FROM = () => process.env.QUO_FROM || "+16292473320";
const TO = () => process.env.SABLE_ALERT_PHONE || "+16617139667";

function e164(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d.startsWith("1")) return "+" + d;
  return "";
}
function pretty(p) {
  const d = p.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p;
}

export async function POST(request) {
  let b = {};
  try { b = await request.json(); } catch {}
  if (b.website) return json(200, { ok: true, delivered: true }); // honeypot
  const lead = {
    name: clean(b.name, 80),
    company: clean(b.company, 120),
    phone: clean(b.phone, 30),
    email: normalizeEmail(b.email),
    markets: clean(b.markets, 200),
  };
  if (!lead.name || !lead.phone || !lead.markets) return json(400, { error: "Add your name, phone and where you buy." });
  const phone = e164(lead.phone);
  if (!phone) return json(400, { error: "That phone number doesn't look right." });
  if (lead.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) return json(400, { error: "That email doesn't look right." });

  console.log("sable realty lead", JSON.stringify({ ...lead, phone }));

  const when = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
  const text = [
    "SABLE · new 3-week start",
    "",
    `Name: ${lead.name}`,
    lead.company ? `Company: ${lead.company}` : null,
    `Phone: ${pretty(phone)}`,
    `Buys in: ${lead.markets}`,
    lead.email ? `Email: ${lead.email}` : null,
    "",
    `sable.estate · ${when} CT`,
  ].filter((l) => l !== null).join("\n").slice(0, 1500);

  let delivered = false;
  if (process.env.QUO_API_KEY) {
    try {
      const r = await fetch("https://api.openphone.com/v1/messages", {
        method: "POST",
        headers: { Authorization: process.env.QUO_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ content: text, from: FROM(), to: [TO()] }),
      });
      delivered = r.ok;
      if (!r.ok) console.error("quo send failed", r.status, await r.text());
    } catch (err) { console.error("quo send error", err); }
  } else {
    console.warn("QUO_API_KEY not set; lead logged only");
  }
  return json(200, { ok: true, delivered });
}
