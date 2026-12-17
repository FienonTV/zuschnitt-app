// Tafelplan für Kantteile: Rohtafel (z. B. 3000 × 1500) -> Streifen in Zuschnitttiefe (Abwicklung) -> Längen.
// Ebene 1 (Länge): je Kantung die Längen auf Streifen verteilen (1D-Optimierung, Streifenlänge = Tafellänge).
//   "danach ablängen": ein Streifen wird komplett gekantet und dann auf Länge geschnitten -> Streifen gehören zu genau einer Kantung.
//   "vorher auf Länge": Teile werden vor dem Kanten geschnitten -> gleiche Material/Tiefe dürfen sich einen Streifen teilen.
// Ebene 2 (Breite): die Streifen aller Gruppen eines Materials auf die Tafelbreite verteilen (1D-Optimierung).
import { optimizeMaterial } from './optimizer.js?v=mxraqvqz';
import { bendLens } from './bendgeo.js?v=mxraqvqz';

const rd = (v) => Math.round(v * 10) / 10;

export function planSheets(bends, cfg = {}, budgetMs = 300) {
  const mats = new Map();
  bends.forEach((b, bi) => { const k = b.material || '–'; (mats.get(k) || mats.set(k, []).get(k)).push({ b, bi }); });
  const out = [];
  for (const [name, items] of mats) {
    const m = (cfg.materials || []).find((x) => x.name === name) || {};
    const kerf = Number(cfg.kerf ?? m.kerf ?? 3);
    const A = Number(m.sheetL) || 3000, B = Number(m.sheetW) || 1500;
    const best = [A >= B ? [A, B] : [B, A], A >= B ? [B, A] : [A, B]].map(([L, W]) => planOne(name, items, L, W, kerf, budgetMs / 2))
      .sort((x, y) => (x.errors.length - y.errors.length) || (x.sheets - y.sheets) || (x.waste - y.waste))[0];
    out.push(best);
  }
  return out;
}

function planOne(name, items, L, W, kerf, budget) {
  const res = { material: name, sheetL: L, sheetW: W, kerf, groups: [], sheets: 0, sheetPlan: [], waste: 0, errors: [] };
  // Gruppen: "after" je Kantung (Position); "before" je Tiefe
  const groups = new Map();
  for (const { b, bi } of items) {
    const abw = Number(b.abw) || 0;
    if (!(abw > 0)) { res.errors.push(`Pos. ${bi + 1}: Breite fehlt`); continue; }
    if (abw > W) { res.errors.push(`Pos. ${bi + 1}: Breite ${abw} größer als Tafelbreite ${W}`); continue; }
    const mode = b.seq === 'before' ? 'before' : 'after';
    const key = mode === 'after' ? `a${bi}` : `b${abw}`;
    if (!groups.has(key)) groups.set(key, { key, mode, abw, positions: [], parts: [] });
    const g = groups.get(key); g.positions.push(bi + 1);
    for (const l of bendLens(b)) {
      if (l.len > L) { res.errors.push(`Pos. ${bi + 1}: Länge ${l.len} größer als Tafellänge ${L}`); continue; }
      g.parts.push({ label: `P${bi + 1}`, len: l.len, qty: l.qty });
    }
  }
  const strips = []; // {abw, groupKey}
  for (const g of groups.values()) {
    if (!g.parts.length) continue;
    const r = optimizeMaterial({ name: 'x', kerf, stocks: [{ len: L, qty: null, price: null }], parts: g.parts }, budget);
    g.bars = r.patterns.map((p) => ({ count: p.count, parts: p.parts.map((x) => ({ len: x.len, pos: x.label })), used: p.used, rest: Math.round(p.waste) }));
    g.stripCount = r.stockUsed; res.groups.push({ key: g.key, mode: g.mode, abw: g.abw, positions: g.positions, bars: g.bars, stripCount: g.stripCount });
    for (let i = 0; i < g.stripCount; i++) strips.push(g.abw);
  }
  if (strips.length) {
    const cnt = new Map(); strips.forEach((w) => cnt.set(w, (cnt.get(w) || 0) + 1));
    const r = optimizeMaterial({ name: 'Tafel', kerf, stocks: [{ len: W, qty: null, price: null }], parts: [...cnt].map(([w, q]) => ({ label: String(w), len: w, qty: q })) }, budget);
    res.sheets = r.stockUsed;
    res.sheetPlan = r.patterns.map((p) => ({ count: p.count, strips: p.parts.map((x) => x.len), rest: Math.round(p.waste) }));
    res.waste = rd(100 - (strips.reduce((a, w) => a + w, 0) / (res.sheets * W)) * 100); // Anteil Tafelbreite ungenutzt (ohne Längenrest)
  }
  return res;
}

export function sheetHTML(plan, esc = (s) => s) {
  if (!plan?.length) return '';
  return plan.map((m) => `<div class="card"><h3 style="margin:0 0 6px">Tafelzuschnitt · ${esc(m.material)}</h3>
    ${m.errors.length ? `<div class="warnbox">${m.errors.map(esc).join('<br>')}</div>` : ''}
    <div class="sum"><div class="kpi"><b>${m.sheets}</b><span>Tafeln ${m.sheetL} × ${m.sheetW}</span></div><div class="kpi"><b>${m.groups.reduce((a, g) => a + g.stripCount, 0)}</b><span>Streifen</span></div></div>
    <div class="hint" style="margin:6px 0">1. Tafeln in Streifen schneiden (Streifenbreite = Abwicklung):</div>
    ${m.sheetPlan.map((p) => `<div><span class="tag">${p.count}×</span> Tafel → Streifen ${p.strips.map((w) => `<b>${w}</b>`).join(' + ')} mm <span class="hint">(Rest ${p.rest} mm)</span></div>`).join('')}
    <div class="hint" style="margin:10px 0 4px">2. Streifen je Kantung auf Länge:</div>
    ${m.groups.map((g) => `<div style="margin-bottom:8px"><b>Breite ${g.abw} mm</b> · Pos. ${g.positions.join(', ')} · ${g.mode === 'before' ? '<span class="tag in_production">erst auf Länge, dann kanten</span>' : '<span class="tag done">erst kanten, dann ablängen</span>'}
      ${g.bars.map((b) => `<div style="margin-left:10px"><span class="tag">${b.count}×</span> Streifen ${m.sheetL}: ${b.parts.map((x) => `<b>${x.len}</b> <small>(${esc(x.pos)})</small>`).join(' + ')} <span class="hint">Rest ${b.rest}</span></div>`).join('')}</div>`).join('')}</div>`).join('');
}
