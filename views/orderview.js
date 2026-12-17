import { esc, fmt, fmtDate, fmtDateTime, fmtDur, isoDay, STATUS_DE } from '../lib/util.js?v=mxrbrwte';
import { get, post, del } from '../lib/api.js?v=mxrbrwte';
import { planHTML, checklistHTML, colorizer } from '../lib/planview.js?v=mxrbrwte';
import { confirmBox, promptBox } from '../ui.js?v=mxrbrwte';
import { LOGO } from '../lib/assets.js?v=mxrbrwte';
import { bendSVG, maßText, abwicklung, lensText, seqText } from '../lib/bend.js?v=mxrbrwte';
import { sheetHTML } from '../lib/sheetplan.js?v=mxrbrwte';
const bendBlock = (o, big = false) => { const L = o.data?.bends || []; if (!L.length) return ''; const dd = (m) => (window.__bendCfg?.materials || []).find((x) => x.name === m)?.deduct90 || 0;
  return `<h2 style="margin:14px 0 6px">Kantteile (${L.reduce((a, b) => a + b.qty, 0)} Stück)</h2>${L.map((b, i) => { const t = new Set(o.ticks?.['b.' + i] || []); return `<div class="bendcard"><div class="thumbbox">${bendSVG(b.pts, { w: big ? 330 : 240, h: big ? 190 : 140, color: b.color, side: b.side, dims: true })}</div><div style="flex:1;min-width:220px"><b>Pos. ${i + 1} · ${esc(b.bez || 'Kantteil')}</b><div>${esc(b.material)} · RAL ${esc(b.color)} · <b>${esc(lensText(b))}</b> mm${o.ticks ? ` <span class="tag">${t.size}/${b.qty} gekantet</span>` : ''}</div><div class="hint">${esc(maßText(b.pts))}</div><div class="hint">Breite ${esc(b.abw ?? abwicklung(b.pts, dd(b.material)).ab)} mm · ${esc(seqText(b))}</div></div></div>`; }).join('')}${sheetHTML(o.data?.sheetPlan, esc)}`; };

const tag = (s) => `<span class="tag ${s}">${STATUS_DE[s] || s}</span>`;
const evText = (e) => {
  const d = e.data || {};
  if (e.type === 'created') return 'Auftrag angelegt';
  if (e.type === 'leave') return `⏹ ${esc(d.name)} hat den Auftrag für heute beendet (Feierabend)`;
  if (e.type === 'status') return `${STATUS_DE[d.from] || d.from} → <b>${STATUS_DE[d.to] || d.to}</b>${d.comment ? ` – „${esc(d.comment)}“` : ''}${d.name ? ` · von <b>${esc(d.name)}</b>` : ''}`;
  if (e.type === 'remnant') return `♻ ${esc(d.reason)}`;
  if (e.type === 'incomplete') return `Produktion mit ${d.missing} fehlenden Rohstücken beendet${d.comment ? ` – „${esc(d.comment)}“` : ''}`;
  if (e.type === 'office_done') return 'Vom Büro als fertig markiert (z. B. auf Papier abgehakt)';
  return esc(e.type);
};

export async function mount(el, args, app) {
  window.__bendCfg = app.config.bend;
  const id = Number(args[0]); let o;
  const me = app.user;
  const draw = () => {
    const mine = o.createdBy === me.id;
    const b = (act, label, cls = '') => `<button class="${cls}" data-act="${act}">${label}</button>`;
    const btns = [];
    if ((o.status === 'draft' && (mine || me.isOffice)) || (o.status === 'submitted' && me.isOffice)) btns.push(b('edit', me.isOffice && !o.totalBars ? '✎ Bearbeiten &amp; Optimieren' : '✎ Bearbeiten'));
    if (o.status === 'draft' && (mine || me.isOffice)) btns.push(b('submit', 'Einreichen', 'pri'));
    if (o.status === 'submitted' && me.isOffice && !o.totalBars) btns.push('<div class="warnbox" style="flex:1 1 100%">Für diesen Auftrag fehlt noch der Zuschnittplan. Bitte „Bearbeiten &amp; Optimieren“ und danach freigeben.</div>');
    if (o.status === 'submitted' && me.isOffice) btns.push(b('release', '✓ Für Produktion freigeben', 'ok'), b('reject', 'Zurückweisen', 'danger'));
    if (['released', 'in_production', 'coating'].includes(o.status) && (me.isProduction || me.isOffice)) btns.push(b('produce', o.status === 'released' ? '▶ Produktion vorbereiten' : '▶ Zur Produktion', 'pri'));
    if (me.isOffice && ['released', 'in_production', 'coating'].includes(o.status)) btns.push(b('officedone', '✔ Als fertig markieren', 'ok'));
    if (o.plan && me.isOffice) btns.push(b('print', '🖨 Plan &amp; Abhakliste drucken'));
    if (['in_production', 'coating', 'done', 'archived'].includes(o.status)) btns.push(b('report', '📊 Bericht'));
    if (o.status === 'done' && me.isOffice) btns.push(b('archive', 'Archivieren'));
    if (o.status === 'archived' && me.isOffice) btns.push(b('unarchive', 'Aus Archiv holen'));
    if (me.isOffice && ['submitted', 'released', 'in_production', 'coating', 'done'].includes(o.status)) btns.push(b('todraft', 'Zurück auf Entwurf', 'danger'));
    if (me.isOffice || (mine && o.status === 'draft')) btns.push(b('delete', 'Löschen', 'danger'));
    const late = o.dueDate && o.dueDate < isoDay() && !['done', 'archived'].includes(o.status);
    el.innerHTML = `<div class="row mid" style="margin-bottom:6px"><button class="ghost" data-act="back">← Aufträge</button></div>
      <div class="card"><div class="row mid"><h1 style="font-size:24px">${esc(o.number) || '(ohne Nr.)'}</h1>${tag(o.status)}${o.coating ? '<span class="tag">🎨 Beschichtung in Farbe</span>' : ''}<span class="sp"></span></div>
      ${o.status === 'draft' && o.rejectComment ? `<div class="warnbox"><b>Vom Büro zurückgewiesen:</b> ${esc(o.rejectComment)}</div>` : ''}
      <dl class="kv" style="margin:10px 0"><dt>Besteller</dt><dd>${esc(o.orderer)}</dd>
        <dt>Wunschtermin</dt><dd class="${late ? 'late' : ''}">${o.dueDate ? fmtDate(Date.parse(o.dueDate)) : '–'}${late ? ' ⚠ überfällig' : ''}</dd>
        <dt>Bemerkung</dt><dd>${esc(o.note) || '–'}</dd><dt>Erstellt</dt><dd>${esc(o.createdByName)} · ${fmtDateTime(o.createdAt)}</dd>
        <dt>Fortschritt</dt><dd>${o.tickedCount}/${o.totalBars} fertig</dd></dl>
      <div class="toolbar">${btns.join('')}</div>
      ${me.isOffice ? `<details class="hint"><summary>Status manuell korrigieren (Büro)</summary><div class="row" style="margin-top:6px"><select id="stsel" style="max-width:220px">${Object.entries(STATUS_DE).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v}</option>`).join('')}</select><button data-act="setstatus">Setzen</button></div></details>` : ''}</div>
      ${o.segments?.length ? `<div class="card"><h2>Arbeitszeit</h2>${timeBlock()}</div>` : ''}
      ${o.plan?.length ? `<h2 style="margin:14px 0 6px">Zuschnittplan</h2>${planHTML(o.plan, { ticks: o.ticks })}` : ''}
      ${bendBlock(o)}
      <div class="card"><h2>Verlauf</h2><table class="t">${o.events.slice().reverse().map((e) => `<tr><td style="width:150px" class="hint">${fmtDateTime(e.ts)}</td><td style="width:140px">${esc(e.userName)}</td><td>${evText(e)}</td></tr>`).join('')}</table></div>`;
  };
  const timeBlock = () => {
    const by = {}; const t = Date.now();
    for (const s of o.segments) { (by[s.userName] ||= { ms: 0, run: false }); by[s.userName].ms += (s.endedAt ?? t) - s.startedAt; if (!s.endedAt) by[s.userName].run = true; }
    const tot = Object.values(by).reduce((a, x) => a + x.ms, 0);
    return `<table class="t">${Object.entries(by).map(([n, x]) => `<tr><td>${esc(n)}${x.run ? ' <span class="tag in_production">läuft</span>' : ''}</td><td>${fmtDur(x.ms)}</td></tr>`).join('')}<tr><td><b>Gesamt</b></td><td><b>${fmtDur(tot)}</b></td></tr></table>`;
  };
  const load = async () => { o = await get('/api/orders/' + id); draw(); };
  const act = (action, extra = {}) => post(`/api/orders/${id}/action`, { action, ...extra }).then((r) => { o = r; draw(); });

  el.addEventListener('click', async (e) => {
    const bt = e.target.closest('button[data-act]'); if (!bt) return;
    try {
      switch (bt.dataset.act) {
        case 'back': app.go('#/orders'); break;
        case 'edit': app.go('#/edit/' + id); break;
        case 'print': app.go('#/print/' + id); break;
        case 'report': app.go('#/report/' + id); break;
        case 'produce': app.go('#/produce/' + id); break;
        case 'submit': if (await confirmBox(`Auftrag „${o.number}“ an das Büro einreichen?`, 'Einreichen')) { await act('submit'); app.toast('Eingereicht', 'ok'); } break;
        case 'release': if (await confirmBox(`Auftrag „${o.number}“ für die Produktion freigeben?`, 'Freigeben')) { await act('release'); app.toast('Freigegeben', 'ok'); } break;
        case 'reject': { const c = await promptBox('Zurückweisen', 'Begründung für den Ersteller', '', true); if (c !== null) await act('reject', { comment: c }); break; }
        case 'archive': await act('archive'); break;
        case 'officedone': if (await confirmBox('Auftrag als fertig markieren?\nAlle Rohstücke und Kantteile gelten als geschnitten/abgehakt (z. B. auf Papier). Restlager wird entsprechend aktualisiert, die Abschluss-Mail geht raus.', 'Als fertig markieren', 'Abbrechen')) { await act('office_done'); app.toast('Auftrag abgeschlossen', 'ok'); } break;
        case 'unarchive': await act('unarchive'); break;
        case 'todraft': if (await confirmBox('Auftrag zurück auf „Entwurf“ setzen?\nBereits abgehakte Rohstücke werden gelöscht, laufende Zeiten beendet.', 'Zurücksetzen', 'Abbrechen', true)) await act('to_draft'); break;
        case 'setstatus': await act('set_status', { status: el.querySelector('#stsel').value }); break;
        case 'delete': if (await confirmBox(`Auftrag „${o.number}“ endgültig löschen?`, 'Löschen', 'Abbrechen', true)) { await del('/api/orders/' + id); app.toast('Gelöscht'); app.go('#/orders'); } break;
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });
  await load();
  return { onEvent: (m) => { if ((m.type === 'order' && m.id === id) || m.type === 'orders') load().catch(() => {}); } };
}

// ---- Druckansicht: Plan + Abhakliste ----
export async function mountPrint(el, args, app) {
  window.__bendCfg = app.config.bend;
  const o = await get('/api/orders/' + Number(args[0]));
  const col = colorizer();
  el.innerHTML = `<div class="toolbar noprint"><button class="ghost" data-act="back">← Zurück</button><button class="pri" data-act="print">🖨 Drucken / als PDF speichern</button>
    <span class="hint">Tipp: Im Druckdialog „Hintergrundgrafiken“ einschalten, damit die Farben mitgedruckt werden. Format: A4 quer.</span></div>
    <div class="printhead"><div><h1>Zuschnittplan ${esc(o.number)}</h1><div class="meta">${esc(o.orderer)} · Wunschtermin ${o.dueDate ? fmtDate(Date.parse(o.dueDate)) : '–'} · ${o.coating ? 'mit Beschichtung · ' : ''}Stand ${new Date().toLocaleDateString('de-DE')}${o.note ? '<br>Bemerkung: ' + esc(o.note) : ''}</div></div>
      <div class="logo"><img src="${app.config.logo || LOGO}"></div></div>
    <div class="screenhead noprint card"><b>${esc(o.number)}</b> · ${esc(o.orderer)}</div>
    ${planHTML(o.plan || [], { col })}${checklistHTML(o.plan || [])}${bendBlock(o, true)}`;
  el.addEventListener('click', (e) => { const b = e.target.closest('button[data-act]'); if (!b) return; if (b.dataset.act === 'back') history.back(); else window.print(); });
}

// ---- Abschlussbericht ----
export async function mountReport(el, args, app) {
  const r = await get(`/api/orders/${Number(args[0])}/report`);
  const o = r.order;
  const perH = (p) => (p.spanMs > 60000 && p.done > 1 ? fmt((p.done - 1) / (p.spanMs / 3600000), 0) + '/h' : '–');
  el.innerHTML = `<div class="toolbar noprint"><button class="ghost" data-act="back">← Zurück</button><button class="pri" data-act="print">🖨 Drucken / PDF</button></div>
    <div class="printhead"><div><h1>Bericht ${esc(o.number)}</h1><div class="meta">${esc(o.orderer)} · Stand ${new Date().toLocaleDateString('de-DE')}</div></div><div class="logo"><img src="${app.config.logo || LOGO}"></div></div>
    <div class="card"><div class="row mid"><h1 style="font-size:22px">${esc(o.number)}</h1><span class="tag ${o.status}">${STATUS_DE[o.status]}</span>${o.coating ? '<span class="tag">🎨 Beschichtung</span>' : ''}</div>
      <dl class="kv" style="margin:10px 0"><dt>Besteller</dt><dd>${esc(o.orderer)}</dd><dt>Bemerkung</dt><dd>${esc(o.note) || '–'}</dd>
      <dt>Angelegt</dt><dd>${esc(o.createdByName)} · ${fmtDateTime(o.createdAt)}</dd><dt>Freigegeben</dt><dd>${fmtDateTime(o.releasedAt)}</dd>
      <dt>Produktion</dt><dd>${fmtDateTime(o.startedAt)} – ${fmtDateTime(o.finishedAt)}</dd><dt>Abgeschlossen</dt><dd>${fmtDateTime(o.doneAt)}</dd></dl>
      <div class="sum"><div class="kpi"><b>${fmtDur(r.totalMs)}</b><span>Arbeitszeit gesamt</span></div>
        <div class="kpi"><b>${fmtDur(r.phaseMs.prod || 0)}</b><span>Produktion</span></div>${o.coating ? `<div class="kpi"><b>${fmtDur(r.phaseMs.coating || 0)}</b><span>Beschichtung</span></div>` : ''}
        <div class="kpi"><b>${r.barsDone}/${r.barsPlanned}</b><span>Rohstücke geschnitten</span></div><div class="kpi"><b>${r.partsDone}/${r.partsPlanned}</b><span>Teile</span></div></div></div>
    <div class="cols"><div class="card"><h2>Zeit je Mitarbeiter</h2><table class="t">${r.byUser.map((u) => `<tr><td>${esc(u.name)}</td><td>${fmtDur(u.ms)}</td></tr>`).join('') || '<tr><td class="hint">Keine Zeiten erfasst</td></tr>'}</table></div>
    <div class="card"><h2>Material</h2><table class="t">${r.materials.map((m) => `<tr><td>${esc(m.material)}</td><td>${m.stockUsed} Rohstücke (${m.perStock.map((s) => `${s.count}× ${fmt(s.len)}`).join(', ')})</td><td>Verschnitt ${fmt(m.wastePct)} %</td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>Zuschnittpläne</h2><table class="t"><tr><th>Plan</th><th>Material</th><th>Rohlänge</th><th>Geschnitten</th><th>Dauer (erster–letzter Haken)</th><th>Leistung</th></tr>
      ${r.patterns.map((p) => `<tr><td>${p.nr}</td><td>${esc(p.material)}</td><td>${fmt(p.stockLen)}</td><td>${p.done}/${p.count}</td><td>${p.spanMs ? fmtDur(p.spanMs) : '–'}</td><td>${perH(p)}</td></tr>`).join('')}</table></div>
    <div class="card"><h2>Verlauf</h2><table class="t">${r.events.map((e) => `<tr><td style="width:150px" class="hint">${fmtDateTime(e.ts)}</td><td style="width:140px">${esc(e.userName)}</td><td>${evText(e)}</td></tr>`).join('')}</table></div>`;
  el.addEventListener('click', (e) => { const b = e.target.closest('button[data-act]'); if (!b) return; if (b.dataset.act === 'back') history.back(); else window.print(); });
}
