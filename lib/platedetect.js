// Erkennung von Fassadenplatten in einer gerasterten Ansicht (Plan als Bild).
// Idee: Platten sind in der Ansicht in EINER Füllfarbe dargestellt (z. B. grün), Fugen/Fenster/Maße haben andere Farben.
// 1. Plattenfarbe bestimmen (häufigste kräftige Farbe) 2. Maske -> zusammenhängende Flächen = Platten
// 3. Flächen zu Ansichten gruppieren 4. Spalten/Zeilen aus den Kanten ableiten.
// Eingabe: { data: Uint8ClampedArray (RGBA), width, height }. Reine Funktionen, ohne DOM.

const sat = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };

// häufigste "kräftige" Farbe (keine Weiß/Grau/Schwarz-Töne, keine reinen Linienfarben Blau/Rot)
export function dominantColor(img) {
  const { data, width, height } = img; const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 400000)));
  const hist = new Map();
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
    const i = (y * width + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
    if (sat(r, g, b) < 0.25 || Math.max(r, g, b) < 60) continue;
    if ((r === 0 && g === 0 && b === 255) || (r === 255 && g === 0 && b === 0)) continue;
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3); hist.set(k, (hist.get(k) || 0) + 1);
  }
  let best = -1, bc = 0; for (const [k, c] of hist) if (c > bc) { bc = c; best = k; }
  if (best < 0) return null;
  return [((best >> 10) & 31) * 8 + 4, ((best >> 5) & 31) * 8 + 4, (best & 31) * 8 + 4];
}

export function colorMask(img, color, tol = 40) {
  const { data, width, height } = img; const m = new Uint8Array(width * height);
  const [cr, cg, cb] = color;
  for (let p = 0, i = 0; p < m.length; p++, i += 4) m[p] = (Math.abs(data[i] - cr) + Math.abs(data[i + 1] - cg) + Math.abs(data[i + 2] - cb) <= tol * 1.5) ? 1 : 0;
  return m;
}

// zusammenhängende Flächen (4er-Nachbarschaft) -> [{x,y,w,h,area}]
export function components(mask, width, height, minArea = 200) {
  const lab = new Int32Array(width * height); let n = 0; const out = [];
  const stack = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || lab[s]) continue;
    n++; let x0 = width, y0 = height, x1 = 0, y1 = 0, area = 0; stack.push(s); lab[s] = n;
    while (stack.length) {
      const p = stack.pop(); const x = p % width, y = (p - x) / width; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = n; stack.push(p - 1); }
      if (x < width - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = n; stack.push(p + 1); }
      if (y > 0 && mask[p - width] && !lab[p - width]) { lab[p - width] = n; stack.push(p - width); }
      if (y < height - 1 && mask[p + width] && !lab[p + width]) { lab[p + width] = n; stack.push(p + width); }
    }
    if (area >= minArea) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area });
  }
  return out;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// Werte (Kanten) zu Gruppen zusammenfassen: sortiert, Abstand <= tol gehört zur selben Gruppe. Liefert Gruppenmittel.
export function cluster1D(values, tol) {
  const v = [...values].sort((a, b) => a - b); const groups = [];
  for (const x of v) { const g = groups[groups.length - 1]; if (g && x - g.max <= tol) { g.sum += x; g.n++; g.max = x; } else groups.push({ sum: x, n: 1, max: x, min: x }); }
  return groups.map((g) => g.sum / g.n);
}
const nearest = (arr, x) => { let bi = 0, bd = Infinity; arr.forEach((a, i) => { const d = Math.abs(a - x); if (d < bd) { bd = d; bi = i; } }); return bi; };

// Raster entlang einer Achse: Kanten (Anfang/Ende jeder Fläche) clustern, nur gut gestützte Kanten behalten
// (Flächen, die z. B. von Beschriftungen angeschnitten sind, erzeugen wenig gestützte Kanten und fallen weg).
// Liefert Intervalle [von,bis] zwischen aufeinanderfolgenden Rasterkanten.
export function axisGrid(spans, tol, minSize) {
  const edges = []; spans.forEach(([a, b]) => { edges.push(a, b); });
  const sorted = [...edges].sort((x, y) => x - y); const cl = [];
  for (const v of sorted) { const g = cl[cl.length - 1]; if (g && v - g.last <= tol) { g.sum += v; g.n++; g.last = v; } else cl.push({ sum: v, n: 1, last: v }); }
  const maxN = Math.max(...cl.map((c) => c.n)); const keep = cl.filter((c) => c.n >= Math.max(2, maxN * 0.2)).map((c) => c.sum / c.n);
  const out = []; for (let i = 0; i + 1 < keep.length; i++) if (keep[i + 1] - keep[i] >= minSize) out.push([keep[i], keep[i + 1]]);
  return out;
}
const bestInterval = (iv, a, b) => {
  let bi = -1, bo = 0; iv.forEach(([x, y], i) => { const o = Math.min(b, y) - Math.max(a, x); if (o > bo) { bo = o; bi = i; } });
  if (bi >= 0) return bi; // sonst: nächstgelegenes Intervall (angeschnittene Flächen am Rand)
  let bd = Infinity; iv.forEach(([x, y], i) => { const d = Math.abs((x + y) / 2 - (a + b) / 2); if (d < bd) { bd = d; bi = i; } }); return bi;
};

// Platten -> Ansichten (räumliche Gruppen) mit Spalten-/Zeilenzuordnung
export function detectViews(img, opts = {}) {
  const { width, height } = img;
  const color = opts.color || dominantColor(img); if (!color) return { color: null, views: [] };
  const mask = colorMask(img, color, opts.tol || 40);
  let comps = components(mask, width, height, opts.minArea || Math.max(120, Math.round(width * height * 2e-6)));
  // zu schmale/flache Reste (z. B. Linien, Strichmuster) und Flächen mit sehr geringer Füllung ausschließen
  comps = comps.filter((c) => c.w >= 12 && c.h >= 12 && c.area / (c.w * c.h) > 0.45);
  if (!comps.length) return { color, views: [] };
  const mw = median(comps.map((c) => c.w)), mh = median(comps.map((c) => c.h));
  // sehr große Flächen (z. B. Legendenflächen) ausschließen: > 6× Medianbreite oder -höhe
  comps = comps.filter((c) => c.w <= mw * 6 && c.h <= mh * 8);
  { const ma = median(comps.map((c) => c.w * c.h)); comps = comps.filter((c) => c.w * c.h >= ma * 0.1); }
  return { color, views: buildViews(comps, height, opts) };
}

// Rechtecke (aus Vektordaten, ohne Farbe) -> Ansichten
export function detectViewsFromRects(rects, height, opts = {}) { return buildViews(rects.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h, poly: r.poly })), height, opts); }

const isRectPoly = (p) => { const a = Math.abs(p.poly.reduce((s, q, i) => { const n = p.poly[(i + 1) % p.poly.length]; return s + (q.x * n.y - n.x * q.y); }, 0) / 2); return a / Math.max(1, p.w * p.h) > 0.985; };

function buildViews(comps, height, opts) {
  if (!comps.length) return [];
  const mw = median(comps.map((c) => c.w)), mh = median(comps.map((c) => c.h));
  const gap = opts.gap || Math.max(mw, mh) * 1.2;
  // Gruppieren (Union-Find über erweiterte Rechtecke)
  const par = comps.map((_, i) => i); const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  for (let i = 0; i < comps.length; i++) for (let j = i + 1; j < comps.length; j++) {
    const a = comps[i], b = comps[j];
    if (a.x - gap <= b.x + b.w && b.x - gap <= a.x + a.w && a.y - gap <= b.y + b.h && b.y - gap <= a.y + a.h) par[find(i)] = find(j);
  }
  const groups = new Map(); comps.forEach((c, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(c); });
  const views = [];
  for (const g of groups.values()) {
    if (g.length < (opts.minPanels || 3)) continue;
    const gx0 = Math.min(...g.map((c) => c.x)), gy0 = Math.min(...g.map((c) => c.y)), gx1 = Math.max(...g.map((c) => c.x + c.w)), gy1 = Math.max(...g.map((c) => c.y + c.h));
    const gmw = median(g.map((c) => c.w)), gmh = median(g.map((c) => c.h));
    const tolX = Math.max(3, gmw * 0.12), tolY = Math.max(3, gmh * 0.15);
    // Spalten/Zeilen: Kanten (links+rechts bzw. oben+unten) clustern; Panels bekommen Index des nächsten Rasters
    let colIv = axisGrid(g.map((c) => [c.x, c.x + c.w]), tolX, gmw * 0.2), rowIv = axisGrid(g.map((c) => [c.y, c.y + c.h]), tolY, gmh * 0.3);
    // Fallrohr o. ä.: steht etwas vor der Platte, zerfällt sie in schmale Teilstücke -> benachbarte schmale Spalten zu einer Platte vereinen
    for (let i = 0; i + 1 < colIv.length;) {
      const a = colIv[i], b = colIv[i + 1], wa = a[1] - a[0], wb = b[1] - b[0];
      if (wa < gmw * 0.7 && wb < gmw * 0.7 && wa + wb <= gmw * 1.3 && b[0] - a[1] < gmw * 0.1) colIv.splice(i, 2, [a[0], b[1]]); else i++;
    }
    let panels = g.map((c) => ({ x: c.x - gx0, y: c.y - gy0, w: c.w, h: c.h, poly: c.poly && c.poly.map((q) => ({ x: q.x - gx0, y: q.y - gy0 })), ci: bestInterval(colIv, c.x, c.x + c.w), ri: bestInterval(rowIv, c.y, c.y + c.h) })).filter((p) => p.ci >= 0 && p.ri >= 0);
    // nur tatsächlich belegte Spalten/Zeilen nummerieren (lückenlos)
    const usedC = [...new Set(panels.map((p) => p.ci))].sort((a, b) => a - b), usedR = [...new Set(panels.map((p) => p.ri))].sort((a, b) => a - b);
    panels = panels.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h, poly: p.poly, c: usedC.indexOf(p.ci), r: usedR.indexOf(p.ri) })).sort((a, b) => a.r - b.r || a.c - b.c);
    const colsL = usedC, rowsT = usedR;
    // Panels der gleichen Zelle (Teilstücke) -> zu einer Fläche vereinen
    // Formplatten (DXF/DWG, schräg/Dreieck): kollidieren zwei verschiedene Formen in einer Zelle (z. B. schräger Streifen über Dreieck), bekommt die zweite eine eigene Zeile direkt dahinter – statt zu verschmelzen
    const cell = new Map(); const extra = new Map(); // extra: Zeile -> Anzahl zusätzlicher Zeilen dahinter
    for (const p of panels) {
      const k = p.c + ',' + p.r; const o = cell.get(k);
      if (!o) cell.set(k, { ...p });
      else if (o.poly && p.poly && (!isRectPoly(o) || !isRectPoly(p))) { let n = 1; while (cell.has(p.c + ',' + (p.r + n * 0.001))) n++; const rr = p.r + n * 0.001; cell.set(p.c + ',' + rr, { ...p, r: rr }); }
      else { delete o.poly; const x0 = Math.min(o.x, p.x), y0 = Math.min(o.y, p.y), x1 = Math.max(o.x + o.w, p.x + p.w), y1 = Math.max(o.y + o.h, p.y + p.h); Object.assign(o, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); }
    }
    { const rs = [...new Set([...cell.values()].map((p) => p.r))].sort((a, b) => a - b); for (const p of cell.values()) p.r = rs.indexOf(p.r); }
    const list = [...cell.values()].sort((a, b) => a.r - b.r || a.c - b.c);
    views.push({ box: { x: gx0, y: gy0, w: gx1 - gx0, h: gy1 - gy0 }, panels: list, cols: colsL.length, rows: rowsT.length });
  }
  // Reihenfolge: von oben nach unten, links nach rechts (nach Zeilenband)
  views.sort((a, b) => (Math.abs(a.box.y - b.box.y) < height * 0.1 ? a.box.x - b.box.x : a.box.y - b.box.y));
  return views;
}
