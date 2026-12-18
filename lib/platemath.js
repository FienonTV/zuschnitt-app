// Plattenmaße: Spalten-/Zeilenmaß gilt, solange es keine individuelle Platte gibt (data.plates["c,r"]).
export const key = (c, r) => `${c},${r}`;
export const rect = (w, h) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
// Abschnitte: d.secs = Startspalten (ab Spalte 2 des Plans), z. B. [12]; jeder Abschnitt hat eigene Zeilenhöhen ("r" bzw. "r_abschnitt")
export const secOf = (d, c) => (d.secs || []).filter((s) => s <= c).length;
export const rowKey = (d, c, r) => { const s = secOf(d, c); return s ? `${r}_${s}` : `${r}`; };
export const rowDim = (d, c, r) => d.rows?.[rowKey(d, c, r)];
// Abschnitte in der Höhe: d.rsecs = Startzeilen; je Zeilenabschnitt eigene Spaltenbreiten/Bohrraster ("c" bzw. "c_abschnitt")
export const rsecOf = (d, r) => (d.rsecs || []).filter((s) => s <= r).length;
export const colKey = (d, c, r) => { const s = rsecOf(d, r); return s ? `${c}_${s}` : `${c}`; };
export const colDim = (d, c, r) => d.cols?.[colKey(d, c, r)];
// Fassadenmaterial je Platte (d.mats["c,r"] = Material-ID; Regeln in d._mat[id], nur zur Laufzeit geladen) und Unterkonstruktion (d.uks["c,r"] oder Baustellen-Standard d._uk)
export const matOf = (d, c, r) => { const id = d.mats?.[key(c, r)]; return id != null ? d._mat?.[id] || null : null; };
export const ukOf = (d, c, r) => d.uks?.[key(c, r)] || d._uk || 'alu';
export const holeDia = (d, c, r) => matOf(d, c, r)?.dia?.[ukOf(d, c, r)] || 5;
// passt die Platte (b × h) in ein Maximalformat des Materials? (auch gedreht)
export const fitsFormat = (m, b, h) => !m?.formats?.length || m.formats.some((f) => (b <= f.w + 0.5 && h <= f.h + 0.5) || (b <= f.h + 0.5 && h <= f.w + 0.5));
export const hasRules = (m) => !!m && (m.holeMax > 0 || m.holeMin > 0 || ['top', 'bottom', 'left', 'right'].some((k) => m.margins?.[k] > 0));
// Bohrraster nach Regeln des Materials (Vorschlag): Bohrungen am Randabstand links/rechts, in der Höhe gleichmäßig zwischen oben/unten
// mit Abstand zwischen holeMin und holeMax. edges (optional): { top(x), bot(x) } für schräge/geformte Platten
export function ruleHoles(w, h, m, edges) {
  const mg = m?.margins || {}, ml = mg.left > 0 ? mg.left : 80, mr = mg.right > 0 ? mg.right : 80, mt = mg.top > 0 ? mg.top : 80, mb = mg.bottom > 0 ? mg.bottom : 80;
  const xs = w - ml - mr > 1 ? [ml, w - mr] : [w / 2]; const out = [];
  for (const x of xs) {
    const y0 = (edges ? edges.top(x) : 0) + mt, y1 = (edges ? edges.bot(x) : h) - mb, span = y1 - y0; if (!(span >= 0)) continue;
    let n = m?.holeMax > 0 ? Math.ceil(span / m.holeMax - 1e-9) : 1; if (m?.holeMin > 0) n = Math.min(n, Math.max(1, Math.floor(span / m.holeMin + 1e-9))); n = Math.max(1, n);
    if (span === 0) { out.push({ x, y: y0 }); continue; }
    for (let i = 0; i <= n; i++) out.push({ x, y: Math.round((y0 + (span * i) / n) * 10) / 10 });
  }
  return out;
}
export const holeX = (h, w) => (h.from === 'R' ? w - h.mm : h.mm);
export const rasterY = (h, hh) => (h.from === 'B' ? hh - h.mm : h.mm);

// Bohrungen aus Spaltenbohrraster (x) und Höhenraster der Ansicht (y); ohne eigenes Höhenraster: 80 mm von oben und 80 mm von unten
export const DEFAULT_RASTER = [{ from: 'T', mm: 80 }, { from: 'B', mm: 80 }];
// edges (optional, schräge Zeile): { top(x), bot(x) } = Oberkante/Unterkante der Platte an der Stelle x – Raster „von oben/unten“ folgt dann der Schräge
export function defaultHoles(w, h, col, raster, edges) {
  const xs = (col?.holes || []).filter((x) => x.mm >= 0).map((x) => holeX(x, w));
  const rs = (raster || []).length ? raster : DEFAULT_RASTER;
  return xs.flatMap((x) => rs.map((y) => ({ x, y: edges ? (y.from === 'B' ? edges.bot(x) - y.mm : edges.top(x) + y.mm) : rasterY(y, h) })));
}

// Schräger Verlauf einer Zeile: rows[k] = { h: Höhe links, hr: Höhe rechts, slope: 'top'|'bottom', fuge: mm }.
// Die Schräge läuft linear über die ganze Zeile (alle Spalten des Abschnitts inkl. Fugen); jede Platte bekommt ihre eigene Höhe links/rechts.
export function slopeOf(d, c, r) {
  const rd = rowDim(d, c, r); if (!rd || !(rd.h > 0) || !(rd.hr > 0) || !rd.slope) return null;
  const st = [0, ...(d.secs || [])], si = secOf(d, c), nCols = Math.max(-1, ...(d.panels || []).map((p) => p.c)) + 1, c0 = st[si], c1 = (st[si + 1] ?? nCols) - 1;
  const fuge = rd.fuge >= 0 ? rd.fuge : 10; let x = 0, first = true, mine = null;
  for (let cc = c0; cc <= c1; cc++) {
    const w = colDim(d, cc, r)?.w; const has = (d.panels || []).some((p) => p.c === cc);
    if (!(w > 0)) { if (has) return null; continue; }
    if (!first) x += fuge; if (cc === c) mine = [x, x + w]; x += w; first = false;
  }
  if (!mine || !(x > 0)) return null;
  const at = (px) => rd.h + (rd.hr - rd.h) * (px / x); const hl = at(mine[0]), hr = at(mine[1]), w = mine[1] - mine[0], hmax = Math.max(hl, hr), top = rd.slope !== 'bottom';
  const poly = top ? [{ x: 0, y: hmax - hl }, { x: w, y: hmax - hr }, { x: w, y: hmax }, { x: 0, y: hmax }] : [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: hr }, { x: 0, y: hl }];
  const lin = (a, b) => (px) => a + (b - a) * (px / w);
  const edges = top ? { top: lin(hmax - hl, hmax - hr), bot: () => hmax } : { top: () => 0, bot: lin(hl, hr) };
  return { hl, hr, hmax, poly, edges, total: x };
}


// Zustand einer Platte: 'indiv' (eigene Maße), 'dims' (aus Spalte+Zeile), 'open' (noch keine Maße), 'off' (keine Platte)
export function plateState(d, c, r) {
  if (d.off?.[key(c, r)]) return 'off';
  if (d.plates?.[key(c, r)]) return 'indiv';
  return colDim(d, c, r)?.w > 0 && rowDim(d, c, r)?.h > 0 ? 'dims' : 'open';
}

// Standard-Bohrungen: Spaltenbohrraster, sonst (Material mit Regeln zugewiesen) Vorschlag nach Regeln
function holesFor(d, c, r, w, h, col, edges) { const m = matOf(d, c, r); return !(col?.holes || []).length && hasRules(m) ? ruleHoles(w, h, m, edges) : defaultHoles(w, h, col, d.raster, edges); }

// wirksame Platte: individuell, sonst Rechteck aus Spalte × Zeile (falls bekannt)
export function effectivePlate(d, c, r) {
  const k = key(c, r), own = d.plates?.[k]; const cd = colDim(d, c, r), w = cd?.w, h = rowDim(d, c, r)?.h, known = w > 0 && h > 0; const sl = !own && known ? slopeOf(d, c, r) : null;
  if (own) return { poly: own.poly, holes: own.holes || [], cuts: own.cuts || [], note: own.note || '', custom: true, known: true, w, h };
  const shp = d.panels?.find((p) => p.c === c && p.r === r)?.shape; // Form aus DXF (z. B. Giebel-Trapez), auf w×h skaliert
  if (sl) return { poly: sl.poly, holes: holesFor(d, c, r, w, sl.hmax, cd, sl.edges), cuts: [], note: '', custom: false, known: true, w, h: sl.hmax, hl: sl.hl, hr: sl.hr };
  if (known) return { poly: shp ? shp.map(([u, v]) => ({ x: u * w, y: v * h })) : rect(w, h), holes: holesFor(d, c, r, w, h, cd), cuts: [], note: '', custom: false, known: true, w, h };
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

// ---- Plattennummern: gleiche Platten (Form, Bohrungen, Ausschnitte) bekommen automatisch dieselbe Nummer; d.nums["c,r"] überschreibt von Hand ----
export function signature(e) {
  if (!e.poly || e.poly.length < 3) return null;
  const bb = bbox(e.poly); let P = e.poly.map((q) => [Math.round(q.x - bb.x0), Math.round(q.y - bb.y0)]);
  const area = P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0); if (area < 0) P = P.reverse();
  let s = 0; P.forEach((p, i) => { if (p[1] < P[s][1] || (p[1] === P[s][1] && p[0] < P[s][0])) s = i; }); P = [...P.slice(s), ...P.slice(0, s)];
  const hs = (e.holes || []).map((h) => [Math.round(h.x - bb.x0), Math.round(h.y - bb.y0)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cs = (e.cuts || []).map((c) => (c.t === 'circle' ? ['c', Math.round(c.x - bb.x0), Math.round(c.y - bb.y0), Math.round(c.r)] : ['r', Math.round(c.x - bb.x0), Math.round(c.y - bb.y0), Math.round(c.w), Math.round(c.h)]).join(',')).sort();
  return JSON.stringify([P, hs, cs]);
}
// -> Map("c,r" -> { n: Beschriftung, manual: bool, sig }); Reihenfolge der automatischen Nummern: Zeile für Zeile, links nach rechts
// shared (optional): { seen: Map(sig -> Nr), n } – gemeinsamer Nummernplan über alle Ansichten einer Baustelle (wird fortgeschrieben)
export function newNumbering() { return { seen: new Map(), n: 0 }; }
export const cloneNumbering = (st) => ({ seen: new Map(st.seen), n: st.n });
export function numberPlates(d, shared = newNumbering()) {
  const out = new Map();
  const list = (d.panels || []).filter((p) => !d.off?.[key(p.c, p.r)]).slice().sort((a, b) => a.r - b.r || a.c - b.c);
  for (const p of list) {
    const k = key(p.c, p.r), e = effectivePlate(d, p.c, p.r), sig = e.known ? signature(e) : null, man = d.nums?.[k];
    if (man != null && String(man).trim() !== '') { out.set(k, { n: String(man).trim(), manual: true, sig }); continue; }
    if (!sig) continue;
    if (!shared.seen.has(sig)) shared.seen.set(sig, String(++shared.n));
    out.set(k, { n: shared.seen.get(sig), manual: false, sig });
  }
  return out;
}
// Nummernplan nach den ersten Ansichten (Reihenfolge der Baustelle), Grundlage für die folgende Ansicht
export function numberingAfter(datas) { const st = newNumbering(); for (const d of datas) numberPlates(d, st); return st; }

// Oberkante/Unterkante eines beliebigen Plattenpolygons an der Stelle x (für Raster „von oben/unten“ auch bei Schrägen)
export function polyEdges(poly) {
  const ys = (x) => { const out = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; if (a.x === b.x) { if (Math.abs(a.x - x) < 1e-6) out.push(a.y, b.y); continue; } const t = (x - a.x) / (b.x - a.x); if (t >= -1e-9 && t <= 1 + 1e-9) out.push(a.y + t * (b.y - a.y)); } return out.length ? out : [0]; };
  return { top: (x) => Math.min(...ys(x)), bot: (x) => Math.max(...ys(x)) };
}
// Bohrungen nach Materialregeln für ein beliebiges Polygon (Koordinaten wie im Polygon)
export function ruleHolesPoly(poly, m) {
  const bb = bbox(poly), w = bb.x1 - bb.x0, h = bb.y1 - bb.y0, ed = polyEdges(poly);
  const edges = { top: (x) => ed.top(x + bb.x0) - bb.y0, bot: (x) => ed.bot(x + bb.x0) - bb.y0 };
  return ruleHoles(w, h, m, edges).map((q) => ({ x: r1(q.x + bb.x0), y: r1(q.y + bb.y0) }));
}
// Bohrungen für ein Polygon aus Spaltenraster (X) und Höhenraster (Y); Koordinaten wie im Polygon (Platten-Ursprung = bbox-Ecke oben links)
export function rasterHoles(poly, col, raster) {
  const bb = bbox(poly), w = bb.x1 - bb.x0, h = bb.y1 - bb.y0, ed = polyEdges(poly);
  const edges = { top: (x) => ed.top(x + bb.x0) - bb.y0, bot: (x) => ed.bot(x + bb.x0) - bb.y0 };
  return defaultHoles(w, h, col, raster, edges).map((q) => ({ x: r1(q.x + bb.x0), y: r1(q.y + bb.y0) }));
}

// Y-Positionen des Höhenrasters an der Stelle x (Polygon-Koordinaten); ohne eigenes Raster: 80 mm von oben/unten
export function rasterYsAt(poly, x, raster) {
  const ed = polyEdges(poly), rs = (raster || []).length ? raster : DEFAULT_RASTER;
  return rs.map((r) => r1(r.from === 'B' ? ed.bot(x) - r.mm : ed.top(x) + r.mm));
}
