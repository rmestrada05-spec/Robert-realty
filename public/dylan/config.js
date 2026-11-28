/* ============================================================
   SABLE — agent config
   This is the ONLY file you edit to run an agent's card.
   ============================================================ */
window.SABLE = {

  // --- who ---------------------------------------------------
  slug:      "dylan",
  firstName: "Dylan",
  fullName:  "Dylan",
  phone:     "",                       // cell, as buyers should see it
  brokerage: "",                       // brokerage name — required on advertising
  license:   "",                       // license # — required on advertising
  email:     "",

  // --- brand ---------------------------------------------------
  brand: {
    accent:  "#14130f",                // Sable default (ink)
    portrait:"img/dylan.jpg"
  },

  // --- mode --------------------------------------------------
  // "openhouse" -> the card opens the listing named below
  // "landing"   -> the card opens landingUrl (blog-card tier)
  mode: "openhouse",
  listing: "",                         // listing folder, once photos land
  landingUrl: "",

  // --- leads -------------------------------------------------
  // Own Apps Script web-app URL — own sheet, own deployment.
  leadsUrl: ""
};
