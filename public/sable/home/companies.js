// One entry per company home. Public file: names and addresses only, never codes, prices or notes.
// slug matches engine_clients.slug, and kind matches engine_clients.kind:
//   "buyer"       lead gen at path. Add closings for the coordinator side too (they get both).
//   "coordinator" a company that buys houses and only wants the coordinator.
//   "brokerage"   the coordinator with agent, lender and commission steps.
// New company: add it here, add its rewrites in vercel.json, add its row in the database.
export const COMPANIES = [
  { slug: "thb", path: "/thb", closings: "/thb/closings", kind: "buyer" },
  { slug: "genissesrealty", path: "/genissesrealty", kind: "brokerage", name: "Genisses Realty" },
];
const clean = (p) => p.replace(/\/+$/, "").toLowerCase();
export const homeOf = (slug) => COMPANIES.find((c) => c.slug === slug) || null;
export const atPath = (p) => COMPANIES.find((c) => c.path === clean(p) || c.closings === clean(p)) || null;
// Where a company's closing files live.
export const filesAt = (slug) => { const c = homeOf(slug); return c ? c.closings || c.path : null; };
