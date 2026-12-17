// Plan (PDF oder Bild) -> Ansichten mit erkannten Platten. Läuft komplett im Browser/der App (pdf.js + Bilderkennung).
import { parseDwg } from './dwgread.js?v=mxrcaes0';
import { detectViews, detectViewsFromRects } from './platedetect.js?v=mxrcaes0';
import { extractRects, findPlates } from './vecplates.js?v=mxrcaes0';
import { parseDxf, layersOf, platesOfLayer, platesToComps } from './dxfplates.js?v=mxrcaes0';

const loadScript = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('PDF-Modul konnte nicht geladen werden')); document.head.appendChild(s); });

let pdfReady = null;
export function loadPdfjs() {
  if (window.pdfjsLib?.GlobalWorkerOptions?.workerSrc) return Promise.resolve(window.pdfjsLib);
  return (pdfReady ||= (async () => {
    if (!window.pdfjsLib) {
      const inline = document.getElementById('vendor-pdfjs'); // Büro-Einzeldatei: Bibliothek ist eingebettet
      if (inline) { const s = document.createElement('script'); s.textContent = inline.textContent; document.head.appendChild(s); } else await loadScript('lib/vendor/pdf.min.js');
    }
    const txt = document.getElementById('vendor-pdfworker')?.textContent || await (await fetch('lib/vendor/pdf.worker.min.js')).text();
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([txt], { type: 'application/javascript' }));
    return window.pdfjsLib;
  })().catch((e) => { pdfReady = null; throw e; }));
}

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const NAME_RE = /(nord|ost|süd|sued|west)[a-zäöü\- ]*ansicht|ansicht|schnitt|fassade/i;

// Titel einer Ansicht aus den Textstellen des PDFs: nächster passender Text oberhalb/innerhalb des Rahmens
function titleFor(box, texts, pad) {
  let best = null, bd = Infinity;
  for (const t of texts) {
    if (!NAME_RE.test(t.s)) continue;
    const dx = t.x < box.x - pad ? box.x - pad - t.x : t.x > box.x + box.w + pad ? t.x - (box.x + box.w + pad) : 0;
    const dy = t.y < box.y - pad * 1.5 ? box.y - pad * 1.5 - t.y : t.y > box.y + box.h + pad * 1.5 ? t.y - (box.y + box.h + pad * 1.5) : 0;
    const d = Math.hypot(dx, dy) + Math.hypot(t.x - box.x, t.y - box.y) * 0.01;
    if (d < bd) { bd = d; best = t; }
  }
  return bd < pad * 2 ? best.s.trim() : null;
}

async function pageCanvases(file, onProgress) {
  const out = []; // {canvas, texts, label}
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    onProgress?.('PDF wird geöffnet …'); const pdfjs = await loadPdfjs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    for (let n = 1; n <= Math.min(pdf.numPages, 8); n++) {
      onProgress?.(`Seite ${n} von ${pdf.numPages} wird gezeichnet …`);
      const page = await pdf.getPage(n); const v1 = page.getViewport({ scale: 1 });
      const s = Math.min(4, Math.max(1, 3800 / Math.max(v1.width, v1.height)), Math.sqrt(16e6 / (v1.width * v1.height)));
      const vp = page.getViewport({ scale: s }); const canvas = canvasOf(Math.round(vp.width), Math.round(vp.height));
      const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      let texts = [];
      try { const tc = await page.getTextContent(); texts = tc.items.filter((i) => i.str && i.str.trim()).map((i) => { const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]); return { s: i.str, x, y }; }); } catch { /* ohne Titel */ }
      // Vektorformen (Rechtecke mit gleichmäßiger Fuge) – unabhängig von Farben
      let plates = null; try { const ol = await page.getOperatorList(); const fp = findPlates(extractRects(ol, pdfjs.OPS, vp.transform)); if (fp.rects.length >= 6) plates = fp; } catch { /* Fallback: Bilderkennung */ }
      out.push({ canvas, texts, plates, label: pdf.numPages > 1 ? `Seite ${n}` : '' });
    }
  } else {
    onProgress?.('Bild wird geladen …');
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild konnte nicht gelesen werden')); i.src = url; });
    const k = Math.min(1, 4200 / Math.max(img.naturalWidth, img.naturalHeight)); const canvas = canvasOf(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
    const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height); URL.revokeObjectURL(url);
    out.push({ canvas, texts: [], label: '' });
  }
  return out;
}

// DXF: Platten aus gewählter Ebene (Formen inkl. Trapez/Dreieck); Vorschaubild wird gezeichnet
async function importDxf(file, { onProgress, chooseLayer }) {
  let ents;
  if (/\.dwg$/i.test(file.name)) { onProgress?.('DWG wird gelesen …'); ents = await parseDwg(await file.arrayBuffer()); }
  else {
    onProgress?.('DXF wird gelesen …'); const text = await file.text();
    if (/^AC10/.test(text) || text.slice(0, 200).includes('\u0000')) throw new Error('Diese Datei ist DWG/Binär. Bitte als .dwg hochladen oder in CAD als ASCII-DXF speichern.');
    ents = parseDxf(text);
  }
  const layers = layersOf(ents).filter((l) => l.closed + l.lines >= 3);
  if (!layers.length) return { views: [], method: 'dxf' };
  const layer = layers.length === 1 || !chooseLayer ? layers[0].name : await chooseLayer(layers);
  if (layer == null) return { views: [], method: 'dxf', cancelled: true };
  onProgress?.('Platten werden erkannt …');
  const polys = platesOfLayer(ents, layer); if (!polys.length) return { views: [], method: 'dxf' };
  const comps = platesToComps(polys); const det = detectViewsFromRects(comps, 1e9); const views = [];
  for (const v of det.sort((a, b) => (Math.abs(a.box.y - b.box.y) < 1000 ? a.box.x - b.box.x : a.box.y - b.box.y))) {
    const k = 2400 / Math.max(v.box.w, v.box.h, 1), pad = Math.round(Math.max(v.box.w, v.box.h) * k * 0.05) + 20;
    const W = Math.round(v.box.w * k) + 2 * pad, H = Math.round(v.box.h * k) + 2 * pad; const c = canvasOf(W, H), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const panels = v.panels.map((p) => {
      const x = Math.round(p.x * k) + pad, y = Math.round(p.y * k) + pad, w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k)); let shape = null;
      if (p.poly) { const a = p.poly.reduce((s2, q, i) => { const n = p.poly[(i + 1) % p.poly.length]; return s2 + (q.x * n.y - n.x * q.y); }, 0) / 2; if (p.poly.length !== 4 || Math.abs(a) / (p.w * p.h) < 0.985) { let P = p.poly.map((q) => [(q.x - p.x) / p.w, (q.y - p.y) / p.h]); if (a < 0) P.reverse(); /* im Uhrzeigersinn (y nach unten) */ let i0 = 0; P.forEach((q, i) => { if (q[0] + q[1] < P[i0][0] + P[i0][1]) i0 = i; }); P = [...P.slice(i0), ...P.slice(0, i0)]; /* Punkt 1 = links oben */ shape = P.map(([u, v]) => [Math.round(u * 1000) / 1000, Math.round(v * 1000) / 1000]); } }
      g.beginPath(); (p.poly || [{ x: p.x, y: p.y }, { x: p.x + p.w, y: p.y }, { x: p.x + p.w, y: p.y + p.h }, { x: p.x, y: p.y + p.h }]).forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q.x * k + pad, q.y * k + pad)); g.closePath(); g.fillStyle = '#e5e9f0'; g.fill(); g.strokeStyle = '#475569'; g.lineWidth = 2; g.stroke();
      return shape ? { c: p.c, r: p.r, x, y, w, h, shape } : { c: p.c, r: p.r, x, y, w, h };
    });
    views.push({ name: `${layer} · Ansicht ${views.length + 1}`, image: c.toDataURL('image/jpeg', 0.85), imgW: W, imgH: H, plan: file.name, data: { panels } });
  }
  return { views, color: null, method: 'dxf' };
}

// -> { views: [{ name, image, imgW, imgH, data:{panels,...}, plan }], info }
export async function importPlan(file, { onProgress, color, chooseLayer } = {}) {
  if (/\.(dxf|dwg)$/i.test(file.name)) return importDxf(file, { onProgress, chooseLayer });
  const pages = await pageCanvases(file, onProgress); const views = []; let colorFound = null, method = null;
  for (const pg of pages) {
    onProgress?.('Platten werden erkannt …');
    const { width, height } = pg.canvas; const ctx = pg.canvas.getContext('2d', { willReadFrequently: true });
    // 1. Form/Fuge aus den PDF-Vektoren (keine Farben), 2. nur falls keine Vektoren da sind (Foto/Scan): Farberkennung
    let det = { views: [], color: null }; if (pg.plates) { det.views = detectViewsFromRects(pg.plates.rects, height); method = 'form'; }
    if (!det.views.length) { det = detectViews(ctx.getImageData(0, 0, width, height), { color }); if (det.views.length) method = 'farbe'; }
    colorFound ||= det.color;
    for (const v of det.views) {
      const mh = v.panels.map((p) => p.h).sort((a, b) => a - b)[Math.floor(v.panels.length / 2)] || 40;
      const padL = Math.round(mh * 1.5), padT = Math.round(mh * 2.6), padR = Math.round(mh * 1.5), padB = Math.round(mh * 1.2);
      const x0 = Math.max(0, v.box.x - padL), y0 = Math.max(0, v.box.y - padT), x1 = Math.min(width, v.box.x + v.box.w + padR), y1 = Math.min(height, v.box.y + v.box.h + padB);
      const cw = x1 - x0, ch = y1 - y0, k = Math.min(1, 2600 / Math.max(cw, ch));
      const c2 = canvasOf(Math.max(1, Math.round(cw * k)), Math.max(1, Math.round(ch * k))); const c2x = c2.getContext('2d');
      c2x.fillStyle = '#fff'; c2x.fillRect(0, 0, c2.width, c2.height); c2x.drawImage(pg.canvas, x0, y0, cw, ch, 0, 0, c2.width, c2.height);
      const ox = v.box.x - x0, oy = v.box.y - y0;
      const panels = v.panels.map((p) => ({ c: p.c, r: p.r, x: Math.round((p.x + ox) * k), y: Math.round((p.y + oy) * k), w: Math.max(1, Math.round(p.w * k)), h: Math.max(1, Math.round(p.h * k)) }));
      const t = titleFor(v.box, pg.texts, mh * 3);
      views.push({ name: [t || `Ansicht ${views.length + 1}`, pg.label].filter(Boolean).join(' · '), image: c2.toDataURL('image/jpeg', 0.85), imgW: c2.width, imgH: c2.height, plan: file.name, data: { panels } });
    }
  }
  // doppelte Namen unterscheiden
  const seen = new Map(); for (const v of views) { const n = (seen.get(v.name) || 0) + 1; seen.set(v.name, n); if (n > 1) v.name += ` (${n})`; }
  return { views, color: colorFound, method };
}
