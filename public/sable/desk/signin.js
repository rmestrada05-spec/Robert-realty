// Signing in, shared by every page. A work email gets a one-time code; an access code still works on its own.
const K = "sable_desk_session", get = (s) => { try { const c = JSON.parse(s.getItem(K) || "null"); return c?.expires > Date.now() + 60000 ? c : null; } catch { return null; } };
export const session = () => get(sessionStorage) || get(localStorage);
// One person's own sign-in works in every tab until it runs out. The shared code stays in the tab it was typed in.
export function keep(d) { try { sessionStorage.setItem(K, JSON.stringify(d)); if (d.person) localStorage.setItem(K, JSON.stringify(d)); } catch {} }
export function lock() { for (const s of ["sessionStorage", "localStorage"]) try { window[s].removeItem(K); } catch {} }
const send = async (b) => { const r = await fetch("/api/sable-desk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "That didn't work. Try again."); return d; };
// input: the one box. say(text): the line under it. in(session): they're in.
export function signIn(input, slug, say, done) {
  let email = null; const only = slug ? { slug } : {};
  const ask = (mail) => { email = null; input.value = ""; input.type = mail ? "text" : "text"; input.inputMode = mail ? "email" : "numeric"; input.autocomplete = mail ? "email" : "one-time-code"; input.autocapitalize = "off"; input.placeholder = mail ? "Work email or access code" : "Access code"; input.setAttribute("aria-label", input.placeholder); };
  ask(false); fetch("/api/sable-desk").then((r) => r.json()).then((c) => { if (c.mail && !email && !input.value) ask(true); }).catch(() => {});
  return async () => {
    const v = input.value.trim(); if (!v) return;
    if (!email && v.includes("@")) {
      await send({ email: v, ...only }); email = v; input.value = ""; input.inputMode = "numeric"; input.autocomplete = "one-time-code"; input.placeholder = "6-digit code"; input.setAttribute("aria-label", "6-digit code"); input.focus();
      say(`If ${v} is on the team, a code is on its way. It works once, for 10 minutes.`); return;
    }
    const d = await send({ code: v.replace(/\s/g, ""), ...(email ? { email } : {}), ...only }); keep(d); await done(d);
  };
}
