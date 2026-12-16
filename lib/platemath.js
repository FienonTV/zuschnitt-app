// Plattenmaße: Spalten-/Zeilenmaß gilt, solange es keine individuelle Platte gibt (data.plates["c,r"]).
export const key = (c, r) => `${c},${r}`;
export const rect = (w, h) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
// Abschnitte: d.secs = Startspalten (ab Spalte 2 des Plans), z. B. [12]; jeder Abschnitt hat eigene Zeilenhöhen ("r" bzw. "r_abschnitt")
export const secOf = (d, c) => (d.secs || []).filter((s) => s <= c).length;
export const rowKey = (d, c, r) => { const s = secOf(d, c); return s ? `${r}_${s}` : `${r}`; };
export const rowDim = (d, c, r) => d.rows?.[rowKey(d, c, r)];
export const holeX = (h, w) => (h.from === 'R' ? w - h.mm : h.mm);
export const rasterY = (h, hh) => (h.from === 'B' ? hh - h.mm : h.mm);

// Bohrungen aus Spaltenbohrraster (x) und Höhenraster der Ansicht (y); ohne eigenes Höhenraster: 80 mm von oben und 80 mm von unten
export const DEFAULT_RASTER = [{ from: 'T', mm: 80 }, { from: 'B', mm: 80 }];
export function defaultHoles(w, h, col, raster) {
  const xs = (col?.holes || []).filter((x) => x.mm >= 0).map((x) => holeX(x, w));
  const ys = (raster || []).length ? raster.map((y) => rasterY(y, h)) : DEFAULT_RASTER.map((y) => rasterY(y, h));
  return xs.flatMap((x) => ys.map((y) => ({ x, y })));
}

// Zustand einer Platte: 'indiv' (eigene Maße), 'dims' (aus Spalte+Zeile), 'open' (noch keine Maße), 'off' (keine Platte)
export function plateState(d, c, r) {
  if (d.off?.[key(c, r)]) return 'off';
  if (d.plates?.[key(c, r)]) return 'indiv';
  return d.cols?.[c]?.w > 0 && rowDim(d, c, r)?.h > 0 ? 'dims' : 'open';
}

// wirksame Platte: individuell, sonst Rechteck aus Spalte × Zeile (falls bekannt)
export function effectivePlate(d, c, r) {
  const k = key(c, r), own = d.plates?.[k]; const w = d.cols?.[c]?.w, h = rowDim(d, c, r)?.h, known = w > 0 && h > 0;
  if (own) return { poly: own.poly, holes: own.holes || [], cuts: own.cuts || [], note: own.note || '', custom: true, known: true, w, h };
  const shp = d.panels?.find((p) => p.c === c && p.r === r)?.shape; // Form aus DXF (z. B. Giebel-Trapez), auf w×h skaliert
  if (known) return { poly: shp ? shp.map(([u, v]) => ({ x: u * w, y: v * h })) : rect(w, h), holes: defaultHoles(w, h, d.cols[c], d.raster), cuts: [], note: '', custom: false, known: true, w, h };
  return { poly: null, holes: [], cuts: [], note: '', custom: false, known: false, w: w > 0 ? w : null, h: h > 0 ? h : null };
}

export const bbox = (poly) => { const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
export const polyArea = (poly) => Math.abs(poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + (p.x * q.y - q.x * p.y); }, 0) / 2);
export const r1 = (v) => Math.round(v * 10) / 10;

// Liste aller Platten für Export
export function plateList(d) {
  return (d.panels || []).filter((p) => !d.off?.[key(p.c, p.r)]).map((p) => {
    const e = effectivePlate(d, p.c, p.r); const bb = e.poly ? bbox(e.poly) : null;
    return { c: p.c + 1, r: p.r + 1, state: plateState(d, p.c, p.r), w: bb ? r1(bb.x1 - bb.x0) : '', h: bb ? r1(bb.y1 - bb.y0) : '', points: e.poly ? e.poly.length : '', holes: e.holes.length, cuts: e.cuts.length, note: e.note };
  });
}
