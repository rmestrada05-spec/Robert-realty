// Sable intake: every deal comes in through this one door.
//   • The 30-second watcher posts here with the worker secret (header x-sable-worker).
//   • A client's forwarded wholesaler emails post here with their intake token (?t=...), via Postmark/Resend inbound.
//   • A person forwarding a Facebook post pastes it in /desk, which posts here as the team.
// The row is written first, so it shows on the desk instantly as "scoring"; the analyst fills it in seconds later.
import crypto from "node:crypto";
import { db, json, sha256 } from "./_sable.js";
import { scoreDeal } from "./_engine.js";

const same = (a, b) => a && b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function teamUser(request) {
  const jwt = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${jwt}` } });
  if (!r.ok) return null;
  const u = await r.json();
  const m = await db(`engine_members?user_id=eq.${u.id}&role=eq.team&select=user_id`);
  return m?.length ? u : null;
}

// Pull a usable deal out of whatever shape arrived (our own JSON, Postmark inbound, Resend inbound).
function normalize(b) {
  if (b.text || b.raw) return { source: b.source || "forward", source_id: b.source_id, url: b.url, posted_at: b.posted_at, text: b.text || b.raw, client: b.client };
  if (b.TextBody || b.HtmlBody) return { source: "email", source_id: b.MessageID, posted_at: b.Date, text: `From: ${b.From}\nSubject: ${b.Subject}\n\n${b.TextBody || b.HtmlBody.replace(/<[^>]+>/g, " ")}` };
  const d = b.data || b;
  if (d.text || d.html) return { source: "email", source_id: d.email_id || d.message_id, posted_at: d.created_at, text: `From: ${d.from}\nSubject: ${d.subject}\n\n${d.text || d.html.replace(/<[^>]+>/g, " ")}` };
  return null;
}

export async function POST(request) {
  const url = new URL(request.url);
  let body;
  try { body = await request.json(); } catch { return json(400, { error: "Send JSON." }); }
  const deal = normalize(body);
  if (!deal?.text || deal.text.trim().length < 40) return json(400, { error: "No deal text." });

  // Who's sending, and which clients get it checked.
  let clients;
  const token = url.searchParams.get("t");
  if (token) {
    clients = await db(`engine_clients?intake_token=eq.${encodeURIComponent(token)}&active=eq.true&select=*`);
    if (!clients?.length) return json(401, { error: "Bad intake link." });
  } else if (same(request.headers.get("x-sable-worker"), process.env.SABLE_WORKER_SECRET) || await teamUser(request)) {
    const filter = deal.client ? `&slug=eq.${encodeURIComponent(deal.client)}` : "";
    clients = await db(`engine_clients?active=eq.true${filter}&select=*`);
  } else {
    return json(401, { error: "Not allowed." });
  }
  if (!clients?.length) return json(200, { ok: true, note: "No active clients." });

  const sourceId = String(deal.source_id || sha256(deal.text.replace(/\s+/g, " ").trim().toLowerCase()).slice(0, 32));
  const rows = await db("engine_deals?on_conflict=client_id,source,source_id", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=representation",
    body: clients.map((c) => ({
      client_id: c.id, source: deal.source, source_id: sourceId, source_url: deal.url || null,
      posted_at: deal.posted_at ? new Date(deal.posted_at).toISOString() : null, raw: deal.text.slice(0, 20000),
    })),
  });
  if (!rows?.length) return json(200, { ok: true, duplicate: true });

  const byId = Object.fromEntries(clients.map((c) => [c.id, c]));
  const results = await Promise.allSettled(rows.map((r) => scoreDeal(r, byId[r.client_id])));
  return json(200, {
    ok: true,
    deals: results.map((x, i) => (x.status === "fulfilled" ? { id: x.value.id, bucket: x.value.bucket, ms: x.value.score_ms } : { id: rows[i].id, error: x.reason?.message })),
  });
}

// Team flips a grade from the desk (the human double-check on Pass and Nuance).
export async function PATCH(request) {
  const u = await teamUser(request);
  if (!u) return json(401, { error: "Team only." });
  let b; try { b = await request.json(); } catch { return json(400, { error: "Send JSON." }); }
  const ok = ["buy", "negotiate", "inquire", "nuance", "pass"];
  if (!Number.isInteger(b.id) || !ok.includes(b.bucket)) return json(400, { error: "Need id and bucket." });
  await db(`engine_deals?id=eq.${b.id}`, {
    method: "PATCH",
    body: { review_bucket: b.bucket, review_note: String(b.note || "").slice(0, 500), reviewed_by: u.id, reviewed_at: new Date().toISOString() },
  });
  return json(200, { ok: true });
}

// Catch-up: grade any deal still "scoring" (an interrupted run, or a row added straight into the database).
// Safe to leave open: it only finishes rows already in the database, 5 at a time.
export async function GET() {
  const cutoff = new Date(Date.now() - 15000).toISOString();
  const rows = await db(`engine_deals?status=eq.scoring&received_at=lt.${cutoff}&order=received_at.asc&limit=5&select=*`);
  if (!rows?.length) return json(200, { ok: true, scored: 0 });
  const ids = [...new Set(rows.map((r) => r.client_id))].join(",");
  const clients = await db(`engine_clients?id=in.(${ids})&select=*`);
  const byId = Object.fromEntries(clients.map((c) => [c.id, c]));
  const results = await Promise.allSettled(rows.map((r) => scoreDeal(r, byId[r.client_id])));
  return json(200, { ok: true, scored: results.filter((x) => x.status === "fulfilled").length, deals: results.map((x, i) => (x.status === "fulfilled" ? { id: x.value.id, bucket: x.value.bucket, ms: x.value.score_ms } : { id: rows[i].id, error: String(x.reason?.message).slice(0, 200) })) });
}
