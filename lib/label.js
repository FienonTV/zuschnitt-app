import { bendLenAt } from './bendgeo.js?v=mxrd7d9g';
// Etiketten: Variablen, ZPL-Erzeugung (Zebra) und HTML-Vorschau.
// Vorlagenformat: { scope:'part'|'bar', width_mm, height_mm, dpi, darkness, elements:[...] }
// Elemente (alle Maße in mm, Ursprung oben links):
//   {type:'text', x,y,w(0=frei),size, bold, align:'L|C|R', lines, text:'... {{variable}} ...'}
//   {type:'qr', x,y,size, data}
//   {type:'barcode', x,y,h, data, module}
//   {type:'box', x,y,w,h, border}

export const VARIABLES = [
  ['auftrag.nummer', 'Vorgangsnummer'], ['besteller', 'Besteller'], ['wunschtermin', 'Wunschtermin'], ['bemerkung', 'Bemerkung'],
  ['beschichtung', 'Beschichtung (ja/nein)'], ['material', 'Material'], ['plan.nr', 'Plan-Nr. (z. B. 1.2)'],
  ['rohlaenge', 'Rohlänge'], ['rest', 'Restlänge'], ['rohstueck.nr', 'Rohstück-Nr. im Auftrag'], ['rohstueck.gesamt', 'Rohstücke gesamt'],
  ['schnittfolge', 'Schnittfolge (2× 1850 + …)'], ['teil.laenge', 'Teil: Länge'], ['teil.bez', 'Teil: Bezeichnung'],
  ['teil.nr', 'Teil-Nr. im Auftrag'], ['teil.gesamt', 'Teile gesamt'], ['teil.pos', 'Position im Rohstück (2/4)'],
  ['kant.pos', 'Kantteil: Position'], ['kant.bez', 'Kantteil: Bezeichnung'], ['kant.material', 'Kantteil: Material'], ['kant.farbe', 'Kantteil: RAL-Farbe'],
  ['kant.laenge', 'Kantteil: Länge'], ['kant.reihenfolge', 'Kantteil: erst kanten / erst Länge'], ['kant.stueck', 'Kantteil: Stück (3/10)'], ['kant.abwicklung', 'Kantteil: Abwicklung'], ['kant.masse', 'Kantteil: Maße (A 40 · B 100 …)'],
  ['datum', 'Datum'], ['uhrzeit', 'Uhrzeit'], ['mitarbeiter', 'Mitarbeiter'],
];

export const SAMPLE_VARS = {
  'auftrag.nummer': 'V-2026-0142', besteller: 'Müller Bau', wunschtermin: '24.12.2026', bemerkung: 'Eilig', beschichtung: 'ja',
  material: 'Alu 20×20', 'plan.nr': '1.2', rohlaenge: '6000', rest: '171', 'rohstueck.nr': '37', 'rohstueck.gesamt': '886',
  schnittfolge: '2× 2450 + 1× 920', 'teil.laenge': '2450', 'teil.bez': 'Rahmen lang', 'teil.nr': '74', 'teil.gesamt': '1772',
  'teil.pos': '1/2', 'kant.pos': '2', 'kant.bez': 'Attikaabdeckung', 'kant.material': 'Alu 2,0 mm', 'kant.farbe': '9005', 'kant.laenge': '3000', 'kant.reihenfolge': 'erst kanten', 'kant.stueck': '3/10', 'kant.abwicklung': '181', 'kant.masse': 'A 40 · B 100 · C 40',
  __pts: [{ x: 0, y: -40 }, { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: -40 }], datum: '03.12.2026', uhrzeit: '14:35', mitarbeiter: 'Willi',
};

export const fillVars = (text, vars) => String(text ?? '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));
// 203 dpi entspricht beim Zebra genau 8 Punkten/mm
export const mmDots = (mm, dpi) => Math.round((Number(mm) || 0) * (!dpi || dpi === 203 ? 8 : dpi / 25.4));

// ZPL: ^ ~ _ als Hex-Escapes (mit ^FH_), Text ist UTF-8 (^CI28)
export const zplEsc = (t) => String(t).replace(/_/g, '_5F').replace(/\^/g, '_5E').replace(/~/g, '_7E').replace(/[\r\n]+/g, ' ');

export function qrMatrix(data, ecc = 'Q') {
  const q = globalThis.qrcode;
  if (!q) return null;
  const qr = q(0, ecc); qr.addData(String(data)); qr.make();
  const n = qr.getModuleCount(); const rows = [];
  for (let r = 0; r < n; r++) { const row = []; for (let c = 0; c < n; c++) row.push(qr.isDark(r, c)); rows.push(row); }
  return rows;
}

// Kantteil-Skizze → Linien in mm innerhalb des Elements (x,y,w,h)
export function sketchLines(pts, e) {
  if (!Array.isArray(pts) || pts.length < 2) return [];
  const a = Math.min(...pts.map((p) => p.x)), b = Math.max(...pts.map((p) => p.x)), c = Math.min(...pts.map((p) => p.y)), d = Math.max(...pts.map((p) => p.y));
  const w = e.w || 30, h = e.h || 20, sc = Math.min(w / Math.max(b - a, 1), h / Math.max(d - c, 1));
  const ox = e.x + (w - (b - a) * sc) / 2, oy = e.y + (h - (d - c) * sc) / 2;
  return pts.slice(0, -1).map((p, i) => [ox + (p.x - a) * sc, oy + (p.y - c) * sc, ox + (pts[i + 1].x - a) * sc, oy + (pts[i + 1].y - c) * sc]);
}

export function toZPL(tpl, vars, copies = 1) {
  const dpi = tpl.dpi || 203; const D = (mm) => mmDots(mm, dpi);
  // ^MTT = Thermotransfer (mit Farbband, z. B. Harzband), ^MTD = Direktthermo
  const out = [`^XA^CI28^PW${D(tpl.width_mm)}^LL${D(tpl.height_mm)}^LH0,0^MT${tpl.media === 'D' ? 'D' : 'T'}`];
  if (tpl.darkness) out.push(`^MD${Math.max(-30, Math.min(30, Math.round(tpl.darkness)))}`);
  for (const e of tpl.elements || []) {
    if (e.type === 'text') {
      const txt = fillVars(e.text, vars); if (!txt.trim()) continue;
      const fs = Math.max(8, D(e.size || 3));
      const fb = (e.w > 0) ? `^FB${D(e.w)},${Math.max(1, e.lines || 1)},0,${['C', 'R'].includes(e.align) ? e.align : 'L'},0` : '';
      const one = (dx) => `^FO${D(e.x) + dx},${D(e.y)}^A0N,${fs}${fb}^FH_^FD${zplEsc(txt)}^FS`;
      out.push(one(0)); if (e.bold) out.push(one(Math.max(1, Math.round(fs / 22))));
    } else if (e.type === 'qr') {
      const data = fillVars(e.data, vars); if (!data) continue;
      const m = qrMatrix(data); const target = D(e.size || 15);
      const mag = Math.max(1, Math.min(10, Math.floor(target / (m ? m.length : 29))));
      out.push(`^FO${D(e.x)},${D(e.y)}^BQN,2,${mag}^FH_^FDQA,${zplEsc(data)}^FS`);
    } else if (e.type === 'barcode') {
      const data = fillVars(e.data, vars); if (!data) continue;
      out.push(`^FO${D(e.x)},${D(e.y)}^BY${Math.max(1, Math.round(e.module || 2))},3,${D(e.h || 10)}^BCN,${D(e.h || 10)},N,N,N^FH_^FD${zplEsc(data)}^FS`);
    } else if (e.type === 'sketch') {
      for (const g of sketchLines(vars.__pts, e)) {
        const th = Math.max(2, D(e.border || 0.6)); const x1 = D(g[0]), y1 = D(g[1]), x2 = D(g[2]), y2 = D(g[3]); const dx = x2 - x1, dy = y2 - y1;
        if (Math.abs(dy) < 2) out.push(`^FO${Math.min(x1, x2)},${y1 - Math.floor(th / 2)}^GB${Math.max(th, Math.abs(dx))},${th},${th}^FS`);
        else if (Math.abs(dx) < 2) out.push(`^FO${x1 - Math.floor(th / 2)},${Math.min(y1, y2)}^GB${th},${Math.max(th, Math.abs(dy))},${th}^FS`);
        else out.push(`^FO${Math.min(x1, x2)},${Math.min(y1, y2)}^GD${Math.abs(dx)},${Math.abs(dy)},${th},B,${(dx > 0) === (dy > 0) ? 'L' : 'R'}^FS`);
      }
    } else if (e.type === 'box') {
      const th = Math.max(1, D(e.border || 0.3));
      out.push(`^FO${D(e.x)},${D(e.y)}^GB${Math.max(th, D(e.w))},${Math.max(th, D(e.h))},${th}^FS`);
    }
  }
  if (copies > 1) out.push(`^PQ${copies}`);
  out.push('^XZ');
  return out.join('\n');
}

// HTML-Vorschau (schematisch, 1 mm = s Pixel). Elemente tragen data-i für den Designer.
export function previewHTML(tpl, vars, s = 6, opts = {}) {
  const W = tpl.width_mm * s, H = tpl.height_mm * s;
  const els = (tpl.elements || []).map((e, i) => {
    const sel = opts.selected === i ? ' sel' : '';
    const pos = `left:${e.x * s}px;top:${e.y * s}px`;
    if (e.type === 'text') {
      const txt = fillVars(e.text, vars);
      const w = e.w > 0 ? `width:${e.w * s}px;` : '';
      const wrap = (e.lines || 1) > 1 ? 'white-space:normal' : 'white-space:nowrap;overflow:hidden';
      return `<div class="le lt${sel}" data-i="${i}" style="${pos};${w}font-size:${(e.size || 3) * s * 0.92}px;font-weight:${e.bold ? 800 : 400};text-align:${{ C: 'center', R: 'right' }[e.align] || 'left'};${wrap}">${escH(txt) || '<span class="ph">…</span>'}</div>`;
    }
    if (e.type === 'qr') {
      const data = fillVars(e.data, vars); const m = data ? qrMatrix(data) : null; const size = (e.size || 15) * s;
      let svg = `<rect width="100%" height="100%" fill="#ddd"/>`;
      if (m) { const c = size / m.length; svg = m.map((row, r) => row.map((d, k) => d ? `<rect x="${(k * c).toFixed(2)}" y="${(r * c).toFixed(2)}" width="${(c + 0.4).toFixed(2)}" height="${(c + 0.4).toFixed(2)}"/>` : '').join('')).join(''); }
      return `<svg class="le${sel}" data-i="${i}" style="${pos}" width="${size}" height="${size}">${svg}</svg>`;
    }
    if (e.type === 'barcode') {
      const data = fillVars(e.data, vars); const h = (e.h || 10) * s; let x = 0; let bars = ''; let seed = 7;
      for (const ch of data) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      for (let k = 0; k < 60; k++) { seed = (seed * 1103515245 + 12345) >>> 0; const w = 1 + (seed >> 16) % 3; if (k % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${h}"/>`; x += w; }
      return `<svg class="le${sel}" data-i="${i}" style="${pos}" width="${x}" height="${h}">${bars}</svg>`;
    }
    if (e.type === 'sketch') {
      const ls = sketchLines(vars.__pts, e).map((g) => `<line x1="${(g[0] - e.x) * s}" y1="${(g[1] - e.y) * s}" x2="${(g[2] - e.x) * s}" y2="${(g[3] - e.y) * s}" stroke="#000" stroke-width="${Math.max(1.5, (e.border || 0.6) * s)}" stroke-linecap="round"/>`).join('');
      return `<svg class="le${sel}" data-i="${i}" style="${pos}" width="${(e.w || 30) * s}" height="${(e.h || 20) * s}">${ls || '<rect width="100%" height="100%" fill="#eee"/>'}</svg>`;
    }
    if (e.type === 'box') return `<div class="le lb${sel}" data-i="${i}" style="${pos};width:${e.w * s}px;height:${e.h * s}px;border:${Math.max(1, (e.border || 0.3) * s)}px solid #000"></div>`;
    return '';
  }).join('');
  return `<div class="labelprev" style="width:${W}px;height:${H}px">${els}</div>`;
}
const escH = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Variablen aus einem Auftrag ----------
const group = (parts) => {
  const m = new Map();
  for (const p of parts) { const k = p.len + '|' + (p.label || ''); if (!m.has(k)) m.set(k, { ...p, n: 0 }); m.get(k).n++; }
  return [...m.values()].map((x) => `${x.n}× ${x.len}`).join(' + ');
};

export function planContext(order, mi, pi) {
  const plan = order.plan; let barsBefore = 0, partsBefore = 0, barsTotal = 0, partsTotal = 0;
  plan.forEach((m, i) => m.patterns.forEach((p, j) => {
    if (i < mi || (i === mi && j < pi)) { barsBefore += p.count; partsBefore += p.count * p.parts.length; }
    barsTotal += p.count; partsTotal += p.count * p.parts.length;
  }));
  return { order, mi, pi, m: plan[mi], p: plan[mi].patterns[pi], barsBefore, partsBefore, barsTotal, partsTotal };
}

export function varsFor(ctx, idx, partIdx, userName = '') {
  const { order, m, p } = ctx; const part = p.parts[partIdx] || p.parts[0] || {};
  const d = new Date();
  return {
    'auftrag.nummer': order.number, besteller: order.orderer, wunschtermin: order.dueDate ? new Date(order.dueDate).toLocaleDateString('de-DE') : '',
    bemerkung: order.note || '', beschichtung: order.coating ? 'ja' : 'nein', material: m.material,
    'plan.nr': `${ctx.mi + 1}.${ctx.pi + 1}`, rohlaenge: String(p.stockLen), rest: String(Math.round(p.waste)),
    'rohstueck.nr': String(ctx.barsBefore + idx + 1), 'rohstueck.gesamt': String(ctx.barsTotal), schnittfolge: group(p.parts),
    'teil.laenge': String(part.len ?? ''), 'teil.bez': part.label || '',
    'teil.nr': String(ctx.partsBefore + idx * p.parts.length + partIdx + 1), 'teil.gesamt': String(ctx.partsTotal),
    'teil.pos': `${partIdx + 1}/${p.parts.length}`,
    datum: d.toLocaleDateString('de-DE'), uhrzeit: d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), mitarbeiter: userName,
  };
}

// Etiketten, die beim Abhaken von Rohstück `idx` des Plans `key` entstehen
export function labelsForTick(order, tpl, key, idx, userName = '') {
  const [mi, pi] = key.split('.').map(Number);
  const ctx = planContext(order, mi, pi);
  const list = [];
  if (tpl.scope === 'bar') list.push(varsFor(ctx, idx, 0, userName));
  else for (let j = 0; j < ctx.p.parts.length; j++) list.push(varsFor(ctx, idx, j, userName));
  return list.map((vars) => ({
    zpl: toZPL(tpl, vars), vars,
    label: tpl.scope === 'bar' ? `Rohstück ${vars['rohstueck.nr']}` : `Teil ${vars['teil.nr']} (${vars['teil.laenge']})`,
  }));
}

// Etikett für ein einzelnes gekantetes Stück (Position bi, Stück idx)
export function bendVars(order, bi, idx, userName = '') {
  const b = order.data.bends[bi]; const d = new Date();
  const legs = b.pts.slice(0, -1).map((p, i) => `${String.fromCharCode(65 + i)} ${Math.round(Math.hypot(b.pts[i + 1].x - p.x, b.pts[i + 1].y - p.y) * 10) / 10}`).join(' · ');
  return {
    'auftrag.nummer': order.number, besteller: order.orderer, wunschtermin: order.dueDate ? new Date(order.dueDate).toLocaleDateString('de-DE') : '',
    bemerkung: order.note || '', beschichtung: order.coating ? 'ja' : 'nein', material: b.material,
    'kant.pos': String(bi + 1), 'kant.bez': b.bez || '', 'kant.material': b.material, 'kant.farbe': String(b.color), 'kant.laenge': String(bendLenAt(b, idx)),
    'kant.stueck': `${idx + 1}/${b.qty}`, 'kant.reihenfolge': b.seq === 'before' ? 'erst Länge' : 'erst kanten', 'kant.abwicklung': String(b.abw ?? ''), 'kant.masse': legs, __pts: b.pts,
    datum: d.toLocaleDateString('de-DE'), uhrzeit: d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), mitarbeiter: userName,
  };
}
export function bendLabelFor(order, tpl, bi, idx, userName = '') {
  const vars = bendVars(order, bi, idx, userName);
  return [{ zpl: toZPL(tpl, vars), vars, label: `Kantteil ${bi + 1} · ${vars['kant.stueck']}` }];
}
