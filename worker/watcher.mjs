// Sable watcher. Plain code, no AI: it checks every source every 30 seconds and only sends
// something new and deal-shaped to /api/sable-intake, where the analyst takes over.
// Runs on a small always-on host (Railway / Fly / Render). Node 20+, no dependencies.
//
// Env:
//   SABLE_INTAKE_URL      https://sable.estate/api/sable-intake
//   SABLE_WORKER_SECRET   same value as in Vercel
//   WATCH_SECONDS         default 30
//   REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET   a Reddit "script" app (official API, read-only)
//   REDDIT_SUBS           comma list, e.g. WholesaleRealestate,realestateinvesting
//   RSS_FEEDS             comma list of RSS/Atom URLs (deal blogs, auction feeds, notice feeds that publish RSS)
//   DEAL_WORDS            optional comma list overriding the keyword filter

const EVERY = Number(process.env.WATCH_SECONDS || 30) * 1000;
const UA = "sable-watcher/1.0 (by team@sable.estate)";
const WORDS = (process.env.DEAL_WORDS || "arv,off market,off-market,wholesale,assignment,cash buyer,fixer,investor special,motivated,distressed,as-is,as is,under contract,repairs,flip,mao,tn,tennessee,nashville")
  .split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
const seen = new Map(); // id -> time; forgotten after 6 hours (intake also dedupes)

const looksLikeDeal = (t) => {
  const s = t.toLowerCase();
  return /\$\s?\d{2,3}(,\d{3}|k)/i.test(t) && WORDS.some((w) => s.includes(w));
};

let first = true; // first pass only learns what's already posted, so a restart doesn't re-send old deals

async function send(item) {
  if (seen.has(item.key)) return;
  seen.set(item.key, Date.now());
  if (first) return;
  if (!looksLikeDeal(item.text)) return;
  const t0 = Date.now();
  try {
    const r = await fetch(process.env.SABLE_INTAKE_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-sable-worker": process.env.SABLE_WORKER_SECRET },
      body: JSON.stringify({ source: item.source, source_id: item.key, url: item.url, posted_at: item.posted_at, text: item.text }),
    });
    const d = await r.json().catch(() => ({}));
    console.log(new Date().toISOString(), item.source, item.key, r.status, d.duplicate ? "dup" : JSON.stringify(d.deals || d.error), `${Date.now() - t0}ms`);
  } catch (e) {
    seen.delete(item.key); // try again next round
    console.error("intake", e.message);
  }
}

// Reddit, official API (app-only OAuth). Read-only, inside their rate limits.
let redditToken = { value: "", until: 0 };
async function reddit() {
  const subs = (process.env.REDDIT_SUBS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!subs.length || !process.env.REDDIT_CLIENT_ID) return;
  if (Date.now() > redditToken.until) {
    const r = await fetch("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(`${process.env.REDDIT_CLIENT_ID}:${process.env.REDDIT_CLIENT_SECRET}`).toString("base64"), "content-type": "application/x-www-form-urlencoded", "user-agent": UA },
      body: "grant_type=client_credentials",
    });
    const d = await r.json();
    redditToken = { value: d.access_token, until: Date.now() + (d.expires_in - 60) * 1000 };
  }
  const r = await fetch(`https://oauth.reddit.com/r/${subs.join("+")}/new?limit=25`, { headers: { Authorization: `Bearer ${redditToken.value}`, "user-agent": UA } });
  if (!r.ok) throw new Error("reddit " + r.status);
  const d = await r.json();
  for (const { data: p } of d.data.children) {
    await send({ source: "reddit", key: "reddit:" + p.id, url: "https://reddit.com" + p.permalink, posted_at: new Date(p.created_utc * 1000).toISOString(), text: `${p.title}\n\n${p.selftext || ""}` });
  }
}

// Any RSS / Atom feed.
async function feeds() {
  const urls = (process.env.RSS_FEEDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const u of urls) {
    const r = await fetch(u, { headers: { "user-agent": UA } });
    if (!r.ok) { console.error("feed", u, r.status); continue; }
    const xml = await r.text();
    const items = xml.split(/<item[\s>]|<entry[\s>]/).slice(1);
    for (const it of items.slice(0, 30)) {
      const pick = (tag) => (it.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ").trim() || "";
      const link = pick("link") || (it.match(/<link[^>]*href="([^"]+)"/) || [])[1] || "";
      const id = pick("guid") || pick("id") || link;
      await send({ source: "rss", key: "rss:" + id, url: link, posted_at: pick("pubDate") || pick("updated") || undefined, text: `${pick("title")}\n\n${pick("description") || pick("content") || pick("summary")}` });
    }
  }
}

async function tick() {
  const jobs = await Promise.allSettled([reddit(), feeds()]);
  jobs.filter((j) => j.status === "rejected").forEach((j) => console.error(j.reason?.message));
  if (first) { first = false; console.log(`watching every ${EVERY / 1000}s · ${seen.size} items already up (not sent on first pass)`); }
  const hourAgo = Date.now() - 6 * 3600e3;
  for (const [k, t] of seen) if (t < hourAgo) seen.delete(k);
}

await tick();
setInterval(tick, EVERY);
