// Desk API (one function to stay under the Hobby plan limit).
// GET  → public browser config (Supabase URL + anon key from Vercel env; never the service key).
// POST → member access code → a desk session for that one client.
// The code is checked here (hashed in Supabase), never in the page. 10 wrong tries per IP per hour, then locked.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_JWT_SECRET (Supabase → Settings → API → JWT secret).
import crypto from "node:crypto";
import { db, json, sha256 } from "./_sable.js";

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
function sign(payload) {
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64(payload);
  const sig = crypto.createHmac("sha256", process.env.SUPABASE_JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export async function POST(request) {
  if (!process.env.SUPABASE_JWT_SECRET) return json(503, { error: "Desk isn't connected yet." });
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const since = new Date(Date.now() - 3600e3).toISOString();
  const fails = await db(`engine_code_attempts?ip=eq.${encodeURIComponent(ip)}&ok=eq.false&at=gte.${since}&select=id`);
  if (fails.length >= 10) return json(429, { error: "Too many tries. Wait an hour or email team@sable.estate." });

  let code = "";
  try { code = String((await request.json()).code || "").trim(); } catch {}
  const rows = code ? await db(`engine_clients?access_code_hash=eq.${sha256(code)}&active=eq.true&select=id,name,slug`) : [];
  await db("engine_code_attempts", { method: "POST", body: { ip, ok: !!rows.length } });
  if (!rows.length) { await new Promise((r) => setTimeout(r, 600)); return json(401, { error: "That code didn't work." }); }

  const c = rows[0], now = Math.floor(Date.now() / 1000);
  const token = sign({ aud: "authenticated", role: "authenticated", sub: crypto.randomUUID(), sable_client: c.id, iat: now, exp: now + 12 * 3600 });
  return json(200, { token, client: { name: c.name, slug: c.slug }, expires: (now + 12 * 3600) * 1000 });
}

export function GET() {
  const url = process.env.SUPABASE_URL, anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return json(404, { error: "not configured" });
  return new Response(JSON.stringify({ supabaseUrl: url, supabaseAnonKey: anon }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
  });
}
