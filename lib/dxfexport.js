// DXF-Export einer Ansicht mit den eingegebenen Maßen: Raster wie in der Ansicht, Platten in Istmaß (mm),
// auf Wunsch mit Abstand auseinandergezogen. Ebenen: PLATTEN, BOHRUNG, AUSSCHNITT, TEXT.
import { effectivePlate, numberPlates, bbox, secOf, rowKey, rowDim, key } from './platemath.js?v=mxrdw973';

const HOLE_R = 2.5; // Bohrung als Kreis ⌀5 mm (Mittelpunkt = Bohrposition)

export function layoutMm(d, { gap = 10, secGap = 500, estimate = false } = {}) {
  const panels = (d.panels || []).filter((p) => !d.off?.[key(p.c, p.r)]);
  const nCols = Math.max(-1, ...panels.map((p) => p.c)) + 1, nRows = Math.max(-1, ...panels.map((p) => p.r)) + 1;
  const items = [], skipped = [];
  const E = new Map(); for (const p of panels) { const e = effectivePlate(d, p.c, p.r); if (e.known && e.poly) E.set(key(p.c, p.r), e); else skipped.push({ c: p.c, r: p.r }); }
  if (estimate) { // Ansicht: Platten ohne Maße mit geschätzter Größe (Plangröße × Maßstab der vermessenen Platten) einsetzen
    const ratios = []; for (const p of panels) { const e = E.get(key(p.c, p.r)); if (e) { const b = bbox(e.poly); ratios.push((b.x1 - b.x0) / Math.max(1, p.w)); } }
    const sc = ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)] || 1;
    for (const sk of skipped) { const p = panels.find((q) => q.c === sk.c && q.r === sk.r); E.set(key(p.c, p.r), { poly: [{ x: 0, y: 0 }, { x: p.w * sc, y: 0 }, { x: p.w * sc, y: p.h * sc }, { x: 0, y: p.h * sc }], holes: [], cuts: [], known: false, est: true }); }
  }
  // Waagerechte Lage: aus dem Raster der Ansicht (px) – gleiche linke bzw. rechte Kanten bleiben fluchtend (z. B. breite Platte über zwei schmaleren),
  // Breiten sind Istmaße, direkte Nachbarn (Fuge) bekommen den gewählten Abstand; Rest per kleinste Quadrate gelöst.
  const colX = []; const xOf = new Map();
  { const P = panels.filter((p) => E.has(key(p.c, p.r))).map((p) => ({ p, e: E.get(key(p.c, p.r)) })); const wmm = (q) => { const b = bbox(q.e.poly); return b.x1 - b.x0; };
    if (P.length) {
      const medW = [...P.map((q) => q.p.w)].sort((a, b) => a - b)[Math.floor(P.length / 2)] || 1, tol = Math.max(1.5, medW * 0.006);
      // Jede Platte hat eine eigene linke/rechte Kante. Harte Bedingungen: Istbreite und Fuge zum direkten Nachbarn;
      // weiche Bedingung: Kanten, die im Plan fluchten, sollen fluchten. Bei Widerspruch (z. B. eine Platte breiter gemessen)
      // gewinnen die Maße – die Platten rechts davon in dieser Zeile rücken entsprechend nach.
      const sc = [...P.map((q) => wmm(q) / Math.max(1, q.p.w))].sort((a, b) => a - b)[Math.floor(P.length / 2)] || 1; // mm je px
      const lines = []; P.forEach((q, i) => { q.L = 2 * i; q.R = 2 * i + 1; lines.push({ v: q.p.x }, { v: q.p.x + q.p.w }); });
      const HARD = 1e6, eq = []; { const byRow = new Map(); for (const q of P) (byRow.get(q.p.r) || byRow.set(q.p.r, []).get(q.p.r)).push(q); for (const r of byRow.values()) r.sort((a, b) => a.p.x - b.p.x).forEach((q, i) => { q.k = i; }); } for (const q of P) eq.push({ a: q.L, b: q.R, d: wmm(q), w: HARD });
      for (const side of ['L', 'R']) { const arr = P.map((q) => ({ q, v: side === 'L' ? q.p.x : q.p.x + q.p.w })).sort((a, b) => a.v - b.v); for (let i = 0; i + 1 < arr.length; i++) if (arr[i + 1].v - arr[i].v <= tol) eq.push({ a: arr[i].q[side], b: arr[i + 1].q[side], d: 0, w: Math.pow(0.002, Math.min(3, arr[i].q.k, arr[i + 1].q.k)) }); }
      const rows = new Map(); for (const q of P) (rows.get(q.p.r) || rows.set(q.p.r, []).get(q.p.r)).push(q);
      for (const r of rows.values()) { r.sort((a, b) => a.p.x - b.p.x); for (let i = 0; i + 1 < r.length; i++) { const u = r[i], v = r[i + 1], px = v.p.x - (u.p.x + u.p.w); if (px <= Math.max(3, medW * 0.04)) eq.push({ a: u.R, b: v.L, d: secOf(d, u.p.c) !== secOf(d, v.p.c) ? secGap : gap, w: HARD }); } }
      // normalgleichungen: sum w (t_b - t_a - d)^2 + eps * (t_i - sc*px_i)^2
      const n = lines.length, A = Array.from({ length: n }, () => new Array(n + 1).fill(0)), eps = 1e-4;
      for (const e of eq) { A[e.a][e.a] += e.w; A[e.b][e.b] += e.w; A[e.a][e.b] -= e.w; A[e.b][e.a] -= e.w; A[e.a][n] -= e.w * e.d; A[e.b][n] += e.w * e.d; }
      lines.forEach((l, i) => { A[i][i] += eps; A[i][n] += eps * sc * l.v; });
      for (let i = 0; i < n; i++) { let m = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[m][i])) m = j; [A[i], A[m]] = [A[m], A[i]]; const pv = A[i][i] || 1e-12; for (let j = i + 1; j < n; j++) { const f = A[j][i] / pv; if (f) for (let k = i; k <= n; k++) A[j][k] -= f * A[i][k]; } }
      const t = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let sum = A[i][n]; for (let j = i + 1; j < n; j++) sum -= A[i][j] * t[j]; t[i] = sum / (A[i][i] || 1e-12); }
      const x0 = Math.min(...P.map((q) => t[q.L])); for (const q of P) xOf.set(key(q.p.c, q.p.r), t[q.L] - x0);
    } }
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
    const X0 = xOf.get(key(p.c, p.r)) ?? 0; const X = (q) => X0 + (q.x - b.x0), Y = (q) => yBot + (b.y1 - q.y);
    items.push({ c: p.c, r: p.r, e, est: !!e.est, poly: e.poly.map((q) => [X(q), Y(q)]), holes: (e.holes || []).map((q) => [X(q), Y(q)]),
      cuts: (e.cuts || []).map((c) => (c.t === 'circle' ? { t: 'circle', x: X(c), y: Y(c), r: c.r } : { t: 'rect', x: X({ x: c.x - c.w / 2, y: 0 }), y: Y({ x: 0, y: c.y + c.h / 2 }), w: c.w, h: c.h })),
      w: b.x1 - b.x0, h });
  }
  return { items, skipped };
}

const f = (v) => (Math.round(v * 1000) / 1000).toString();
export function buildDxf(d, opts = {}) {
  const o = { holes: true, cuts: true, labels: true, ...opts }; const { items, skipped } = layoutMm(d, o); const nums = numberPlates(d, opts.numbering);
  // Format: DXF R12 (AC1009) – von allen CAD-Programmen und Viewern lesbar (keine Handles/Unterklassen nötig)
  const all = items.flatMap((it) => it.poly); const ex = all.length ? [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))] : [0, 0, 1000, 1000];
  const out = []; const add = (...a) => out.push(...a.map(String));
  const layers = ['PLATTEN', 'BOHRUNG', 'AUSSCHNITT', 'TEXT'];
  add(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$EXTMIN', 10, f(ex[0]), 20, f(ex[1]), 30, 0, 9, '$EXTMAX', 10, f(ex[2]), 20, f(ex[3]), 30, 0, 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  add(0, 'SECTION', 2, 'TABLES');
  add(0, 'TABLE', 2, 'VPORT', 70, 1, 0, 'VPORT', 2, '*ACTIVE', 70, 0, 10, 0, 20, 0, 11, 1, 21, 1, 12, f((ex[0] + ex[2]) / 2), 22, f((ex[1] + ex[3]) / 2), 13, 0, 23, 0, 14, 10, 24, 10, 15, 0, 25, 0, 16, 0, 26, 0, 36, 1, 17, 0, 27, 0, 37, 0, 40, f(Math.max(ex[3] - ex[1], (ex[2] - ex[0]) / 1.6) * 1.1), 41, 1.6, 42, 50, 43, 0, 44, 0, 50, 0, 51, 0, 71, 0, 72, 100, 73, 1, 74, 3, 75, 0, 76, 0, 77, 0, 78, 0, 0, 'ENDTAB');
  add(0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0, 0, 'ENDTAB');
  add(0, 'TABLE', 2, 'LAYER', 70, layers.length); layers.forEach((n, i) => add(0, 'LAYER', 2, n, 70, 0, 62, [7, 1, 5, 3][i], 6, 'CONTINUOUS')); add(0, 'ENDTAB');
  add(0, 'TABLE', 2, 'STYLE', 70, 1, 0, 'STYLE', 2, 'STANDARD', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 2.5, 3, 'txt', 4, '', 0, 'ENDTAB');
  add(0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const poly = (pts, layer) => { add(0, 'POLYLINE', 8, layer, 66, 1, 70, 1, 10, 0, 20, 0, 30, 0); for (const p of pts) add(0, 'VERTEX', 8, layer, 10, f(p[0]), 20, f(p[1]), 30, 0); add(0, 'SEQEND', 8, layer); };
  const text = (x, y, h, s, layer = 'TEXT') => add(0, 'TEXT', 8, layer, 10, f(x), 20, f(y), 30, 0, 40, f(h), 1, s, 72, 1, 11, f(x), 21, f(y), 31, 0);
  for (const it of items) {
    poly(it.poly, 'PLATTEN');
    if (o.holes) for (const h of it.holes) add(0, 'CIRCLE', 8, 'BOHRUNG', 10, f(h[0]), 20, f(h[1]), 30, 0, 40, HOLE_R);
    if (o.cuts) for (const c of it.cuts) { if (c.t === 'circle') add(0, 'CIRCLE', 8, 'AUSSCHNITT', 10, f(c.x), 20, f(c.y), 30, 0, 40, f(c.r)); else poly([[c.x, c.y - c.h], [c.x + c.w, c.y - c.h], [c.x + c.w, c.y], [c.x, c.y]], 'AUSSCHNITT'); }
    if (o.labels) {
      const xs = it.poly.map((p) => p[0]), ys = it.poly.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, th = Math.max(12, Math.min(60, it.w / 12, it.h / 6));
      const n = nums.get(`${it.c},${it.r}`)?.n; if (n) text(cx, cy + th * 0.4, th * 1.6, n); text(cx, cy - th * 1.2, th * 0.8, `S${it.c + 1}/Z${it.r + 1}  ${Math.round(it.w)}x${Math.round(it.h)}`);
    }
  }
  add(0, 'ENDSEC', 0, 'EOF');
  return { dxf: out.join('\n') + '\n', count: items.length, skipped: skipped.length };
}
