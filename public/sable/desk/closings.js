// The closing checklist, shared by the desk page and the server's morning email. No secrets here: this file is public.
// Dates are plain YYYY-MM-DD. "Today" is Central time.
export const today = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now);
export const addDays = (d, n) => d ? new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10) : null;
export const daysTo = (d, from = today()) => Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 864e5);

// due: starting dates for a cash purchase. The contract always controls, so every one can be changed on the file.
export const STEPS = [
  { k: "contract", t: "Contract complete: every signature and addendum in", who: "Us", due: (f) => f.binding_on },
  { k: "title_open", t: "Title opened", who: "Title", due: (f) => addDays(f.binding_on, 1) },
  { k: "title_ack", t: "Title confirmed in writing that it has the contract", who: "Title", due: (f) => addDays(f.binding_on, 1) },
  { k: "authority", t: "Seller's authority to sign checked (estate, LLC, trust)", who: "Title", due: (f) => addDays(f.binding_on, 3) },
  { k: "commitment", t: "Title commitment read", who: "Title", due: (f) => addDays(f.binding_on, 7) },
  { k: "inspection", t: "Inspection decision made", who: "Us", due: (f) => f.inspection_on },
  { k: "earnest_sent", t: "Earnest money sent", who: "Us", due: (f) => f.earnest_on || f.inspection_on },
  { k: "earnest_ok", t: "Title's earnest money receipt in hand", who: "Title", due: (f) => addDays(f.earnest_on || f.inspection_on, 1) },
  { k: "cleared", t: "Title problems cleared", who: "Title", due: (f) => addDays(f.closing_on, -4) },
  { k: "assignment", t: "Assignment signed, fee on the settlement statement", who: "Wholesaler", due: (f) => addDays(f.closing_on, -3), only: (f) => f.assigned },
  { k: "settlement", t: "Settlement statement checked against the contract", who: "Us", due: (f) => addDays(f.closing_on, -2) },
  { k: "wire", t: "Wire details confirmed by voice on a number we already had", who: "Us", due: (f) => f.closing_on },
  { k: "closed", t: "Signed and funded", who: "Title", due: (f) => f.closing_on },
  { k: "recorded", t: "Deed recorded", who: "Title", due: (f) => addDays(f.closing_on, 2) },
  { k: "docs", t: "Final documents sent to everyone", who: "Title", due: (f) => addDays(f.closing_on, 4) },
];
export const KEYS = STEPS.map((s) => s.k);

export function steps(f, day = today()) {
  return STEPS.filter((s) => !s.only || s.only(f)).map((s) => {
    const it = f.items?.[s.k] || {}, due = it.due || s.due(f) || null, left = due ? daysTo(due, day) : null;
    return { k: s.k, t: s.t, who: it.waiting || s.who, due, left, done: it.done || null,
      state: it.done ? "done" : left == null ? "none" : left < 0 ? "late" : left <= 2 ? "soon" : "ok" };
  });
}
// One line per file: what's next, what's late, and how much earnest money is sitting out.
export function risk(f, day = today()) {
  const open = f.status === "open" ? steps(f, day).filter((s) => !s.done) : [];
  const dated = open.filter((s) => s.due).sort((a, b) => a.due.localeCompare(b.due));
  return { next: dated[0] || null, late: open.filter((s) => s.state === "late"), soon: open.filter((s) => s.state === "soon"),
    out: f.status === "open" && f.items?.earnest_sent?.done && !f.items?.closed?.done ? Number(f.earnest) || 0 : 0 };
}

const nice = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
// A draft for a person to read, fix and send. Sable never sends these, and never drafts anything about wires.
export function chase(f, s) {
  if (s.k === "wire") return null;
  const by = s.due ? (s.left < 0 ? `This was due ${nice(s.due)}.` : `We need it by ${nice(s.due)}.`) : "";
  const ask = {
    contract: "We're still missing a complete copy of the contract. Can you send every signed page and addendum?",
    title_open: "Can you confirm this file is open and send me the file number?",
    title_ack: "Can you confirm in writing that you have the full signed contract?",
    authority: "Can you confirm who has authority to sign for the seller, and send the documents that show it?",
    commitment: "Can you send the title commitment, or tell me when to expect it?",
    inspection: "We need a decision on the inspection: move forward, renegotiate or end it. Who's making that call?",
    earnest_sent: "Can you confirm the earnest money is going out, and how it's being sent?",
    earnest_ok: "Can you send the receipt showing the earnest money was deposited?",
    cleared: "What's still open on title, and what do you need to clear it?",
    assignment: "Can you send the signed assignment and confirm the fee is on the settlement statement?",
    settlement: "Can you send the settlement statement so we can check it against the contract?",
    closed: "Can you confirm everything is signed and funded?",
    recorded: "Can you send the recording information for the deed?",
    docs: "Can you send the final closing documents?",
  }[s.k];
  return { subject: `${f.address}: ${s.t}`, body: `Hi,\n\nChecking on ${f.address}. ${ask} ${by}`.trim() + "\n\nThank you" };
}
