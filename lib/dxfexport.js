// DXF-Export einer Ansicht mit den eingegebenen Maßen: Raster wie in der Ansicht, Platten in Istmaß (mm),
// auf Wunsch mit Abstand auseinandergezogen. Ebenen: PLATTEN, BOHRUNG, AUSSCHNITT, TEXT.
import { effectivePlate, numberPlates, bbox, secOf, rowKey, rowDim, key } from './platemath.js?v=mxrap0va';

const HOLE_R = 2.5; // Bohrung als Kreis ⌀5 mm (Mittelpunkt = Bohrposition)

export function layoutMm(d, { gap = 10, secGap = 500 } = {}) {
  const panels = (d.panels || []).filter((p) => !d.off?.[key(p.c, p.r)]);
  const nCols = Math.max(-1, ...panels.map((p) => p.c)) + 1, nRows = Math.max(-1, ...panels.map((p) => p.r)) + 1;
  const items = [], skipped = [];
  const E = new Map(); for (const p of panels) { const e = effectivePlate(d, p.c, p.r); if (e.known && e.poly) E.set(key(p.c, p.r), e); else skipped.push({ c: p.c, r: p.r }); }
  // Spaltenbreite = Plattenbreite; x läuft über alle Spalten, zwischen Abschnitten größerer Abstand
  const colW = []; for (let c = 0; c < nCols; c++) { let w = 0; for (const p of panels) if (p.c === c) { const e = E.get(key(c, p.r)); if (e) { const b = bbox(e.poly); w = Math.max(w, b.x1 - b.x0); } } colW[c] = w; }
  const colX = []; let x = 0, prevSec = 0;
  for (let c = 0; c < nCols; c++) { const s = secOf(d, c); if (c > 0 && s !== prevSec) x += secGap - gap; prevSec = s; colX[c] = x; x += colW[c] + (colW[c] > 0 ? gap : 0); }
  // Zeilenhöhe je Abschnitt (Zeilen unten nach oben, unten bündig)
  const nSec = Math.max(0, ...Array.from({ length: nCols }, (_, c) => secOf(d, c))) + 1;
  const rowH = []; const rowBot = [];
  for (let s = 0; s < nSec; s++) {
    rowH[s] = []; for (let r = 0; r < nRows; r++) { let h = 0; for (const p of panels) if (p.r === r && secOf(d, p.c) === s) { const e = E.get(key(p.c, r)); if (e) { const b = bbox(e.poly); h = Math.max(h, b.y1 - b.y0); } } rowH[s][r] = h; }
    rowBot[s] = []; let y = 0; for (let r = nRows - 1; r >= 0; r--) { rowBot[s][r] = y; y += rowH[s][r] + (rowH[s][r] > 0 ? gap : 0); }
  }
  for (const p of panels) {
    const e = E.get(key(p.c, p.r)); if (!e) continue; const b = bbox(e.poly), s = secOf(d, p.c), h = b.y1 - b.y0;
    const top = rowDim(d, p.c, p.r)?.slope === 'bottom' && e.hl != null; // Schräge unten: oben bündig, sonst unten bündig
    const yBot = top ? rowBot[s][p.r] + rowH[s][p.r] - h : rowBot[s][p.r];
    const X = (q) => colX[p.c] + (q.x - b.x0), Y = (q) => yBot + (b.y1 - q.y);
    items.push({ c: p.c, r: p.r, e, poly: e.poly.map((q) => [X(q), Y(q)]), holes: (e.holes || []).map((q) => [X(q), Y(q)]),
      cuts: (e.cuts || []).map((c) => (c.t === 'circle' ? { t: 'circle', x: X(c), y: Y(c), r: c.r } : { t: 'rect', x: X({ x: c.x - c.w / 2, y: 0 }), y: Y({ x: 0, y: c.y + c.h / 2 }), w: c.w, h: c.h })),
      w: b.x1 - b.x0, h });
  }
  return { items, skipped };
}

const f = (v) => (Math.round(v * 1000) / 1000).toString();
export function buildDxf(d, opts = {}) {
  const o = { holes: true, cuts: true, labels: true, ...opts }; const { items, skipped } = layoutMm(d, o); const nums = numberPlates(d, opts.numbering);
  const out = []; const add = (...a) => out.push(...a.map(String));
  const layers = ['PLATTEN', 'BOHRUNG', 'AUSSCHNITT', 'TEXT'];
  add(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  add(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length);
  layers.forEach((n, i) => add(0, 'LAYER', 2, n, 70, 0, 62, [7, 1, 5, 3][i], 6, 'CONTINUOUS'));
  add(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const poly = (pts, layer) => { add(0, 'LWPOLYLINE', 8, layer, 90, pts.length, 70, 1); for (const p of pts) add(10, f(p[0]), 20, f(p[1])); };
  const text = (x, y, h, s, layer = 'TEXT') => add(0, 'TEXT', 8, layer, 10, f(x), 20, f(y), 40, f(h), 1, s, 72, 1, 11, f(x), 21, f(y));
  for (const it of items) {
    poly(it.poly, 'PLATTEN');
    if (o.holes) for (const h of it.holes) add(0, 'CIRCLE', 8, 'BOHRUNG', 10, f(h[0]), 20, f(h[1]), 40, HOLE_R);
    if (o.cuts) for (const c of it.cuts) { if (c.t === 'circle') add(0, 'CIRCLE', 8, 'AUSSCHNITT', 10, f(c.x), 20, f(c.y), 40, f(c.r)); else poly([[c.x, c.y - c.h], [c.x + c.w, c.y - c.h], [c.x + c.w, c.y], [c.x, c.y]], 'AUSSCHNITT'); }
    if (o.labels) {
      const xs = it.poly.map((p) => p[0]), ys = it.poly.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, th = Math.max(12, Math.min(60, it.w / 12, it.h / 6));
      const n = nums.get(`${it.c},${it.r}`)?.n; if (n) text(cx, cy + th * 0.4, th * 1.6, n); text(cx, cy - th * 1.2, th * 0.8, `S${it.c + 1}/Z${it.r + 1}  ${Math.round(it.w)}x${Math.round(it.h)}`);
    }
  }
  add(0, 'ENDSEC', 0, 'EOF');
  return { dxf: out.join('\n') + '\n', count: items.length, skipped: skipped.length };
}
