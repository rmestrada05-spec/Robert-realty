// Desk API (one function to stay under the Hobby plan limit).
// GET  → public browser config (Supabase URL + anon key from Vercel env; never the service key).
// POST → member access code → a desk session for that one client.
// The code is checked here (hashed in Supabase), never in the page. 10 wrong tries per IP per hour (60 across everyone), then locked.
// POST {read} → pull dates out of a contract PDF for a person to check.
// PATCH → what the client did with a deal (pursuing / offered / bought / passed + why) and who has it.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_JWT_SECRET (Supabase → Settings → API → JWT secret).
import crypto from "node:crypto";
import { db, json, sha256 } from "./_sable.js";
import { saveFile, saveSetup } from "./_files.js";
import { readContract, readReply } from "./_reader.js";
import { findPerson, savePeople, stillActive } from "./_people.js";

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
function sign(payload) {
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64(payload);
  const sig = crypto.createHmac("sha256", process.env.SUPABASE_JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export async function POST(request) {
  if (!process.env.SUPABASE_JWT_SECRET) return json(503, { error: "Desk isn't connected yet." });
  let body = {}; try { body = (await request.json()) || {}; } catch {}
  if (body.read) { // a signed contract to read: signed-in people only, nothing is saved
    if (!(await who(request))) return json(401, { error: "Sign in again." });
    return body.read.reply != null ? readReply(body.read) : readContract(body.read);
  }
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const since = new Date(Date.now() - 3600e3).toISOString();
  const fails = await db(`engine_code_attempts?ip=eq.${encodeURIComponent(ip)}&ok=eq.false&at=gte.${since}&select=id`);
  if (fails.length >= 10) return json(429, { error: "Too many tries. Wait an hour or email team@sable.estate." });

  // Codes are short, so also cap wrong tries from everywhere at once. People already in stay in.
  const wide = await db(`engine_code_attempts?ok=eq.false&at=gte.${since}&select=id&limit=60`);
  if (wide.length >= 60) return json(429, { error: "Sign-in is paused for a bit. Email team@sable.estate." });

  const code = String(body.code || "").trim();
  // On a company's own address, only that company's code works.
  const only = /^[a-z0-9-]{1,40}$/.test(body.slug || "") ? `&slug=eq.${body.slug}` : "";
  const rows = code ? await db(`engine_clients?access_code_hash=eq.${sha256(code)}&active=eq.true${only}&select=id,name,slug`) : [];
  const own = rows.length ? null : await findPerson(code, only && body.slug); // or one person's own code
  const c = rows[0] || own?.client;
  await db("engine_code_attempts", { method: "POST", body: { ip, ok: !!c } });
  if (!c) { await new Promise((r) => setTimeout(r, 600)); return json(401, { error: "That code didn't work." }); }

  const now = Math.floor(Date.now() / 1000);
  const token = sign({ aud: "authenticated", role: "authenticated", sub: crypto.randomUUID(), sable_client: c.id, ...(own ? { sable_person: own.person.id, sable_name: own.person.name } : {}), iat: now, exp: now + 12 * 3600 });
  return json(200, { token, client: { name: c.name, slug: c.slug }, person: own?.person.name || null, expires: (now + 12 * 3600) * 1000 });
}

// Who's asking: a member's code session (signed above, one client only) or a signed-in user listed in engine_members.
async function who(request) {
  const jwt = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const [head, body, sig] = jwt.split(".");
  if (!sig) return null;
  if (process.env.SUPABASE_JWT_SECRET) {
    const want = crypto.createHmac("sha256", process.env.SUPABASE_JWT_SECRET).update(`${head}.${body}`).digest();
    const got = Buffer.from(sig, "base64url");
    if (got.length === want.length && crypto.timingSafeEqual(got, want)) {
      const p = JSON.parse(Buffer.from(body, "base64url"));
      if (p.sable_client) {
        if (p.exp <= Date.now() / 1000) return null;
        if (p.sable_person && !(await stillActive(p.sable_person, p.sable_client))) return null; // switched off
        return { clients: [p.sable_client], person: p.sable_person || null, name: p.sable_name || null };
      }
    }
  }
  const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${jwt}` } });
  if (!r.ok) return null;
  const mem = await db(`engine_members?user_id=eq.${(await r.json()).id}&select=role,client_id`);
  if (!mem?.length) return null;
  return { team: mem.some((m) => m.role === "team"), clients: mem.map((m) => m.client_id).filter(Boolean) };
}

export async function PATCH(request) {
  const me = await who(request);
  if (!me) return json(401, { error: "Sign in again." });
  let b; try { b = await request.json(); } catch { return json(400, { error: "Send JSON." }); }
  if (b?.people) return savePeople(me, b.people);
  if (b?.setup) return saveSetup(me, b.setup);
  if (b?.file) return saveFile(me, b.file); // a closing file, not a deal
  if (!Number.isInteger(b?.id)) return json(400, { error: "Need a deal id." });
  const [deal] = await db(`engine_deals?id=eq.${b.id}&select=id,client_id,outcome,owner,outcome_log,bucket,asking`);
  if (!deal || !(me.team || me.clients.includes(deal.client_id))) return json(404, { error: "No such deal." });
  const now = new Date().toISOString(), patch = {};
  if ("outcome" in b) {
    if (b.outcome !== null && !["pursuing", "offered", "bought", "passed"].includes(b.outcome)) return json(400, { error: "Unknown outcome." });
    Object.assign(patch, { outcome: b.outcome, outcome_reason: String(b.reason || "").slice(0, 300) || null, outcome_at: now });
  }
  if ("owner" in b) patch.owner = String(b.owner || "").trim().slice(0, 60) || null;
  if (!Object.keys(patch).length) return json(400, { error: "Nothing to change." });
  // Keep every step with Sable's grade and the price at that moment: this is what it learns from.
  patch.outcome_log = [...(deal.outcome_log || []), { at: now, outcome: patch.outcome, reason: patch.outcome_reason, owner: patch.owner, bucket: deal.bucket, asking: deal.asking, by: me.team ? "team" : me.name || "client" }].slice(-50);
  const [row] = await db(`engine_deals?id=eq.${deal.id}`, { method: "PATCH", prefer: "return=representation", body: patch });
  return json(200, { ok: true, deal: row });
}

export function GET() {
  const url = process.env.SUPABASE_URL, anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return json(404, { error: "not configured" });
  return new Response(JSON.stringify({ supabaseUrl: url, supabaseAnonKey: anon }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
  });
}
