// Sable intake: every deal comes in through this one door.
//   • The 30-second watcher posts here with the worker secret (header x-sable-worker).
//   • A client's forwarded wholesaler emails post here with their intake token (?t=...), via Postmark/Resend inbound.
//   • A person forwarding a Facebook post pastes it in /desk, which posts here as the team.
// The row is written first, so it shows on the desk instantly as "scoring"; the analyst fills it in seconds later.
import crypto from "node:crypto";
import { db, json, sha256 } from "./_sable.js";
import { scoreDeal, selfGrading } from "./_engine.js";
import { parseUpdate, buildPatch } from "./_updates.js";
import { sendDigests } from "./_digest.js";
import { waitUntil } from "@vercel/functions";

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
  clients = (clients || []).filter(buysDeals);
  if (!clients.length) return json(200, { ok: true, note: "No active clients." });

  const hash = sha256(deal.text.replace(/\s+/g, " ").trim().toLowerCase()).slice(0, 32);
  const byId = Object.fromEntries(clients.map((c) => [c.id, c]));
  const u = parseUpdate(deal.text);

  // News about a deal Sable already has: change that deal, don't add another.
  if (u && ["PRICE CHANGE", "NEW INFO", "STATUS CHANGE"].includes(u.type)) {
    const [old] = u.dealId ? await db(`engine_deals?id=eq.${u.dealId}&client_id=in.(${clients.map((c) => c.id).join(",")})&select=*`) : [];
    if (old) {
      if (old.updates?.some((x) => x.hash === hash)) return json(200, { ok: true, duplicate: true, updated: old.id });
      const { patch, regrade } = buildPatch(old, u, hash, deal.url);
      const [row] = await db(`engine_deals?id=eq.${old.id}`, { method: "PATCH", prefer: "return=representation", body: patch });
      if (regrade) waitUntil(scoreDeal(row, byId[row.client_id]).catch((e) => console.error("regrade", e.message)));
      return json(200, { ok: true, updated: old.id, regrading: regrade });
    }
    // Never let "it sold" arrive as a fresh deal.
    if (u.type === "STATUS CHANGE") return json(404, { error: "No deal with that id. Send the right SABLE DEAL ID." });
  }

  const sourceId = String(deal.source_id || hash);
  const rows = await db("engine_deals?on_conflict=client_id,source,source_id", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=representation",
    body: clients.map((c) => ({
      client_id: c.id, source: deal.source, source_id: sourceId, source_url: deal.url || null,
      posted_at: isNaN(new Date(deal.posted_at || NaN)) ? null : new Date(deal.posted_at).toISOString(), raw: deal.text.slice(0, 20000),
      ...(u?.contact ? { contact: u.contact } : {}), ...(u?.status ? { listing_status: u.status } : {}),
    })),
  });
  if (!rows?.length) { // already have it: hand back the id so the sender can link its log
    const had = await db(`engine_deals?client_id=in.(${clients.map((c) => c.id).join(",")})&source=eq.${encodeURIComponent(deal.source)}&source_id=eq.${encodeURIComponent(sourceId)}&select=id`);
    return json(200, { ok: true, duplicate: true, received: had.map((r) => r.id) });
  }

  // Answer right away (senders time out on slow replies), then grade in the background.
  // The deal is already on the desk as "Reading"; the clock retries anything that doesn't finish.
  waitUntil(Promise.allSettled(rows.map((r) => scoreDeal(r, byId[r.client_id]))).then(() => drainBacklog(4)));
  return json(200, { ok: true, received: rows.map((r) => r.id) });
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

// ─── The clock: called every few minutes by the scheduler (GitHub Actions), safe to leave public ───
// 1. Watch: read public deal sources (list kept in engine_config.watch_sources), keep only posts that look
//    like a deal in the buyers' area, and add new ones. No AI is used here.
// 2. Catch-up: grade anything still waiting, and retry grades that failed on a model error (e.g. out of credits).
const UA = "sable-watch/1.0 (team@sable.estate)";
const DEFAULT_AREA = "nashville|tennessee|\\btn\\b|davidson|murfreesboro|smyrna|mt\\.? ?juliet|franklin|brentwood|hendersonville|gallatin|nolensville|antioch|madison|hermitage|donelson|bellevue|green hills";
const DEAL = /\$\s?\d{2,3}(,\d{3}|k)|\barv\b|off.?market|assignment|wholesale|fixer|as.?is|cash buyer|investor special/i;

async function config(key, fallback) {
  try { const r = await db(`engine_config?key=eq.${key}&select=value`); return r?.[0]?.value ?? fallback; } catch { return fallback; }
}

async function readFeed(url) {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/rss+xml, application/atom+xml, application/json, text/xml" } });
  if (!r.ok) throw new Error(`${r.status}`);
  const body = await r.text();
  if (body.trim().startsWith("{")) { // Reddit JSON listing
    return JSON.parse(body).data.children.map(({ data: p }) => ({ id: "reddit:" + p.id, url: "https://reddit.com" + p.permalink, at: new Date(p.created_utc * 1000).toISOString(), text: `${p.title}\n\n${p.selftext || ""}` }));
  }
  return body.split(/<item[\s>]|<entry[\s>]/).slice(1, 40).map((it) => {
    const pick = (t) => (it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || "";
    const link = pick("link") || (it.match(/<link[^>]*href="([^"]+)"/) || [])[1] || "";
    const at = pick("pubDate") || pick("updated") || pick("published");
    return { id: "feed:" + (pick("guid") || pick("id") || link), url: link, at: at && !isNaN(new Date(at)) ? new Date(at).toISOString() : null, text: `${pick("title")}\n\n${pick("description") || pick("content") || pick("summary")}` };
  });
}

async function watch(clients) {
  const sources = String(await config("watch_sources", "")).split(/\s+/).filter((u) => /^https:\/\//.test(u));
  const area = new RegExp(await config("watch_area", DEFAULT_AREA), "i");
  const since = Date.now() - 3 * 864e5; // ignore anything older than 3 days
  const report = { sources: sources.length, read: 0, matched: 0, added: [] , errors: [] };
  for (const src of sources) {
    let items = [];
    try { items = await readFeed(src); } catch (e) { report.errors.push(`${src.slice(0, 60)} ${e.message}`); continue; }
    report.read += items.length;
    for (const it of items) {
      if (it.at && new Date(it.at) < since) continue;
      if (!DEAL.test(it.text) || !area.test(it.text)) continue;
      report.matched++;
      const rows = await db("engine_deals?on_conflict=client_id,source,source_id", {
        method: "POST", prefer: "resolution=ignore-duplicates,return=representation",
        body: clients.map((c) => ({ client_id: c.id, source: it.id.startsWith("reddit") ? "reddit" : "rss", source_id: it.id.slice(0, 200), source_url: it.url || null, posted_at: it.at, raw: it.text.slice(0, 20000) })),
      });
      rows?.forEach((r) => report.added.push(r));
    }
  }
  return report;
}

// Every send also clears a few waiting deals, so the backlog never depends on the scheduler alone.
// Rows are claimed (received_at bumped to now) before grading so two runs never grade the same deal.
async function drainBacklog(n) {
  if (!selfGrading()) return; // the assistant works the line
  const cutoff = new Date(Date.now() - 180000).toISOString();
  const twoDays = new Date(Date.now() - 2 * 864e5).toISOString();
  const waiting = await db(`engine_deals?or=(and(status.eq.scoring,received_at.lt.${cutoff}),and(status.eq.error,error.like.model*,received_at.gt.${twoDays}))&order=received_at.asc&limit=${n}&select=id`).catch(() => []);
  if (!waiting?.length) return;
  const claimed = await db(`engine_deals?id=in.(${waiting.map((r) => r.id).join(",")})&or=(status.eq.error,received_at.lt.${cutoff})`, {
    method: "PATCH", prefer: "return=representation", body: { status: "scoring", received_at: new Date().toISOString() },
  }).catch(() => []);
  if (!claimed?.length) return;
  const ids = [...new Set(claimed.map((r) => r.client_id))].join(",");
  const clients = await db(`engine_clients?id=in.(${ids})&select=*`);
  const byId = Object.fromEntries(clients.map((c) => [c.id, c]));
  await Promise.allSettled(claimed.filter((r) => byId[r.client_id]).map((r) => scoreDeal(r, byId[r.client_id])));
}

// Only companies with monitoring get deals. Coordinator-only companies have files, not a buy box.
function buysDeals(c) { return (c.kind || "buyer") === "buyer"; }

export async function GET() {
  const clients = await db("engine_clients?active=eq.true&select=*");
  if (!clients?.length) return json(200, { ok: true, note: "No active clients." });
  const digests = await sendDigests(clients).catch((e) => { console.error("digest", e.message); return []; });
  const watched = await watch(clients.filter(buysDeals)).catch((e) => ({ error: e.message }));

  if (!selfGrading()) { if (Array.isArray(watched.added)) watched.added = watched.added.map((r) => r.id); return json(200, { ok: true, watched, digests: digests.length, graded: [], note: "Grades come from the assistant." }); }

  const cutoff = new Date(Date.now() - 180000).toISOString(); // leave room for background grades still running
  const twoDays = new Date(Date.now() - 2 * 864e5).toISOString();
  const rows = await db(`engine_deals?or=(and(status.eq.scoring,received_at.lt.${cutoff}),and(status.eq.error,error.like.model*,received_at.gt.${twoDays}))&order=received_at.asc&limit=12&select=*`);
  const byId = Object.fromEntries(clients.map((c) => [c.id, c]));
  const fresh = Array.isArray(watched.added) ? watched.added : [];
  if (Array.isArray(watched.added)) watched.added = fresh.map((r) => r.id);
  const todo = [...fresh, ...(rows || [])].filter((r) => byId[r.client_id]).slice(0, 12);
  const results = await Promise.allSettled(todo.map((r) => scoreDeal(r, byId[r.client_id])));
  return json(200, {
    ok: true, watched, digests: digests.length,
    graded: results.map((x, i) => (x.status === "fulfilled" ? { id: x.value.id, bucket: x.value.bucket, ms: x.value.score_ms } : { id: todo[i].id, error: String(x.reason?.message).slice(0, 160) })),
  });
}
