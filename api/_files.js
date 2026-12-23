// Closing files: checks and applies one change at a time. Reading is done by the desk through Supabase.
import { db, json } from "./_sable.js";
import { KEYS, today } from "../public/sable/desk/closings.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v) => DATE.test(v) && !isNaN(Date.parse(v)) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
const text = (n) => (v) => String(v ?? "").trim().slice(0, n) || null;
const money = (v) => { if (v === "" || v == null) return null; const n = Number(String(v).replace(/[$,\s]/g, "")); if (!isFinite(n) || n < 0) throw new Error("That amount isn't a number."); return n; };
const date = (v) => { if (!v) return null; if (!isDate(v)) throw new Error("That date isn't right."); return v; };
const FIELDS = { address: text(200), price: money, earnest: money, binding_on: date, inspection_on: date, resolution_on: date, earnest_on: date, closing_on: date,
  parties: (v) => Object.fromEntries(["lender", "other_agent", "client", "agent", "broker"].map((k) => [k, text(160)(v?.[k])]).filter(([, x]) => x)),
  assigned: (v) => v === true, financed: (v) => v !== false,
  side: (v) => { if (!["buyer", "listing", "both"].includes(v)) throw new Error("Which side is this file?"); return v; },
  title_company: text(120), title_email: text(160), owner: text(60), notes: text(4000),
  status: (v) => { if (!["open", "closed", "dead"].includes(v)) throw new Error("Unknown status."); return v; } };
const REQUIRED = ["address", "binding_on", "closing_on"];

function clean(input) {
  const out = {};
  for (const [k, f] of Object.entries(FIELDS)) if (k in input) out[k] = f(input[k]);
  for (const k of REQUIRED) if (k in out && !out[k]) throw new Error("Address, binding date and closing date are required.");
  return out;
}

export async function saveFile(me, b) {
  const robot = / \(assistant\)$/.test(me.name || ""), now = new Date().toISOString(), by = me.team ? "team" : me.name || "client";
  const mine = (c) => me.team || me.clients.includes(c);
  try {
    if (!b.id) {
      const row = clean(b);
      if (REQUIRED.some((k) => !row[k])) throw new Error("Address, binding date and closing date are required.");
      if (row.closing_on < row.binding_on) throw new Error("Closing is before the binding date.");
      let client = null;
      if (Number.isInteger(b.deal_id)) {
        const [d] = await db(`engine_deals?id=eq.${b.deal_id}&select=id,client_id`);
        if (!d || !mine(d.client_id)) return json(404, { error: "No such deal." });
        client = d.client_id; row.deal_id = d.id;
      } else if (!me.team && me.clients.length === 1) client = me.clients[0];
      else if (/^[0-9a-f-]{36}$/i.test(b.client_id || "") && mine(b.client_id)) client = b.client_id;
      if (!client) return json(400, { error: "Which client is this for?" });
      const [saved] = await db("engine_files", { method: "POST", prefer: "return=representation", body: { ...row, client_id: client, ...(robot ? { items: { _check: text(600)(b.check) || "Opened by an assistant" } } : {}), log: [{ at: now, by, did: "opened" }] } });
      return json(200, { ok: true, file: saved });
    }
    if (!Number.isInteger(b.id)) return json(400, { error: "Need a file id." });
    const [old] = await db(`engine_files?id=eq.${b.id}&select=*`);
    if (!old || !mine(old.client_id)) return json(404, { error: "No such file." });
    const patch = clean(b);
    let did = Object.keys(patch).join(", ");
    if ((patch.closing_on || old.closing_on) < (patch.binding_on || old.binding_on)) throw new Error("Closing is before the binding date.");
    // One step from a tick, or a few at once from a reply someone checked.
    const list = b.step ? [b.step] : Array.isArray(b.steps) ? b.steps.slice(0, 25) : [];
    if (list.length) {
      const items = { ...(old.items || {}) };
      for (const s of list) {
        if (!KEYS.includes(s?.k)) return json(400, { error: "Unknown step." });
        const it = { ...(items[s.k] || {}) };
        if ("done" in s) { if (s.done) it.done = now; else delete it.done; }
        if ("due" in s) { const d = date(s.due); if (d) it.due = d; else delete it.due; if (it.due !== items[s.k]?.due) { delete it.asked; delete it.asks; } }
        if ("waiting" in s) { const w = text(60)(s.waiting); if (w) it.waiting = w; else delete it.waiting; }
        items[s.k] = it;
      }
      patch.items = items;
      did = b.step ? `${b.step.k}: ${"done" in b.step ? (b.step.done ? "done" : "reopened") : "changed"}` : `Marked ${list.length} from a reply${robot && b.proof ? `. ${text(900)(b.proof)}` : ""}`;
    }
    // The bot's message went out, or someone put it off for today.
    if (b.sent) {
      const { id, keys = [], who } = b.sent, items = { ...(old.items || {}) }, name = text(60)(who) || "someone";
      if (typeof id !== "string" || id.length > 80 || !Array.isArray(keys) || keys.some((k) => !KEYS.includes(k))) return json(400, { error: "Unknown message." });
      if (b.sent.skip) { items._skip = { ...(items._skip || {}), [id]: today() }; did = `skipped the message to ${name} for today`; }
      else {
        for (const k of keys) items[k] = { ...(items[k] || {}), asked: now, asks: (items[k]?.asks || 0) + 1 };
        if (["intro", "update"].includes(id)) items._sent = { ...(items._sent || {}), [id]: now };
        did = `sent ${id === "intro" ? "the introduction" : id === "update" ? "the weekly update" : "a message"} to ${name}`;
      }
      patch.items = items;
    }
    // A person says the dates match the contract. An assistant can't clear its own work.
    if (b.checked === true && !robot) { const { _check, ...items } = patch.items || old.items || {}; patch.items = items; did = "checked the dates against the contract"; }
    if (!Object.keys(patch).length) return json(400, { error: "Nothing to change." });
    // Only save over the version we read, so two people ticking boxes at once can't erase each other.
    const [saved] = await db(`engine_files?id=eq.${old.id}&updated_at=eq.${encodeURIComponent(old.updated_at)}`, {
      method: "PATCH", prefer: "return=representation", body: { ...patch, updated_at: now, log: [...(old.log || []), { at: now, by, did }].slice(-200) },
    });
    if (!saved) return json(409, { error: "Someone else just changed this file. Try again." });
    return json(200, { ok: true, file: saved });
  } catch (e) {
    if (/^db /.test(e.message)) { console.error("files", e.message); return json(500, { error: "Closings isn't set up yet." }); }
    return json(400, { error: e.message });
  }
}

// How a company runs: what they use, who approves. Never passwords or keys.
const SETUP = ["email", "files", "phone", "calendar", "crm", "volume", "approver", "escalate", "broker", "mls", "clients", "pays", "review", "signer", "title", "sellers", "notes"];
export async function saveSetup(me, input) {
  if (me.team || me.clients.length !== 1) return json(400, { error: "Open this from the company's own home." });
  const setup = {};
  for (const k of SETUP) if (input?.[k]) setup[k] = String(input[k]).trim().slice(0, k === "notes" ? 1500 : 160);
  try {
    const [row] = await db(`engine_clients?id=eq.${me.clients[0]}`, { method: "PATCH", prefer: "return=representation", body: { setup: { ...setup, saved_at: new Date().toISOString() } } });
    return json(200, { ok: true, setup: row.setup });
  } catch (e) { console.error("setup", e.message); return json(500, { error: "Setup isn't turned on yet." }); }
}
