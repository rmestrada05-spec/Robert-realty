// The coordinator bot. Looks at every open file and decides which messages should go out today, one per person.
// It writes them. A person reads and sends them. No secrets here: this file is public.
import { steps, chase, intro, update, today, daysTo } from "./closings.js";

export const WAIT = 2;        // days to give someone before following up
export const CALL_AFTER = 3;  // messages with no answer before it says to pick up the phone
const EMAIL = /[^\s<>,;:()"']+@[^\s<>,;:()"']+\.[a-z]{2,}/ig;
export const emails = (v) => [...new Set((String(v ?? "").match(EMAIL) || []).map((x) => x.replace(/\.$/, "").toLowerCase()))];
const ROLE = { title: "Title", lender: "The lender", other: "The other agent", agent: "Our agent", broker: "The broker", us: "Your team", seller: "The seller's side", client: "The client" };

// Who a step is waiting on, as a role on this file. Null when someone typed a name we can't match to a contact.
export function roles(f, who) {
  const w = String(who || "").toLowerCase().trim(), ours = (side) => f.side === "both" || f.side === side ? ["agent"] : ["other"];
  if (emails(w).length) return [w];
  return { title: ["title"], "earnest holder": ["title"], lender: ["lender"], broker: ["broker"], us: ["us"], wholesaler: ["seller"], agent: ["agent"],
    "buyer's agent": ours("buyer"), "listing agent": ours("listing"), "both agents": f.side === "both" ? ["agent"] : ["agent", "other"] }[w] || null;
}
export function address(f, role) {
  const p = f.parties || {};
  return emails({ title: f.title_email, lender: p.lender, other: p.other_agent, seller: p.other_agent, agent: p.agent, us: p.agent, broker: p.broker, client: p.client }[role] ?? role);
}
const label = (f, role) => ROLE[role] ? (role === "agent" && f.owner ? f.owner : role === "us" && f.owner ? f.owner : ROLE[role]) : role;
const ago = (iso, day) => iso ? -daysTo(today(new Date(iso)), day) : null;
const nice = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

// One file's messages for today, most urgent first.
export function plan(f, setup = {}, day = today()) {
  if (f.status !== "open" || f.items?._check) return []; // held until a person checks an assistant's dates
  const sent = f.items?._sent || {}, off = f.items?._skip || {}, out = [], add = (m) => { if (!(off[m.id] >= day)) out.push({ file: f.id, address: f.address, ...m }); };
  // Day one: introduce the file to everyone on it.
  if (!sent.intro && ago(f.binding_on + "T18:00:00Z", day) <= 10) {
    const to = [...new Set(["title", "lender", "other", "agent"].flatMap((r) => address(f, r)))];
    add({ id: "intro", kind: "intro", who: "Everyone on the file", why: "New file. Tells everyone the dates and who to copy.", to, rank: 1, ...intro(f), keys: [] });
  }
  // Chases: everything one person owes, in one message.
  const people = new Map();
  for (const s of steps(f, day)) {
    if (s.done || s.k === "wire" || !(s.state === "late" || s.state === "soon")) continue;
    const it = f.items?.[s.k] || {}; if (it.asked && ago(it.asked, day) < WAIT) continue; // give them time to answer
    for (const r of roles(f, s.who) || [`?${s.who}`]) (people.get(r) || people.set(r, []).get(r)).push({ ...s, asks: it.asks || 0, asked: it.asked });
  }
  for (const [role, list] of people) {
    const lost = role.startsWith("?"), to = lost ? [] : address(f, role), late = list.filter((s) => s.state === "late").length, tries = Math.max(...list.map((s) => s.asks));
    const lines = list.map((s) => `- ${chase(f, s).ask}${s.due ? (s.left < 0 ? ` It was due ${nice(s.due)}.` : ` Needed by ${nice(s.due)}.`) : ""}`), first = list.map((s) => s.asked).filter(Boolean).sort()[0];
    const one = list.length === 1;
    add({ id: `chase:${role}`, kind: "chase", who: lost ? role.slice(1) : label(f, role), role: lost ? null : role, to, keys: list.map((s) => s.k), tries, call: tries >= CALL_AFTER, rank: tries >= CALL_AFTER ? -1 : late ? 0 : 2,
      why: `${tries ? `Asked ${tries} time${tries > 1 ? "s" : ""}, no answer logged. ` : ""}${late ? `${late} overdue` : ""}${late && list.length > late ? ", " : ""}${list.length > late ? `${list.length - late} due in 2 days` : ""}.`,
      subject: tries ? `Following up: ${f.address}` : one ? `${f.address}: one thing we need` : `${f.address}: ${list.length} things we need`,
      body: `Hi,\n\n${tries ? `Following up on my note from ${nice(today(new Date(first)))} about ${f.address}.` : `Checking on ${f.address}.`} ${one ? "I need one thing from you" : `I need ${list.length} things from you`}:\n\n${lines.join("\n")}\n\nClosing is set for ${nice(f.closing_on)}. If any of this is already done, just tell me and I'll mark it off.\n\nThank you` });
  }
  // Once a week, the client hears where things stand. Follows the office's rule about who may write to clients.
  const client = address(f, "client"), rule = setup.clients || "", last = sent.update || sent.intro || f.binding_on + "T18:00:00Z";
  if (f.side && client.length && last && ago(last, day) >= 7 && daysTo(f.closing_on, day) >= 0) {
    const agentOnly = /^no/i.test(rule), copied = /^only/i.test(rule), agent = address(f, "agent");
    add({ id: "update", kind: "update", who: agentOnly || copied ? `${label(f, "agent")}, to pass to the client` : "The client", to: agentOnly || copied ? agent : client, keys: [], rank: 3, why: `Last update was ${ago(last, day)} days ago.`, ...update(f, day) });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
export const planAll = (files, setup, day) => files.flatMap((f) => plan(f, setup, day)).sort((a, b) => a.rank - b.rank);
// Any mention of moving money or new bank details stops the bot and puts a person on the phone.
export const WIRE = /\b(wire|wiring|routing|account (number|no\.?|#)|bank (details|account|information)|aba\b|swift|zelle|payment instructions?|new instructions?)\b/i;
