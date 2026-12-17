// DXF-Import: Platten aus einer wählbaren Ebene (Layer). Farb- und maßketten-unabhängig.
// Eine Platte = geschlossene Polylinie oder ein geschlossener Linienzug aus LINE-Elementen (auch Trapez/Dreieck, z. B. Giebel).
// DXF-Einheiten werden als mm gelesen. Nur ASCII-DXF (DWG bitte als DXF speichern).

import { arcPts } from './dwgread.js?v=mxrdb2af';

function expandBulge(e) {
  if (!e.bul) return; const out = [e.pts[0]], n = e.pts.length;
  for (let i = 0; i < (e.closed ? n : n - 1); i++) { const w = e.pts[(i + 1) % n]; const seg = arcPts(e.pts[i], w, e.bul[i] || 0); if (e.closed && i === n - 1) seg.pop(); out.push(...seg); }
  e.pts = out;
}

export function parseDxf(text) {
  const L = text.split(/\r?\n/); const ents = []; let sec = '', i = 0;
  const next = () => { const c = L[i++], v = L[i++]; return c === undefined ? null : [parseInt(String(c).trim(), 10), (v ?? '').trim()]; };
  let cur = null, poly = null;
  const done = () => { if (cur && (cur.type === 'ARC' || cur.type === 'CIRCLE')) { if (cur.r > 0) { const a0 = cur.type === 'CIRCLE' ? 0 : (cur.a0 || 0) * Math.PI / 180; let a1 = cur.type === 'CIRCLE' ? 2 * Math.PI : (cur.a1 || 0) * Math.PI / 180; if (a1 <= a0) a1 += 2 * Math.PI; const n = Math.max(4, Math.ceil((a1 - a0) / (Math.PI / 36))), pts = []; for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * (i / n); pts.push([cur.cx + cur.r * Math.cos(t), cur.cy + cur.r * Math.sin(t)]); } if (cur.type === 'CIRCLE') pts.pop(); ents.push({ type: 'LWPOLYLINE', layer: cur.layer, pts, closed: cur.type === 'CIRCLE' }); } cur = null; return; } if (cur) { if (cur.type === 'LINE' && cur.pts.length === 2) ents.push(cur); else if (cur.type === 'LWPOLYLINE' && cur.pts.length >= 2) { expandBulge(cur); ents.push(cur); } else if (cur.type === 'POLYLINE') poly = cur; else if (cur.type === 'VERTEX' && poly) poly.pts.push(cur.pts[0]); else if (cur.type === 'SEQEND' && poly) { if (poly.pts.length >= 2) ents.push(poly); poly = null; } } cur = null; };
  for (let p = next(); p; p = next()) {
    const [c, v] = p;
    if (c === 0) {
      done(); if (v === 'SECTION') sec = 'SECTION'; else if (v === 'ENDSEC') sec = '';
      if (sec === 'ENTITIES' && ['LINE', 'LWPOLYLINE', 'POLYLINE', 'VERTEX', 'SEQEND', 'ARC', 'CIRCLE'].includes(v)) cur = { type: v, layer: '0', pts: [], closed: false, tmp: {} };
      continue;
    }
    if (c === 2 && !cur && sec === 'SECTION') { sec = v; continue; }
    if (!cur) continue;
    const f = parseFloat(v);
    if (c === 8) cur.layer = v;
    else if (cur.type === 'ARC' || cur.type === 'CIRCLE') { if (c === 10) cur.cx = f; else if (c === 20) cur.cy = f; else if (c === 40) cur.r = f; else if (c === 50) cur.a0 = f; else if (c === 51) cur.a1 = f; }
    else if (cur.type === 'LINE') { if (c === 10) cur.tmp.x0 = f; else if (c === 20) cur.tmp.y0 = f; else if (c === 11) cur.tmp.x1 = f; else if (c === 21) cur.tmp.y1 = f; if (cur.tmp.x0 != null && cur.tmp.y0 != null && cur.tmp.x1 != null && cur.tmp.y1 != null) cur.pts = [[cur.tmp.x0, cur.tmp.y0], [cur.tmp.x1, cur.tmp.y1]]; }
    else if (cur.type === 'LWPOLYLINE') { if (c === 42) (cur.bul ||= {})[cur.pts.length - 1] = f; if (c === 10) cur.pts.push([f, 0]); else if (c === 20 && cur.pts.length) cur.pts[cur.pts.length - 1][1] = f; else if (c === 70) cur.closed = (parseInt(v, 10) & 1) === 1; }
    else if (cur.type === 'POLYLINE') { if (c === 70) cur.closed = (parseInt(v, 10) & 1) === 1; }
    else if (cur.type === 'VERTEX') { if (c === 10) cur.pts = [[f, 0]]; else if (c === 20 && cur.pts.length) cur.pts[0][1] = f; }
  }
  done(); return ents;
}

// Ebenen mit Anzahl möglicher Platten: [{ name, closed, lines }]
export function layersOf(ents) {
  const m = new Map(); for (const e of ents) { const o = m.get(e.layer) || m.set(e.layer, { name: e.layer, closed: 0, lines: 0 }).get(e.layer); if (e.closed) o.closed++; else o.lines++; }
  return [...m.values()].sort((a, b) => b.closed + b.lines / 4 - (a.closed + a.lines / 4));
}

const area = (P) => Math.abs(P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]; return a + (p[0] * q[1] - q[0] * p[1]); }, 0) / 2);
function simplify(P) { // gleiche und auf einer Geraden liegende Punkte entfernen
  let out = P.filter((p, i) => { const q = P[(i + 1) % P.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.01; });
  let ch = true; while (ch && out.length > 3) { ch = false; for (let i = 0; i < out.length; i++) { const a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length]; const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; if (Math.abs(cr) / L < 0.05) { out.splice(i, 1); ch = true; break; } } }
  return out;
}

// Polygone (Platten) einer Ebene: geschlossene Polylinien + aus Linien zusammengesetzte geschlossene Züge
export function platesOfLayer(ents, layer, tol = 0.5) {
  const polys = []; const segs = [];
  for (const e of ents) {
    if (e.layer !== layer) continue;
    if (e.closed && e.pts.length >= 3) polys.push(e.pts); else for (let i = 0; i + 1 < e.pts.length; i++) segs.push([e.pts[i], e.pts[i + 1]]);
  }
  const key = (p) => `${Math.round(p[0] / tol)},${Math.round(p[1] / tol)}`; const used = new Array(segs.length).fill(false); const at = new Map();
  segs.forEach((s, i) => { for (const p of s) { const k = key(p); (at.get(k) || at.set(k, []).get(k)).push(i); } });
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue; used[i] = true; const chain = [segs[i][0], segs[i][1]]; let end = segs[i][1], ok = false;
    for (let guard = 0; guard < 200; guard++) {
      if (key(end) === key(chain[0]) && chain.length > 3) { chain.pop(); ok = true; break; }
      const cand = (at.get(key(end)) || []).filter((j) => !used[j]); if (cand.length !== 1) { if (cand.length > 1) { /* Verzweigung: ersten nehmen */ } if (!cand.length) break; }
      const j = cand[0]; used[j] = true; const s = segs[j]; const nxt = key(s[0]) === key(end) ? s[1] : s[0]; chain.push(nxt); end = nxt;
    }
    if (ok) polys.push(chain);
  }
  const seen = new Set(); const out = [];
  for (const P of polys) {
    const q = simplify(P); if (q.length < 3 || area(q) < 100) continue; const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    const k = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), Math.round(area(q))].map((v) => Math.round(v)).join(','); if (seen.has(k)) continue; seen.add(k); out.push(q);
  }
  return out;
}

// Polygone -> Platten-Rechtecke mit Form (y nach unten), jeweils { x, y, w, h, poly:[{x,y}] }
export function platesToComps(polys) {
  const maxY = Math.max(...polys.flat().map((p) => p[1]));
  return polys.map((P) => { const pts = P.map((p) => ({ x: p[0], y: maxY - p[1] })); const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, poly: pts }; });
}
