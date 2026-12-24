// Two worked examples, shown until a company has emails or files of its own. All made up and written by hand:
// nothing is read, sent or saved. Public file: no client's numbers, no sources, no secrets.
//   inbox(el)          a messy inbox gets sorted, best deal on top
//   closing(el, kind)  one house from signed contract to closed ("purchases" or "brokerage")
import { STEPS, BROKERAGE, today, addDays } from "./closings.js";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nice = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- email grading ---------- */
// Sample buyer: pays up to 70% of the fixed-up value, less repairs. No flood zones, Middle Tennessee only.
const MAIL = [
  { from: "Lee, wholesaler", sub: "MUST SELL!! Duplex, won't last", text: "Huge upside near Antioch. Serious buyers only, call me for the address!!", g: "ask", line: "No address and no price", why: "Not enough to grade.", rows: [["Ask them", "What's the address? What's the price? Is anyone living there?"]] },
  { from: "Pat, wholesaler", sub: "3/2 brick ranch in Donelson, 195K", text: "Off market. ARV 360, needs about 45 in work. Vacant, close in two weeks.", g: "buy", line: "$195,000. Your max is $207,000", why: "In your area, vacant, and it works at the asking price.", rows: [["Value", "$360,000"], ["Repairs", "$45,000"], ["Room", "$12,000 under your max"]] },
  { from: "Rate Watch", sub: "December newsletter for investors", text: "Rates, trends and our new year webinar.", g: "skip", line: "Not a house", why: "Newsletter." },
  { from: "Jo, realtor", sub: "4/2 split level, Hermitage", text: "My seller wants a quick cash sale. Fixed up it's worth 400. Roof and HVAC are old, figure 40. They need 265.", g: "negotiate", line: "$265,000. Works at $240,000", why: "It fits what you buy. It's $25,000 too high.", rows: [["Value", "$400,000"], ["Repairs", "$40,000"], ["Offer", "$240,000 or less"]] },
  { from: "Sky, realtor", sub: "2/1 by the river, only 120K", text: "ARV 250. It's in a flood zone but has never flooded.", g: "skip", line: "Flood zone", why: "This buyer doesn't take flood zones." },
  { from: "Max, wholesaler", sub: "Atlanta deal, 140K, huge spread", text: "3/1 in southwest Atlanta. ARV 290, light rehab.", g: "skip", line: "Outside your area", why: "This buyer only buys in Middle Tennessee." },
  { from: "Dee, wholesaler", sub: "Price drop: 88 Example Ave, now 228K", text: "Seller came down from 250. ARV 410, about 52 in repairs, tenant is out.", g: "buy", line: "$228,000. Your max is $235,000", why: "It didn't work at $250,000. It does now.", rows: [["Value", "$410,000"], ["Repairs", "$52,000"], ["Room", "$7,000 under your max"]] },
  { from: "Rentals", sub: "3 bed for rent in Madison, 2,100 a month", text: "Available January 15. No pets.", g: "skip", line: "For rent, not for sale", why: "Not a house you can buy." },
];
const G = { buy: ["Buy", 0], negotiate: ["Negotiate", 1], ask: ["Ask first", 2], skip: ["Skip", 3] };

/* ---------- coordinator ---------- */
function stories() {
  let start = today(); while (new Date(start + "T12:00:00Z").getUTCDay() !== 1) start = addDays(start, 1);
  const at = (n) => nice(addDays(start, n));
  return {
    purchases: { steps: STEPS, start, close: 25, title: "One house, contract to closed.", file: "1420 Sample St, $212,000, bought by assignment", beats: [
      [0, "Contract signed", ["contract"], [["note", "Sable", "Pulls the dates out of the contract. Dana checks them."], ["out", "To the title company", "We have a signed contract on 1420 Sample St. Please open the file and confirm you have every page."]]],
      [1, "A problem shows up", ["title_open", "title_ack"], [["in", "Title company", "File is open and we have the full contract. The seller's mom is still on the deed."], ["need", "Needs a person", "There's a second owner. She has to sign, or title needs estate papers."], ["out", "To Pat, the wholesaler", "Title found a second owner. Who can sign for her? Please send the papers that show it."]]],
      [3, "Nobody answers", [], [["quiet", "Two days later", "Nothing back from Pat."], ["out", "To Pat, again", `Following up on 1420 Sample St. We still need to know who can sign. We close ${at(25)}.`]]],
      [8, "Time to call", ["authority"], [["need", "Pick up the phone", "Three messages, no answer. Sable stops writing and tells Dana to call."], ["in", "Pat, after the call", "Sorry, buried this week. She passed in 2024. The court papers are attached."]]],
      [10, "Money goes out", ["inspection", "earnest_sent"], [["in", "Dana", "Inspection's fine, we're moving forward. Earnest money went out today."], ["out", "To the title company", "The $2,500 earnest money is on its way. Please send the receipt when it lands."]]],
      [11, "Proof it landed", ["earnest_ok", "commitment"], [["in", "Title company", "Receipt for $2,500 attached. Title commitment is attached too."]]],
      [15, "A scam email", [], [["stop", "Looks like the title company", "URGENT. Our bank changed. Use the new wiring instructions attached. Please don't call, we're in meetings."], ["need", "Sable stops here", "It never answers an email about moving money. Call title on a number you already had."]]],
      [21, "Last checks", ["cleared", "assignment", "settlement"], [["in", "Title company", "Title is clear. The signed assignment is in and the settlement statement is attached."], ["in", "Dana", "Checked the numbers against the contract. They match."]]],
      [25, "Closed", ["wire", "closed"], [["in", "Dana", "Called title on the number we had and confirmed the wire."], ["in", "Title company", "Signed and funded."]]],
      [29, "Nothing left open", ["recorded", "docs"], [["in", "Title company", "The deed is recorded. Final documents attached."], ["note", "Sable", "Every step is done, with who said so and when."]]],
    ] },
    brokerage: { steps: BROKERAGE.filter((s) => !s.k.startsWith("mls_")), start, close: 31, title: "One buyer, contract to keys.", file: "1420 Sample St, $389,000, Dana's buyer, with a loan", beats: [
      [0, "Contract signed", ["contract", "disclosures"], [["note", "Sable", "Pulls the dates out of the contract. Dana checks them."], ["out", "To everyone on the file", `1420 Sample St is under contract. Closing is ${at(31)}. Please reply with any date you see differently.`]]],
      [1, "The first asks", ["title_open", "wire_warn", "broker_review"], [["in", "Title company", "Got the contract. The file is open."], ["in", "Dana", "Warned my client about wire fraud. The broker has reviewed the file."], ["out", "To the lender", "Can you confirm the buyer has made the loan application?"]]],
      [3, "The lender goes quiet", ["earnest_ok", "insp_booked"], [["in", "Title company", "Earnest money receipt attached."], ["quiet", "Two days later", "Nothing back from the lender."], ["out", "To the lender, again", "Following up on 1420 Sample St. Has the buyer made the loan application?"]]],
      [9, "Time to call", ["loan_app", "inspection"], [["need", "Pick up the phone", "Three messages, no answer. Sable stops writing and tells Dana to call."], ["in", "Lender, after the call", "Application has been in since Tuesday. Sorry about that."]]],
      [11, "A scam email", [], [["stop", "Looks like the title company", "URGENT. Our bank changed. Use the new wiring instructions attached. Please don't call, we're in meetings."], ["need", "Sable stops here", "It never answers an email about moving money. Call title on a number you already had."]]],
      [14, "The client hears first", ["resolution", "loan_notice"], [["in", "Other agent", "Sellers signed the repair agreement."], ["out", "Weekly update for the client", "Repairs are agreed and the appraisal is ordered. Next up: the appraisal comes back."]]],
      [21, "Pieces come in", ["appraisal", "commitment"], [["in", "Lender", "Appraisal came back at $392,000."], ["in", "Title company", "Title commitment attached."]]],
      [28, "Clear to close", ["repairs", "clear", "settlement", "commission", "walk"], [["in", "Lender", "You're clear to close."], ["in", "Dana", "Repair receipts are in, the numbers match, and the broker signed off on commission. Walk-through is booked."]]],
      [31, "Keys", ["closed", "docs"], [["in", "Title company", "Signed and funded. Final documents attached."], ["note", "Sable", "Every step is done, with who said so and when."]]],
    ] },
  };
}

const CSS = `.ex{border:1px solid var(--ink);margin:26px 0 30px;background:var(--card);text-align:left;font-size:15px;line-height:1.5}.ex *{box-sizing:border-box}.ex ul,.ex ol{list-style:none;margin:0;padding:0}
.exh{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:baseline;padding:16px 18px;border-bottom:1px solid var(--hair)}.exh h2{flex:1 1 300px;margin:0;font-weight:300;font-size:21px;letter-spacing:-.02em;color:var(--ink)}
.exf{display:flex;gap:16px;align-items:center;padding:12px 18px;border-top:1px solid var(--hair);font-size:14px}.exf p{margin:0;flex:1;line-height:1.45}.exp{color:var(--ink);text-decoration:underline;text-underline-offset:4px;padding:8px 0;white-space:nowrap}
.exl{padding:14px 18px 6px}
/* inbox */
.exm{display:grid;grid-template-columns:5fr 6fr}.exin{background:var(--ink);color:#e9e6dd;min-height:452px}.exin .exl{color:#a8a397}.exin li{padding:10px 18px;border-top:1px solid #2b2922;position:relative;transition:opacity .4s}.exin b{display:block;font-weight:400;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.exin span{font-size:13px;color:#a8a397}
.exin li.now{background:#2b2922}.exin li.now::after{content:"";position:absolute;left:0;bottom:-1px;height:1px;width:100%;background:#d9bd7e;animation:exr 2.3s linear both}@keyframes exr{from{transform:scaleX(0);transform-origin:left}}.exin li.read{opacity:.38}
.exs button{display:grid;grid-template-columns:92px 1fr;gap:0 12px;width:100%;padding:12px 18px;border-top:1px solid var(--hair);text-align:left;font-size:15px}.exs button:hover b{text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:1px}.exs b{font-weight:400;color:var(--ink)}.exs small{grid-column:2;font-size:13.5px}
.exs li.in{animation:exa .5s both}@keyframes exa{from{opacity:0;transform:translateX(-14px)}}.exg{font-family:var(--mono);font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;height:fit-content;width:fit-content;margin-top:2px;padding:2px 0;color:var(--ink)}.exg.g-buy{background:var(--ink);color:#fff;padding:2px 8px}.exg.g-negotiate{color:#83672f}.exg.g-skip{color:#706c62}
.exo{padding:2px 18px 16px 122px;font-size:14px}.exo p{margin:0 0 8px;padding-left:12px;border-left:1px solid var(--ink)}.exo div{display:flex;gap:10px;padding:3px 0}.exo em{font-style:normal;flex:none;width:66px;color:#706c62}
/* closing */
.exr{display:flex;overflow-x:auto;border-bottom:1px solid var(--hair);scrollbar-width:none}.exr::-webkit-scrollbar{display:none}.exr button{flex:1 0 auto;min-width:74px;padding:11px 8px 10px;text-align:center;font-size:12.5px;color:#706c62;border-bottom:2px solid transparent}.exr button.was{color:var(--ink)}.exr button[aria-current=true]{color:var(--ink);border-color:var(--ink);font-weight:400}
.exc{display:grid;grid-template-columns:5fr 7fr}.exk{border-right:1px solid var(--hair);padding:14px 18px 16px;font-size:13.5px;line-height:1.35}.exk li{display:flex;gap:10px;padding:4.5px 0;color:#706c62;transition:color .3s}.exk i{flex:none;width:15px;height:15px;border:1px solid #a8a397;font:normal 11px/13px var(--sans);text-align:center;color:transparent;margin-top:1px;transition:background .3s}.exk .on{color:var(--ink)}.exk .on i{background:var(--ink);border-color:var(--ink);color:#fff}.exk .new{font-weight:400}
.exbar{height:2px;background:var(--hair);margin:8px 0 10px}.exbar span{display:block;height:100%;background:var(--ink);transition:width .5s}
.ext{padding:16px 18px;min-height:430px}.ext h3{margin:0 0 12px;font-weight:300;font-size:19px;letter-spacing:-.015em;color:var(--ink)}.ext li{padding:11px 14px;margin-bottom:10px;border:1px solid var(--hair);max-width:92%;color:var(--ink);animation:exu .45s both}@keyframes exu{from{opacity:0;transform:translateY(8px)}}.ext li b{display:block;font-weight:400;font-size:12.5px;color:#706c62;margin-bottom:2px}
.ext .out{margin-left:auto;background:var(--ink);border-color:var(--ink);color:#f4f3ef}.ext .out b{color:#a8a397}.ext .need{border-color:#a3341f}.ext .need b{color:#a3341f}.ext .stop{background:#7d2717;border-color:#7d2717;color:#fff}.ext .stop b{color:#f0cfc7}.ext :is(.note,.quiet){border-color:transparent;padding-left:0}.ext .quiet{color:#706c62}
@media(max-width:620px){.exm,.exc{grid-template-columns:1fr}.exin{min-height:0}.exin li{padding:8px 18px}.exin li:not(.now,.nx){display:none}.exin ul{min-height:178px}.exin.end ul{min-height:0}.exin{padding-bottom:12px}.exs{min-height:440px}.exs button{grid-template-columns:80px 1fr}.exo{padding-left:18px}.exk{border-right:0;border-bottom:1px solid var(--hair)}.exk li:not(.new){display:none}.exk{min-height:118px}.ext{min-height:400px}.exr button{min-width:84px}}
@media(prefers-reduced-motion:reduce){.ex *{animation:none!important;transition:none!important}}`;

let stop = null, keep = {}; // where each one was, so a redraw doesn't start it over
function frame(el, title, note, body) {
  stop?.(); if (!document.getElementById("excss")) document.head.insertAdjacentHTML("beforeend", `<style id="excss">${CSS}</style>`);
  el.innerHTML = `<section class="ex" aria-label="Example"><div class="exh"><h2>${title}</h2><span class="mono">Example, not real</span></div>${body}<div class="exf"><p>${note}</p><button class="exp"></button></div></section>`;
  let t = null; const clear = () => clearTimeout(t); stop = clear;
  return { q: (s) => el.querySelector(s), clear, wait: (f, ms) => { clear(); t = setTimeout(() => el.isConnected && el.querySelector(".ex") && f(), ms); } };
}

export function inbox(el) {
  const at = keep.inbox ||= { n: still() ? MAIL.length : 0, on: !still(), open: null };
  const { q, wait, clear } = frame(el, "Eight emails in. Two worth your morning.", "Wholesaler or realtor, every offer gets graded against your own numbers. Paste an email below to try it.", `<div class="exm"><div class="exin"><div class="exl mono"></div><ul></ul></div><div class="exs"><div class="exl mono"></div><ul></ul></div></div>`);
  function draw(fresh) {
    const done = MAIL.slice(0, at.n), end = at.n >= MAIL.length;
    q(".exin .exl").textContent = end ? "Inbox, all read" : `Inbox, ${MAIL.length - at.n} unread`;
    q(".exin").classList.toggle("end", end); q(".exin ul").innerHTML = MAIL.map((m, i) => `<li class="${i < at.n ? "read" : i === at.n && at.on ? "now" : i < at.n + 3 ? "nx" : ""}"><b>${esc(m.sub)}</b><span>${esc(m.from)}</span></li>`).join("");
    const by = (g) => done.filter((m) => m.g === g).length; q(".exs .exl").textContent = end ? `${by("buy")} to buy, ${by("negotiate")} to negotiate, ${by("ask")} to ask about, ${by("skip")} to skip` : "Sorted, best first";
    q(".exs ul").innerHTML = [...done].sort((a, b) => G[a.g][1] - G[b.g][1]).map((m) => { const i = MAIL.indexOf(m), o = at.open === i; return `<li class="${fresh && i === at.n - 1 ? "in" : ""}"><button data-i="${i}" aria-expanded="${o}"><span class="exg g-${m.g}">${G[m.g][0]}</span><b>${esc(m.sub)}</b><small>${esc(m.line)}</small></button>${o ? `<div class="exo"><p>${esc(m.text)}</p>${esc(m.why)}${(m.rows || []).map(([a, b]) => `<div><em>${esc(a)}</em><span>${esc(b)}</span></div>`).join("")}</div>` : ""}</li>`; }).join("");
    q(".exp").textContent = end ? "Play again" : at.on ? "Pause" : "Play";
  }
  const run = () => { if (at.n >= MAIL.length) { at.on = false; if (at.open == null) at.open = 1; return draw(); } wait(() => { at.n++; draw(true); run(); }, 2400); };
  q(".exs").onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) { const i = +b.dataset.i; at.open = at.open === i ? null : i; if (at.on) { at.on = false; clear(); } draw(); /* they are reading: hold still */ q(`[data-i="${i}"]`)?.focus({ preventScroll: true }); } };
  q(".exp").onclick = () => { if (at.n >= MAIL.length) { at.n = 0; at.open = null; at.on = true; } else at.on = !at.on; draw(); at.on ? run() : clear(); };
  draw(); if (at.on) run();
}

export function closing(el, kind) {
  const s = stories()[kind], at = keep[kind] ||= { i: 0, on: !still() }, last = s.beats.length - 1;
  const { q, wait, clear } = frame(el, s.title, "Today a person pastes each email in and approves what goes out. Reading a closings inbox on its own comes once we connect one.",
    `<nav class="exr" aria-label="Days">${s.beats.map(([d], i) => `<button data-b="${i}">${d ? `Day ${d}` : "Start"}</button>`).join("")}</nav><div class="exc"><div class="exk"><div style="color:var(--ink)">${esc(s.file)}</div><div class="when"></div><div class="exbar"><span></span></div><ol>${s.steps.map((x) => `<li data-k="${x.k}"><i>✓</i><span>${esc(x.t.split(" (")[0])}</span></li>`).join("")}</ol></div><div class="ext"><h3></h3><ul aria-live="polite"></ul></div></div>`);
  function show(i) {
    clear(); at.i = i; const [d, head, now, msgs] = s.beats[i], was = new Set(s.beats.slice(0, i).flatMap((b) => b[2])), done = was.size + now.length, left = s.close - d;
    el.querySelectorAll("[data-b]").forEach((b, n) => { b.setAttribute("aria-current", n === i); b.className = n < i ? "was" : ""; });
    const cur = q(`[data-b="${i}"]`), nav = q(".exr"); nav.scrollLeft = cur.offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + cur.offsetWidth / 2;
    el.querySelectorAll("[data-k]").forEach((l) => l.className = now.includes(l.dataset.k) ? "on new" : was.has(l.dataset.k) ? "on" : "");
    q(".when").textContent = `${nice(addDays(s.start, d))}. ${left > 0 ? `${left} days to closing` : left === 0 ? "Closing day" : "Closed"}. ${done} of ${s.steps.length} done.`; q(".exbar span").style.width = `${done / s.steps.length * 100}%`;
    q(".ext h3").textContent = head; q(".ext ul").innerHTML = msgs.map(([k, who, t], n) => `<li class="${k}" style="animation-delay:${.15 + n * 1.3}s"><b>${esc(who)}</b>${esc(t)}</li>`).join("");
    q(".exp").textContent = at.on ? "Pause" : i === last ? "Play again" : "Play";
    if (at.on) wait(() => { if (i === last) { at.on = false; q(".exp").textContent = "Play again"; } else show(i + 1); }, 3800 + msgs.length * 2200);
  }
  q(".exr").onclick = (e) => { const b = e.target.closest("[data-b]"); if (b) { at.on = false; show(+b.dataset.b); } };
  q(".exp").onclick = () => { if (at.on) { at.on = false; clear(); q(".exp").textContent = at.i === last ? "Play again" : "Play"; } else { at.on = true; show(at.i === last ? 0 : at.i); } };
  show(at.i);
}
