// "Is my county open?" + interest list. Saves the lead and emails Robert.
// Uses the service key server-side; the territories table stays private.
import { json, db, sendEmail, normalizeEmail, alertEmail, ALERT_TO } from "./_sable.js";

const clean = (v, n = 80) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);

export async function POST(request) {
  let b = {};
  try { b = await request.json(); } catch {}
  if (b.website) return json(200, { ok: true }); // honeypot
  const state = clean(b.state, 2).toUpperCase();
  const county = clean(b.county, 60).replace(/\s+county$/i, "");
  const email = normalizeEmail(b.email);
  const phone = clean(b.phone, 30);
  if (!/^[A-Z]{2}$/.test(state) || !county) return json(400, { error: "county and state" });
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: "email" });

  let status = "unknown";
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const t = await db(`territories?state=eq.${state}&county=ilike.${encodeURIComponent(county)}&active=eq.true&select=id,capacity`);
      if (t.length) {
        const taken = await db(`territory_assignments?territory_id=eq.${t[0].id}&select=user_id`);
        status = taken.length < t[0].capacity ? "open" : "taken";
      }
      if (email || phone) await db("sable_leads", { method: "POST", body: { email: email || null, phone: phone || null, state, county, status } });
    } catch (err) { console.error(err); }
  }
  if ((email || phone) && process.env.RESEND_API_KEY) {
    try {
      await sendEmail({ to: ALERT_TO(), subject: `Sable lead · ${county}, ${state}`, html: alertEmail("new lead", { County: `${county}, ${state}`, Status: status, Email: email, Phone: phone }) });
    } catch (err) { console.error(err); }
  }
  return json(200, { status });
}
