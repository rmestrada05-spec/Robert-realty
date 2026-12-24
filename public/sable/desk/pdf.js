// Opens a PDF in the browser and hands back the words on each page, and a picture of each page when asked.
const V = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/";
export const MAX_PAGES = 40;
let lib = null;
const load = () => lib ||= import(V + "pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = V + "pdf.worker.min.mjs"; return m; }).catch(() => { lib = null; throw new Error("Couldn't open the PDF reader. Check your connection and try again."); });
export async function readPdf(file, onPage, pictures) {
  if (file.size > 4e7) throw new Error("That PDF is over 40 MB. Send a smaller copy.");
  const m = await load(); let pdf;
  try { pdf = await m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise; }
  catch (e) { throw new Error(e?.name === "PasswordException" ? "That PDF has a password. Save a copy without one and try again." : "That file didn't open. Make sure it's a PDF."); }
  try {
    if (pdf.numPages > MAX_PAGES && pictures) throw new Error(`That PDF is ${pdf.numPages} pages. Send ${MAX_PAGES} or fewer.`);
    const out = [], canvas = document.createElement("canvas");
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
      const p = await pdf.getPage(n), t = await p.getTextContent(), notes = await p.getAnnotations();
      // Dates and prices typed into a form sit in fields, not in the page's own text.
      const typed = notes.map((a) => a.subtype === "Widget" ? (a.fieldValue && a.fieldValue !== "Off" ? `${a.alternativeText || a.fieldName || "Field"}: ${[].concat(a.fieldValue).join(", ")}` : "") : a.subtype === "FreeText" ? a.contentsObj?.str || "" : "").filter(Boolean);
      const text = (t.items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim() + (typed.length ? `\n\nTyped into this page:\n${typed.join("\n")}` : "")).trim();
      let jpg = null;
      if (pictures) {
        const w = p.getViewport({ scale: 1 }).width, v = p.getViewport({ scale: 1240 / w }); canvas.width = v.width; canvas.height = v.height;
        await p.render({ canvasContext: canvas.getContext("2d"), viewport: v, background: "#fff" }).promise; jpg = canvas.toDataURL("image/jpeg", .62).split(",")[1];
      }
      out.push(text); await onPage?.(n, pdf.numPages, jpg); p.cleanup();
    }
    canvas.width = canvas.height = 0; return out;
  } finally { pdf.destroy(); }
}
