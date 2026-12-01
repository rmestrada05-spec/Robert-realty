// "Is my county open?" + interest list. Saves the lead and emails Robert.
// Uses the service key server-side; the territories table stays private.
// GET ?state=TN -> { taken: [county names] } for the map. POST { county, state, email? } -> { status, county }.
import { json, db, sendEmail, normalizeEmail, alertEmail, ALERT_TO } from "./_sable.js";
import { COUNTIES } from "./_counties.js";

const clean = (v, n = 80) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
const key = (s) => s.toLowerCase().replace(/\b(county|parish|borough|census area|city and borough|municipality)\b/g, "").replace(/^st\.?\s/, "saint ").replace(/[^a-z]/g, "");
const hasDb = () => process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY;

function match(state, county) {
  const list = COUNTIES[state];
  if (!list) return null;
  const k = key(county);
  return list.find((c) => key(c) === k) || null;
}

async function takenIn(state) {
  if (!hasDb()) return [];
  const ts = await db(`territories?state=eq.${state}&active=eq.true&select=id,county,capacity`);
  if (!ts.length) return [];
  const as = await db(`territory_assignments?territory_id=in.(${ts.map((t) => t.id).join(",")})&select=territory_id`);
  const count = {};
  for (const a of as) count[a.territory_id] = (count[a.territory_id] || 0) + 1;
  return ts.filter((t) => (count[t.id] || 0) >= (t.capacity || 1)).map((t) => t.county);
}

export async function GET(request) {
  const state = clean(new URL(request.url).searchParams.get("state"), 2).toUpperCase();
  if (!COUNTIES[state]) return json(400, { error: "state" });
  try {
    const taken = await takenIn(state);
    return new Response(JSON.stringify({ taken }), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60" } });
  } catch (err) { console.error(err); return json(200, { taken: [] }); }
}

export async function POST(request) {
  let b = {};
  try { b = await request.json(); } catch {}
  if (b.website) return json(200, { ok: true }); // honeypot
  const state = clean(b.state, 2).toUpperCase();
  const asked = clean(b.county, 60);
  const email = normalizeEmail(b.email);
  const phone = clean(b.phone, 30);
  if (!COUNTIES[state] || !asked) return json(400, { error: "county and state" });
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: "email" });

  const county = match(state, asked);
  if (!county) return json(200, { status: "nomatch" });

  let status = "open";
  try {
    const taken = await takenIn(state);
    if (taken.some((t) => key(t) === key(county))) status = "taken";
    if ((email || phone) && hasDb()) await db("sable_leads", { method: "POST", body: { email: email || null, phone: phone || null, state, county, status } });
  } catch (err) { console.error(err); }
  if ((email || phone) && process.env.RESEND_API_KEY) {
    try {
      await sendEmail({ to: ALERT_TO(), subject: `Sable lead · ${county}, ${state}`, html: alertEmail("new lead", { County: `${county}, ${state}`, Status: status, Email: email, Phone: phone }) });
    } catch (err) { console.error(err); }
  }
  return json(200, { status, county });
}
