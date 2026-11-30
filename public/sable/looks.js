/* Sable operator brands. Original luxury layouts (none of Robert's own branding),
   color packs plus full color control. One canvas renderer draws the live preview
   and the downloadable kit, so what buyers see is exactly what they get. */
window.SABLE_PACKS = [
  { id: "onyx-bone",    name: "Onyx & Bone",      bg: "#121212", text: "#ebe7df", accent: "#a29d92" },
  { id: "ivory-ink",    name: "Ivory & Ink",      bg: "#f4f1eb", text: "#1b1b1b", accent: "#6f6a62" },
  { id: "graphite-linen", name: "Graphite & Linen", bg: "#2c2c2b", text: "#efebe3", accent: "#b3aa99" },
  { id: "olive-stone",  name: "Deep Olive & Stone", bg: "#20251f", text: "#e7e3d8", accent: "#9c9786" },
];

window.SABLE_LAYOUTS = [
  { id: "atelier",   name: "Atelier",   note: "Full-bleed photo, thin modern type" },
  { id: "monogram",  name: "Monogram",  note: "Round portrait over your initials" },
  { id: "editorial", name: "Editorial", note: "Magazine serif with a color band" },
  { id: "arch",      name: "Arch",      note: "Arched portrait, classic serif" },
];

window.sableContrast = function (a, b) {
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
      v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

window.SableRender = (() => {
  const SIZES = { email: [1200, 400], text: [1080, 1350] };
  const F = { sans: "'Inter', sans-serif", bodoni: "'Bodoni Moda', Didot, serif", corm: "'Cormorant Garamond', Georgia, serif",
    play: "'Playfair Display', Georgia, serif", caps: "'Montserrat', sans-serif" };

  async function fontsReady() {
    try {
      await Promise.all([`200 60px ${F.sans}`, `300 30px ${F.sans}`, `400 60px ${F.bodoni}`, `400 60px ${F.corm}`,
        `400 60px ${F.play}`, `500 14px ${F.caps}`].map((f) => document.fonts.load(f)));
    } catch { /* fallbacks still draw */ }
  }
  function fit(ctx, text, font, size, maxW) {
    let s = size;
    do { ctx.font = font.replace("{s}", s + "px"); } while (ctx.measureText(text).width > maxW && --s > 8);
  }
  function caps(ctx, text, x, y, size, spacing, align = "left") {
    ctx.font = `500 ${size}px ${F.caps}`; ctx.textAlign = align;
    if ("letterSpacing" in ctx) { ctx.letterSpacing = spacing + "px"; ctx.fillText(text.toUpperCase(), x, y); ctx.letterSpacing = "0px"; }
    else ctx.fillText(text.toUpperCase(), x, y);
    ctx.textAlign = "left";
  }
  function line(ctx, x1, y1, x2, y2, color, w = 1) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  const initials = (n) => (n || "S").split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();

  // Photo frame size for each design and banner, used by the adjuster.
  const FRAMES = {
    atelier: { email: [400, 400], text: [1080, 820] }, monogram: { email: [272, 272], text: [600, 600] },
    editorial: { email: [300, 320], text: [1080, 740] }, arch: { email: [236, 336], text: [788, 774] },
  };
  const DEFAULT_ADJ = { z: 1, ux: 0.5, uy: 0.42, rot: 0 };
  // Keep the frame fully covered: minimum scale for the rotation, and pan limits for the zoom.
  function fitAdj(adj, iw, ih, w, h) {
    const a = { ...DEFAULT_ADJ, ...adj }, c = Math.abs(Math.cos(a.rot)), sn = Math.abs(Math.sin(a.rot));
    const bw = w * c + h * sn, bh = w * sn + h * c, base = Math.max(bw / iw, bh / ih), sc = base * Math.max(1, a.z);
    const hx = bw / (2 * sc * iw), hy = bh / (2 * sc * ih);
    a.ux = Math.min(1 - hx, Math.max(hx, a.ux)); a.uy = Math.min(1 - hy, Math.max(hy, a.uy));
    return { ...a, sc };
  }
  function photo(ctx, d, x, y, w, h, shape) {
    ctx.save(); ctx.beginPath(); shape(ctx); ctx.clip();
    const iw = d.img && (d.img.naturalWidth || d.img.width), ih = d.img && (d.img.naturalHeight || d.img.height);
    if (iw && ih) {
      const a = fitAdj((d.adj || {})[d.kind], iw, ih, w, h);
      ctx.translate(x + w / 2, y + h / 2); ctx.rotate(a.rot);
      ctx.drawImage(d.img, -a.ux * iw * a.sc, -a.uy * ih * a.sc, iw * a.sc, ih * a.sc);
    } else {
      ctx.fillStyle = d.brand.accent; ctx.globalAlpha = 0.14; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
      ctx.font = `400 ${Math.round(Math.min(w, h) * 0.36)}px ${F.play}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(initials(d.name), x + w / 2, y + h / 2);
      ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
  }
  const rect = (x, y, w, h) => (c) => c.rect(x, y, w, h);
  const circle = (cx, cy, r) => (c) => c.arc(cx, cy, r, 0, Math.PI * 2);
  const arch = (x, y, w, h) => (c) => { const r = w / 2; c.moveTo(x, y + h); c.lineTo(x, y + r); c.arc(x + r, y + r, r, Math.PI, 0); c.lineTo(x + w, y + h); c.closePath(); };

  const L = {
    atelier: {
      email(ctx, d, B) {
        photo(ctx, d, 0, 0, 400, 400, rect(0, 0, 400, 400));
        ctx.fillStyle = B.text; fit(ctx, d.name, `200 {s} ${F.sans}`, 62, 720); ctx.fillText(d.name, 460, 168);
        line(ctx, 462, 204, 560, 204, B.accent, 1.5);
        ctx.fillStyle = B.text; ctx.font = `300 30px ${F.sans}`; ctx.fillText(d.phone, 460, 262);
        fit(ctx, d.email, `300 {s} ${F.sans}`, 26, 700); ctx.fillText(d.email, 460, 304);
        ctx.fillStyle = B.accent; caps(ctx, d.label, 462, 350, 13, 5);
      },
      text(ctx, d, B) {
        photo(ctx, d, 0, 0, 1080, 820, rect(0, 0, 1080, 820));
        ctx.fillStyle = B.text; fit(ctx, d.name, `200 {s} ${F.sans}`, 100, 920); ctx.fillText(d.name, 80, 960);
        line(ctx, 82, 1004, 210, 1004, B.accent, 2);
        ctx.fillStyle = B.text; ctx.font = `300 46px ${F.sans}`; ctx.fillText(d.phone, 80, 1084);
        fit(ctx, d.email, `300 {s} ${F.sans}`, 38, 920); ctx.fillText(d.email, 80, 1140);
        ctx.fillStyle = B.accent; caps(ctx, d.label, 82, 1220, 18, 7);
      },
    },
    monogram: {
      email(ctx, d, B) {
        ctx.save(); ctx.globalAlpha = 0.09; ctx.fillStyle = B.accent; ctx.font = `400 380px ${F.play}`;
        ctx.textAlign = "right"; ctx.fillText(initials(d.name), 1180, 360); ctx.restore();
        ctx.strokeStyle = B.accent; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(200, 200, 148, 0, Math.PI * 2); ctx.stroke();
        photo(ctx, d, 64, 64, 272, 272, circle(200, 200, 136));
        ctx.fillStyle = B.text; fit(ctx, d.name, `400 {s} ${F.play}`, 58, 700); ctx.fillText(d.name, 400, 168);
        ctx.fillStyle = B.accent; ctx.beginPath(); ctx.arc(406, 204, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = B.text; ctx.font = `400 34px ${F.corm}`; ctx.fillText(d.phone, 400, 264);
        fit(ctx, d.email, `400 {s} ${F.corm}`, 30, 700); ctx.fillText(d.email, 400, 308);
        ctx.fillStyle = B.accent; caps(ctx, d.label, 402, 352, 13, 5);
      },
      text(ctx, d, B) {
        ctx.save(); ctx.globalAlpha = 0.07; ctx.fillStyle = B.accent; ctx.font = `400 760px ${F.play}`;
        ctx.textAlign = "center"; ctx.fillText(initials(d.name), 540, 1240); ctx.restore();
        ctx.strokeStyle = B.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(540, 420, 318, 0, Math.PI * 2); ctx.stroke();
        photo(ctx, d, 240, 120, 600, 600, circle(540, 420, 300));
        ctx.textAlign = "center"; ctx.fillStyle = B.text; fit(ctx, d.name, `400 {s} ${F.play}`, 88, 920); ctx.fillText(d.name, 540, 900);
        ctx.fillStyle = B.accent; ctx.beginPath(); ctx.arc(540, 950, 6, 0, Math.PI * 2); ctx.fill();
        ctx.textAlign = "center"; ctx.fillStyle = B.text; ctx.font = `400 52px ${F.corm}`; ctx.fillText(d.phone, 540, 1040);
        fit(ctx, d.email, `400 {s} ${F.corm}`, 44, 920); ctx.fillText(d.email, 540, 1098);
        ctx.textAlign = "left"; ctx.fillStyle = B.accent; caps(ctx, d.label, 540, 1180, 18, 7, "center");
      },
    },
    editorial: {
      email(ctx, d, B) {
        ctx.fillStyle = B.accent; ctx.fillRect(0, 0, 18, 400);
        photo(ctx, d, 52, 40, 300, 320, rect(52, 40, 300, 320));
        ctx.fillStyle = B.text; fit(ctx, d.name, `400 {s} ${F.bodoni}`, 66, 760); ctx.fillText(d.name, 400, 160);
        ctx.fillStyle = B.accent; caps(ctx, d.label, 402, 204, 13, 5);
        line(ctx, 400, 232, 1150, 232, B.accent, 1);
        ctx.fillStyle = B.text; ctx.font = `300 28px ${F.sans}`; ctx.fillText(d.phone, 400, 290);
        fit(ctx, d.email, `300 {s} ${F.sans}`, 26, 740); ctx.fillText(d.email, 400, 330);
      },
      text(ctx, d, B) {
        ctx.fillStyle = B.accent; ctx.fillRect(0, 0, 1080, 18);
        photo(ctx, d, 0, 18, 1080, 740, rect(0, 18, 1080, 740));
        ctx.fillStyle = B.text; fit(ctx, d.name, `400 {s} ${F.bodoni}`, 112, 920); ctx.fillText(d.name, 80, 900);
        ctx.fillStyle = B.accent; caps(ctx, d.label, 82, 958, 18, 7);
        line(ctx, 80, 1000, 1000, 1000, B.accent, 1.5);
        ctx.fillStyle = B.text; ctx.font = `300 46px ${F.sans}`; ctx.fillText(d.phone, 80, 1084);
        fit(ctx, d.email, `300 {s} ${F.sans}`, 38, 920); ctx.fillText(d.email, 80, 1140);
        ctx.fillStyle = B.accent; ctx.fillRect(0, 1332, 1080, 18);
      },
    },
    arch: {
      email(ctx, d, B) {
        ctx.strokeStyle = B.accent; ctx.lineWidth = 1.5; ctx.beginPath(); arch(52, 32, 256, 346)(ctx); ctx.stroke();
        photo(ctx, d, 62, 42, 236, 336, arch(62, 42, 236, 336));
        ctx.fillStyle = B.text; fit(ctx, d.name, `400 {s} ${F.corm}`, 70, 760); ctx.fillText(d.name, 370, 168);
        line(ctx, 372, 204, 412, 204, B.accent, 2);
        ctx.fillStyle = B.text; ctx.font = `400 34px ${F.corm}`; ctx.fillText(d.phone, 370, 264);
        fit(ctx, d.email, `400 {s} ${F.corm}`, 30, 760); ctx.fillText(d.email, 370, 308);
        ctx.fillStyle = B.accent; caps(ctx, d.label, 372, 352, 13, 5);
      },
      text(ctx, d, B) {
        ctx.strokeStyle = B.accent; ctx.lineWidth = 2; ctx.beginPath(); arch(130, 60, 820, 790)(ctx); ctx.stroke();
        photo(ctx, d, 146, 76, 788, 774, arch(146, 76, 788, 774));
        ctx.textAlign = "center"; ctx.fillStyle = B.text; fit(ctx, d.name, `400 {s} ${F.corm}`, 104, 920); ctx.fillText(d.name, 540, 990);
        line(ctx, 510, 1030, 570, 1030, B.accent, 2);
        ctx.textAlign = "center"; ctx.fillStyle = B.text; ctx.font = `400 52px ${F.corm}`; ctx.fillText(d.phone, 540, 1112);
        fit(ctx, d.email, `400 {s} ${F.corm}`, 44, 920); ctx.fillText(d.email, 540, 1170);
        ctx.textAlign = "left"; ctx.fillStyle = B.accent; caps(ctx, d.label, 540, 1250, 18, 7, "center");
      },
    },
  };

  function draw(canvas, kind, d) {
    const [W, H] = SIZES[kind], ctx = canvas.getContext("2d");
    canvas.width = W; canvas.height = H;
    const data = { ...d, kind, name: d.name || "Your Name", label: d.label || "Cash home buyer" };
    ctx.fillStyle = d.brand.bg; ctx.fillRect(0, 0, W, H);
    (L[d.layout] || L.atelier)[kind](ctx, data, d.brand);
  }
  // Draw only the photo frame (for the adjuster), with optional guides.
  function drawFrame(canvas, kind, d, guides) {
    const [w, h] = (FRAMES[d.layout] || FRAMES.atelier)[kind], ctx = canvas.getContext("2d");
    canvas.width = w; canvas.height = h;
    ctx.fillStyle = "#1b1b1b"; ctx.fillRect(0, 0, w, h);
    photo(ctx, { ...d, kind }, 0, 0, w, h, rect(0, 0, w, h));
    if (!guides) return;
    ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.lineWidth = Math.max(1, w / 400);
    for (const f of [1 / 3, 2 / 3]) { line(ctx, w * f, 0, w * f, h, "rgba(255,255,255,.4)", ctx.lineWidth); line(ctx, 0, h * f, w, h * f, "rgba(255,255,255,.4)", ctx.lineWidth); }
    const iw = d.img && (d.img.naturalWidth || d.img.width), ih = d.img && (d.img.naturalHeight || d.img.height);
    const a = iw ? fitAdj((d.adj || {})[kind], iw, ih, w, h) : DEFAULT_ADJ;
    const centered = Math.abs(a.ux - 0.5) < 0.01 && Math.abs(a.uy - 0.5) < 0.01;
    const col = centered ? "#ffd60a" : "#ffffff", L = Math.min(w, h) * 0.06, lw = Math.max(1.5, w / 260);
    line(ctx, w / 2 - L, h / 2, w / 2 + L, h / 2, col, lw); line(ctx, w / 2, h / 2 - L, w / 2, h / 2 + L, col, lw);
  }
  return { SIZES, FRAMES, DEFAULT_ADJ, fitAdj, fontsReady, draw, drawFrame };
})();
