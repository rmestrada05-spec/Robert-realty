// Sable engine analyst. Runs once per new deal, never on a timer.
// Claude reads the post, pulls comps when it has an address, and files one grade.
// The real instructions and every client's buy box live in Supabase (engine_config, engine_clients), not in this public repo.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY,
//      optional SABLE_ENGINE_MODEL, RENTCAST_API_KEY, QUO_API_KEY + QUO_FROM, RESEND_API_KEY + SABLE_FROM_EMAIL.
import { db, sendEmail, esc } from "./_sable.js";
import { shouldAlert } from "./_updates.js";

const MODEL = () => process.env.SABLE_ENGINE_MODEL || "claude-sonnet-5-5";
const KEY = () => process.env.ANTHROPIC_API_KEY || process.env.Anthropicapikey;
// Who grades. "assistant": deals wait in line and the company's own assistant grades them through its link (no API bill).
// Set SABLE_GRADER=api in Vercel, with credits on the account, to go back to grading each deal the moment it lands.
export const selfGrading = () => process.env.SABLE_GRADER === "api";
const BUCKETS = ["buy", "negotiate", "inquire", "nuance", "pass"];

// Generic fallback. The private version in engine_config.analyst_prompt replaces it.
const FALLBACK = `You are the analyst for a cash home buyer. You read one deal post and grade it against the buyer's box.
Buckets: buy (fits every rule at the asking price with the spread there), negotiate (fits, price too high: give the number it needs),
inquire (missing facts, or the wholesale spread looks fat: list the questions), nuance (breaks a rule but has a real angle a person should judge),
pass (fails the box: say which rule). Never invent comps or facts. If comps are thin, say so and lower confidence.`;

const TOOLS = [
  {
    name: "get_comps",
    description: "Value estimate, nearby sold comps and the property record for a full street address. Call once you know the address.",
    input_schema: { type: "object", properties: { address: { type: "string", description: "Street, city, state zip" } }, required: ["address"] },
  },
  {
    name: "file_grade",
    description: "File the final grade. Call exactly once, last.",
    input_schema: {
      type: "object",
      properties: {
        bucket: { type: "string", enum: BUCKETS },
        headline: { type: "string", description: "Under 70 chars, e.g. '3/2 brick ranch, Inglewood, $40K spread'" },
        reason: { type: "string", description: "One line: why this bucket" },
        address: { type: "string" }, city: { type: "string" }, state: { type: "string" }, zip: { type: "string" },
        asking: { type: "number" }, arv: { type: "number" }, repairs: { type: "number" },
        mao: { type: "number", description: "Max offer under the buyer's box" },
        spread: { type: "number", description: "MAO minus asking (negative = over)" },
        target_price: { type: "number", description: "Negotiate only: the price that makes it work" },
        year_built: { type: "integer" }, beds: { type: "number" }, baths: { type: "number" }, sqft: { type: "integer" },
        flags: { type: "array", items: { type: "string" }, description: "Deal-killers or angles hit, short tags" },
        questions: { type: "array", items: { type: "string" }, description: "What to ask the wholesaler" },
        confidence: { type: "string", enum: ["high", "medium", "low"] },
        workup: { type: "string", description: "The full read: numbers, comps used, risks, next step. Plain text." },
        comps_used: {
          type: "array", description: "The sold comps (or value estimates) you actually used, with where you found each",
          items: { type: "object", properties: { address: { type: "string" }, price: { type: "number" }, date: { type: "string" }, sqft: { type: "number" }, source: { type: "string" } }, required: ["address", "price"] },
        },
      },
      required: ["bucket", "headline", "reason", "confidence", "workup"],
    },
  },
];

async function rentcast(address) {
  if (!process.env.RENTCAST_API_KEY) return { note: "No comps provider connected yet. Grade from the post and say comps are unverified." };
  const u = new URL("https://api.rentcast.io/v1/avm/value");
  u.searchParams.set("address", address);
  u.searchParams.set("compCount", "8");
  const r = await fetch(u, { headers: { "X-Api-Key": process.env.RENTCAST_API_KEY, accept: "application/json" } });
  if (!r.ok) return { error: `comps lookup failed (${r.status})` };
  const d = await r.json();
  return {
    value: d.price, low: d.priceRangeLow, high: d.priceRangeHigh,
    subject: d.subjectProperty && (({ formattedAddress, yearBuilt, squareFootage, bedrooms, bathrooms, lotSize, lastSalePrice, lastSaleDate, propertyType }) =>
      ({ formattedAddress, yearBuilt, squareFootage, bedrooms, bathrooms, lotSize, lastSalePrice, lastSaleDate, propertyType }))(d.subjectProperty),
    comps: (d.comparables || []).slice(0, 8).map((c) => ({
      address: c.formattedAddress, price: c.price, sqft: c.squareFootage, beds: c.bedrooms, baths: c.bathrooms,
      year: c.yearBuilt, miles: c.distance, days_old: c.daysOld, status: c.status,
    })),
  };
}

// Live web research (Anthropic's server-side search) so a deal gets real comps even without a comps feed.
const WEB = { type: "web_search_20250305", name: "web_search", max_uses: 4 };
let webOn = process.env.SABLE_WEB_SEARCH !== "off";

async function claude(system, messages) {
  const call = (tools) => fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL(), max_tokens: 4000, system, messages, tools }),
  });
  let r = await call(webOn ? [...TOOLS, WEB] : TOOLS);
  let d = await r.json();
  if (!r.ok && webOn && /web_search/i.test(JSON.stringify(d))) { // search not enabled on this account: carry on without it
    webOn = false;
    r = await call(TOOLS); d = await r.json();
  }
  if (!r.ok) throw new Error(`model ${r.status} ${JSON.stringify(d).slice(0, 300)}`);
  return d;
}

let promptCache = { at: 0, text: "" };
async function analystPrompt() {
  if (Date.now() - promptCache.at < 5 * 60 * 1000 && promptCache.text) return promptCache.text;
  try {
    const rows = await db("engine_config?key=eq.analyst_prompt&select=value");
    promptCache = { at: Date.now(), text: rows?.[0]?.value || FALLBACK };
  } catch { promptCache = { at: Date.now(), text: FALLBACK }; }
  return promptCache.text;
}

const num = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v) : null);

// First pass: a fast, cheap read of area and deal type, so full research only runs on deals that could fit.
const TRIAGE_MODEL = () => process.env.SABLE_TRIAGE_MODEL || "claude-haiku-5-5";
async function triage(deal, client) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: TRIAGE_MODEL(), max_tokens: 300,
      system: `You screen one real estate post for a cash buyer. Reply with JSON only, no other text:
{"in_area": true|false|null, "town": "", "county": "", "kind": "wholesale"|"retail_listing"|"not_a_property", "address": "", "asking": number|null, "headline": "under 70 chars"}
in_area: true if the property is inside the buyer's territory below. Work out the county from the town or neighborhood: if the territory lists counties and the property sits in any other county, in_area is false. false also when the post clearly places it outside; null only if no location at all is stated.
kind: wholesale = off-market, assignment, investor deal, FSBO; retail_listing = an agent's MLS listing; not_a_property = buyer requests, "we buy houses" ads, rentals for rent, chatter.
BUYER'S TERRITORY: ${JSON.stringify(client.buy_box?.territory || {})}`,
      messages: [{ role: "user", content: deal.raw.slice(0, 4000) }],
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`triage ${r.status}`);
  const text = (d.content || []).map((c) => c.text || "").join("");
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

// Grade one deal row for one client. Writes the result back; the desk updates live.
export async function scoreDeal(deal, client) {
  if (!selfGrading()) return deal; // stays in line for the assistant
  const t0 = Date.now();
  const t = await triage(deal, client).catch(() => null);
  // Same deal cross-posted to several groups with different wording: keep the first, mark the rest.
  // An update to a known deal is never its own duplicate.
  if (!deal.updates?.length && t?.asking && (t.town || t.address)) {
    const since = new Date(Date.now() - 3 * 864e5).toISOString();
    const near = await db(`engine_deals?client_id=eq.${client.id}&id=neq.${deal.id}&status=eq.scored&received_at=gt.${since}&asking=eq.${Math.round(t.asking)}&select=id,city,address,flags&order=id.asc&limit=10`).catch(() => []);
    const town = String(t.town || "").toLowerCase().split(",")[0].trim();
    const addr = String(t.address || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10);
    const twin = near.find((r) => !(r.flags || []).includes("duplicate") && (
      (town && String(r.city || "").toLowerCase().includes(town)) ||
      (addr.length > 4 && String(r.address || "").toLowerCase().replace(/[^a-z0-9]/g, "").startsWith(addr))));
    if (twin) {
      const [saved] = await db(`engine_deals?id=eq.${deal.id}`, {
        method: "PATCH", prefer: "return=representation",
        body: { status: "scored", bucket: "pass", confidence: "high", headline: String(t.headline || "").slice(0, 120) || null,
          reason: `Same deal as #${twin.id}, cross-posted.`, city: t.town || null, address: t.address || null, asking: num(t.asking),
          flags: ["duplicate"], workup: { text: `Duplicate of deal #${twin.id}.`, triage: t }, scored_at: new Date().toISOString(), score_ms: Date.now() - t0 },
      });
      return saved;
    }
  }
  if (t && (t.in_area === false || t.kind === "not_a_property")) {
    const out = t.in_area === false;
    const [saved] = await db(`engine_deals?id=eq.${deal.id}`, {
      method: "PATCH", prefer: "return=representation",
      body: {
        status: "scored", bucket: "pass", confidence: "high",
        headline: String(t.headline || "").slice(0, 120) || null,
        reason: out ? `Out of ${client.name}${/s$/i.test(client.name) ? "'" : "'s"} area${t.town ? ` (${t.town}${t.county ? ", " + t.county : ""})` : ""}.` : "Not a property for sale.",
        address: t.address || null, city: t.town || null, asking: num(t.asking),
        flags: [out ? "out of area" : "not a property", ...(t.kind === "retail_listing" ? ["retail listing"] : [])],
        workup: { text: "Screened out on the first pass, before full research.", triage: t, model: TRIAGE_MODEL() },
        scored_at: new Date().toISOString(), score_ms: Date.now() - t0,
      },
    });
    return saved;
  }
  const system = `${await analystPrompt()}

BUYER: ${client.name}
BUYER'S BOX (JSON, their rules, follow exactly):
${JSON.stringify(client.buy_box)}

Today is ${new Date().toISOString().slice(0, 10)}.${t?.kind === "retail_listing" ? "\nFirst-pass note: this looks like an agent's retail MLS listing, not off-market. Say so in flags and judge it on the numbers." : ""}
HOW TO WORK
1. If there is an address, call get_comps once.
2. If get_comps has no provider or comes back thin, research it yourself with web_search: the property's own page (Zillow, Redfin, Realtor.com, county records) for beds/baths/sqft/year/last sale, and 3-6 recent SOLD homes nearby of similar size and age for ARV. Search sold prices, not list prices. No address: search the street/neighborhood the post names.
3. Always run the full math: ARV (from the comps you found, with $/sqft), repairs (estimate from the condition described, by line item), MAO from the buyer's box, spread vs asking. A grade without numbers is not acceptable when numbers can be found.
4. Put every comp you used in comps_used with its source. Never invent a sale; if you couldn't verify one, leave it out and lower confidence.
5. Then call file_grade once.`;
  const messages = [{ role: "user", content: `Source: ${deal.source}${deal.source_url ? ` (${deal.source_url})` : ""}\n\nDEAL POST:\n${deal.raw.slice(0, 12000)}` }];
  let comps = null;
  try {
    for (let step = 0; step < 8; step++) {
      const res = await claude(system, messages);
      messages.push({ role: "assistant", content: res.content });
      if (res.stop_reason === "pause_turn") continue; // long web research: let it keep going
      const calls = res.content.filter((c) => c.type === "tool_use");
      const grade = calls.find((c) => c.name === "file_grade");
      if (grade) {
        const g = grade.input;
        const row = {
          status: "scored", bucket: BUCKETS.includes(g.bucket) ? g.bucket : "nuance",
          headline: String(g.headline || "").slice(0, 120), reason: g.reason || null,
          address: g.address || null, city: g.city || null, state: g.state || null, zip: g.zip || null,
          asking: num(g.asking), arv: num(g.arv), repairs: num(g.repairs), mao: num(g.mao), spread: num(g.spread),
          target_price: num(g.target_price), year_built: num(g.year_built), beds: g.beds ?? null, baths: g.baths ?? null, sqft: num(g.sqft),
          flags: (g.flags || []).slice(0, 12), questions: (g.questions || []).slice(0, 8), confidence: g.confidence || "low",
          workup: { text: g.workup || "", model: MODEL() },
          comps: comps?.comps?.length ? comps : (g.comps_used?.length ? { source: "web", comps: g.comps_used.slice(0, 8).map((c) => ({ address: c.address, price: c.price, sqft: c.sqft ?? null, date: c.date || null, source: c.source || null })) } : comps),
          scored_at: new Date().toISOString(), score_ms: Date.now() - t0,
        };
        const [saved] = await db(`engine_deals?id=eq.${deal.id}`, { method: "PATCH", body: row, prefer: "return=representation" });
        await alert(saved, client).catch((e) => console.error("alert", e.message));
        return saved;
      }
      if (!calls.length) { // answered in text instead of filing: nudge it to file
        messages.push({ role: "user", content: "File your grade now with the file_grade tool. No other text." });
        continue;
      }
      const results = [];
      for (const c of calls) {
        let out = { error: "unknown tool" };
        if (c.name === "get_comps") { out = await rentcast(String(c.input.address || "")); comps = out; }
        results.push({ type: "tool_result", tool_use_id: c.id, content: JSON.stringify(out) });
      }
      messages.push({ role: "user", content: results });
    }
    throw new Error("analyst never filed a grade");
  } catch (e) {
    await db(`engine_deals?id=eq.${deal.id}`, { method: "PATCH", body: { status: "error", error: String(e.message).slice(0, 500), score_ms: Date.now() - t0 } });
    throw e;
  }
}

const money = (n) => (n == null ? "?" : "$" + Math.round(n / 1000) + "K");

// ─── Grading by an assistant: hand over a short list, take the grades back ───
export const PER_VISIT = 6, PER_DAY = 18; // keeps one person's plan from being eaten by deals
const dayAgo = () => new Date(Date.now() - 864e5).toISOString();
async function gradedToday(id) { return (await db(`engine_deals?client_id=eq.${id}&scored_at=gt.${dayAgo()}&workup->>model=eq.assistant&select=id&limit=${PER_DAY}`)).length; }
const facts = (t) => (/\$\s?\d|\b\d{2,3}k\b/i.test(t) ? 2 : 0) + (/\b\d{2,5}\s+[A-Z][a-z]+/.test(t) ? 1 : 0) + (/\barv\b/i.test(t) ? 1 : 0);
// Far from Nashville (Memphis, Jackson, Chattanooga, Knoxville, Tri-Cities). Still a deal, but it waits behind the closer ones.
const FAR_ZIP = /\b(?:TN|Tennessee)\.?,?\s+(?:37[46-9]\d\d|38[0-3]\d\d|373(?:0[23789]|1[0-27]|2[01-359]|3[1-3678]|4[137]|5[0134]|6[1-49]|7[03479]|8[0145]|9[167]))\b/i;
const FAR_TOWN = /\b(?:memphis|knoxville|chattanooga)\b|\b(?:millington|germantown|collierville|bartlett|cordova|arlington|lakeland|covington|jackson|parsons|dyersburg|union city|savannah|cleveland|ooltewah|hixson|soddy.daisy|east ridge|dayton|athens|madisonville|sweetwater|maryville|alcoa|oak ridge|lenoir city|sevierville|pigeon forge|gatlinburg|dandridge|newport|morristown|jefferson city|rogersville|greeneville|johnson city|jonesborough|kingsport|blountville|bristol|elizabethton|maynardville|tazewell|harrogate|jellico|la ?follette),?\s+(?:TN|Tennessee)\b/i;
export const isFar = (t) => FAR_ZIP.test(t) || (FAR_TOWN.test(t) && !/\bnashville\b/i.test(t));
export async function dealsWaiting(client) {
  const left = Math.min(PER_VISIT, PER_DAY - await gradedToday(client.id)); if (left <= 0) return { deals: [], note: "That's the limit for today. Stop here." };
  const rows = await db(`engine_deals?client_id=eq.${client.id}&status=eq.scoring&received_at=gt.${new Date(Date.now() - 3 * 864e5).toISOString()}&select=id,source,raw,posted_at,received_at&order=received_at.desc&limit=60`);
  const pick = rows.sort((a, b) => isFar(a.raw) - isFar(b.raw) || facts(b.raw) - facts(a.raw)).slice(0, left); // close to Nashville first, then the ones with real numbers
  if (!pick.length) return { deals: [], note: "Nothing is waiting. Stop here." };
  return { how_to_grade: (await analystPrompt()).slice(0, 6000), buyers_box: client.buy_box, deals: pick.map((d) => ({ deal: d.id, ...(isFar(d.raw) ? { far_from_nashville: true } : {}), posted: d.posted_at || d.received_at, post: d.raw.slice(0, d.source === "email" ? 9000 : 2500) })), still_waiting: rows.length - pick.length };
}
export async function fileGrades(client, list) {
  const out = [], day = PER_DAY - await gradedToday(client.id), str = (v, n) => (v == null ? null : String(v).slice(0, n)), arr = (v, n) => (Array.isArray(v) ? v : []).slice(0, n).map((x) => String(x).slice(0, 160));
  for (const g of list.slice(0, Math.max(0, Math.min(PER_VISIT, day)))) {
    if (!Number.isInteger(g?.deal) || !BUCKETS.includes(g.grade) || !g.headline || !g.reason) { out.push({ deal: g?.deal ?? null, error: "Needs the deal number, a grade, a headline and a reason." }); continue; }
    const asking = num(g.asking), mao = num(g.max_offer);
    if (["buy", "negotiate"].includes(g.grade) && (asking == null || mao == null)) { out.push({ deal: g.deal, error: "Buy and negotiate need the asking price and the max offer. If one is missing, it's inquire." }); continue; }
    if (g.grade === "buy" && asking > mao) { out.push({ deal: g.deal, error: "Asking is above the max offer, so it can't be a buy." }); continue; }
    // Only a deal of this company that is still waiting, so nothing already graded gets written over.
    const [saved] = await db(`engine_deals?id=eq.${g.deal}&client_id=eq.${client.id}&status=eq.scoring`, { method: "PATCH", prefer: "return=representation", body: {
      status: "scored", bucket: g.grade, headline: str(g.headline, 120), reason: str(g.reason, 400), address: str(g.address, 200), city: str(g.city, 80), state: str(g.state, 20), zip: str(g.zip, 10),
      asking, arv: num(g.arv), repairs: num(g.repairs), mao, spread: asking != null && mao != null ? mao - asking : null, target_price: g.grade === "negotiate" ? mao : null,
      flags: arr(g.flags, 12), questions: arr(g.questions, 8), confidence: ["high", "medium", "low"].includes(g.confidence) ? g.confidence : "low", workup: { text: str(g.notes, 4000) || "", model: "assistant" }, error: null, scored_at: new Date().toISOString() } });
    if (!saved) { out.push({ deal: g.deal, error: "Not waiting for a grade." }); continue; }
    await alert(saved, client).catch((e) => console.error("alert", e.message)); out.push({ deal: g.deal, saved: true });
  }
  return { results: out, note: "Stop here until the next visit." };
}

// Text + email the client's people when a deal lands in a bucket they care about.
async function alert(d, client) {
  if (!d || !client.alert_buckets?.includes(d.bucket) || d.alerted_at || !shouldAlert(d)) return;
  const label = { buy: "BUY", negotiate: "NEGOTIATE", inquire: "INQUIRE" }[d.bucket] || d.bucket.toUpperCase();
  const line2 = d.bucket === "negotiate" && d.target_price ? `Needs ${money(d.target_price)} (asking ${money(d.asking)})` : `Ask ${money(d.asking)} · MAO ${money(d.mao)} · ARV ${money(d.arv)}`;
  const text = `sable · ${label}\n${d.headline}\n${line2}\n${d.reason || ""}\nhttps://sable.estate/desk#${d.id}`;
  const jobs = [];
  if (process.env.QUO_API_KEY && process.env.QUO_FROM && client.alert_phones?.length) {
    jobs.push(fetch("https://api.openphone.com/v1/messages", {
      method: "POST",
      headers: { Authorization: process.env.QUO_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ content: text.slice(0, 1500), from: process.env.QUO_FROM, to: client.alert_phones }),
    }).then((r) => { if (!r.ok) throw new Error("quo " + r.status); }));
  }
  if (process.env.RESEND_API_KEY && client.alert_emails?.length) {
    jobs.push(sendEmail({
      to: client.alert_emails, subject: `sable · ${label} · ${d.headline}`,
      html: `<div style="font-family:Inter,Helvetica,Arial,sans-serif;max-width:520px;padding:24px;color:#48453d"><div style="font-weight:200;font-size:22px;letter-spacing:-.03em;color:#14130f">sable · ${esc(label)}</div><p style="font-size:16px;color:#14130f">${esc(d.headline)}</p><p>${esc(line2)}</p><p>${esc(d.reason || "")}</p><a href="https://sable.estate/desk#${d.id}" style="display:inline-block;background:#14130f;color:#f4f3ef;text-decoration:none;padding:12px 22px;font-size:14px">Open on the desk</a></div>`,
    }));
  }
  if (!jobs.length) return;
  await Promise.allSettled(jobs);
  await db(`engine_deals?id=eq.${d.id}`, { method: "PATCH", body: { alerted_at: new Date().toISOString() } });
}
