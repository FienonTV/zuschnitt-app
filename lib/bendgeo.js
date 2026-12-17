// Kantteile (Blech): Geometrie, Anzeige und Zeichen-Editor (Touch-optimiert).
// Ein Kantteil ist ein Linienzug aus Punkten (mm). Schenkel = Strecken, Winkel = Innenwinkel an den Ecken.
import { esc, num } from './util.js?v=mxrds18u';

export const RAL = { 9005: '#0e0e10', 9006: '#a5a8a6', 9007: '#8f8f8c', 7016: '#383e42', 7035: '#cbd0cc', 9010: '#f4f4f0', 9016: '#f6f6f6', 8019: '#403a3a', 3000: '#a72920', 5010: '#0e4c8a', 6005: '#114232', roh: '#d9dbde' };
export const colorHex = (c) => RAL[String(c).replace(/^RAL\s*/i, '')] || '#b8bcc6';
export const r1 = (v) => Math.round(v * 10) / 10;
export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export function angleAt(P, i) {
  const a = P[i - 1], b = P[i], c = P[i + 1]; const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
  const d = (v1.x * v2.x + v1.y * v2.y) / ((Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y)) || 1);
  return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI;
}
const crossAt = (P, i) => (P[i - 1].x - P[i].x) * (P[i + 1].y - P[i].y) - (P[i - 1].y - P[i].y) * (P[i + 1].x - P[i].x);
// Welche Seite (Normale n = (-dy, dx) der Zeichenrichtung) ist die INNENSEITE der Kantung?
// Innen = die Seite, zu der sich der Linienzug hin biegt (überwiegende Biegerichtung; bei Gleichstand die erste Biegung).
// So ist „Außen/Innen“ unabhängig davon, in welcher Richtung oder Lage gezeichnet wurde.
export function insideSign(P) {
  let sum = 0, first = 0;
  for (let i = 1; i < P.length - 1; i++) {
    const ax = P[i].x - P[i - 1].x, ay = P[i].y - P[i - 1].y, bx = P[i + 1].x - P[i].x, by = P[i + 1].y - P[i].y;
    const c = (ax * by - ay * bx) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
    sum += c; if (!first && Math.abs(c) > 1e-6) first = Math.sign(c);
  }
  return Math.abs(sum) > 1e-6 ? Math.sign(sum) : (first || 1);
}
export const colorSides = (P, side) => { const ins = insideSign(P); return side === 'b' ? [1, -1] : [side === 'i' ? ins : -ins]; };
export const legs = (P) => P.slice(0, -1).map((p, i) => r1(dist(p, P[i + 1])));
export const angles = (P) => P.slice(1, -1).map((_, i) => r1(angleAt(P, i + 1)));
export const letter = (i) => String.fromCharCode(65 + (i % 26));
export function setLen(P, i, v) { // Schenkel i auf Länge v; der Rest der Form wird verschoben
  const a = P[i], b = P[i + 1], l = dist(a, b) || 1; const dx = (b.x - a.x) / l * v - (b.x - a.x), dy = (b.y - a.y) / l * v - (b.y - a.y);
  for (let k = i + 1; k < P.length; k++) { P[k].x += dx; P[k].y += dy; }
}
export function setAng(P, i, v) { // Innenwinkel an Ecke i; die folgenden Punkte drehen sich mit
  const old = angleAt(P, i), s = crossAt(P, i) >= 0 ? 1 : -1, rot = s * (v - old) * Math.PI / 180, p = P[i];
  for (let k = i + 1; k < P.length; k++) { const dx = P[k].x - p.x, dy = P[k].y - p.y; P[k].x = p.x + dx * Math.cos(rot) - dy * Math.sin(rot); P[k].y = p.y + dx * Math.sin(rot) + dy * Math.cos(rot); }
}
// Abwicklung (Zuschnittbreite) = Summe der Schenkel − Biegeabzug je Biegung (proportional zum Biegewinkel)
export function abwicklung(P, deduct90 = 0) {
  const sum = P.slice(0, -1).reduce((a, p, i) => a + dist(p, P[i + 1]), 0);
  let ded = 0; for (let i = 1; i < P.length - 1; i++) ded += deduct90 * ((180 - angleAt(P, i)) / 90);
  return { sum: r1(sum), ded: r1(ded), ab: r1(sum - ded), bends: Math.max(0, P.length - 2) };
}
export const maßText = (P) => legs(P).map((l, i) => `${letter(i)} ${l}`).join(' · ') + (P.length > 2 ? '  ∠ ' + angles(P).map((a) => a + '°').join(' / ') : '');
export const norm = (P) => P.map((p) => ({ x: r1(p.x), y: r1(p.y) }));

// Statische Zeichnung (Listen, Tablet-Produktion, Druck). opts: {w,h,color,side,dims,big}
export function bendSVG(P, { w = 120, h = 70, color = 'roh', side = 'o', dims = false, big = false } = {}) {
  if (!P || P.length < 2) return '';
  const pad = dims ? (big ? 60 : 36) : 10;
  const a = Math.min(...P.map((p) => p.x)), b = Math.max(...P.map((p) => p.x)), c = Math.min(...P.map((p) => p.y)), d = Math.max(...P.map((p) => p.y));
  const s = Math.min((w - 2 * pad) / Math.max(b - a, 1), (h - 2 * pad) / Math.max(d - c, 1), 40);
  const X = (x) => (x - a) * s + (w - (b - a) * s) / 2, Y = (y) => (y - c) * s + (h - (d - c) * s) / 2;
  const hx = colorHex(color); const t = big ? 7 : 4; let out = '';
  const sides = colorSides(P, side);
  for (const sg of sides) for (let i = 0; i < P.length - 1; i++) {
    const dx = X(P[i + 1].x) - X(P[i].x), dy = Y(P[i + 1].y) - Y(P[i].y), l = Math.hypot(dx, dy) || 1, nx = -dy / l * (t + 1.5) * sg, ny = dx / l * (t + 1.5) * sg;
    out += `<line x1="${X(P[i].x) + nx}" y1="${Y(P[i].y) + ny}" x2="${X(P[i + 1].x) + nx}" y2="${Y(P[i + 1].y) + ny}" stroke="#e5191c" stroke-width="${big ? 2.4 : 1.6}" stroke-dasharray="${big ? '0.1 6' : '0.1 4'}" stroke-linecap="round"/>`;
  }
  for (let i = 0; i < P.length - 1; i++) out += `<line x1="${X(P[i].x)}" y1="${Y(P[i].y)}" x2="${X(P[i + 1].x)}" y2="${Y(P[i + 1].y)}" stroke="#4b5366" stroke-width="${t}" stroke-linecap="round"/>`;
  if (dims) {
    const fs = big ? 20 : 11;
    for (let i = 0; i < P.length - 1; i++) {
      const dx = X(P[i + 1].x) - X(P[i].x), dy = Y(P[i + 1].y) - Y(P[i].y), l = Math.hypot(dx, dy) || 1;
      out += `<text x="${(X(P[i].x) + X(P[i + 1].x)) / 2 + dy / l * (big ? 30 : 17)}" y="${(Y(P[i].y) + Y(P[i + 1].y)) / 2 - dx / l * (big ? 30 : 17) + fs / 3}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#1d2330">${letter(i)} ${r1(dist(P[i], P[i + 1]))}</text>`;
    }
    for (let i = 1; i < P.length - 1; i++) out += `<text x="${X(P[i].x)}" y="${Y(P[i].y) - (big ? 14 : 8)}" text-anchor="middle" font-size="${fs - 2}" font-weight="700" fill="#b45309">${Math.round(angleAt(P, i))}°</text>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="bendsvg" xmlns="http://www.w3.org/2000/svg">${out}</svg>`;
}


// Kästchen (Länge/Winkel) so setzen, dass sie sich weder untereinander noch mit Punkten/Linien überdecken.
// items: [{ax,ay (Ankerpunkt), w,h, px,py (bevorzugte Mitte)}]; pts: Punkte in Pixel; segs: [[x1,y1,x2,y2]]; bounds {w,h}
export function placeLabels(items, pts, segs, bounds) {
  const placed = []; const out = [];
  const ovX = (a, b) => Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), ovY = (a, b) => Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
  const rectHit = (a, b, m = 4) => ovX(a, b) > -m && ovY(a, b) > -m;
  const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2)) * Math.max(0, Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2));
  const lineHits = (r) => { let n = 0; for (const s of segs) { const l = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1; for (let t = 0; t <= l; t += 6) { const x = s[0] + (s[2] - s[0]) * t / l, y = s[1] + (s[3] - s[1]) * t / l; if (Math.abs(x - r.x) < r.w / 2 + 3 && Math.abs(y - r.y) < r.h / 2 + 3) n++; } } return n; };
  for (const it of items) {
    const cands = [{ x: it.px, y: it.py }];
    for (const d of [30, 48, 66, 86, 108, 134]) for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; cands.push({ x: it.ax + d * Math.cos(a) * (it.w > 70 ? 1.15 : 1), y: it.ay + d * Math.sin(a) }); }
    let best = null, bs = Infinity;
    for (const c of cands) {
      const r = { x: c.x, y: c.y, w: it.w, h: it.h }; let sc = Math.hypot(c.x - it.px, c.y - it.py) * 0.08 + Math.hypot(c.x - it.ax, c.y - it.ay) * 0.04;
      for (const p of placed) sc += overlapArea(r, p) * 6 + (rectHit(r, p, 6) ? 400 : 0);
      for (const p of pts) if (Math.abs(p[0] - c.x) < it.w / 2 + 28 && Math.abs(p[1] - c.y) < it.h / 2 + 28) sc += 2500;
      sc += lineHits(r) * 3;
      if (bounds) { const m = 4; const ox = Math.max(0, m + it.w / 2 - c.x, c.x + it.w / 2 - (bounds.w - m)), oy = Math.max(0, m + it.h / 2 - c.y, c.y + it.h / 2 - (bounds.h - m)); sc += (ox + oy) * 80; }
      if (sc < bs) { bs = sc; best = r; if (sc < 1) break; }
    }
    placed.push(best); out.push(best);
  }
  return out;
}

// ---------- Längenliste je Kantung ----------
// b.lengths = [{len, qty}] (ältere Aufträge: nur length/qty). b.seq: 'after' = erst kanten, dann ablängen; 'before' = erst auf Länge schneiden, dann kanten.
export const bendLens = (b) => (Array.isArray(b.lengths) && b.lengths.length ? b.lengths.map((l) => ({ len: Number(l.len), qty: Math.floor(Number(l.qty)) })) : [{ len: Number(b.length) || 0, qty: Math.floor(Number(b.qty)) || 0 }]);
export const bendLenAt = (b, idx) => { let i = idx; for (const l of bendLens(b)) { if (i < l.qty) return l.len; i -= l.qty; } return Number(b.length) || 0; };
export const lensText = (b) => bendLens(b).map((l) => `${l.qty}× ${l.len}`).join(' · ');
export const seqText = (b) => (b.seq === 'before' ? 'Erst auf Länge schneiden, dann kanten' : 'Erst kanten, dann auf Länge ablängen');
