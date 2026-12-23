// "Watch it work": made-up emails come in and get handled, one after another. Shown until a company has files or deals of its own.
// Everything here is written by hand. Nothing is read, sent or saved. Public file: no client's numbers, no sources, no secrets.
import { today, addDays } from "./closings.js";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nice = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const next = (day, n) => { let d = addDays(today(), n); while (new Date(d + "T12:00:00Z").getUTCDay() !== day) d = addDays(d, 1); return d; };

function scripts() {
  const soon = next(2, 3), close = next(5, 24), later = addDays(close, 7), monday = addDays(close, 3);
  return {
    purchases: { title: "Emails come in. Sable works the file.", note: "Today your team pastes the email in and sends the reply. Once we connect a closings inbox, Sable reads it on its own. A person still approves what goes out.",
      items: [
        { from: "Sample Title", tag: "Title company", text: "Got the contract on 1420 Sample St. File is open. We still need the earnest money, and the seller's mom is still on the deed.",
          rows: [["File", `1420 Sample St, $212,000, closes ${nice(close)}`], ["Done", "Title opened"], ["Due", `$2,500 earnest money, ${nice(soon)}`, "soon"], ["Needs you", "A second name is on the deed. She may have to sign, or title may need estate papers.", "late"], ["Wrote", "“Thanks for opening it. What do you need from us to clear the second owner?”"]] },
        { from: "Pat", tag: "Wholesaler", text: `Assignment is signed and attached. Heads up, the seller wants to move closing to ${nice(later)}.`,
          rows: [["File", "1420 Sample St"], ["Done", "Assignment signed"], ["Date change", `Asked for ${nice(later)}. The file stays at ${nice(close)} until you approve it and it's signed.`, "soon"], ["Wrote", "“Got the assignment. I'll take the new date to the team and get back to you.”"]] },
        { from: "Sample Title", tag: "Looks like the title company", stop: true, text: "URGENT. Our bank changed. Use the new wiring instructions attached for closing. Please don't call, we're in meetings all day.",
          rows: [["Stopped", "This email talks about moving money.", "late"], ["Do this", "Call title on a number you already had.", "late"], ["Wrote", "Nothing. Sable doesn't answer these."]] },
        { from: "No answer", tag: "2 days later", quiet: true, text: "Title hasn't replied about the second owner.",
          rows: [["File", "1420 Sample St"], ["Waiting on", "Sample Title, asked once", "soon"], ["Wrote", "“Following up on 1420 Sample St. What's still open on the second owner?”"], ["Next", "After three messages with no answer, it tells you to call."]] },
        { from: "Sample Title", tag: "Title company", text: "Everyone signed and the money is in. The deed goes to the county Monday.",
          rows: [["File", "1420 Sample St"], ["Done", "Signed and funded"], ["Due", `Deed recorded, ${nice(monday)}`, "soon"], ["Next", "It checks back for the recording and the final documents."]] },
      ] },
    brokerage: { title: "Emails come in. Sable works the file.", note: "Today your office pastes the email in and sends the reply. Once we connect a closings inbox, Sable reads it on its own. A person still approves what goes out.",
      items: [
        { from: "Sample Title", tag: "Title company", text: "Got the contract on 1420 Sample St and the file is open. We don't have the earnest money yet.",
          rows: [["File", `1420 Sample St, $389,000, Dana's buyer, closes ${nice(close)}`], ["Done", "Title opened"], ["Due", `$4,000 earnest money, ${nice(soon)}`, "soon"], ["Wrote", "“Thanks. Can you send the receipt when it lands?”"]] },
        { from: "Sample Bank", tag: "Lender", text: "Loan application is in. Appraisal is ordered. We still need proof of homeowner's insurance.",
          rows: [["File", "1420 Sample St"], ["Done", "Loan application"], ["Needs you", "The buyer still owes proof of insurance.", "late"], ["Wrote", "A note for Dana to pass to her client"]] },
        { from: "Sample Title", tag: "Looks like the title company", stop: true, text: "URGENT. Our bank changed. Use the new wiring instructions attached for closing. Please don't call, we're in meetings all day.",
          rows: [["Stopped", "This email talks about moving money.", "late"], ["Do this", "Call title on a number you already had.", "late"], ["Wrote", "Nothing. Sable doesn't answer these."]] },
        { from: "No answer", tag: "2 days later", quiet: true, text: "The lender hasn't replied about the appraisal.",
          rows: [["File", "1420 Sample St"], ["Waiting on", "Sample Bank, asked once", "soon"], ["Wrote", "“Following up on 1420 Sample St. Is the appraisal back?”"], ["Next", "After three messages with no answer, it tells you to call."]] },
        { from: "Sample Title", tag: "Title company", text: "Everyone signed and the money is in. Final documents are attached.",
          rows: [["File", "1420 Sample St"], ["Done", "Signed and funded"], ["Next", "Final documents go in the broker's file and the MLS gets marked sold."]] },
      ] },
    deals: { title: "Deals come in. Sable grades them.", note: "Made-up deals against a made-up buyer. Your desk grades against your own numbers.",
      items: [
        { from: "Donelson", tag: "New deal", text: "Off market 3/2 brick ranch in Donelson. ARV 360, needs about 45 in work. Asking 195, close in two weeks.",
          rows: [["Grade", "Buy", "buy"], ["Numbers", "Asking $195,000. Your max $207,000."], ["Why", "In your area, comps are close by and it works at the asking price."]] },
        { from: "Hermitage", tag: "New deal", text: "4/2 split level in Hermitage, ARV 400, roof and HVAC are old. Need 265 for it.",
          rows: [["Grade", "Negotiate", "soon"], ["Numbers", "Asking $265,000. Your max $240,000."], ["Why", "Fits your box. It's $25,000 too high."]] },
        { from: "Antioch", tag: "New deal", text: "Duplex near Antioch, big upside, won't last. Call me for the address!!",
          rows: [["Grade", "Ask first", "soon"], ["Missing", "Address, price, and whether anyone lives there"], ["Why", "Not enough to grade. The questions are written for you."]] },
        { from: "Off the river", tag: "New deal", text: "2/1 bungalow by the river, ARV 250, asking 120. In a flood zone but never flooded.",
          rows: [["Grade", "Pass", "muted"], ["Why", "Flood zone. This buyer doesn't take those."], ["Next", "It stays in Pass review so you can check the call."]] },
      ] },
    emails: { title: "Wholesaler emails come in. Sable sorts them.", note: "Made-up deals against a made-up buyer. Your desk grades against your own numbers.",
      items: [
        { from: "Pat", tag: "Wholesaler", text: "Off market 3/2 brick ranch in Donelson. ARV 360, needs about 45 in work. Asking 195, close in two weeks.",
          rows: [["Grade", "Buy", "buy"], ["Numbers", "Asking $195,000. Your max $207,000."], ["Why", "In your area, comps are close by and it works at the asking price."]] },
        { from: "Jo", tag: "Wholesaler", text: "4/2 split level in Hermitage, ARV 400, roof and HVAC are old. Need 265 for it.",
          rows: [["Grade", "Negotiate", "soon"], ["Numbers", "Asking $265,000. Your max $240,000."], ["Why", "Fits your box. It's $25,000 too high."]] },
        { from: "Lee", tag: "Wholesaler", text: "Duplex near Antioch, big upside, won't last. Call me for the address!!",
          rows: [["Grade", "Ask first", "soon"], ["Missing", "Address, price, and whether anyone lives there"], ["Why", "Not enough to grade. The questions are written for you."]] },
        { from: "Sky", tag: "Wholesaler", text: "2/1 bungalow by the river, ARV 250, asking 120. In a flood zone but never flooded.",
          rows: [["Grade", "Pass", "muted"], ["Why", "Flood zone. This buyer doesn't take those."], ["Next", "It stays in Pass review so you can check the call."]] },
      ] },
  };
}
const CSS = `.ex{border:1px solid var(--ink);margin:26px 0 8px;background:var(--card);text-align:left}.ex *{box-sizing:border-box}
.exh{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:baseline;padding:16px 18px;border-bottom:1px solid var(--hair)}.exh h2{flex:1 1 260px;margin:0;font-weight:300;font-size:21px;letter-spacing:-.02em;color:var(--ink)}
.exb{display:grid;grid-template-columns:5fr 6fr;min-height:330px}.exi{background:var(--ink);color:#e9e6dd;padding:20px 18px}.exi .mono{color:#a8a397}.exi b{display:block;font-weight:400;font-size:17px;color:#fff;margin:8px 0 12px}.exi p{margin:0;line-height:1.6;font-size:15.5px}
.exi.stop{background:#7d2717}.exi.stop .mono{color:#f0cfc7}.exi.quiet p{color:#a8a397}
.exo{list-style:none;margin:0;padding:8px 18px 14px}.exo li{display:grid;grid-template-columns:94px 1fr;gap:12px;padding:11px 0;border-bottom:1px solid var(--hair);font-size:15px;line-height:1.45;color:var(--ink);opacity:0;transform:translateY(5px);transition:opacity .35s,transform .35s}.exo li.on{opacity:1;transform:none}.exo li:last-child{border:0}.exo .mono{padding-top:4px;letter-spacing:.08em}
.exo .late{color:#a3341f}.exo .soon{color:#83672f}.exo .buy span:last-child{background:var(--ink);color:#fff;width:fit-content;padding:1px 10px}.exo .muted{color:#706c62}
.exf{display:flex;gap:4px;align-items:center;padding:6px 12px;border-top:1px solid var(--hair)}.exf button{min-width:36px;height:40px;padding:0 6px;font-family:var(--mono);font-size:12px;color:#706c62;text-align:center}.exf button[aria-current=true]{color:var(--ink);text-decoration:underline;text-underline-offset:5px}.exf .exp{margin-left:auto;color:var(--ink);padding:0 8px}
.exn{padding:0 18px 16px;margin:8px 0 0;font-size:13.5px;line-height:1.5}
@media(max-width:620px){.exb{grid-template-columns:1fr;min-height:0}.exi{min-height:188px}.exo{min-height:372px}.exo li{grid-template-columns:82px 1fr}}
@media(prefers-reduced-motion:reduce){.exo li{transition:none}}`;

let stopLast = null, keep = {}; // where each example was, so a redraw doesn't start it over
export function example(el, kind) {
  stopLast?.(); const s = scripts()[kind], at = keep[kind] ||= { i: 0, on: !matchMedia("(prefers-reduced-motion: reduce)").matches }; let timers = [];
  if (!document.getElementById("excss")) document.head.insertAdjacentHTML("beforeend", `<style id="excss">${CSS}</style>`);
  el.innerHTML = `<section class="ex" aria-label="Example"><div class="exh"><h2>${s.title}</h2><span class="mono">Example, not real</span></div><div class="exb"><div class="exi"></div><ul class="exo"></ul></div>
    <div class="exf">${s.items.map((x, i) => `<button data-i="${i}" aria-label="Example ${i + 1} of ${s.items.length}">${i + 1}</button>`).join("")}<button class="exp"></button></div><p class="exn">${s.note}</p></section>`;
  const q = (x) => el.querySelector(x), clear = () => { timers.forEach(clearTimeout); timers = []; }, wait = (f, ms) => timers.push(setTimeout(() => el.isConnected && q(".exo") ? f() : clear(), ms));
  const btn = () => q(".exp").textContent = at.on ? "Pause" : "Play";
  function show(i, still) {
    clear(); at.i = i; const m = s.items[i];
    q(".exi").className = `exi${m.stop ? " stop" : m.quiet ? " quiet" : ""}`; q(".exi").innerHTML = `<span class="mono">${esc(m.tag)}</span><b>${esc(m.from)}</b><p>${esc(m.text)}</p>`;
    q(".exo").innerHTML = m.rows.map(([l, t, c]) => `<li class="${c || ""}${still ? " on" : ""}"><span class="mono">${esc(l)}</span><span>${esc(t)}</span></li>`).join("");
    el.querySelectorAll("[data-i]").forEach((b) => b.setAttribute("aria-current", +b.dataset.i === i)); btn();
    if (!still) [...q(".exo").children].forEach((li, n) => wait(() => li.classList.add("on"), 1100 + n * 750));
    if (at.on) wait(() => show((i + 1) % s.items.length), 1100 + m.rows.length * 750 + 4200);
  }
  el.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => { at.on = false; show(+b.dataset.i); });
  q(".exp").onclick = () => { at.on = !at.on; at.on ? show(at.i) : (clear(), el.querySelectorAll(".exo li").forEach((l) => l.classList.add("on")), btn()); };
  stopLast = clear; show(at.i, !at.on);
}
