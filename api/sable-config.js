// Public browser config for the desk, read from Vercel env so no key lives in the repo.
// The anon key is designed to be public (row-level security protects the data). Never return the service key here.
import { json } from "./_sable.js";

export function GET() {
  const url = process.env.SUPABASE_URL, anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return json(404, { error: "not configured" });
  return new Response(JSON.stringify({ supabaseUrl: url, supabaseAnonKey: anon }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
  });
}
