// One entry per company home. Public file: names and addresses only, never codes, prices or notes.
// slug matches engine_clients.slug, and kind matches engine_clients.kind:
//   "buyer"       lead gen at path. path is Scale, emails is Email grading, closings is the coordinator.
//   "coordinator" a company that buys houses and only wants the coordinator.
//   "brokerage"   the coordinator with agent, lender and commission steps.
// New company: add it here, add its rewrites in vercel.json, add its row in the database.
export const COMPANIES = [
  { slug: "thb", path: "/thb", emails: "/thb/email", closings: "/thb/closings", kind: "buyer" },
  { slug: "genissesrealty", path: "/genissesrealty", kind: "brokerage", name: "Genisses Realty" },
];
const clean = (p) => p.replace(/\/+$/, "").toLowerCase();
export const homeOf = (slug) => COMPANIES.find((c) => c.slug === slug) || null;
export const atPath = (p) => COMPANIES.find((c) => [c.path, c.emails, c.closings].includes(clean(p))) || null;
// The tabs across the top of a company that has more than one side. q is "" on a real desk.
export const sides = (c, on, demo) => !c?.closings ? "" : `<nav class="swap mono" aria-label="Your desk">${[["path", "Scale"], ["emails", "Email grading"], ["closings", "Coordinator"]].filter(([k]) => c[k]).map(([k, l]) => `<a href="${c[k]}${demo ? (k === "closings" ? "?sample" : "?demo") : ""}"${k === on ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;
// Where a company's closing files live.
export const filesAt = (slug) => { const c = homeOf(slug); return c ? c.closings || c.path : null; };
// Who does what at a company, by kind. The team page uses these to point out a job nobody covers.
export const JOBS = {
  buyer: [["deals", "Finds deals", "talks to wholesalers"], ["numbers", "Runs the numbers", "decides what you can pay"], ["signs", "Signs contracts", ""], ["closings", "Handles closings", "talks to title"], ["build", "Runs construction", ""], ["money", "Sends the money", "earnest money and wires"]],
  brokerage: [["files", "Works the files", "contract to close"], ["agent", "Agent", ""], ["broker", "Reviews files", "principal broker"], ["listings", "Changes the MLS", ""], ["office", "Runs the office", ""], ["money", "Handles commission", ""]],
};
JOBS.coordinator = JOBS.buyer;
