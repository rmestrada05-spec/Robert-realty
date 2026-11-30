// Called by the onboarding page right after a member submits. Emails Robert the details so their kit gets built.
import { json, db, sendEmail, alertEmail, ALERT_TO } from "./_sable.js";

export async function POST(request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "auth" });
  const u = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!u.ok) return json(401, { error: "auth" });
  const user = await u.json();
  try {
    const rows = await db(`onboarding?user_id=eq.${user.id}&select=license_name,license_accepted_at,answers,alerted_at`);
    const o = rows[0];
    if (!o) return json(404, { error: "no onboarding" });
    if (o.alerted_at) return json(200, { ok: true, duplicate: true });
    const a = o.answers || {};
    const terr = await db(`territory_assignments?user_id=eq.${user.id}&select=territories(state,county)`);
    const t = terr[0]?.territories;
    await sendEmail({
      to: ALERT_TO(),
      subject: `New Sable member · ${o.license_name}`,
      html: alertEmail("new member onboarded", {
        Name: o.license_name, Email: user.email, Phone: a.phone_number,
        Licensed: a.licensed ? `yes · ${a.lic_state || ""} ${a.lic_number || ""} · ${a.brokerage || ""}` : "no",
        County: t ? `${t.county}, ${t.state}` : "not assigned yet",
        Look: a.brand ? [a.brand.name, a.brand.font, a.brand.ink, a.brand.accent].filter(Boolean).join(" · ") : "", "Signed license": `${a.license_version || ""} · ${o.license_accepted_at}`,
        Photos: [a.photo, ...(a.photos || [])].filter(Boolean).length + " in storage/headshots",
      }),
    });
    await db(`onboarding?user_id=eq.${user.id}`, { method: "PATCH", body: { alerted_at: new Date().toISOString() } });
    return json(200, { ok: true });
  } catch (err) {
    console.error(err);
    return json(500, { error: "server" });
  }
}
