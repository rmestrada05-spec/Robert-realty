// The Muse ↔ Sable contract. The watch agent starts "text" with "TYPE: ..." lines; this reads them.
// Posts without a TYPE line (emails, pasted posts, older senders) are ordinary new deals.
const TYPES = ["NEW DEAL", "PRICE CHANGE", "NEW INFO", "STATUS CHANGE", "DIFFERENT POSTER"];
const FIELDS = ["TYPE", "SABLE DEAL ID", "ADDRESS", "PRICE", "STATUS", "CONTACT", "CHANGED"];
const blank = (v) => !v || /^(none|unknown|n\/a|not stated|no phone listed)\.?$/i.test(v);

// "$845K (was $900K)" → 845000
export function price(v) {
  const m = String(v || "").split("(")[0].match(/(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/i);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, "")) * ({ k: 1e3, m: 1e6 }[(m[2] || "").toLowerCase()] || 1);
  return isFinite(n) && n > 0 ? Math.round(n) : null;
}

export function status(v) {
  const s = String(v || "").toLowerCase();
  if (/unavailable|unknown/.test(s)) return "unknown";
  if (/under contract|pending|assigned/.test(s)) return "under_contract";
  if (/\bsold\b|no longer available|not available/.test(s)) return "sold";
  return /available|back on/.test(s) ? "available" : null;
}

export function parseUpdate(text) {
  const lines = String(text || "").trimStart().split(/\r?\n/);
  const h = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Z ]+):\s*(.*)$/);
    if (!m || !FIELDS.includes(m[1]) || m[1] in h) break;
    h[m[1]] = m[2].trim();
  }
  if (!TYPES.includes(h.TYPE)) return null;
  const id = (h["SABLE DEAL ID"] || "").match(/^#?(\d+)$/);
  return {
    type: h.TYPE, dealId: id ? Number(id[1]) : null, price: price(h.PRICE), status: status(h.STATUS),
    contact: blank(h.CONTACT) ? null : h.CONTACT.slice(0, 300), changed: (h.CHANGED || "").slice(0, 300),
    post: lines.slice(i).join("\n").trim(),
  };
}

// What to write on an existing deal. Price changes and new info get graded again; status alone never does.
export function buildPatch(deal, u, hash, url, now = new Date().toISOString()) {
  const last = deal.price_history?.at(-1)?.price ?? deal.asking ?? null;
  const moved = u.price != null && Number(last) !== u.price;
  const regrade = u.type !== "STATUS CHANGE" || moved;
  const patch = {
    last_checked_at: now,
    updates: [...(deal.updates || []), { hash, type: u.type, at: now, note: u.changed, url: url || null }].slice(-50),
  };
  if (u.status) patch.listing_status = u.status;
  if (u.contact) patch.contact = u.contact;
  if (moved) patch.price_history = [...(deal.price_history?.length ? deal.price_history : last != null ? [{ price: Number(last), at: deal.received_at }] : []), { price: u.price, at: now }];
  if (regrade) Object.assign(patch, {
    status: "scoring", error: null, received_at: now, alerted_at: null,
    prev_bucket: deal.review_bucket || deal.bucket || deal.prev_bucket || null,
    review_bucket: null, // a person's call on the old price doesn't carry over to the new one
    raw: `UPDATE ${now.slice(0, 10)} (${u.type}). Current asking: ${u.price ?? last ?? "not stated"}. ${u.changed}\n\n${u.post}\n\n--- EARLIER VERSION, may be out of date ---\n${deal.raw}`.slice(0, 20000),
  });
  return { patch, regrade };
}

// Text the client about a first grade, a price drop, or a grade that got better. Never about a dead deal.
const RANK = { buy: 0, negotiate: 1, inquire: 2, nuance: 3, pass: 4 };
export function shouldAlert(d) {
  if (["sold", "under_contract"].includes(d.listing_status)) return false;
  if (!d.prev_bucket) return true;
  const h = d.price_history || [];
  const dropped = h.length > 1 && h.at(-1).price < h.at(-2).price && d.updates?.at(-1)?.type === "PRICE CHANGE";
  return dropped || RANK[d.bucket] < RANK[d.prev_bucket];
}
