// Contracts someone drops on their desk. They wait in private storage until Sable's assistant reads them and opens the file,
// and then the copy is deleted. Storage is reachable from the server only, one folder per company.
//   <company>/<id>.json            what's shown on the desk: name, who, when, pages, note
//   <company>/<id>/text.json       the words on each page
//   <company>/<id>/<n>.jpg         a picture of each page, for scans, signatures and initials
import { json } from "./_sable.js";

const BUCKET = "contracts", MAX_PAGES = 40, MAX_WAITING = 20, SHOW = 60000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
async function store(path, { method = "GET", body, type = "application/json" } = {}) {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(`${process.env.SUPABASE_URL}/storage/v1/${path}`, { method, headers: { apikey: k, Authorization: `Bearer ${k}`, ...(body ? { "Content-Type": type, "x-upsert": "true" } : {}) }, body });
  if (!r.ok) throw Object.assign(new Error(`storage ${method} ${r.status} ${(await r.text()).slice(0, 200)}`), { status: r.status });
  return r;
}
async function put(path, body, type) {
  const go = () => store(`object/${BUCKET}/${path}`, { method: "POST", body, type });
  try { await go(); } catch (e) {
    if (!/bucket not found/i.test(e.message)) throw e;
    await store("bucket", { method: "POST", body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }) }).catch((x) => { if (!/exist/i.test(x.message)) throw x; });
    await go();
  }
}
const get = async (path) => { try { return await store(`object/${BUCKET}/${path}`); } catch (e) { if ([400, 404].includes(e.status)) return null; throw e; } };
const names = async (prefix) => { try { return (await (await store(`object/list/${BUCKET}`, { method: "POST", body: JSON.stringify({ prefix, limit: 100 }) })).json()).map((x) => x.name); } catch (e) { if (/bucket not found/i.test(e.message)) return []; throw e; } };

export async function waiting(client) {
  const ids = (await names(client)).filter((n) => n.endsWith(".json"));
  const l = await Promise.all(ids.map(async (n) => { const r = await get(`${client}/${n}`); return r && r.json(); }));
  return l.filter(Boolean).sort((a, b) => a.at.localeCompare(b.at));
}
async function drop(client, id) {
  const pages = (await names(`${client}/${id}`)).map((n) => `${client}/${id}/${n}`);
  await store(`object/${BUCKET}`, { method: "DELETE", body: JSON.stringify({ prefixes: [...pages, `${client}/${id}.json`] }) });
}

// The desk: send pages, finish, list, remove. Always the signed-in company's own folder.
export async function contracts(me, b) {
  if (me.team || me.clients.length !== 1) return json(400, { error: "Open this from the company's own desk." });
  const c = me.clients[0], bad = (m, s = 400) => json(s, { error: m });
  try {
    if (b.list) return json(200, { waiting: await waiting(c) });
    if (!UUID.test(b.id || "")) return bad("Try adding it again.");
    if (b.remove) { await drop(c, b.id); return json(200, { waiting: await waiting(c) }); }
    if (b.page) {
      const jpg = Buffer.from(String(b.jpg || ""), "base64");
      if (!Number.isInteger(b.page) || b.page < 1 || b.page > MAX_PAGES || jpg[0] !== 0xff || jpg[1] !== 0xd8 || jpg.length > 1.5e6) return bad("That page didn't come through. Try again.");
      await put(`${c}/${b.id}/${b.page}.jpg`, jpg, "image/jpeg"); return json(200, { ok: true });
    }
    const pages = Array.isArray(b.pages) ? b.pages.slice(0, MAX_PAGES).map((t) => String(t || "").slice(0, 12000)) : [];
    if (!pages.length) return bad("That PDF has no pages.");
    const before = await waiting(c);
    if (before.length >= MAX_WAITING) { await drop(c, b.id); return bad("There are already 20 contracts waiting. Remove one first."); }
    await put(`${c}/${b.id}/text.json`, JSON.stringify(pages));
    const doc = { id: b.id, name: String(b.name || "Contract").replace(/[\r\n]+/g, " ").slice(0, 120), by: me.name || null, at: new Date().toISOString(), pages: pages.length };
    await put(`${c}/${b.id}.json`, JSON.stringify(doc)); // last, so a half-sent contract never shows up as waiting
    return json(200, { waiting: [...before.filter((x) => x.id !== b.id), doc] });
  } catch (e) { console.error("contracts", e.message); return bad("Couldn't save the contract. Try again.", 502); }
}

// The assistant: read the oldest one, look at a page, then open the file or hand it back with a reason.
export async function nextContract(client, { contract, from_page = 1 } = {}) {
  const l = (await waiting(client)).filter((d) => contract ? d.id === contract : !d.note), d = l[0];
  if (!d) return { contract: null, note: "No contracts are waiting." };
  const r = await get(`${client}/${d.id}/text.json`), text = r ? await r.json() : [], out = []; let size = 0, n = Math.max(1, from_page | 0);
  for (; n <= text.length; n++) { const t = text[n - 1]; if (out.length && size + t.length > SHOW) break; size += t.length; out.push({ page: n, text: t.length < 60 ? `${t} [Little or no text. This page may be a scan: use contract_page.]` : t }); }
  return { contract: d.id, name: d.name, added_by: d.by, pages_total: d.pages, pages: out, ...(n <= text.length ? { more_from_page: n } : {}), also_waiting: contract ? undefined : l.length - 1,
    next: "Look at the signature page and any page with initials using contract_page. Then call open_file with this contract's id, or return_contract if it can't be opened." };
}
export async function contractPage(client, { contract, page }) {
  if (!UUID.test(contract || "") || !Number.isInteger(page)) throw new Error("Which contract and page?");
  const r = await get(`${client}/${contract}/${page}.jpg`); if (!r) throw new Error("No such page.");
  return { image: Buffer.from(await r.arrayBuffer()).toString("base64") };
}
export const hasContract = async (client, id) => UUID.test(id || "") && !!(await get(`${client}/${id}.json`));
export const finishContract = drop;
export async function returnContract(client, { contract, reason }) {
  if (!UUID.test(contract || "")) throw new Error("Which contract?");
  if (String(reason || "").trim().length < 5) throw new Error("Say what's wrong so the person can fix it.");
  const r = await get(`${client}/${contract}.json`); if (!r) throw new Error("No such contract.");
  await put(`${client}/${contract}.json`, JSON.stringify({ ...(await r.json()), note: String(reason).trim().slice(0, 400) })); return { returned: true };
}
