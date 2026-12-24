// People at a company. Our master code can add someone, give them a new code, or switch them off.
import crypto from "node:crypto";
import { db, json, sha256 } from "./_sable.js";

import { MARK, newKey } from "./_operator.js";

const ID = /^[0-9a-f-]{36}$/i;

// A personal code at sign-in. Quietly finds nothing if people aren't turned on yet.
export async function findPerson(code, slug) {
  if (!/^\d{6}$/.test(code)) return null;
  try {
    const [p] = await db(`engine_people?code_hash=eq.${sha256(code)}&active=eq.true&select=id,name,engine_clients(id,name,slug,active)`);
    const c = p?.engine_clients;
    if (!c?.active || (slug && c.slug !== slug)) return null;
    await db(`engine_people?id=eq.${p.id}`, { method: "PATCH", body: { last_in: new Date().toISOString() } });
    return { client: c, person: { id: p.id, name: p.name } };
  } catch (e) { console.error("people", e.message); return null; }
}
export async function stillActive(id, client) {
  try { return !!(await db(`engine_people?id=eq.${id}&client_id=eq.${client}&active=eq.true&select=id`)).length; } catch { return false; }
}

// The hash of our master code, or null if one hasn't been set yet.
export async function ownerCode() { const [r] = await db("engine_config?key=eq.owner_code_hash&select=value"); return r?.value ? String(r.value).trim() : null; }

export async function savePeople(me, b) {
  if (me.team || me.person || me.clients.length !== 1) return json(403, { error: "Email team@sable.estate to change who has a code." });
  if (!me.owner) { let set = true; try { set = await ownerCode(); } catch {} if (set) return json(403, { error: "Email team@sable.estate to add or remove someone." }); } // before a master code exists, the main code still can
  const client = me.clients[0], list = () => db(`engine_people?client_id=eq.${client}&active=eq.true&select=id,name,last_in&order=name`);
  // Shown once, here. Only its hash is kept.
  const withCode = async (save, robot) => { for (let i = 0; ; i++) { const code = robot ? newKey() : String(crypto.randomInt(0, 1e6)).padStart(6, "0"); try { return { code, rows: await save(sha256(code)) }; } catch (e) { if (i >= 4 || !/409|23505|duplicate/i.test(e.message)) throw e; } } };
  try {
    if (b.add != null) {
      const robot = b.assistant === true, plain = String(b.add).replace(/\(assistant\)/gi, "").trim().slice(0, 45), name = plain && robot ? plain + MARK : plain;
      if (!name) return json(400, { error: "Add their name." });
      const now = await list();
      if (now.length >= 60) return json(400, { error: "That's the most people for now." });
      if (now.some((p) => p.name.toLowerCase() === name.toLowerCase())) return json(400, { error: "Someone with that name is already here. Add a last initial." });
      const { code } = await withCode((code_hash) => db("engine_people", { method: "POST", prefer: "return=representation", body: { client_id: client, name, code_hash } }), robot);
      return json(200, { ok: true, [robot ? "key" : "code"]: code, name, people: await list() });
    }
    const id = b.reset || b.off;
    if (id) {
      if (!ID.test(id)) return json(400, { error: "No such person." });
      const at = `engine_people?id=eq.${id}&client_id=eq.${client}&active=eq.true`;
      if (b.off) { await db(at, { method: "PATCH", body: { active: false, code_hash: null } }); return json(200, { ok: true, people: await list() }); }
      const [was] = await db(`${at}&select=name`); if (!was) return json(404, { error: "No such person." });
      const robot = was.name.endsWith(MARK), { code, rows } = await withCode((code_hash) => db(at, { method: "PATCH", prefer: "return=representation", body: { code_hash } }), robot);
      if (!rows?.length) return json(404, { error: "No such person." });
      return json(200, { ok: true, [robot ? "key" : "code"]: code, name: rows[0].name, people: await list() });
    }
    return json(200, { ok: true, people: await list() });
  } catch (e) { console.error("people", e.message); return json(500, { error: "People isn't turned on yet." }); }
}
