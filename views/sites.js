// Baustellen: Übersicht aller Baustellen und je Baustelle alle Aufträge (Zuschnitt, Kantung, Aufmaß) mit Filter und „Neu hinzufügen“.
import { esc, fmtDate, STATUS_DE } from '../lib/util.js?v=mxt383t6';
import { get, post, put } from '../lib/api.js?v=mxt383t6';
import { modal } from '../ui.js?v=mxt383t6';

const KIND = { profile: ['✂', 'Zuschnitt'], bend: ['📐', 'Kantung'], both: ['✂📐', 'Zuschnitt + Kantung'], survey: ['🏢', 'Aufmaß'] };
const norm = (s) => String(s || '').toLowerCase();

export async function mount(el, args, app) {
  if (args[0] !== undefined && args[0] !== '') return detail(el, Number(args[0]), app);
  return list(el, app);
}

const siteForm = (s = {}) => `<label class="f">Name der Baustelle *<input id="sn" value="${esc(s.name || '')}" placeholder="z. B. Kita Moers"></label>
  <label class="f" style="margin-top:8px">Vorgangsnummer<input id="sr" value="${esc(s.ref || '')}"></label>
  <label class="f" style="margin-top:8px">Ort / Adresse<input id="sp" value="${esc(s.place || '')}"></label>
  <label class="f" style="margin-top:8px">Kunde<input id="sc" value="${esc(s.customer || '')}"></label>
  <label class="f" style="margin-top:8px">Unterkonstruktion (Standard für das Aufmaß)<select id="su"><option value="alu" ${s.uk !== 'wood' ? 'selected' : ''}>Aluminium-UK</option><option value="wood" ${s.uk === 'wood' ? 'selected' : ''}>Holz-UK</option></select></label>`;
const readForm = (d) => ({ name: d.querySelector('#sn').value.trim(), ref: d.querySelector('#sr').value.trim(), place: d.querySelector('#sp').value.trim(), customer: d.querySelector('#sc').value.trim(), uk: d.querySelector('#su').value });

async function list(el, app) {
  let sites = [], q = '', show = 'open';
  const canNew = app.user.isOffice || app.user.isCapture;
  const card = (s) => `<div class="card sitecard" data-id="${s.id}" style="cursor:pointer;margin:0">
    <div class="row mid"><b style="font-size:18px">${esc(s.name)}</b>${s.ref ? `<span class="tag">${esc(s.ref)}</span>` : ''}${s.closed ? '<span class="tag done">abgeschlossen</span>' : ''}</div>
    <div class="hint">${esc([s.place, s.customer].filter(Boolean).join(' · ') || s.note || '')}</div>
    <div class="row" style="gap:6px;margin:8px 0">${s.counts.profile ? `<span class="chip">✂ ${s.counts.profile} Zuschnitt</span>` : ''}${s.counts.bend ? `<span class="chip">📐 ${s.counts.bend} Kantung</span>` : ''}${s.counts.survey ? `<span class="chip">🏢 ${s.counts.survey} Aufmaß</span>` : ''}${!s.orders && !s.counts.survey ? '<span class="hint">noch leer</span>' : ''}</div>
    <div class="bar1" style="height:8px"><i style="width:${s.progress}%"></i></div><div class="hint" style="margin-top:4px">${s.progress}% fertig${s.panels ? ` · ${s.panelsDone}/${s.panels} Platten vermessen` : ''}</div></div>`;
  const draw = () => {
    const list = sites.filter((s) => (s.id === 0 || (show === 'open') !== s.closed) && (!q || norm([s.name, s.ref, s.place, s.customer].join(' ')).includes(norm(q))));
    el.querySelector('#sgrid').innerHTML = list.length ? list.map(card).join('') : '<div class="hint" style="margin:20px 0">Keine Baustellen gefunden.</div>';
  };
  el.innerHTML = `<div class="row mid" style="margin-bottom:10px"><h1 style="font-size:24px">Baustellen</h1><span class="sp"></span>${canNew ? '<button class="big pri" data-act="new">＋ Neue Baustelle</button>' : ''}</div>
    <div class="row mid" style="margin-bottom:12px;gap:8px"><input id="sq" placeholder="Suchen (Name, Vorgangsnummer, Ort …)" style="flex:1;min-width:200px"><div class="chips" style="margin:0"><button class="chip on" data-show="open">Aktiv</button><button class="chip" data-show="closed">Abgeschlossen</button></div></div>
    <div id="sgrid" class="svviews"></div>`;
  const load = async () => { sites = await get('/api/sites'); draw(); };
  el.addEventListener('input', (e) => { if (e.target.id === 'sq') { q = e.target.value; draw(); } });
  el.addEventListener('click', async (e) => {
    const sh = e.target.closest('[data-show]');
    if (sh) { show = sh.dataset.show; el.querySelectorAll('[data-show]').forEach((b) => b.classList.toggle('on', b === sh)); draw(); return; }
    const c = e.target.closest('.sitecard'); if (c) { app.go('#/sites/' + c.dataset.id); return; }
    if (e.target.closest('[data-act=new]')) {
      let v = {}; const ok = await modal({ title: 'Neue Baustelle anlegen', html: siteForm(), buttons: [{ label: 'Abbrechen', value: false }, { label: 'Anlegen', value: true, cls: 'pri' }], onClose: (d) => { v = readForm(d); } });
      if (!ok) return; if (!v.name) { app.toast('Bitte einen Namen eintragen', 'err'); return; }
      try { const s = await post('/api/sv/sites', v); app.go('#/sites/' + s.id); } catch (err) { app.toast(err.message, 'err'); }
    }
  });
  await load();
  return { onEvent: (m) => { if (m.type === 'orders' || m.type === 'order') load().catch(() => {}); } };
}

async function detail(el, id, app) {
  let D = null, kf = 'all', sf = 'all';
  const canNew = app.user.isOffice || app.user.isCapture;
  const rows = () => {
    const o = D.orders.map((x) => ({ t: x.kind, icon: KIND[x.kind][0], name: x.number || '(ohne Nummer)', sub: [x.orderer, x.dueDate ? 'Termin ' + x.dueDate : '', x.totalBars ? x.totalBars + ' Stangen' : ''].filter(Boolean).join(' · '), status: x.status, href: '#/order/' + x.id, at: x.updatedAt }));
    const v = D.views.map((x) => ({ t: 'survey', icon: KIND.survey[0], name: x.name, sub: `${x.stats.panels} Platten · ${x.stats.dims + x.stats.indiv} mit Maß`, status: x.stats.panels && x.stats.dims + x.stats.indiv >= x.stats.panels ? 'done' : 'in_production', href: '#/survey/view/' + x.id, at: 0 }));
    return [...o, ...v].filter((r) => (kf === 'all' || r.t === kf || (kf === 'profile' && r.t === 'both') || (kf === 'bend' && r.t === 'both')) && (sf === 'all' || (sf === 'open' ? r.status !== 'done' : r.status === 'done')));
  };
  const draw = () => {
    const S = D.site, rs = rows();
    el.innerHTML = `<div class="row mid" style="margin-bottom:6px"><button class="ghost" data-act="back">← Baustellen</button></div>
      <div class="card"><div class="row mid"><h1 style="font-size:24px">${esc(S.name)}</h1>${S.ref ? `<span class="tag">${esc(S.ref)}</span>` : ''}${S.closed ? '<span class="tag done">abgeschlossen</span>' : ''}<span class="sp"></span>${id && canNew ? '<button class="ghost" data-act="edit">Bearbeiten</button>' : ''}</div>
        <div class="hint">${esc([S.place, S.customer].filter(Boolean).join(' · ') || S.note || '')}</div>
        ${id && canNew && !S.closed ? `<div class="hint" style="margin:12px 0 6px">＋ NEU ZU DIESER BAUSTELLE</div><div class="newtiles">
          <button class="kindtile newtile" data-new="profile"><span class="kt1">✂ Zuschnitt</span></button><button class="kindtile newtile" data-new="bend"><span class="kt1">📐 Kantung</span></button><button class="kindtile newtile" data-new="survey"><span class="kt1">🏢 Fassadenaufmaß</span></button></div>` : ''}</div>
      <div class="cols" style="align-items:flex-start;gap:16px"><div style="flex:2;min-width:300px">
        <div class="chips">${[['all', 'Alle'], ['profile', 'Zuschnitt'], ['bend', 'Kantung'], ['survey', 'Aufmaß']].map(([k, l]) => `<button class="chip ${kf === k ? 'on' : ''}" data-kf="${k}">${l}</button>`).join('')}<span class="sp"></span>
          ${[['all', 'Alle Status'], ['open', 'Offen'], ['done', 'Fertig']].map(([k, l]) => `<button class="chip ${sf === k ? 'on' : ''}" data-sf="${k}">${l}</button>`).join('')}</div>
        ${rs.length ? rs.map((r) => `<div class="card sitrow" data-href="${r.href}" style="cursor:pointer;margin-bottom:8px;padding:12px"><div class="row mid"><span style="font-size:22px;width:44px">${r.icon}</span><div style="flex:1"><b>${esc(r.name)}</b><div class="hint">${esc(KIND[r.t][1])}${r.sub ? ' · ' + esc(r.sub) : ''}</div></div><span class="tag ${r.status}">${esc(STATUS_DE[r.status] || r.status)}</span></div></div>`).join('') : '<div class="hint" style="margin:20px 0">Keine Einträge.</div>'}</div>
      <div style="flex:1;min-width:220px"><div class="card"><h2>Übersicht</h2>
        <div>Zuschnitt: <b>${S.counts.profile}</b></div><div>Kantung: <b>${S.counts.bend}</b></div><div>Aufmaß: <b>${S.counts.survey}</b></div>
        ${S.panels ? `<div style="margin-top:6px">Platten vermessen <b>${S.panelsDone} / ${S.panels}</b></div>` : ''}
        <div class="bar1" style="height:8px;margin-top:8px"><i style="width:${S.progress}%"></i></div><div class="hint">${S.progress}% fertig · zuletzt ${fmtDate(S.lastAt)}</div></div>
        <div class="card"><h2>Dokumente</h2>${D.docs.length ? D.docs.map((d) => `<div>📄 ${esc(d)}</div>`).join('') : '<div class="hint">Noch keine Pläne hochgeladen.</div>'}${id ? '<p><button class="ghost" data-new="survey">Plan hochladen …</button></p>' : ''}</div></div></div>`;
  };
  const load = async () => { D = await get('/api/sites/' + id); draw(); };
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('button,.sitrow'); if (!t) return;
    try {
      if (t.dataset.href) { app.go(t.dataset.href); return; }
      if (t.dataset.kf) { kf = t.dataset.kf; draw(); return; }
      if (t.dataset.sf) { sf = t.dataset.sf; draw(); return; }
      if (t.dataset.new) { app.go(t.dataset.new === 'survey' ? '#/survey/site/' + id : `#/edit/new/${id}/${t.dataset.new}`); return; }
      if (t.dataset.act === 'back') { app.go('#/sites'); return; }
      if (t.dataset.act === 'edit') {
        const S = D.site; let v = {};
        const r = await modal({ title: 'Baustelle bearbeiten', html: siteForm(S) + `<label class="f" style="margin-top:10px;flex-direction:row;gap:8px;align-items:center"><input type="checkbox" id="scl" ${S.closed ? 'checked' : ''}> Baustelle abgeschlossen</label>`, buttons: [{ label: 'Abbrechen', value: false }, { label: 'Speichern', value: true, cls: 'pri' }], onClose: (d) => { v = readForm(d); v.closed = d.querySelector('#scl').checked; } });
        if (!r) return; if (!v.name) { app.toast('Bitte einen Namen eintragen', 'err'); return; }
        await put('/api/sv/sites/' + id, v); await load();
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });
  await load();
  return { onEvent: (m) => { if (m.type === 'orders' || m.type === 'order') load().catch(() => {}); } };
}
