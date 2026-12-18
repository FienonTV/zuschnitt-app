import { esc, fmtDate, fmtDateTime, isoDay, STATUS_DE } from '../lib/util.js?v=mxsuiobk';
import { get } from '../lib/api.js?v=mxsuiobk';

const FILTERS = [
  ['open', 'Offen', ['draft', 'submitted', 'released', 'in_production', 'coating']],
  ['submitted', 'Zur Freigabe', ['submitted']],
  ['prod', 'In Arbeit', ['released', 'in_production', 'coating']],
  ['done', 'Abgeschlossen', ['done']],
  ['archived', 'Archiv', ['archived']],
  ['all', 'Alle', null],
];
const tag = (o) => `<span class="tag ${o.status}">${STATUS_DE[o.status]}</span>${o.coating ? ' <span class="tag" title="Beschichtung in Farbe">🎨 Beschichtung</span>' : ''}`;
const late = (o) => o.dueDate && o.dueDate < isoDay() && !['done', 'archived'].includes(o.status);
const prog = (o) => (o.totalBars ? `<div class="bar1"><i style="width:${Math.min(100, (o.tickedCount / o.totalBars) * 100)}%"></i></div><span class="hint">${o.tickedCount}/${o.totalBars} Rohstücke</span>` : '');

export async function mount(el, _args, app) {
  let filter = sessionStorage.getItem('orderFilter') || 'open', q = '', list = [];
  const draw = () => {
    const f = FILTERS.find((x) => x[0] === filter)[2];
    const rows = list.filter((o) => (!f || f.includes(o.status)) && (!q || `${o.number} ${o.orderer} ${o.note}`.toLowerCase().includes(q.toLowerCase())));
    const cnt = (ids) => (ids ? list.filter((o) => ids.includes(o.status)).length : list.length);
    el.innerHTML = `<div class="row mid" style="margin-bottom:10px"><h1 style="font-size:22px">Aufträge</h1><span class="sp"></span>
      <input id="q" placeholder="Suchen (Vorgang, Besteller …)" value="${esc(q)}" style="max-width:300px">
      ${app.user.isOffice || app.user.isCapture ? '<button class="pri" id="new">＋ Neuer Auftrag</button>' : ''}</div>
      <div class="chips">${FILTERS.map(([id, label, ids]) => `<span class="fchip ${id === filter ? 'on' : ''}" data-f="${id}">${label} (${cnt(ids)})</span>`).join('')}</div>
      <div class="card" style="padding:6px 10px">${rows.length ? `<table class="t ord"><tr><th>Vorgang</th><th>Besteller</th><th>Wunschtermin</th><th>Status</th><th>Fortschritt</th><th>Erstellt von</th><th>Geändert</th></tr>
      ${rows.map((o) => `<tr class="click" data-id="${o.id}"><td class="c-nr"><b>${esc(o.number) || '(ohne Nr.)'}</b></td><td class="c-by">${esc(o.orderer)}</td>
        <td class="c-due ${late(o) ? 'late' : ''}" data-l="Termin">${fmtDate(o.dueDate ? Date.parse(o.dueDate) : 0)}${late(o) ? ' ⚠' : ''}</td><td class="c-st">${tag(o)}</td><td class="c-pr">${prog(o)}</td>
        <td class="c-cr" data-l="von">${esc(o.createdByName)}</td><td class="c-up" data-l="geändert">${fmtDateTime(o.updatedAt)}</td></tr>`).join('')}</table>` : '<p class="hint" style="padding:12px">Keine Aufträge in dieser Ansicht.</p>'}</div>`;
    el.querySelector('#q').oninput = (e) => { q = e.target.value; const pos = e.target.selectionStart; draw(); const n = el.querySelector('#q'); n.focus(); n.setSelectionRange(pos, pos); };
    el.querySelector('#new')?.addEventListener('click', () => app.go('#/edit'));
  };
  el.addEventListener('click', (e) => {
    const c = e.target.closest('.fchip'); if (c) { filter = c.dataset.f; sessionStorage.setItem('orderFilter', filter); return draw(); }
    const r = e.target.closest('tr[data-id]'); if (r) app.go('#/order/' + r.dataset.id);
  });
  const load = async () => { list = await get('/api/orders'); draw(); };
  await load();
  return { onEvent: (m) => { if (m.type === 'orders' || m.type === 'order') load().catch(() => {}); } };
}

// Produktions-Startseite: nur freigegebene bzw. laufende Aufträge, große Karten
export async function mountProd(el, _args, app) {
  let list = [];
  const draw = () => {
    const rows = list.filter((o) => ['released', 'in_production', 'coating'].includes(o.status))
      .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
    el.innerHTML = `<h1 style="font-size:22px;margin-bottom:10px">Produktion</h1>
      ${rows.length ? `<div class="grid2" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${rows.map((o) => `<div class="card" style="margin:0">
        <div class="row mid"><b style="font-size:19px">${esc(o.number)}</b><span class="sp"></span>${tag(o)}</div>
        <div>${esc(o.orderer)}</div><div class="${late(o) ? 'late' : 'hint'}">Wunschtermin: ${fmtDate(o.dueDate ? Date.parse(o.dueDate) : 0)}${late(o) ? ' ⚠' : ''}</div>
        ${o.note ? `<div class="hint">${esc(o.note)}</div>` : ''}${prog(o)}
        <p style="margin:10px 0 0"><button class="pri big" style="width:100%" data-id="${o.id}">${o.status === 'released' ? 'Produktion vorbereiten' : 'Weiterarbeiten'}</button></p></div>`).join('')}</div>`
        : '<div class="card"><p class="hint">Aktuell sind keine Aufträge für die Produktion freigegeben.</p></div>'}`;
  };
  el.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) app.go('#/produce/' + b.dataset.id); });
  const load = async () => { list = await get('/api/orders'); draw(); };
  await load();
  return { onEvent: (m) => { if (m.type === 'orders' || m.type === 'order') load().catch(() => {}); } };
}
