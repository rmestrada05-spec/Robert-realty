// The morning email: what needs a person today, closings first. Sent once a day after 7 AM Central, only to people the client listed.
import { db, sendEmail, esc } from "./_sable.js";
import { risk, today } from "../public/sable/desk/closings.js";
import { planAll } from "../public/sable/desk/coordinator.js";
import { homeOf, filesAt } from "../public/sable/home/companies.js";

const K = (n) => (n == null ? "?" : "$" + Math.round(n / 1000) + "K");
const SITE = "https://www.sable.estate";
const when = (n) => n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;

export function buildDigest({ deals, files, day = today(), now = Date.now(), slug = "", setup = {} }) {
  const URL_ = SITE + (homeOf(slug)?.path || "/desk"), FILES = SITE + (filesAt(slug) || "/desk");
  const gone = (d) => ["sold", "under_contract"].includes(d.listing_status) || d.outcome;
  const bucket = (d) => d.review_bucket || d.bucket;
  const recent = deals.filter((d) => d.status === "scored" && !gone(d) && now - new Date(d.received_at) < 864e5);
  const dropped = recent.filter((d) => d.updates?.at(-1)?.type === "PRICE CHANGE" && d.price_history?.length > 1 && d.price_history.at(-1).price < d.price_history.at(-2).price);
  const rank = { buy: 0, negotiate: 1, inquire: 2 };
  const fits = recent.filter((d) => bucket(d) in rank && !dropped.includes(d)).sort((a, b) => rank[bucket(a)] - rank[bucket(b)] || (b.spread ?? -1e9) - (a.spread ?? -1e9));
  const due = files.map((f) => ({ f, r: risk(f, day) })).filter(({ r }) => r.late.length || r.soon.length)
    .sort((a, b) => a.r.next.due.localeCompare(b.r.next.due));
  const out = files.reduce((n, f) => n + risk(f, day).out, 0);
  const ready = planAll(files, setup, day);
  if (!fits.length && !dropped.length && !due.length && !ready.length) return null;

  const line = (href, a, b) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e0ddd4"><a href="${href}" style="color:#14130f;text-decoration:none;font-size:15px">${esc(a)}</a><div style="color:#48453d;font-size:13px;margin-top:3px">${esc(b)}</div></td></tr>`;
  const block = (t, rows) => rows.length ? `<h2 style="font-weight:400;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#48453d;margin:28px 0 4px">${esc(t)}</h2><table style="width:100%;border-collapse:collapse">${rows.join("")}</table>` : "";
  const html = `<div style="background:#fff;font-family:Inter,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#14130f">
<div style="width:1px;height:26px;background:#14130f;margin-left:26px"></div><div style="font-weight:200;font-size:26px;letter-spacing:-.035em">sable</div>
${block("Messages ready for you to send", ready.slice(0, 8).map((m) => line(FILES, `${m.address}: ${m.who}`, m.call ? `${m.why} Call them.` : m.why)))}
${ready.length > 8 ? `<p style="font-size:13px">${ready.length - 8} more ready.</p>` : ""}
${block("Closings that need someone", due.flatMap(({ f, r }) => [...r.late, ...r.soon].map((s) => line(`${FILES}#f${f.id}`, `${f.address}: ${s.t}`, `${when(s.left)}, waiting on ${s.who}`))))}
${out ? `<p style="font-size:14px">Earnest money out right now: <b>$${out.toLocaleString("en-US")}</b></p>` : ""}
${block("Price drops", dropped.slice(0, 5).map((d) => line(`${URL_}#${d.id}`, d.headline || d.address || "Deal", `${K(d.price_history.at(-2).price)} to ${K(d.price_history.at(-1).price)}, max offer ${K(d.mao)}`)))}
${block("New fits", fits.slice(0, 8).map((d) => line(`${URL_}#${d.id}`, d.headline || d.address || "Deal", `${bucket(d)[0].toUpperCase() + bucket(d).slice(1)}. Asking ${K(d.asking)}, max offer ${K(d.mao)}`)))}
${fits.length > 8 ? `<p style="font-size:13px">${fits.length - 8} more on the desk.</p>` : ""}
<p style="margin-top:28px"><a href="${URL_}" style="display:inline-block;background:#14130f;color:#fff;text-decoration:none;padding:12px 22px;font-size:14px">Open the desk</a></p>
<p style="font-size:12px;color:#8c887e;margin-top:28px">Deal numbers are estimates and closing dates come from what was entered. Check the contract. Reply to stop these.</p></div>`;
  const late = due.reduce((n, { r }) => n + r.late.length, 0), soon = due.reduce((n, { r }) => n + r.soon.length, 0);
  const s = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const subject = "sable: " + [ready.length && s(ready.length, "message") + " ready", late && `${late} overdue`, soon && `${soon} due soon`, dropped.length && s(dropped.length, "price drop"), fits.length && s(fits.length, "new fit")].filter(Boolean).join(", ");
  return { subject, html };
}

export async function sendDigests(clients, now = new Date()) {
  if (!process.env.RESEND_API_KEY || !process.env.SABLE_FROM_EMAIL) return [];
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(now)), day = today(now);
  if (hour < 7) return [];
  const sent = [];
  for (const c of clients) {
    if (!c.alert_emails?.length || !("last_digest_on" in c) || c.last_digest_on === day) continue;
    // Claim today first, so two runs at once can't send it twice.
    const claimed = await db(`engine_clients?id=eq.${c.id}&or=(last_digest_on.is.null,last_digest_on.lt.${day})`, { method: "PATCH", prefer: "return=representation", body: { last_digest_on: day } });
    if (!claimed?.length) continue;
    try {
      const since = new Date(now - 864e5).toISOString();
      const deals = await db(`engine_deals?client_id=eq.${c.id}&received_at=gt.${since}&select=*&limit=500`);
      const files = await db(`engine_files?client_id=eq.${c.id}&status=eq.open&select=*`);
      const d = buildDigest({ deals, files, day, now: +now, slug: c.slug, setup: c.setup || {} });
      if (d) { await sendEmail({ to: c.alert_emails, ...d }); sent.push(c.slug); }
    } catch (e) { // give today back so the next run tries again
      console.error("digest", c.slug, e.message);
      await db(`engine_clients?id=eq.${c.id}`, { method: "PATCH", body: { last_digest_on: c.last_digest_on } }).catch(() => {});
    }
  }
  return sent;
}
