// Relocation chatbot fallback (robertmichaelrealty.com). Locked down: fixed model, short replies,
// only plain user/assistant text from our own site, so the Anthropic key can't be used as an open proxy.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const origin = req.headers.origin || "";
  if (origin && !/^https:\/\/(www\.)?(robertmichaelrealty\.com|sable\.estate)$|^http:\/\/localhost(:\d+)?$/.test(origin)) return res.status(403).json({ error: "forbidden" });
  const messages = (Array.isArray(req.body?.messages) ? req.body.messages : []).slice(-6)
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
  if (!messages.length) return res.status(400).json({ error: "no message" });

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": (process.env.ANTHROPIC_API_KEY || process.env.Anthropicapikey), "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: 300, messages }),
  });
  const data = await response.json();
  res.status(200).json(data);
}
