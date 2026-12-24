// People at a company, and how they sign in: a work email with a one-time code, or a fixed code of their own.
// The company's main code, or anyone it trusts with the team, can add people, change them, or switch them off.
import crypto from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { db, json, sha256, esc, sendEmail, normalizeEmail } from "./_sable.js";
import { MARK, newKey } from "./_operator.js";
import { homeOf, JOBS } from "../public/sable/home/companies.js";

const ID = /^[0-9a-f-]{36}$/i, EMAIL = /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[a-z]{2,}$/i;
const six = () => String(crypto.randomInt(0, 1e6)).padStart(6, "0"), otp = (id, code) => sha256(`${id}:${code}`);
export const mailOn = () => !!(process.env.RESEND_API_KEY && process.env.SABLE_FROM_EMAIL);
const note = (h, p, big, link) => `<div style="font-family:Inter,Helvetica,Arial,sans-serif;max-width:480px;padding:28px;color:#48453d"><div style="font-weight:200;font-size:26px;letter-spacing:-.035em;color:#14130f">sable</div><p style="font-size:17px;color:#14130f;margin:26px 0 8px">${h}</p>${big ? `<p style="font-size:32px;letter-spacing:.16em;color:#14130f;margin:18px 0">${big}</p>` : ""}<p style="font-size:15px;line-height:1.55">${p}</p>${link ? `<a href="${link}" style="display:inline-block;background:#14130f;color:#f4f3ef;text-decoration:none;padding:13px 22px;font-size:14px;margin-top:10px">Open your desk</a>` : ""}</div>`;

// A personal code at sign-in. Quietly finds nothing if people aren't turned on yet.
export async function findPerson(code, slug) {
  if (!/^\d{6}$/.test(code)) return null;
  try {
    const [p] = await db(`engine_people?code_hash=eq.${sha256(code)}&active=eq.true&select=*,engine_clients(id,name,slug,active)`);
    const c = p?.engine_clients;
    if (!c?.active || (slug && c.slug !== slug)) return null;
    await db(`engine_people?id=eq.${p.id}`, { method: "PATCH", body: { last_in: new Date().toISOString() } });
    return { client: c, person: { id: p.id, name: p.name, admin: !!p.admin } };
  } catch (e) { console.error("people", e.message); return null; }
}
export async function stillActive(id, client) {
  try { return !!(await db(`engine_people?id=eq.${id}&client_id=eq.${client}&active=eq.true&select=id`)).length; } catch { return false; }
}

async function byEmail(email, slug) {
  const l = await db(`engine_people?email=eq.${encodeURIComponent(email)}&active=eq.true&select=*,engine_clients(id,name,slug,active)&order=created_at.desc`);
  return l.find((p) => p.engine_clients?.active && (!slug || p.engine_clients.slug === slug));
}
// Step one: send a code. The answer is the same whether or not the email is on a team, so nobody can fish for names.
export async function sendCode(raw, slug) {
  const email = normalizeEmail(raw), same = json(200, { sent: true });
  if (!EMAIL.test(email)) return json(400, { error: "Check that email address." });
  if (!mailOn()) return json(503, { error: "Email sign-in isn't on yet. Use your access code." });
  waitUntil((async () => {
    const p = await byEmail(email, slug); if (!p) return;
    const now = Date.now(), sent = (p.otp_sent || []).filter((t) => now - new Date(t) < 3600e3);
    if (sent.length >= 6 || sent.some((t) => now - new Date(t) < 30e3)) return;
    const code = six();
    await db(`engine_people?id=eq.${p.id}`, { method: "PATCH", body: { otp_hash: otp(p.id, code), otp_until: new Date(now + 600e3).toISOString(), otp_tries: 0, otp_sent: [...sent, new Date(now).toISOString()] } });
    await sendEmail({ to: email, subject: `${code} is your Sable code`, html: note("Your sign-in code", "It works once, for the next 10 minutes. Sable will never call or text you for it. If you didn't ask for this, ignore it.", code) });
  })().catch((e) => console.error("sign-in email", e.message)));
  return same;
}
// Step two: the code works once.
export async function useCode(raw, code, slug) {
  if (!/^\d{6}$/.test(code)) return null;
  try {
    const p = await byEmail(normalizeEmail(raw), slug);
    if (!p?.otp_hash || new Date(p.otp_until) < new Date() || p.otp_tries >= 5) return null;
    if (p.otp_hash !== otp(p.id, code)) { await db(`engine_people?id=eq.${p.id}`, { method: "PATCH", body: { otp_tries: p.otp_tries + 1 } }); return null; }
    const used = await db(`engine_people?id=eq.${p.id}&otp_hash=eq.${p.otp_hash}`, { method: "PATCH", prefer: "return=representation", body: { otp_hash: null, otp_until: null, last_in: new Date().toISOString() } });
    return used?.length ? { client: p.engine_clients, person: { id: p.id, name: p.name, admin: !!p.admin } } : null;
  } catch (e) { console.error("sign-in", e.message); return null; }
}

export async function savePeople(me, b) {
  const no = () => json(403, { error: "Only someone who manages the team can change this." });
  if (me.team || me.clients.length !== 1) return no();
  const client = me.clients[0];
  if (me.person) { const [p] = await db(`engine_people?id=eq.${me.person}&client_id=eq.${client}&active=eq.true&select=*`).catch(() => []); if (!p?.admin) return no(); }
  const old = (e) => /42703|PGRST204|column/i.test(e.message), soon = "Team emails aren't turned on yet.";
  const list = async () => {
    const at = `engine_people?client_id=eq.${client}&active=eq.true&order=name&select=id,name,last_in`;
    try { return await db(at + ",email,jobs,admin,alerts"); } catch (e) { if (!old(e)) throw e; return db(at); }
  };
  const done = async (x = {}) => { const [c] = await db(`engine_clients?id=eq.${client}&select=name,slug,kind`); return json(200, { ok: true, company: c?.name, slug: c?.slug, kind: c?.kind || "buyer", mail: mailOn(), ...x, people: await list() }); };
  // Shown once, here. Only its hash is kept.
  const withCode = async (save, robot) => { for (let i = 0; ; i++) { const code = robot ? newKey() : six(); try { return { code, rows: await save(sha256(code)) }; } catch (e) { if (i >= 4 || !/409|23505|duplicate/i.test(e.message) || /engine_people_email/.test(e.message)) throw e; } } };
  // Deal alerts follow the switch on each person. Addresses set up any other way are left alone.
  const alerts = async (gone = []) => {
    const [c] = await db(`engine_clients?id=eq.${client}&select=alert_emails`), l = await list(), team = [...gone, ...l.map((p) => p.email)].filter(Boolean);
    const next = [...(c?.alert_emails || []).filter((e) => !team.includes(e)), ...l.filter((p) => p.alerts && p.email).map((p) => p.email)];
    if (String(next) !== String(c?.alert_emails || [])) await db(`engine_clients?id=eq.${client}`, { method: "PATCH", body: { alert_emails: next } });
  };
  const extra = (x, robot) => {
    if (robot || !["email", "jobs", "admin", "alerts"].some((k) => k in x)) return {};
    const email = normalizeEmail(x.email) || null; if (email && !EMAIL.test(email)) throw Object.assign(new Error("Check that email address."), { say: true });
    const all = Object.values(JOBS).flat().map((j) => j[0]);
    return { email, jobs: (Array.isArray(x.jobs) ? x.jobs : []).filter((j) => all.includes(j)), admin: x.admin === true, alerts: x.alerts === true && !!email };
  };
  try {
    if (b.add != null) {
      const robot = b.assistant === true, plain = String(b.add).replace(/\(assistant\)/gi, "").trim().slice(0, 45), name = plain && robot ? plain + MARK : plain;
      if (robot && me.person) return no();
      if (!name) return json(400, { error: "Add their name." });
      const more = extra(b, robot), now = await list();
      if (now.length >= 60) return json(400, { error: "That's the most people for now." });
      if (now.some((p) => p.name.toLowerCase() === name.toLowerCase())) return json(400, { error: `${name} is already here. Add a last initial.` });
      if (more.email && now.some((p) => p.email === more.email)) return json(400, { error: `${more.email} is already on the team.` });
      if (more.email && mailOn()) { await db("engine_people", { method: "POST", body: { client_id: client, name, ...more } }); if (more.alerts) await alerts(); return done({ name }); } // they sign in by email
      const { code } = await withCode((code_hash) => db("engine_people", { method: "POST", prefer: "return=representation", body: { client_id: client, name, code_hash, ...more } }), robot);
      if (more.alerts) await alerts();
      return done({ [robot ? "key" : "code"]: code, name });
    }
    const id = b.reset || b.off || b.invite || b.edit;
    if (id) {
      if (!ID.test(id)) return json(400, { error: "No such person." });
      const at = `engine_people?id=eq.${id}&client_id=eq.${client}&active=eq.true`, [was] = await db(`${at}&select=*`);
      if (!was) return json(404, { error: "No such person." });
      if (b.off) { await db(at, { method: "PATCH", body: { active: false, code_hash: null, ...("otp_hash" in was ? { otp_hash: null } : {}) } }); if (was.alerts) await alerts([was.email]); return done(); }
      if (b.edit) {
        const more = extra(b), name = String(b.name || "").replace(/\(assistant\)/gi, "").trim().slice(0, 45); if (!name) return json(400, { error: "Add their name." });
        if (was.name.endsWith(MARK)) return json(400, { error: "That one can't be edited." });
        await db(at, { method: "PATCH", body: { name, ...more, ...(more.email !== was.email ? { otp_hash: null } : {}) } }); await alerts([was.email]); return done();
      }
      if (b.invite) {
        if (!was.email) return json(400, { error: "Add their email first." }); if (!mailOn()) return json(503, { error: "Email isn't on yet. Give them a code instead." });
        const [c] = await db(`engine_clients?id=eq.${client}&select=name,slug`);
        await sendEmail({ to: was.email, subject: `Your ${c.name} desk on Sable`, html: note(`${esc(was.name.split(" ")[0])}, you're on the ${esc(c.name)} desk.`, `${esc(me.name || c.name)} added you. Open the desk, type this email address, and we'll send you a code to get in.`, "", `https://www.sable.estate${homeOf(c.slug)?.path || "/desk"}`) });
        return done({ invited: was.name });
      }
      const robot = was.name.endsWith(MARK); if (robot && me.person) return no();
      const { code, rows } = await withCode((code_hash) => db(at, { method: "PATCH", prefer: "return=representation", body: { code_hash } }), robot);
      if (!rows?.length) return json(404, { error: "No such person." });
      return done({ [robot ? "key" : "code"]: code, name: rows[0].name });
    }
    return done();
  } catch (e) {
    if (e.say) return json(400, { error: e.message });
    console.error("people", e.message);
    if (/engine_people_email/.test(e.message)) return json(400, { error: "That email is already on the team." });
    return json(500, { error: old(e) ? soon : "Didn't work. Try again." });
  }
}
