// The people list, on every company's home. Shown to whoever holds the company's main code.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plain = (n) => String(n ?? "").replace(/ \(assistant\)$/, ""), SETUP = new URLSearchParams(location.search).has("setup"); // our own setup, not the client's
export function people(el, call) {
  let off = null; // the person waiting on a second tap
  const draw = (d = {}, msg = "") => {
    const list = d.people || [];
    el.innerHTML = `<p class="hint">Give each person their own code. Changes carry their name, and you can switch off one person without changing everyone else's code.</p>
      ${d.code ? `<p class="note" role="status">${esc(d.name)}'s code is <b>${esc(d.code)}</b>. Give it to them now. It won't be shown again.</p>` : ""}
      ${d.key ? `<div class="note" role="status"><b>${esc(plain(d.name))} is ready.</b> This link opens this company's closing files, so treat it like a password. It won't be shown again.<br><button class="ask" type="button" data-key style="margin-top:8px">Copy the private link</button></div>` : ""}
      ${list.map((p) => `<div class="person"><span class="t">${esc(plain(p.name))}</span><span>${p.last_in ? "Last in " + new Date(p.last_in).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Hasn't signed in"}</span><button class="ask" data-r="${esc(p.id)}">${/\(assistant\)$/.test(p.name) ? "New link" : "New code"}</button><button class="ask" data-o="${esc(p.id)}">${off === p.id ? "Tap again to switch off" : "Switch off"}</button></div>`).join("")}
      <form class="addp"><input name="n" maxlength="60" placeholder="Name" aria-label="Name" required><button class="btn">Add person</button></form>${SETUP ? `<button class="ask" type="button" data-bot style="margin-top:12px">Make Sable's private link</button>` : ""}<p role="alert">${esc(msg)}</p>`;
    const go = async (b) => { off = null; el.querySelectorAll("button").forEach((x) => x.disabled = true); try { d = await call(b); draw(d); } catch (e) { draw({ people: list }, e.message); } };
    el.querySelector("[data-bot]")?.addEventListener("click", () => go({ add: "Sable", assistant: true }));
    const k = el.querySelector("[data-key]"); if (k) { const link = `${location.origin}/connect/${d.key}`; k.onclick = async () => { try { await navigator.clipboard.writeText(link); k.textContent = "Copied"; } catch { k.textContent = "Copying is blocked in this browser"; } }; }
    el.querySelector("form").onsubmit = (e) => { e.preventDefault(); go({ add: e.target.n.value }); };
    el.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => go({ reset: b.dataset.r }));
    el.querySelectorAll("[data-o]").forEach((b) => b.onclick = () => { if (off === b.dataset.o) return go({ off }); off = b.dataset.o; draw({ people: list }); });
  };
  call({ list: true }).then((d) => draw(d)).catch((e) => { el.innerHTML = `<p class="hint">${esc(e.message)}</p>`; });
}
