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
// A brokerage file is a different job: agents, lenders, disclosures and commission paperwork. f.side is "buyer", "listing" or "both".
// The 3 and 14 day loan steps follow the usual Tennessee purchase agreement. Everything else is a working target. The contract controls.
const buys = (f) => f.side !== "listing", lists = (f) => f.side !== "buyer", loan = (f) => f.financed !== false;
export const BROKERAGE = [
  { k: "contract", t: "Contract complete: every signature, initial and addendum in", who: "Agent", due: (f) => f.binding_on },
  { k: "disclosures", t: "Property disclosures signed (lead paint too, if built before 1978)", who: "Listing agent", due: (f) => f.binding_on },
  { k: "title_open", t: "Contract sent to title and file opened", who: "Title", due: (f) => addDays(f.binding_on, 1) },
  { k: "wire_warn", t: "Client warned about wire fraud", who: "Agent", due: (f) => addDays(f.binding_on, 1) },
  { k: "mls_pending", t: "MLS status changed to under contract", who: "Listing agent", due: (f) => addDays(f.binding_on, 1), only: lists },
  { k: "broker_review", t: "File sent to the broker for review", who: "Broker", due: (f) => addDays(f.binding_on, 2) },
  { k: "earnest_ok", t: "Earnest money receipt in hand", who: "Earnest holder", due: (f) => f.earnest_on },
  { k: "loan_app", t: "Buyer's loan application confirmed", who: "Lender", due: (f) => addDays(f.binding_on, 3), only: loan },
  { k: "insp_booked", t: "Inspections booked", who: "Buyer's agent", due: (f) => addDays(f.binding_on, 3), only: buys },
  { k: "inspection", t: "Inspection response delivered", who: "Buyer's agent", due: (f) => f.inspection_on, agent: true },
  { k: "loan_notice", t: "Insurance, intent to proceed and appraisal order confirmed", who: "Lender", due: (f) => addDays(f.binding_on, 14), only: loan },
  { k: "resolution", t: "Repair agreement settled in writing", who: "Both agents", due: (f) => f.resolution_on, agent: true },
  { k: "appraisal", t: "Appraisal back", who: "Lender", due: (f) => addDays(f.closing_on, -14), only: loan, agent: true },
  { k: "commitment", t: "Title commitment in and sent to the agent", who: "Title", due: (f) => addDays(f.closing_on, -10) },
  { k: "repairs", t: "Repair receipts in", who: "Listing agent", due: (f) => addDays(f.closing_on, -5) },
  { k: "clear", t: "Lender says clear to close", who: "Lender", due: (f) => addDays(f.closing_on, -5), only: loan },
  { k: "settlement", t: "Settlement statement checked against the contract", who: "Title", due: (f) => addDays(f.closing_on, -3) },
  { k: "commission", t: "Commission paperwork approved by the broker", who: "Broker", due: (f) => addDays(f.closing_on, -3) },
  { k: "walk", t: "Final walk-through booked", who: "Buyer's agent", due: (f) => addDays(f.closing_on, -1), only: buys },
  { k: "closed", t: "Signed and funded", who: "Title", due: (f) => f.closing_on },
  { k: "mls_sold", t: "MLS marked sold", who: "Listing agent", due: (f) => addDays(f.closing_on, 1), only: lists },
  { k: "docs", t: "Final documents in the broker's file", who: "Title", due: (f) => addDays(f.closing_on, 2) },
];
export const KEYS = [...new Set([...STEPS, ...BROKERAGE].map((s) => s.k))];

export function steps(f, day = today()) {
  return (f.side ? BROKERAGE : STEPS).filter((s) => !s.only || s.only(f)).map((s) => {
    const it = f.items?.[s.k] || {}, due = it.due || s.due(f) || null, left = due ? daysTo(due, day) : null;
    return { k: s.k, t: s.t, agent: !!s.agent, who: it.waiting || s.who, due, left, done: it.done || null,
      state: it.done ? "done" : left == null ? "none" : left < 0 ? "late" : left <= 2 ? "soon" : "ok" };
  });
}
// One line per file: what's next, what's late, and how much earnest money is sitting out.
export function risk(f, day = today()) {
  const open = f.status === "open" ? steps(f, day).filter((s) => !s.done) : [];
  const dated = open.filter((s) => s.due).sort((a, b) => a.due.localeCompare(b.due));
  return { next: dated[0] || null, late: open.filter((s) => s.state === "late"), soon: open.filter((s) => s.state === "soon"),
    out: f.status === "open" && (f.items?.earnest_sent?.done || f.items?.earnest_ok?.done) && !f.items?.closed?.done ? Number(f.earnest) || 0 : 0 };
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
    inspection: f.side ? "Has the inspection response gone out? If not, what do you need from me to get it out on time?" : "We need a decision on the inspection: move forward, renegotiate or end it. Who's making that call?",
    earnest_sent: "Can you confirm the earnest money is going out, and how it's being sent?",
    earnest_ok: "Can you send the receipt showing the earnest money was deposited?",
    cleared: "What's still open on title, and what do you need to clear it?",
    assignment: "Can you send the signed assignment and confirm the fee is on the settlement statement?",
    settlement: "Can you send the settlement statement so we can check it against the contract?",
    closed: "Can you confirm everything is signed and funded?",
    recorded: "Can you send the recording information for the deed?",
    docs: "Can you send the final closing documents?",
    disclosures: "We're missing the signed property disclosures. Can you send them?",
    wire_warn: "Please make sure your client knows to call title on a number they already have before wiring anything, and let me know when that's done.",
    mls_pending: "Can you update the MLS status to under contract and let me know when it's done?",
    broker_review: "This file is ready for your review. Is anything missing?",
    loan_app: "Can you confirm the buyer has made the loan application?",
    insp_booked: "Which inspections are booked, and for what day and time?",
    loan_notice: "Can you confirm three things: insurance is lined up, the intent to proceed is in, and the appraisal is ordered and paid for?",
    resolution: "Where do the repairs stand, and is there a signed agreement yet?",
    appraisal: "Is the appraisal back? If not, when do you expect it?",
    repairs: "Can you send the receipts for the agreed repairs?",
    clear: "Are we clear to close? If not, what's still needed and from whom?",
    commission: "Can you approve the commission paperwork so title has it before closing?",
    walk: "What day and time is the final walk-through?",
    mls_sold: "Can you mark this sold in the MLS and let me know when it's done?",
  }[s.k];
  return { ask, subject: `${f.address}: ${s.t}`, body: `Hi,\n\nChecking on ${f.address}. ${ask} ${by}`.trim() + "\n\nThank you" };
}

// The three things a coordinator sends on every file. Drafts only: a person reads and sends them.
const HIDE = ["wire_warn", "mls_pending", "mls_sold", "broker_review", "commission", "docs", "contract"]; // office business, not the client's
const CAL = ["earnest_sent", "earnest_ok", "loan_app", "inspection", "loan_notice", "resolution", "appraisal", "clear", "walk", "closed"];
export function intro(f) {
  const p = f.parties || {}, row = (l, v) => v ? `${l}: ${v}` : null, d = (l, v) => v ? `${l}: ${nice(v)}` : null;
  const who = [row("Title", f.title_company), row("Lender", p.lender), row(f.side ? "Our agent" : "Our contact", f.owner), row(f.side ? "Other agent" : "Seller's side", p.other_agent)].filter(Boolean);
  const dates = [d("Binding date", f.binding_on), d("Earnest money due", f.earnest_on), d("Inspection period ends", f.inspection_on), d("Repair talks end", f.resolution_on), d("Closing", f.closing_on)].filter(Boolean);
  return { subject: `${f.address}: under contract, key dates`, body: `Hi everyone,\n\n${f.address} is under contract. I'm coordinating the file through closing.\n\n${dates.join("\n")}${who.length ? "\n\n" + who.join("\n") : ""}\n\nThe contract controls if anything here differs. Please reply with any date you see differently, and copy me on updates.\n\nWire safety: we won't email changes to wiring instructions. Call the title company on a number you already have before sending money.\n\nThank you` };
}
export function update(f, day = today()) {
  const all = steps(f, day).filter((s) => !HIDE.includes(s.k)), done = all.filter((s) => s.done).slice(-4), next = all.filter((s) => !s.done && s.due && s.due >= day).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 3);
  const list = (l) => l.map((x) => `- ${x}`).join("\n");
  return { subject: `${f.address}: where things stand`, body: `Hi,\n\nQuick update on ${f.address}.\n${done.length ? `\nDone:\n${list(done.map((s) => s.t))}\n` : ""}${next.length ? `\nComing up:\n${list(next.map((s) => `${s.t}, ${nice(s.due)}`))}\n` : ""}\nClosing is set for ${nice(f.closing_on)}. Your agent can answer any questions.\n\nThank you` };
}
// A calendar file for phones and computers. Same id each time, so adding it again updates instead of doubling.
export function ics(f, stamp = new Date()) {
  const x = (v) => String(v).replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n"), d = (v) => v.replace(/-/g, "");
  const fold = (l) => { const out = []; let cur = "", n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { out.push(cur); cur = " "; n = 1; } cur += c; n += b; } return [...out, cur].join("\r\n"); };
  const ev = steps(f).filter((s) => !s.done && s.due && CAL.includes(s.k)).flatMap((s) => ["BEGIN:VEVENT", `UID:file-${f.id}-${s.k}@sable.estate`, `DTSTAMP:${stamp.toISOString().replace(/[-:]|\.\d+/g, "")}`, `SEQUENCE:${Math.floor(stamp / 6e4)}`, `DTSTART;VALUE=DATE:${d(s.due)}`, `DTEND;VALUE=DATE:${d(addDays(s.due, 1))}`, `SUMMARY:${x(`${f.address}: ${s.t}`)}`, `DESCRIPTION:${x(`Waiting on ${s.who}. The contract controls. Check it if a date looks off.`)}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${x(s.t)}`, "TRIGGER:-PT15H", "END:VALARM", "END:VEVENT"]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sable//Closings//EN", "METHOD:PUBLISH", ...ev, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

// Who did what on a file, newest first.
const SAID = { address: "address", price: "price", earnest: "earnest money", binding_on: "binding date", inspection_on: "inspection date", resolution_on: "repair date", earnest_on: "earnest money date", closing_on: "closing date", title_company: "title company", title_email: "title email", owner: "agent", notes: "notes", status: "status", parties: "contacts", side: "side", financed: "loan or cash", assigned: "assignment" };
export function trail(f, n = 6) {
  const name = Object.fromEntries([...BROKERAGE, ...STEPS].map((s) => [s.k, s.t]));
  return (f.log || []).slice(-n).reverse().map((l) => {
    if (/^(sent|skipped|checked|Marked) /.test(l.did)) return { by: l.by === "client" ? "Main code" : l.by === "team" ? "Sable" : String(l.by).replace(/ \(assistant\)$/, ""), day: today(new Date(l.at)), did: l.did[0].toUpperCase() + l.did.slice(1) };
    const [k, v] = String(l.did).split(": "), list = String(l.did).split(", ").map((x) => SAID[x] || x);
    return { by: l.by === "client" ? "Main code" : l.by === "team" ? "Sable" : String(l.by).replace(/ \(assistant\)$/, ""), day: today(new Date(l.at)), did: v ? `${name[k] || k}: ${v}` : l.did === "opened" ? "Opened the file" : list.length > 4 ? "Edited the details" : `Changed ${list.join(", ")}` };
  });
}
