import { esc, fmt } from './util.js?v=mxrke5e5';

const PAL = ['#6fb7e0', '#ffb703', '#7fd1a0', '#f27ca6', '#b392d6', '#f08a4b', '#4fc3c9', '#c8a27c', '#b5d334', '#6b8cff', '#e8d44d', '#ff6b6b', '#9acd7a', '#d17fd1'];

// Farbzuordnung bleibt je Auftrag stabil
export function colorizer() {
  const map = new Map();
  return (len, label) => { const k = len + '|' + (label || ''); if (!map.has(k)) map.set(k, PAL[map.size % PAL.length]); return map.get(k); };
}

const seq = (parts) => {
  const c = new Map();
  parts.forEach((x) => { const k = x.len + '|' + x.label + '|' + (x.prio || 0); if (!c.has(k)) c.set(k, { x, n: 0 }); c.get(k).n++; });
  return [...c.values()].map(({ x, n }) => `<b>${n}×</b> ${x.prio ? `<span class="tag prio${Math.min(x.prio, 3)}">P${x.prio}</span> ` : ''}${fmt(x.len)}${x.label ? ' <small>' + esc(x.label) + '</small>' : ''}`).join(' &nbsp;+&nbsp; ');
};

// Plan-Ansicht: Kennzahlen + farbige Balken. opts.ticks => {key:[idx..]} zeigt Fortschritt je Plan.
export function planHTML(plan, opts = {}) {
  const col = opts.col || colorizer();
  let html = '';
  plan.forEach((r, ri) => {
    const wasteTot = r.patterns.reduce((a, p) => a + p.count * p.waste, 0);
    const kerfTot = r.patterns.reduce((a, p) => a + p.count * p.kerfLoss, 0);
    const allLen = r.patterns.reduce((a, p) => a + p.count * p.stockLen, 0);
    const pct = allLen ? ((wasteTot + kerfTot) / allLen) * 100 : 0;
    html += `<div class="card planmat"><h2>${esc(r.material)}</h2>`;
    (r.errors || []).forEach((e) => (html += `<div class="err">⚠ ${esc(e)}</div>`));
    if (r.unplaced?.length) html += `<div class="err">Nicht platziert: ${r.unplaced.map((u) => u.count + '× ' + fmt(u.len) + (u.label ? ' (' + esc(u.label) + ')' : '')).join(', ')}</div>`;
    if (r.patterns.length) {
      html += `<div class="sum"><div class="kpi"><b>${r.stockUsed}</b><span>Rohstücke gesamt</span></div>
        ${r.remnantUsed ? `<div class="kpi"><b>${r.remnantUsed}</b><span>davon Reststücke (♻)</span></div>` : ''}
        ${(r.perStock || []).map((s) => `<div class="kpi"><b>${s.count} × ${fmt(s.len)}</b><span>zu bestellen</span></div>`).join('')}
        <div class="kpi"><b>${fmt(pct)} %</b><span>Verschnitt (Rest ${fmt(wasteTot, 0)} + Schnitt ${fmt(kerfTot, 0)})</span></div>
        ${r.totalCost !== r.stockLenSum ? `<div class="kpi"><b>${fmt(r.totalCost, 2)}</b><span>Gesamtpreis</span></div>` : ''}</div>`;
      if (r.prio) html += `<div class="info">⚑ <b>Teile mit Priorität zuerst:</b> Priorität ${r.prio.topRank}${r.prio.levels > 1 ? ` (${r.prio.topCount} Teile)` : ''} liegt auf ${r.prio.kTop} Rohstück${r.prio.kTop === 1 ? '' : 'en'} (ohne Berücksichtigung ${r.prio.baseKTop})${r.prio.levels > 1 ? `, alle ${r.prio.allCount} Teile mit Priorität auf ${r.prio.kAll} (ohne ${r.prio.baseKAll})` : ''}. Mehrverbrauch an Rohmaterial: <b>${r.prio.extraPct > 0.005 ? '+' + fmt(r.prio.extraPct, 1) + ' %' : 'keiner'}</b> (erlaubt bis ${fmt(r.prio.tol, 0)} %). Die Rohstücke mit Priorität stehen im Plan vorn, die niedrigste Zahl zuerst.</div>`;
      const seen = new Map(); r.patterns.forEach((p) => p.parts.forEach((x) => seen.set(x.len + '|' + x.label, x)));
      html += `<div class="legend">${[...seen.values()].sort((a, b) => b.len - a.len).map((x) => `<span class="chip"><i style="background:${col(x.len, x.label)}"></i>${fmt(x.len)}${x.label ? ' ' + esc(x.label) : ''}</span>`).join('')}</div>`;
      r.patterns.forEach((p, i) => {
        const tot = p.stockLen;
        const segs = p.parts.map((x) => { const w = (x.len / tot) * 100; return `<div class="seg${x.prio ? ' sp' + Math.min(x.prio, 3) : ''}" style="width:${w}%;background:${col(x.len, x.label)}" title="${fmt(x.len)} ${esc(x.label)}">${w > 4 ? fmt(x.len) : ''}${w > 8 && x.label ? '<small>' + esc(x.label) + '</small>' : ''}</div>`; });
        const rest = p.waste + p.kerfLoss;
        if (rest > 0) segs.push(`<div class="seg waste${rest / tot > 0.15 ? ' big' : ''}" style="width:${(rest / tot) * 100}%" title="Rest ${fmt(p.waste)} + Schnitt ${fmt(p.kerfLoss)}">${rest / tot > 0.05 ? 'Rest ' + fmt(p.waste) : ''}</div>`);
        const done = opts.ticks ? (opts.ticks[`${ri}.${i}`] || []).length : null;
        html += `<div class="pat"><div class="cap"><b>${p.count}×</b> <strong>Nr. ${ri + 1}.${i + 1}</strong>${p.prio ? ` <span class="tag prio${Math.min(p.prio, 3)}">Prio ${p.prio}</span>` : ''} ${p.remId ? `♻ Reststück R${p.remId}` : 'Rohstück'} ${fmt(p.stockLen)} <em>${p.parts.length} Teile · Rest ${fmt(p.waste)} · Schnitt ${fmt(p.kerfLoss)}</em>${done != null ? ` <span class="prog${done >= p.count ? ' full' : ''}">${done}/${p.count}</span>` : ''}</div><div class="bar">${segs.join('')}</div></div>`;
      });
    }
    html += '</div>';
  });
  return html;
}

// Druck-Abhakliste (je Material auf neuer Seite, ein Kästchen je Rohstück)
export function checklistHTML(plan) {
  const boxes = (n) => {
    let h = '<div class="bxs">';
    for (let r = 0; r < n; r += 50) {
      h += '<div class="bxrow">'; const end = Math.min(n, r + 50);
      for (let i = r; i < end; i++) h += `<span class="bx${i % 10 === 9 && i < end - 1 ? ' g' : ''}"></span>`;
      h += `<span class="cnt">${end}</span></div>`;
    }
    return h + '</div>';
  };
  let h = `<div class="checklist"><h2 class="big">Abhakliste Zuschnitt</h2>
   <div class="hint">Je Rohstück ein Kästchen abhaken, sobald es nach dem Plan zugeschnitten ist. Die Zahl am Zeilenende zeigt den Zwischenstand. Am Ende Ist-Menge eintragen und mit Soll vergleichen.</div>`;
  plan.forEach((r, ri) => {
    if (!r.patterns.length) return;
    h += `<h2 class="ckmat">${esc(r.material)} <small>– ${r.stockUsed} Rohstücke, ${r.patterns.length} Zuschnittpläne</small></h2>
    <table class="ck"><thead><tr><th>Nr.</th><th>Rohlänge</th><th>Schnittfolge je Rohstück (Teile)</th><th>Anzahl Rohstücke</th><th>Ist</th></tr></thead>`;
    r.patterns.forEach((p, i) => {
      h += `<tbody class="pb"><tr class="pinfo"><td class="nr">${ri + 1}.${i + 1}</td><td>${fmt(p.stockLen)}${p.remId ? ` <small>♻ R${p.remId}</small>` : ''}</td><td class="cutseq">${seq(p.parts)} <small>· Rest ${fmt(p.waste)}</small></td><td><b class="big16">${p.count}</b></td><td class="ist"></td></tr>
      <tr class="bxr"><td colspan="5">${boxes(p.count)}</td></tr></tbody>`;
    });
    h += `<tr class="sumrow"><td colspan="3">Summe Rohstücke</td><td>${r.stockUsed}</td><td class="ist"></td></tr></table>`;
    const tot = new Map();
    r.patterns.forEach((p) => p.parts.forEach((x) => { const k = x.len + '|' + x.label; if (!tot.has(k)) tot.set(k, { x, n: 0 }); tot.get(k).n += p.count; }));
    h += `<table class="ck sk"><tr><th>Teil (Soll-Kontrolle)</th><th>Länge</th><th>Soll Stück</th><th>Ist Stück</th><th>✓</th></tr>` +
      [...tot.values()].sort((a, b) => b.x.len - a.x.len).map(({ x, n }) => `<tr><td>${esc(x.label) || '–'}</td><td>${fmt(x.len)}</td><td><b>${n}</b></td><td class="ist"></td><td><span class="bx"></span></td></tr>`).join('') +
      `<tr class="sumrow"><td colspan="2">Summe Teile</td><td>${[...tot.values()].reduce((a, t) => a + t.n, 0)}</td><td class="ist"></td><td></td></tr></table>`;
  });
  return h + '</div>';
}

// Einzelner Balken eines Zuschnittplans (für die Produktionsansicht)
export function barHTML(p, col) {
  const tot = p.stockLen;
  const segs = p.parts.map((x) => { const w = (x.len / tot) * 100; return `<div class="seg" style="width:${w}%;background:${col(x.len, x.label)}">${w > 4 ? fmt(x.len) : ''}${w > 9 && x.label ? '<small>' + esc(x.label) + '</small>' : ''}</div>`; });
  const rest = p.waste + p.kerfLoss;
  if (rest > 0) segs.push(`<div class="seg waste" style="width:${(rest / tot) * 100}%">${rest / tot > 0.06 ? 'Rest ' + fmt(p.waste) : ''}</div>`);
  return `<div class="bar">${segs.join('')}</div>`;
}
export const cutSeq = seq;
