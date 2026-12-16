// Platten aus den Vektordaten einer Plan-PDF lesen – nur nach Form und Abstand, nicht nach Farbe.
// Idee: Platten sind achsparallele Rechtecke, die mit gleichmäßiger Fuge (10 mm) aneinandergereiht sind.
// Aus der häufigsten kleinen Fuge ergibt sich zugleich der Maßstab (Seiteneinheiten pro mm).

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// Alle achsparallelen Rechtecke (gefüllt oder umrandet) aus einer pdf.js-Operatorliste, in Seitenkoordinaten (vt = Viewport-Transform).
export function extractRects(opList, OPS, vt) {
  const { fnArray: fn, argsArray: ar } = opList; const out = [];
  let ctm = vt.slice(), stack = []; let subs = [];
  const FILL = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const STROKE = new Set([OPS.stroke, OPS.closeStroke]);
  const flush = (filled) => {
    for (const pts of subs) {
      const p = pts.length === 5 && Math.hypot(pts[4][0] - pts[0][0], pts[4][1] - pts[0][1]) < 1e-6 ? pts.slice(0, 4) : pts; if (p.length !== 4) continue;
      const q = p.map(([x, y]) => ap(ctm, x, y)); const e = 0.02 * (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + 1);
      const hv = (a, b) => Math.abs(a[1] - b[1]) < e, vv = (a, b) => Math.abs(a[0] - b[0]) < e;
      const ok = (hv(q[0], q[1]) && vv(q[1], q[2]) && hv(q[2], q[3]) && vv(q[3], q[0])) || (vv(q[0], q[1]) && hv(q[1], q[2]) && vv(q[2], q[3]) && hv(q[3], q[0])); if (!ok) continue;
      const xs = q.map((a) => a[0]), ys = q.map((a) => a[1]); const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y; if (w < 1 || h < 1) continue;
      out.push({ x, y, w, h, filled });
    }
    subs = [];
  };
  for (let i = 0; i < fn.length; i++) {
    const f = fn[i], a = ar[i];
    if (f === OPS.save) stack.push(ctm.slice()); else if (f === OPS.restore) ctm = stack.pop() || ctm; else if (f === OPS.transform) ctm = mul(ctm, a);
    else if (f === OPS.constructPath) {
      const ops = a[0], c = a[1]; let k = 0, cur = null;
      for (const op of ops) {
        if (op === OPS.moveTo) { cur = [[c[k], c[k + 1]]]; subs.push(cur); k += 2; }
        else if (op === OPS.lineTo) { if (cur) cur.push([c[k], c[k + 1]]); k += 2; }
        else if (op === OPS.rectangle) { const x = c[k], y = c[k + 1], w = c[k + 2], h = c[k + 3]; subs.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); cur = null; k += 4; }
        else if (op === OPS.curveTo) { cur = null; k += 6; subs.push(['x']); subs.pop(); subs.push([[0, 0], [0, 0], [0, 0]]); } else if (op === OPS.curveTo2 || op === OPS.curveTo3) { k += 4; subs.push([[0, 0], [0, 0], [0, 0]]); cur = null; }
        else if (op === OPS.closePath) { /* Unterpfad bleibt */ }
      }
    } else if (FILL.has(f)) flush(true); else if (STROKE.has(f)) flush(false); else if (f === OPS.endPath) subs = [];
  }
  return out;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// Plattenkandidaten finden: Rechtecke mit Nachbarn im Fugenabstand. Liefert { rects, gap } (gap = Fuge in Seiteneinheiten).
export function findPlates(rects) {
  // eindeutige Rechtecke (gefüllt + umrandet decken sich oft)
  const seen = new Map(); for (const r of rects) { const k = [r.x, r.y, r.w, r.h].map((v) => Math.round(v * 4)).join(','); if (!seen.has(k)) seen.set(k, r); }
  let R = [...seen.values()]; if (R.length < 3) return { rects: [], gap: 0 };
  // Linien/Striche (sehr dünne oder winzige Rechtecke) ausschließen: Referenz = oberes Quartil der Seitenlängen
  const q = (a, f) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * f)]; const refW = q(R.map((r) => r.w), 0.75), refH = q(R.map((r) => r.h), 0.75);
  R = R.filter((r) => r.w >= refW * 0.12 && r.h >= refH * 0.12); if (R.length < 3) return { rects: [], gap: 0 };
  const medW = median(R.map((r) => r.w)), medH = median(R.map((r) => r.h));
  // Abstände zum nächsten Nachbarn rechts bzw. darunter (mit Überlappung in der anderen Achse)
  const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
  const gaps = []; const pairs = [];
  for (let i = 0; i < R.length; i++) {
    const a = R[i]; let bx = null, by = null;
    for (let j = 0; j < R.length; j++) {
      if (i === j) continue; const b = R[j];
      if (ov(a.y, a.y + a.h, b.y, b.y + b.h) > Math.min(a.h, b.h) * 0.3) { const g = b.x - (a.x + a.w); if (g >= 0 && g < medW * 0.5 && (!bx || g < bx.g)) bx = { g, j }; }
      if (ov(a.x, a.x + a.w, b.x, b.x + b.w) > Math.min(a.w, b.w) * 0.3) { const g = b.y - (a.y + a.h); if (g >= 0 && g < medH * 0.5 && (!by || g < by.g)) by = { g, j }; }
    }
    if (bx) { gaps.push(bx.g); pairs.push([i, bx.j, bx.g]); } if (by) { gaps.push(by.g); pairs.push([i, by.j, by.g]); }
  }
  if (!gaps.length) return { rects: [], gap: 0 };
  // häufigste Fuge: sortierte Abstände in Gruppen (jeweils ≤ 12 % Streuung) zusammenfassen, größte Gruppe gewinnt
  const sg = gaps.filter((g) => g > Math.min(medW, medH) * 0.002).sort((x, y) => x - y); if (!sg.length) return { rects: [], gap: 0 };
  const groups = []; for (const g of sg) { const c = groups[groups.length - 1]; if (c && g <= c[c.length - 1] * 1.12 + 0.02) c.push(g); else groups.push([g]); }
  const best = groups.reduce((m, c) => (c.length > m.length ? c : m), groups[0]); const gap = median(best), tol = Math.max(gap * 0.25, 0.05);
  const cnt = new Array(R.length).fill(0), partner = new Array(R.length).fill(0);
  for (const [i, j, g] of pairs) if (Math.abs(g - gap) <= tol) { cnt[i]++; cnt[j]++; }
  // Platte = hat mindestens einen Nachbarn im Fugenabstand
  return { rects: R.filter((_, i) => cnt[i] >= 1), gap, all: R.length };
}
