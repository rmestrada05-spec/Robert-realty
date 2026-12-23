// One entry per company home. Public file: names and addresses only, never codes, prices or notes.
// slug matches engine_clients.slug. kind "buyer" opens the deal desk, "brokerage" opens the coordinator home.
// New company: add it here, add its two rewrites in vercel.json, add its row in the database.
export const COMPANIES = [
  { slug: "thb", path: "/thb", kind: "buyer" },
  { slug: "genissesrealty", path: "/genissesrealty", kind: "brokerage", name: "Genisses Realty" },
];
export const homeOf = (slug) => COMPANIES.find((c) => c.slug === slug) || null;
export const atPath = (p) => COMPANIES.find((c) => c.path === p.replace(/\/+$/, "").toLowerCase()) || null;
