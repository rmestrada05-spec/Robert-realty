// SABLE ops agent: internal assistant at sable.estate/ops, locked behind AGENT_TEAM_KEY.
// Model-agnostic. Uses an OpenAI-compatible host when AGENT_BASE_URL + AGENT_API_KEY are set
// (e.g. OpenRouter / Together / Fireworks / your own vLLM running Qwen), otherwise Anthropic via ANTHROPIC_API_KEY.
// Env: AGENT_TEAM_KEY, AGENT_BASE_URL, AGENT_API_KEY, AGENT_MODEL (any model id the host serves, e.g. an uncensored Qwen3.6-35B-A3B), ANTHROPIC_API_KEY, AGENT_ANTHROPIC_MODEL.
import { timingSafeEqual } from "node:crypto";
import { json, sendEmail, normalizeEmail, alertEmail, ALERT_TO } from "./_sable.js";

const MAX_TURNS = 40, MAX_CHARS = 8000, MAX_STEPS = 5;

const SYSTEM = `You are SABLE's internal operator assistant, working for the SABLE team (not customers). Today is ${new Date().toISOString().slice(0, 10)}.
SABLE sells done-for-you automation to owner-run local businesses (missed-call text-back, reminders, reviews, invoice and lead follow-up, gym member win-back; from $2,400 setup, ~$400/mo, updates on request)
and a $10K realty automation system for real estate investors ($2K down + $200/mo option). Site: sable.estate (/business, /realty, /gym, /policies).
Be direct and fast. Do the work asked: drafts, scripts, offers, prospect lists, pricing math, plans. Use savings_estimate / gym_estimate for numbers, and fetch_page to read any public website before you talk about it. Never make up facts about a business; read its site first.
Anything meant to go out to a real person or business is a draft for the team to approve; you don't send it.`;

const TOOLS = [
  {
    name: "savings_estimate",
    description: "Estimate yearly value of handing busywork to SABLE. Use when the visitor gives hours of admin per week and/or missed calls per week and average job value.",
    parameters: {
      type: "object",
      properties: {
        hours_per_week: { type: "number", description: "Hours per week spent on calls, scheduling, invoices, follow-ups" },
        missed_calls_per_week: { type: "number" },
        avg_job_value: { type: "number", description: "Average dollars per job or customer" },
      },
    },
  },
  {
    name: "gym_estimate",
    description: "Estimate money a gym keeps by winning back members who stopped showing up.",
    parameters: {
      type: "object",
      properties: {
        monthly_fee: { type: "number", description: "Monthly membership price" },
        saves_per_month: { type: "number", description: "Members kept per month (default 3)" },
        members: { type: "number", description: "Total members, optional" },
      },
      required: ["monthly_fee"],
    },
  },

  {
    name: "fetch_page",
    description: "Open a public web page and return its readable text (first ~12k characters). Use to research a business, read a listing, check a competitor's site or pricing.",
    parameters: { type: "object", properties: { url: { type: "string", description: "Full http(s) URL" } }, required: ["url"] },
  },
];

const clean = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");

async function runTool(name, a, ctx) {
  if (name === "savings_estimate") {
    const out = {};
    const h = Math.max(0, Math.min(80, +a.hours_per_week || 0));
    if (h) { out.hours_back_per_year = Math.round(h * 52); out.time_value_per_year = money(h * 17.7 * 1.35 * 52); out.time_value_basis = "hours × $17.70/hr loaded at 1.35 × 52 weeks"; }
    const c = Math.max(0, Math.min(500, +a.missed_calls_per_week || 0)), j = Math.max(0, Math.min(100000, +a.avg_job_value || 0));
    if (c && j) { out.missed_call_revenue_per_year = money(c * j * 52 * 0.25); out.missed_call_basis = "missed calls × avg job × 52 × 25% that would have booked"; }
    out.sable_starts_at = "$2,400";
    out.note = "Rough estimate, not a promise.";
    return out;
  }
  if (name === "gym_estimate") {
    const fee = Math.max(1, Math.min(1000, +a.monthly_fee || 0)), saves = Math.max(1, Math.min(200, +a.saves_per_month || 3));
    return {
      kept_per_member_per_year: money(fee * 12),
      kept_per_month_of_saves_per_year: money(fee * 12 * saves),
      if_it_runs_all_year: money(fee * 12 * saves * 12) + " of yearly membership value kept (12 months of saves)",
      note: "Rough estimate, not a promise. Assumes saved members stay a year.",
    };
  }
  if (name === "fetch_page") {
    let u; try { u = new URL(String(a.url)); } catch { return { error: "bad url" }; }
    if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(u.hostname) || u.hostname.endsWith(".internal")) return { error: "only public web pages" };
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(u, { signal: ctl.signal, redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (compatible; SableOps/1.0)" } });
      clearTimeout(t);
      const html = (await r.text()).slice(0, 600000);
      const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
      const text = html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
      return { status: r.status, url: r.url, title: title.trim().slice(0, 200), text: text.slice(0, 12000) };
    } catch (e) { return { error: "couldn't load: " + e.message }; }
  }
  if (name === "save_lead") {
    const lead = {
      name: clean(a.name, 80), business: clean(a.business, 120), phone: clean(a.phone, 30),
      email: normalizeEmail(a.email), interest: clean(a.interest, 40), notes: clean(a.notes, 800),
      page: ctx.page,
    };
    if (!lead.name || !lead.business || (!lead.phone && !lead.email)) return { ok: false, error: "Need name, business, and a phone or email." };
    if (lead.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lead.email)) return { ok: false, error: "Email looks wrong; ask them to recheck." };
    if (ctx.savedLead) return { ok: true, note: "Already saved this conversation." };
    ctx.savedLead = true;
    console.log("sable agent lead", JSON.stringify(lead));
    if (process.env.RESEND_API_KEY && process.env.SABLE_FROM_EMAIL) {
      try {
        await sendEmail({
          to: ALERT_TO(), subject: `SABLE chat lead · ${lead.business}`,
          html: alertEmail("lead from the site assistant", { Name: lead.name, Business: lead.business, Interest: lead.interest, Phone: lead.phone, Email: lead.email, Notes: lead.notes, Page: lead.page, Transcript: ctx.transcript }),
        });
      } catch (e) { console.error(e); }
    }
    return { ok: true };
  }
  return { error: "unknown tool" };
}

// ---- model adapters: both return { text, calls:[{id,name,args}] } and keep their own message history ----
async function stepOpenAI(msgs) {
  const base = process.env.AGENT_BASE_URL.replace(/\/$/, "");
  const r = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { authorization: "Bearer " + process.env.AGENT_API_KEY, "content-type": "application/json", "x-title": "SABLE" },
    body: JSON.stringify({
      model: process.env.AGENT_MODEL || "qwen/qwen3.6-35b-a3b",
      messages: msgs, max_tokens: 2000, temperature: 0.5,
      tools: TOOLS.map((t) => ({ type: "function", function: t })),
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error("model " + r.status + " " + JSON.stringify(d).slice(0, 300));
  const m = d.choices?.[0]?.message || {};
  msgs.push({ role: "assistant", content: m.content || "", ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) });
  const calls = (m.tool_calls || []).map((c) => { let args = {}; try { args = JSON.parse(c.function.arguments || "{}"); } catch {} return { id: c.id, name: c.function.name, args }; });
  return { text: (m.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(), calls };
}
const resultsOpenAI = (msgs, res) => res.forEach((x) => msgs.push({ role: "tool", tool_call_id: x.id, content: JSON.stringify(x.out) }));

async function stepAnthropic(msgs) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": (process.env.ANTHROPIC_API_KEY || process.env.Anthropicapikey), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.AGENT_ANTHROPIC_MODEL || "claude-haiku-5-5", max_tokens: 2000, system: SYSTEM, messages: msgs,
      tools: TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error("model " + r.status + " " + JSON.stringify(d).slice(0, 300));
  msgs.push({ role: "assistant", content: d.content });
  return {
    text: (d.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n").trim(),
    calls: (d.content || []).filter((c) => c.type === "tool_use").map((c) => ({ id: c.id, name: c.name, args: c.input || {} })),
  };
}
const resultsAnthropic = (msgs, res) => msgs.push({ role: "user", content: res.map((x) => ({ type: "tool_result", tool_use_id: x.id, content: JSON.stringify(x.out) })) });

// light per-instance rate limit
const hits = new Map();
function limited(ip) {
  const now = Date.now(), w = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  w.push(now); hits.set(ip, w);
  return w.length > 300;
}

export async function POST(request) {
  // Internal only: every call needs the team key.
  const key = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const want = process.env.AGENT_TEAM_KEY || "";
  if (!want || key.length !== want.length || !timingSafeEqual(Buffer.from(key), Buffer.from(want))) return json(401, { reply: "Locked. Enter the team key." });
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  if (limited(ip)) return json(429, { reply: "You've sent a lot of messages. Give it a bit, or email team@sable.estate." });

  let b = {};
  try { b = await request.json(); } catch {}
  const history = (Array.isArray(b.messages) ? b.messages : []).slice(-MAX_TURNS)
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (!history.length || history[history.length - 1].role !== "user") return json(400, { error: "Send messages ending with a user turn." });

  const useOpenAI = !!(process.env.AGENT_BASE_URL && process.env.AGENT_API_KEY);
  if (!useOpenAI && !(process.env.ANTHROPIC_API_KEY || process.env.Anthropicapikey)) return json(503, { reply: "I'm not switched on yet. Email team@sable.estate and a person will help." });

  const ctx = { page: clean(b.page, 80), savedLead: !!b.leadSaved, transcript: history.map((m) => `${m.role}: ${m.content}`).join("\n").slice(-3000) };
  const msgs = useOpenAI ? [{ role: "system", content: SYSTEM }, ...history] : [...history];
  const step = useOpenAI ? stepOpenAI : stepAnthropic, results = useOpenAI ? resultsOpenAI : resultsAnthropic;

  try {
    let text = "";
    for (let i = 0; i < MAX_STEPS; i++) {
      const s = await step(msgs);
      text = s.text || text;
      if (!s.calls.length) break;
      const res = [];
      for (const c of s.calls) res.push({ id: c.id, out: await runTool(c.name, c.args, ctx) });
      results(msgs, res);
    }
    return json(200, { reply: text || "Got it. Anything else you want handled?", leadSaved: ctx.savedLead });
  } catch (err) {
    console.error(err);
    return json(502, { reply: "I hit a snag. Try again, or email team@sable.estate." });
  }
}
