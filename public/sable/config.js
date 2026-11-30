// Public browser config. The anon key is meant to be public; row-level security protects the data.
// Never put the service role key, Stripe secret or any Muse files here: this repo is public.
window.SABLE = {
  supabaseUrl: "https://YOUR-PROJECT.supabase.co",
  supabaseAnonKey: "YOUR-ANON-KEY",
  // Robert's Muse invite code. Buyers redeem it within 48 hours of creating their Muse account.
  museInvite: "YOUR-MUSE-CODE",
  // true = v3 hosted Sable Brain (buyers get a key + short prompt). false = v2 paste-in prompt.
  brain: false,
  // Checkout runs through /api/sable-checkout once STRIPE_SECRET_KEY is set in Vercel (no links needed).
  // Optional backup links per plan (Stripe Payment Links, Payva, etc). Unset = the button emails team@sable.estate.
  buyLinks: { full: "YOUR-LINK", monthly: "YOUR-LINK" },
};
