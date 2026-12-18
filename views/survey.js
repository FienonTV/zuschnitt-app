// Aufmaß: Baustellen → Pläne (PDF/Bild) → Ansichten mit erkannten Platten → Maße je Spalte/Zeile/Platte.
import { esc, num } from '../lib/util.js?v=mxt383t6';
import { get, post, put, del } from '../lib/api.js?v=mxt383t6';
import { modal, confirmBox, promptBox, dl } from '../ui.js?v=mxt383t6';
import { importPlan } from '../lib/planimport.js?v=mxt383t6';
import { openPlateEditor } from '../lib/plateedit.js?v=mxt383t6';
import { key, secOf, rsecOf, colDim, matOf, ukOf, holeDia, fitsFormat, hasRules, ruleHoles, plateState, effectivePlate, plateList, r1, numberPlates, numberingAfter, cloneNumbering, rasterHoles, rasterYsAt } from '../lib/platemath.js?v=mxt383t6';
import { buildDxf, layoutMm } from '../lib/dxfexport.js?v=mxt383t6';

const bboxOf = (poly) => { const xs = poly.map((q) => q.x), ys = poly.map((q) => q.y); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
const isRectPoly = (poly) => { const b = bboxOf(poly); const a = Math.abs(poly.reduce((s, q, i) => { const n = poly[(i + 1) % poly.length]; return s + (q.x * n.y - n.x * q.y); }, 0) / 2); return a / Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0)) > 0.995; };

export async function mount(el, args, app) {
  if (args[0] === 'site') return siteView(el, args[1], app);
  if (args[0] === 'view') return measureView(el, args[1], app);
  app.go('#/sites'); return null;
}

// ---------------- Baustelle: Pläne hochladen, Ansichten ----------------
async function siteView(el, id, app) {
  let S = null, busy = '';
  const load = async () => { S = await get('/api/sv/sites/' + id); draw(); };
  const draw = () => {
    const plans = new Map(); S.viewList.forEach((v) => (plans.get(v.plan) || plans.set(v.plan, []).get(v.plan)).push(v));
    el.innerHTML = `<div class="row mid" style="margin-bottom:6px"><button class="ghost" data-act="back">← Baustelle</button></div>
      <div class="card"><div class="row mid"><h1 style="font-size:24px">${esc(S.name)}</h1>${S.ref ? `<span class="tag">${esc(S.ref)}</span>` : ''}<span class="sp"></span>
        <button class="ghost" data-act="rename">Umbenennen</button>${app.user.isOffice ? '<button class="ghost danger" data-act="delsite">Löschen</button>' : ''}</div>
        <div class="hint">${S.panels} Platten, davon ${S.done} mit Maß</div>
        <div class="toolbar"><button class="big pri" data-act="upload" ${busy ? 'disabled' : ''}>📄 Plan hochladen (PDF / DWG / DXF / Bild)</button><input type="file" id="pf" accept=".pdf,application/pdf,image/*,.dxf,.dwg" style="display:none" multiple></div>
        ${busy ? `<div class="info" id="busy">⏳ ${esc(busy)}</div>` : ''}</div>
      ${[...plans].map(([plan, vs]) => `<h3 style="margin:16px 0 6px">${esc(plan || 'Plan')}</h3><div class="svviews">${vs.map((v) => `<div class="card svview" data-id="${v.id}" style="cursor:pointer;margin:0">
          <b style="font-size:17px">${esc(v.name)}</b><div class="hint">${v.stats.panels} Platten · ${v.stats.dims + v.stats.indiv} mit Maß${v.stats.indiv ? ` (${v.stats.indiv} individuell)` : ''}</div>
          <div class="bar1" style="height:8px;margin-top:8px"><i style="width:${v.stats.panels ? Math.round((v.stats.dims + v.stats.indiv) / v.stats.panels * 100) : 0}%"></i></div></div>`).join('')}</div>`).join('')}
      ${!S.viewList.length && !busy ? '<div class="hint" style="margin:20px 0">Noch keine Ansichten. Plan hochladen – die Ansichten mit den Platten werden automatisch erzeugt.</div>' : ''}`;
  };
  // Abschnitte schon beim Upload festlegen: pro Ansicht Spalten, ab denen ein neuer Abschnitt beginnt
  const askSections = async (views, fname) => {
    let FMu = []; try { FMu = (await get('/api/materials')).filter((m) => m.kind === 'facade' && m.active); } catch { /* ohne Materialien */ }
    const thumbs = views.map((v, i) => {
      const cols = new Map(); for (const p of v.data.panels) { const o = cols.get(p.c) || { x: p.x, w: p.w, y: p.y }; o.x = Math.min(o.x, p.x); o.y = Math.min(o.y, p.y); cols.set(p.c, o); }
      const fs = Math.max(14, Math.round(v.imgW / 55));
      const rws = new Map(); for (const p of v.data.panels) { const o = rws.get(p.r) || { x: p.x, y: p.y, h: p.h }; o.x = Math.min(o.x, p.x); rws.set(p.r, o); }
      const lab = [...cols.entries()].map(([c, o]) => `<text x="${o.x + o.w / 2}" y="${Math.max(fs, o.y - fs * 0.4)}" font-size="${fs}" text-anchor="middle" fill="#1a73e8" font-weight="700">${c + 1}</text>`).join('') + [...rws.entries()].map(([r, o]) => `<text x="${Math.max(fs * 0.8, o.x - fs * 0.3)}" y="${o.y + o.h / 2 + fs * 0.35}" font-size="${fs}" text-anchor="end" fill="#b45309" font-weight="700">${r + 1}</text>`).join('');
      const rects = v.data.panels.map((p) => p.shape ? `<path d="${p.shape.map(([u, w], k) => `${k ? 'L' : 'M'}${p.x + u * p.w},${p.y + w * p.h}`).join('')}Z" fill="rgba(26,115,232,.18)" stroke="#1a73e8" stroke-width="${fs * 0.08}"/>` : `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="rgba(26,115,232,.18)" stroke="#1a73e8" stroke-width="${fs * 0.08}"/>`).join('');
      return `<div style="margin-bottom:12px"><b>${esc(v.name)}</b> <span class="hint">· ${cols.size} Spalten</span><svg viewBox="0 0 ${v.imgW} ${v.imgH}" style="width:100%;max-height:28vh;background:#fff;border:1px solid #dde">${rects}${lab}</svg>
        <div class="row"><label class="f" style="flex:1;min-width:200px">Neue Abschnitte ab Spalte (optional, z. B. 4, 8)<input data-secin="${i}" inputmode="numeric" placeholder="leer = ein Abschnitt"></label>
        <label class="f" style="flex:1;min-width:200px">Neue Höhenabschnitte ab Zeile (optional, z. B. 3)<input data-rsecin="${i}" inputmode="numeric" placeholder="leer = ein Höhenabschnitt"></label></div>
        ${FMu.length ? `<div class="row"><label class="f" style="flex:2;min-width:200px">Fassadenmaterial (für alle Platten – Gemischtes später per Auswahlkasten)<select data-matin="${i}"><option value="">– später zuweisen –</option>${FMu.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label>
        <label class="f" style="flex:1;min-width:160px">Unterkonstruktion<select data-ukin="${i}"><option value="">Standard der Baustelle</option><option value="wood">Holz-UK</option><option value="alu">Aluminium-UK</option></select></label></div>` : ''}</div>`;
    }).join('');
    return modal({ title: `${views.length} Ansicht(en) erkannt`, wide: true,
      html: `<div class="hint" style="margin-bottom:8px">${esc(fname)} · Blau = Spaltennummern, orange = Zeilennummern. Springt die Fassade (Versprung), trage die Spalte ein, ab der ein neuer Abschnitt beginnt – rechts davon gelten eigene Zeilenhöhen. Später im Spaltenfeld änderbar.</div><div style="max-height:62vh;overflow:auto">${thumbs}</div>`,
      buttons: [{ label: 'Abbrechen', value: false }, { label: 'Anlegen', value: true, cls: 'pri' }],
      onClose: (d) => d.querySelectorAll('[data-secin]').forEach((inp) => {
        const v = views[+inp.dataset.secin], max = Math.max(...v.data.panels.map((p) => p.c));
        const list = [...new Set(String(inp.value).split(/[^\d]+/).filter(Boolean).map((x) => +x - 1))].filter((c) => c > 0 && c <= max).sort((a, b) => a - b);
        if (list.length) v.data.secs = list;
        const ri = d.querySelector(`[data-rsecin="${inp.dataset.secin}"]`), maxR = Math.max(...v.data.panels.map((p) => p.r));
        const rl = [...new Set(String(ri?.value || '').split(/[^\d]+/).filter(Boolean).map((x) => +x - 1))].filter((r) => r > 0 && r <= maxR).sort((a, b) => a - b);
        if (rl.length) v.data.rsecs = rl;
        const mi = d.querySelector(`[data-matin="${inp.dataset.secin}"]`), ui = d.querySelector(`[data-ukin="${inp.dataset.secin}"]`);
        if (mi?.value) { v.data.mats = {}; v.data.panels.forEach((p) => { v.data.mats[`${p.c},${p.r}`] = +mi.value; }); }
        if (ui?.value && mi?.value) { v.data.uks = {}; v.data.panels.forEach((p) => { v.data.uks[`${p.c},${p.r}`] = ui.value; }); }
      }) });
  };
  const upload = async (files) => {
    for (const file of files) {
      try {
        busy = `${file.name}: wird verarbeitet …`; draw();
        const res = await importPlan(file, { chooseLayer: async (layers) => modal({ title: 'Welche Ebene enthält die Platten?', html: '<div class="hint">Es wird nur diese Ebene gelesen (Maßketten, Fenster usw. bleiben außen vor).</div>', buttons: [{ label: 'Abbrechen', value: null }, ...layers.slice(0, 8).map((l) => ({ label: `${l.name} (${l.closed} geschlossen, ${l.lines} Linien)`, value: l.name, cls: 'pri' }))] }), onProgress: (t) => { busy = `${file.name}: ${t}`; const b = el.querySelector('#busy'); if (b) b.textContent = '⏳ ' + busy; } });
        if (!res.views.length) { busy = ''; draw(); await modal({ title: 'Keine Platten erkannt', html: `<p>In „${esc(file.name)}“ wurden keine Platten gefunden. Erkannt werden Rechtecke, die mit gleichmäßiger Fuge (10 mm) nebeneinanderliegen; bei Fotos oder Scans ersatzweise die häufigste Füllfarbe.</p>` }); continue; }
        if (!(await askSections(res.views, file.name))) { busy = ''; draw(); continue; }
        let n = 0; for (const v of res.views) { n++; busy = `${file.name}: Ansicht ${n} von ${res.views.length} wird gespeichert …`; const b = el.querySelector('#busy'); if (b) b.textContent = '⏳ ' + busy; await post(`/api/sv/sites/${id}/views`, v); }
        app.toast(`${res.views.length} Ansicht(en) angelegt`, 'ok');
      } catch (e) { console.error(e); app.toast(`${file.name}: ${e.message}`, 'err'); }
    }
    busy = ''; await load();
  };
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]'), v = e.target.closest('.svview');
    if (v) { app.go('#/survey/view/' + v.dataset.id); return; }
    if (!t) return;
    try {
      switch (t.dataset.act) {
        case 'back': app.go('#/sites/' + id); break;
        case 'upload': el.querySelector('#pf').click(); break;
        case 'rename': { const n = await promptBox('Baustelle umbenennen', 'Name', S.name); if (n && n.trim()) { await put('/api/sv/sites/' + id, { name: n.trim() }); await load(); } break; }
        case 'delsite': if (await confirmBox(`Baustelle „${S.name}“ mit allen Ansichten und Maßen löschen?`, 'Löschen', 'Abbrechen', true)) { await del('/api/sv/sites/' + id); app.go('#/sites'); } break;
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });
  el.addEventListener('change', (e) => { if (e.target.id === 'pf' && e.target.files.length) { const fl = [...e.target.files]; e.target.value = ''; upload(fl); } });
  await load();
}

// ---------------- Ansicht vermessen ----------------
async function measureView(el, id, app) {
  const V = await get('/api/sv/views/' + id); const D = V.data; D.cols ||= {}; D.rows ||= {}; D.plates ||= {}; D.off ||= {}; D.raster ||= []; D.meta ||= {}; D.secs ||= []; D.rsecs ||= []; D.mats ||= {}; D.uks ||= {};
  // Fassadenmaterialien (Büro-Stamm) und Standard-Unterkonstruktion der Baustelle – nur zur Laufzeit, wird nicht mitgespeichert
  let FM = []; try { FM = (await get('/api/materials')).filter((m) => m.kind === 'facade' && m.active); D._uk = (await get('/api/sv/sites/' + V.siteId)).uk || 'alu'; } catch (e) { console.warn('Materialien', e); }
  D._mat = Object.fromEntries(FM.map((m) => [m.id, { ...m.facade, name: m.name, id: m.id }]));
  const matColor = (id) => ['#0ea5e9', '#a855f7', '#22c55e', '#f59e0b', '#ec4899', '#14b8a6', '#ef4444', '#6366f1'][Math.max(0, FM.findIndex((m) => m.id === id)) % 8];
  const UKN = { wood: 'Holz-UK', alu: 'Alu-UK' };
  // Baustellenweiter Nummernplan: Maße der Ansichten davor (Reihenfolge wie in der Baustelle) bestimmen die fortlaufenden Nummern
  let numBase = cloneNumbering(numberingAfter([]));
  const loadNumBase = async () => { try { const all = await get(`/api/sv/sites/${V.siteId}/data`); const at = all.findIndex((v) => v.id === V.id); numBase = numberingAfter(all.slice(0, at < 0 ? 0 : at).map((v) => v.data)); } catch (e) { console.warn('Nummernplan', e); } };
  const numbers = () => numberPlates(D, cloneNumbering(numBase));
  const basePanels = D.panels || []; let panels = basePanels, colX = [], rowY = [], topY = 0, leftX = 0;
  const S = { bg: localStorage.getItem('svbg') === '1', scale: false, sel: false, picked: new Set(), csec: 0, mode: 'none', col: null, row: null, tf: { s: 1, x: 0, y: 0 }, saving: 0, savedAt: 0 };
  const nCols = Math.max(-1, ...basePanels.map((p) => p.c)) + 1, nRows = Math.max(-1, ...basePanels.map((p) => p.r)) + 1;
  let medW0 = 60, fs = 10;
  // Darstellung: „Maßansicht“ zeichnet die Platten in Istmaßen (Raster wie im Plan, fluchtende Kanten); „Planansicht“ wie im importierten Plan.
  // Abschnitte werden in beiden Fällen auseinandergezogen, jeder Abschnitt bekommt eigene Zeilenmarken.
  const layout = () => {
    let base = basePanels;
    if (S.scale) {
      const { items } = layoutMm(D, { gap: 10, secGap: 10, estimate: true }); const it = new Map(items.map((i) => [key(i.c, i.r), i]));
      const maxY = Math.max(0, ...items.flatMap((i) => i.poly.map((q) => q[1])));
      base = basePanels.map((p) => { const i = it.get(key(p.c, p.r)); if (!i) return p; const xs = i.poly.map((q) => q[0]), ys = i.poly.map((q) => maxY - q[1]); return { ...p, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; });
    }
    medW0 = base.map((p) => p.w).sort((a, b) => a - b)[Math.floor(base.length / 2)] || 60; const medH = base.map((p) => p.h).sort((a, b) => a - b)[Math.floor(base.length / 2)] || 30;
    fs = Math.max(8, Math.min(S.scale ? Math.max(...base.map((p) => p.x + p.w)) / 120 : V.imgW / 120, medH * 0.42));
    const gap = medW0 * 0.9, gapY = medH * 0.9; panels = base.map((p) => { const o = secOf(D, p.c) * gap, oy = rsecOf(D, p.r) * gapY; return o || oy ? { ...p, x: p.x + o, y: p.y + oy } : p; });
    colX = [...Array(nCols)].map((_, c) => { const xs = panels.filter((p) => p.c === c).map((p) => p.x + p.w / 2).sort((a, b) => a - b); return xs.length ? xs[Math.floor(xs.length / 2)] : 0; });
    rowY = [...Array(nRows)].map((_, r) => { const ys = panels.filter((p) => p.r === r).map((p) => p.y + p.h / 2).sort((a, b) => a - b); return ys.length ? ys[Math.floor(ys.length / 2)] : 0; });
    topY = Math.min(...panels.map((p) => p.y)); leftX = Math.min(...panels.map((p) => p.x));
  };
  layout();
  const ckey = (c) => (S.csec ? `${c}_${S.csec}` : `${c}`); const secStarts = () => [0, ...D.secs]; const rk = (r, i) => (i ? `${r}_${i}` : `${r}`);
  const rowKnown = (r) => secStarts().every((_, i) => D.rows[rk(r, i)]?.h > 0 || !panels.some((p) => p.r === r && secOf(D, p.c) === i));
  // Versprung erkennen: ab dieser Spalte beginnt die oberste Zeile höher/tiefer als links (mind. 3 Spalten stabil)
  const suggestSec = () => {
    if (D.secs.length) return null; const top = []; for (let c = 0; c < nCols; c++) { const rs = panels.filter((p) => p.c === c).map((p) => p.r); top.push(rs.length ? Math.min(...rs) : null); }
    for (let c = 3; c + 2 < nCols; c++) { const a = top.slice(c - 3, c), b = top.slice(c, c + 3); if (a.every((v) => v === a[0] && v != null) && b.every((v) => v === b[0] && v != null) && a[0] !== b[0]) return c; }
    return null;
  };
  const inCol = (c) => panels.filter((p) => p.c === c && !D.off[key(p.c, p.r)]);
  const inRow = (r) => panels.filter((p) => p.r === r && !D.off[key(p.c, p.r)]);

  // ---- Speichern (Pfad-Patches, nacheinander) ----
  let chain = Promise.resolve(); const pendingSet = {}, pendingDel = new Set(); let timer = null;
  const walk = (path, create) => { const ks = path.split('.'); let o = D; for (const k of ks.slice(0, -1)) { if (o[k] == null || typeof o[k] !== 'object') { if (!create) return null; o[k] = {}; } o = o[k]; } return { o, k: ks[ks.length - 1] }; };
  const flush = () => {
    clearTimeout(timer); timer = null; const set = { ...pendingSet }, dels = [...pendingDel]; Object.keys(pendingSet).forEach((k) => delete pendingSet[k]); pendingDel.clear();
    if (!Object.keys(set).length && !dels.length) return; S.saving++; status();
    chain = chain.then(() => post(`/api/sv/views/${id}/patch`, { set, del: dels })).catch((e) => app.toast('Speichern fehlgeschlagen: ' + e.message, 'err')).finally(() => { S.saving--; S.savedAt = Date.now(); status(); });
  };
  const setPath = (path, val) => { const t = walk(path, true); t.o[t.k] = val; delete pendingSet[path]; pendingDel.delete(path); pendingSet[path] = val; clearTimeout(timer); timer = setTimeout(flush, 350); };
  const delPath = (path) => { const t = walk(path, false); if (t) delete t.o[t.k]; delete pendingSet[path]; pendingDel.add(path); clearTimeout(timer); timer = setTimeout(flush, 350); };
  const status = () => { const s = el.querySelector('#svst'); if (s) s.textContent = S.saving ? '⏳ speichert …' : S.savedAt ? '✓ gespeichert' : ''; };

  // ---- Aufbau ----
  el.innerHTML = `<div class="svtop"><button class="ghost" data-act="back">← ${esc('Baustelle')}</button><b class="svtitle" data-act="renameview">${esc(V.name)}</b><span class="hint" id="svst"></span><span class="sp"></span>
      <button class="ghost" data-act="sel" id="svselb">▭ Auswahl</button><button class="ghost" data-act="bg" id="svbgb"></button><button class="ghost" data-act="raster">Höhenraster</button><button class="ghost" data-act="list">Liste</button><button class="ghost" data-act="nums">Nummern</button><button class="ghost" data-act="dxf">DXF-Export</button>${app.user.isOffice ? '<button class="ghost danger" data-act="delview">✕</button>' : ''}</div>
    <div class="svmodes" id="svmodes"><span class="hint">Platte antippen = bearbeiten · „S…“ = Spalte · „Z…“ = Zeile · „▭ Auswahl“ = Kasten aufziehen und Material zuweisen</span><span class="sp"></span><span class="hint" id="svsum"></span></div>
    <div class="svwrap"><div class="svstage" id="stage"><div id="svbox" style="display:none;position:absolute;z-index:5;border:2px dashed #1d4ed8;background:rgba(37,99,235,.15);pointer-events:none"></div><div class="svinner" id="inner"><img src="${V.image}" draggable="false" width="${V.imgW}" height="${V.imgH}"><svg id="ov" viewBox="0 0 ${V.imgW} ${V.imgH}" width="${V.imgW}" height="${V.imgH}"></svg></div>
      <div class="svzoom"><button data-act="zin">＋</button><button data-act="zout">−</button><button data-act="zfit">⤢</button></div></div>
      <div class="svside" id="side"></div></div>`;
  const stage = el.querySelector('#stage'), inner = el.querySelector('#inner'), ov = el.querySelector('#ov'), side = el.querySelector('#side');

  const applyBg = () => { inner.querySelector('img').style.display = S.bg ? 'block' : 'none'; el.querySelector('#svbgb').textContent = S.bg ? 'Plan ausblenden' : 'Plan im Hintergrund'; el.querySelector('#svbgb').style.display = S.scale ? 'none' : ''; if (S.scale) inner.querySelector('img').style.display = 'none'; };
  const applyTf = () => { inner.style.transform = `translate(${S.tf.x}px,${S.tf.y}px) scale(${S.tf.s})`; };
  const fitView = () => {
    const W = stage.clientWidth || 800, H = stage.clientHeight || 500;
    const maxH = Math.max(0, ...Object.values(D.cols).map((c) => (c.holes || []).length)), x0 = leftX - fs * 4.6, y0 = topY - fs * (3.4 + maxH * 0.95), x1 = Math.max(...panels.map((p) => p.x + p.w)) + fs, y1 = Math.max(...panels.map((p) => p.y + p.h)) + fs;
    const s = Math.min(W / (x1 - x0), H / (y1 - y0)) * 0.97; S.tf = { s, x: (W - (x1 - x0) * s) / 2 - x0 * s, y: (H - (y1 - y0) * s) / 2 - y0 * s }; fitExt = ext(); applyTf();
  };
  const zoomAt = (f, cx, cy) => { const t = S.tf, ns = Math.min(8, Math.max(0.1, t.s * f)); const k = ns / t.s; S.tf = { s: ns, x: cx - (cx - t.x) * k, y: cy - (cy - t.y) * k }; applyTf(); };

  const stateColor = () => (S.bg
    ? { open: ['rgba(255,255,255,.22)', '#6d28d9'], dims: ['rgba(26,115,232,.30)', '#1a73e8'], indiv: ['rgba(232,113,10,.38)', '#e8710a'], off: ['transparent', '#aaa'] }
    : { open: ['#e5e9f0', '#64748b'], dims: ['#bfdbfe', '#1a73e8'], indiv: ['#fed7aa', '#e8710a'], off: ['transparent', '#cbd5e1'] });
  function drawOverlay() {
    let s = ''; const NUM = numbers();
    for (const p of panels) {
      const st = plateState(D, p.c, p.r), [fill, stroke] = stateColor()[st]; const selected = (S.mode === 'col' && S.col === p.c) || (S.mode === 'row' && S.row === p.r);
      const sl = st === 'dims' || st === 'indiv' ? effectivePlate(D, p.c, p.r) : null, slp = sl && sl.poly && (sl.hl != null || (st === 'indiv' && !isRectPoly(sl.poly))) ? sl : null;
      const shaped = (p.shape || slp) && st !== 'off', pf = selected ? 'rgba(250,204,21,.55)' : fill, ps = selected ? '#ca8a04' : stroke;
      const bbp = slp ? bboxOf(slp.poly) : null; const shp = slp ? slp.poly.map((q) => [(q.x - bbp.x0) / (bbp.x1 - bbp.x0 || 1), (q.y - bbp.y0) / (bbp.y1 - bbp.y0 || 1)]) : p.shape;
      if (shaped) s += `<path d="${shp.map(([u, v], i) => `${i ? 'L' : 'M'}${p.x + u * p.w},${p.y + v * p.h}`).join('')}Z" fill="${pf}" stroke="${ps}" stroke-width="${selected ? fs * 0.22 : fs * 0.12}" pointer-events="none"/>`;
      s += `<rect data-c="${p.c}" data-r="${p.r}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${shaped ? 'transparent' : pf}" stroke="${shaped ? 'none' : ps}" stroke-width="${selected ? fs * 0.22 : fs * 0.12}" ${st === 'off' ? `stroke-dasharray="${fs * 0.4} ${fs * 0.4}"` : ''}/>`;
      { const mid = D.mats[key(p.c, p.r)], m = st === 'off' ? null : matOf(D, p.c, p.r);
        if (mid != null && st !== 'off') s += `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${Math.max(fs * 0.5, p.h * 0.1)}" fill="${matColor(mid)}" opacity=".85" pointer-events="none"/>`;
        if (m && (st === 'dims' || st === 'indiv')) { const eb = effectivePlate(D, p.c, p.r); if (eb.poly) { const bb0 = bboxOf(eb.poly); if (!fitsFormat(m, bb0.x1 - bb0.x0, bb0.y1 - bb0.y0)) s += `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="rgba(220,38,38,.18)" stroke="#dc2626" stroke-width="${fs * 0.22}" stroke-dasharray="${fs * 0.5} ${fs * 0.3}" pointer-events="none"/>`; } }
        if (S.picked.has(key(p.c, p.r))) s += `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="rgba(37,99,235,.35)" stroke="#1d4ed8" stroke-width="${fs * 0.25}" pointer-events="none"/>`; }
      if ((st === 'dims' || st === 'indiv') && p.w > 0 && p.h > 0) { // Bohrungen und Ausschnitte maßstäblich in die Platte zeichnen
        const e = effectivePlate(D, p.c, p.r), bb = bboxOf(e.poly), kx = p.w / ((bb.x1 - bb.x0) || 1), ky = p.h / ((bb.y1 - bb.y0) || 1), X = (x) => p.x + (x - bb.x0) * kx, Y = (y) => p.y + (y - bb.y0) * ky, sw = fs * 0.1;
        for (const c of e.cuts || []) s += c.t === 'circle' ? `<circle cx="${X(c.x)}" cy="${Y(c.y)}" r="${c.r * Math.min(kx, ky)}" fill="#fff" stroke="#b91c1c" stroke-width="${sw}" pointer-events="none"/>` : `<rect x="${X(c.x - c.w / 2)}" y="${Y(c.y - c.h / 2)}" width="${c.w * kx}" height="${c.h * ky}" fill="#fff" stroke="#b91c1c" stroke-width="${sw}" pointer-events="none"/>`;
        for (const h of e.holes || []) s += `<circle cx="${X(h.x)}" cy="${Y(h.y)}" r="${Math.max((holeDia(D, p.c, p.r) / 2) * Math.min(kx, ky), fs * 0.28)}" fill="#fff" stroke="#1d2330" stroke-width="${sw}" pointer-events="none"/>`;
      }
      if (st === 'dims' || st === 'indiv') { const e = effectivePlate(D, p.c, p.r); const b = e.poly; const w = Math.max(...b.map((q) => q.x)) - Math.min(...b.map((q) => q.x)), h = Math.max(...b.map((q) => q.y)) - Math.min(...b.map((q) => q.y)); const f = Math.min(p.h * 0.3, p.w * 0.14, fs * 1.1); const nn = NUM.get(key(p.c, p.r)); if (nn && f >= 6) s += `<text x="${p.x + p.w / 2}" y="${p.y + p.h / 2 - f * 0.75}" font-size="${f * 1.1}" text-anchor="middle" fill="#b45309" pointer-events="none" font-weight="800">${esc(nn.n)}</text>`; if (f >= 5) s += `<text x="${p.x + p.w / 2}" y="${p.y + p.h / 2 + f * 0.35}" font-size="${f}" text-anchor="middle" fill="#0b2a5b" pointer-events="none" font-weight="700">${r1(w)}×${e.hl != null ? `${r1(e.hl)}/${r1(e.hr)}` : r1(h)}${st === 'indiv' ? '*' : ''}</text>`; }
    }
    const botY = Math.max(...panels.map((p) => p.y + p.h));
    for (let c = 0; c < nCols; c++) { const on = S.mode === 'col' && S.col === c; const w = fs * 3.2; s += `<g data-col="${c}" style="cursor:pointer"><rect x="${colX[c] - w / 2}" y="${topY - fs * 2.6}" width="${w}" height="${fs * 1.9}" rx="${fs * 0.4}" fill="${on ? '#facc15' : D.cols[c]?.w > 0 ? '#1a73e8' : '#fff'}" stroke="#1d2330" stroke-width="${fs * 0.1}"/><text x="${colX[c]}" y="${topY - fs * 1.25}" font-size="${fs}" text-anchor="middle" font-weight="800" fill="${on ? '#1d2330' : D.cols[c]?.w > 0 ? '#fff' : '#1d2330'}" pointer-events="none">S${c + 1}</text></g>`; }
    // Bohrmaße je Spalte über dem Spaltennamen: von links "150." (Punkt rechts), von rechts ".150" (Punkt links)
    for (let c = 0; c < nCols; c++) {
      const col = D.cols[c], hs = (col?.holes || []).slice().sort((a, b) => (a.from === 'R') - (b.from === 'R') || (a.from === 'R' ? b.mm - a.mm : a.mm - b.mm)); if (!hs.length) continue;
      hs.forEach((h, i) => { s += `<text x="${colX[c]}" y="${topY - fs * 3.0 - i * fs * 0.95}" font-size="${fs * 0.8}" text-anchor="middle" font-weight="700" fill="#b91c1c" pointer-events="none">${h.from === 'R' ? '.' : ''}${r1(h.mm)}${h.from === 'R' ? '' : '.'}</text>`; });
    }
    secStarts().forEach((c0, si) => {
      const c1 = (secStarts()[si + 1] ?? nCols) - 1, inSec = panels.filter((p) => p.c >= c0 && p.c <= c1); if (!inSec.length) return; const sx = Math.min(...inSec.map((p) => p.x));
      if (secStarts().length > 1) s += `<text x="${sx}" y="${topY - fs * 3.0 - Math.max(0, ...Object.values(D.cols).map((c) => (c.holes || []).length)) * fs * 0.95 - fs * 0.5}" font-size="${fs * 1.1}" font-weight="800" fill="#475569" pointer-events="none">Abschnitt ${si + 1}</text>`;
      for (let r = 0; r < nRows; r++) {
        const ps = inSec.filter((p) => p.r === r); if (!ps.length) continue; const ys = ps.map((p) => p.y + p.h / 2).sort((a, b) => a - b), ry = ys[Math.floor(ys.length / 2)];
        const on = S.mode === 'row' && S.row === r; const w = fs * 3.0; const known = D.rows[rk(r, si)]?.h > 0;
        s += `<g data-row="${r}" style="cursor:pointer"><rect x="${sx - w - fs * 0.4}" y="${ry - fs * 0.95}" width="${w}" height="${fs * 1.9}" rx="${fs * 0.4}" fill="${on ? '#facc15' : known ? '#1a73e8' : '#fff'}" stroke="#1d2330" stroke-width="${fs * 0.1}"/><text x="${sx - w / 2 - fs * 0.4}" y="${ry + fs * 0.35}" font-size="${fs}" text-anchor="middle" font-weight="800" fill="${on ? '#1d2330' : known ? '#fff' : '#1d2330'}" pointer-events="none">Z${r + 1}</text></g>`;
      }
    });
    ov.innerHTML = s;
  }
  function drawSummary() {
    const live = panels.filter((p) => !D.off[key(p.c, p.r)]); const n = (st) => live.filter((p) => plateState(D, p.c, p.r) === st).length;
    el.querySelector('#svsum').textContent = `${live.length} Platten · ${n('dims')} mit Spalte/Zeile · ${n('indiv')} individuell · ${n('open')} offen${live.some((p) => D.mats[key(p.c, p.r)] != null) ? ` · ${live.filter((p) => D.mats[key(p.c, p.r)] != null).length} mit Material` : ''}`;
    const big = live.filter((p) => { const m = matOf(D, p.c, p.r), e = m && plateState(D, p.c, p.r) !== 'open' ? effectivePlate(D, p.c, p.r) : null; if (!e?.poly) return false; const b = bboxOf(e.poly); return !fitsFormat(m, b.x1 - b.x0, b.y1 - b.y0); }).length;
    if (big) el.querySelector('#svsum').textContent += ` · ⚠ ${big} größer als Maximalformat`;
    
  }
  const holeRow = (h, i) => `<div class="row" style="flex-wrap:nowrap;gap:6px;margin-bottom:6px"><select data-hole-from="${i}"><option value="L" ${h.from !== 'R' ? 'selected' : ''}>von links</option><option value="R" ${h.from === 'R' ? 'selected' : ''}>von rechts</option></select><input data-hole-mm="${i}" inputmode="decimal" value="${h.mm}" style="width:90px"><span>mm</span><button data-act="delhole" data-i="${i}">✕</button></div>`;
  const selPanel = () => {
    const ks = [...S.picked], first = ks[0], cnt = new Map(); for (const k of Object.keys(D.mats)) cnt.set(D.mats[k], (cnt.get(D.mats[k]) || 0) + 1);
    const curM = first ? D.mats[first] : null, curU = first ? D.uks[first] || '' : '';
    side.innerHTML = `<h3>Auswahl <span class="hint">· ${ks.length} Platte${ks.length === 1 ? '' : 'n'}</span></h3>
      <div class="hint">Kasten aufziehen (Maus oder Finger auf freie Fläche ziehen) oder Platten einzeln antippen.</div>
      <label class="f" style="margin-top:8px">Fassadenmaterial<select id="selmat"><option value="">– kein Material –</option>${FM.map((m) => `<option value="${m.id}" ${m.id === curM ? 'selected' : ''}>${esc(m.name)}${m.facade.thickness ? ` (${m.facade.thickness} mm)` : ''}</option>`).join('')}</select></label>
      ${FM.length ? '' : '<div class="sec-sug">Noch keine Fassadenmaterialien angelegt: Büro → Materialien → Fassadenmaterialien.</div>'}
      <label class="f" style="margin-top:8px">Unterkonstruktion<select id="seluk"><option value="">Standard der Baustelle (${UKN[D._uk || 'alu']})</option><option value="wood" ${curU === 'wood' ? 'selected' : ''}>Holz-UK</option><option value="alu" ${curU === 'alu' ? 'selected' : ''}>Aluminium-UK</option></select></label>
      <div class="row" style="gap:6px;margin-top:10px"><button class="pri" data-act="selapply" ${ks.length ? '' : 'disabled'}>Zuweisen</button><button class="ghost" data-act="selclear">Auswahl leeren</button><button class="ghost" data-act="selall">Alle</button></div>
      ${cnt.size ? `<div class="hint" style="margin-top:12px">Zugewiesen: ${[...cnt].map(([id, n]) => `<span class="chip" style="border-color:${matColor(id)}">${esc(D._mat[id]?.name || 'unbekannt')} · ${n}</span>`).join(' ')}</div>` : ''}`;
  };
  function drawSide() {
    if (S.sel) { selPanel(); return; }
    if (S.mode === 'col') {
      if (S.col == null) { side.innerHTML = '<div class="hint">Spalte wählen: Platte oder das Feld „S…“ oben antippen.</div>'; return; }
      const c = S.col, d = D.cols[ckey(c)] || {}, ps = inCol(c), rst = [0, ...D.rsecs];
      side.innerHTML = `<h3>Spalte ${c + 1} <span class="hint">· ${ps.length} Platten</span></h3>${rst.length > 1 ? `<label class="f">Höhenabschnitt<select id="csec">${rst.map((r0, i) => `<option value="${i}" ${i === S.csec ? 'selected' : ''}>Abschnitt ${i + 1} (Z${r0 + 1}–Z${(rst[i + 1] ?? nRows)})</option>`).join('')}</select></label>` : ''}<label class="f">Breite der Platten (mm)<input id="cw" inputmode="decimal" value="${d.w ?? ''}" placeholder="z. B. 1250"></label>
        <div class="f" style="margin-top:10px">Bohrraster (Lage der Bohrungen in der Breite)</div>${(d.holes || []).map(holeRow).join('') || '<div class="hint">Keine Bohrungen.</div>'}
        <div class="row" style="gap:6px;margin-top:6px"><button data-act="addhole">＋ Bohrung</button>${(d.holes || []).length ? '<button class="ghost" data-act="holesall">Raster auf alle Spalten</button>' : ''}</div>
        ${c > 0 && !D.secs.includes(c) ? `<div class="sec-box"><button data-act="addsec" data-c="${c}">↔ Neuer Abschnitt ab Spalte ${c + 1}</button><div class="hint">Zieht die Zeichnung hier auseinander. Rechts davon gelten eigene Zeilenhöhen.</div></div>` : ''}
        <div class="hint" style="margin-top:10px">Gilt für alle Platten der Spalte, solange eine Platte keine eigenen Maße hat.${D.raster.length ? '' : ' Ohne eigenes Höhenraster gilt: 80 mm von oben und unten.'}</div>`;
    } else if (S.mode === 'row') {
      if (S.row == null) { side.innerHTML = '<div class="hint">Zeile wählen: Platte oder das Feld „Z…“ links antippen.</div>'; return; }
      const r = S.row, ps = inRow(r), st = secStarts(), sg = suggestSec();
      const secs = st.map((c0, i) => { const c1 = (st[i + 1] ?? nCols) - 1; if (!panels.some((p) => p.r === r && p.c >= c0 && p.c <= c1)) return ''; const d = D.rows[rk(r, i)] || {};
        const miss = []; for (let cc = c0; cc <= c1; cc++) if (!(colDim(D, cc, r)?.w > 0) && panels.some((p) => p.c === cc)) miss.push(cc);
        const sv = d.slope || '', hd = st.length > 1 ? `Abschnitt ${i + 1} (S${c0 + 1}–S${c1 + 1}) · ` : '';
        return `<div class="sec-box" style="margin-top:6px"><label class="f">${hd}Verlauf<select data-rs="${i}"><option value="">gerade</option><option value="top"${sv === 'top' ? ' selected' : ''}>schräg – Schräge oben</option><option value="bottom"${sv === 'bottom' ? ' selected' : ''}>schräg – Schräge unten</option></select></label>
        <label class="f">Höhe${sv ? ' links' : ''} (mm)<input data-rh="${i}" inputmode="decimal" value="${d.h ?? ''}" placeholder="z. B. 540"></label>
        ${sv && miss.length ? `<div class="sec-sug">Schräge wird erst berechnet, wenn die Breite fehlt: ${miss.map((c) => 'S' + (c + 1)).join(', ')} (Lücken zählen mit ihrer Breite mit).</div>` : ''}${sv ? `<label class="f">Höhe rechts (mm)<input data-rhr="${i}" inputmode="decimal" value="${d.hr ?? ''}" placeholder="z. B. 900"></label><label class="f">Fugenbreite (mm)<input data-rfug="${i}" inputmode="decimal" value="${d.fuge ?? 10}"></label><div class="hint">Jede Platte bekommt ihre eigene Höhe links/rechts; die Schräge läuft über die ganze Zeile inkl. Fugen.</div>` : ''}</div>`; }).join('');
      side.innerHTML = `<h3>Zeile ${r + 1} <span class="hint">· ${ps.length} Platten</span></h3>${secs}
        <div class="row" style="gap:6px;margin-top:8px"><button data-act="rowsall">Höhe auf alle Zeilen</button></div>
        <div class="hint" style="margin-top:10px">Gilt für alle Platten der Zeile (im jeweiligen Abschnitt), solange eine Platte keine eigenen Maße hat.</div>
        <div class="sec-box"><b>Abschnitte</b><div class="hint">Springt die Fassade (z. B. höheres Flachdach), kann dieselbe Zeile links und rechts verschiedene Höhen haben.</div>
        ${sg != null ? `<div class="sec-sug">Versprung erkannt ab Spalte S${sg + 1}.<br><button data-act="addsec" data-c="${sg}">Abschnitt ab S${sg + 1} anlegen</button></div>` : ''}
        ${D.secs.map((c) => `<div class="row" style="gap:6px;margin-top:6px"><span>Abschnitt ab S${c + 1}</span><button class="ghost" data-act="delsec" data-c="${c}">✕ entfernen</button></div>`).join('')}
        <div class="row" style="gap:6px;margin-top:8px"><button class="ghost" data-act="addsecat">＋ Abschnitt ab Spalte …</button></div></div>
        <div class="sec-box"><b>Höhenabschnitte</b><div class="hint">Trennt die Fassade in der Höhe (z. B. Sockel / Hauptfläche): jeder Höhenabschnitt hat eigene Spaltenbreiten und Bohrraster.</div>
        ${r > 0 && !D.rsecs.includes(r) ? `<div class="row" style="gap:6px;margin-top:6px"><button data-act="addrsec" data-r="${r}">↕ Neuer Höhenabschnitt ab Zeile ${r + 1}</button></div>` : ''}
        ${D.rsecs.map((r0) => `<div class="row" style="gap:6px;margin-top:6px"><span>Höhenabschnitt ab Z${r0 + 1}</span><button class="ghost" data-act="delrsec" data-r="${r0}">✕ entfernen</button></div>`).join('')}</div>`;
    } else side.innerHTML = '<div class="hint">Platte antippen: Form, Ecken, Bohrungen und Ausschnitte bearbeiten. Das Feld „S…“ öffnet die Spalte (Breite, Bohrraster), das Feld „Z…“ die Zeile (Höhe, Schräge). Platten mit eigenen Maßen sind orange (*).</div>';
  }
  let fitExt = null; // Ausdehnung beim letzten Einpassen – ändert sich die Maßansicht stark (neue Maße), wird neu eingepasst
  const ext = () => ({ w: Math.max(...panels.map((p) => p.x + p.w)) - leftX, h: Math.max(...panels.map((p) => p.y + p.h)) - topY });
  const redraw = () => { if (S.scale) { layout(); const e = ext(); if (fitExt && (Math.abs(e.w / fitExt.w - 1) > 0.25 || Math.abs(e.h / fitExt.h - 1) > 0.25)) { fitView(); } } drawOverlay(); drawSummary(); drawSide(); };

  // ---- Pan / Zoom / Tippen ----
  const ptrs = new Map(); let gest = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.svzoom')) return; if (e.isPrimary) ptrs.clear(); try { stage.setPointerCapture(e.pointerId); } catch { /* ok */ } ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gest = { moved: false, sx: e.clientX, sy: e.clientY, tf: { ...S.tf }, d0: ptrs.size === 2 ? pdist() : 0, target: e.target, box: (S.sel || e.shiftKey) && e.isPrimary };
  });
  const pdist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  stage.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId) || !gest) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) { const d = pdist(); if (!gest.d0) { gest.d0 = d; gest.tf = { ...S.tf }; return; } gest.moved = true; const r = stage.getBoundingClientRect(); const [a, b] = [...ptrs.values()]; const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top; S.tf = gest.tf; zoomAt(d / gest.d0, cx, cy); gest.tf = { ...S.tf }; gest.d0 = d; return; }
    const dx = e.clientX - gest.sx, dy = e.clientY - gest.sy; if (!gest.moved && Math.hypot(dx, dy) < 8) return; gest.moved = true;
    if (gest.box) { const r = stage.getBoundingClientRect(), b = el.querySelector('#svbox'); Object.assign(b.style, { display: 'block', left: Math.min(gest.sx, e.clientX) - r.left + 'px', top: Math.min(gest.sy, e.clientY) - r.top + 'px', width: Math.abs(dx) + 'px', height: Math.abs(dy) + 'px' }); return; }
    S.tf = { ...gest.tf, x: gest.tf.x + dx, y: gest.tf.y + dy }; applyTf();
  });
  const boxSelect = (g, e) => {
    const r = stage.getBoundingClientRect(), t = S.tf, X = (cx) => (cx - r.left - t.x) / t.s, Y = (cy) => (cy - r.top - t.y) / t.s;
    const x0 = Math.min(X(g.sx), X(e.clientX)), x1 = Math.max(X(g.sx), X(e.clientX)), y0 = Math.min(Y(g.sy), Y(e.clientY)), y1 = Math.max(Y(g.sy), Y(e.clientY));
    for (const p of panels) { if (D.off[key(p.c, p.r)]) continue; if (p.x < x1 && p.x + p.w > x0 && p.y < y1 && p.y + p.h > y0) S.picked.add(key(p.c, p.r)); }
    if (!S.sel) { S.sel = true; el.querySelector('#svselb').classList.add('pri'); }
    redraw();
  };
  const up = (e) => { const g = gest; ptrs.delete(e.pointerId); el.querySelector('#svbox').style.display = 'none'; if (g?.box && g.moved && e.type === 'pointerup') { gest = null; boxSelect(g, e); return; } if (ptrs.size === 0) { gest = null; if (g && !g.moved && e.type === 'pointerup') tapped(g.target); } else if (g) { g.moved = true; } };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }, { passive: false });

  async function tapped(t) {
    const gc = t.closest?.('[data-col]'), gr = t.closest?.('[data-row]'), pr = t.closest?.('rect[data-c]');
    if (S.sel && (gc || gr)) return;
    if (gc) { S.mode = 'col'; S.col = +gc.dataset.col; redraw(); return; }
    if (gr) { S.mode = 'row'; S.row = +gr.dataset.row; redraw(); return; }
    if (!pr) return; const c = +pr.dataset.c, r = +pr.dataset.r, p = panels.find((x) => x.c === c && x.r === r);
    if (S.sel) { const k = key(c, r); if (S.picked.has(k)) S.picked.delete(k); else if (!D.off[k]) S.picked.add(k); redraw(); return; }
    if (D.off[key(c, r)]) { delPath(`off.${key(c, r)}`); app.toast('Fläche ist wieder eine Platte', 'ok'); redraw(); return; }
    {
      const e = effectivePlate(D, c, r);
      const res = await openPlateEditor(app, { title: `Platte S${c + 1} / Z${r + 1}${matOf(D, c, r) ? ` · ${matOf(D, c, r).name}${matOf(D, c, r).thickness ? ' ' + matOf(D, c, r).thickness + ' mm' : ''}` : ''}`, rules: matOf(D, c, r), poly: e.poly, holes: e.holes, cuts: e.cuts, note: e.note, canReset: e.custom, aspect: p.w / p.h, shape: p.shape, rasterYs: (poly, x) => rasterYsAt(poly, x, D.raster) });
      if (!res) return;
      if (res.omit) { setPath(`off.${key(c, r)}`, true); app.toast('Platte weggelassen – Tippen auf die Fläche holt sie zurück', 'ok'); redraw(); return; }
      if (res.reset) delPath(`plates.${key(c, r)}`); else setPath(`plates.${key(c, r)}`, { poly: res.poly, holes: res.holes, cuts: res.cuts, note: res.note });
      redraw();
    }
  }

  // ---- Eingaben Seitenfeld ----
  side.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'csec') { S.csec = +t.value; drawSide(); }
    else if (t.id === 'cw' && S.col != null) { const v = num(t.value); const d = { ...(D.cols[ckey(S.col)] || {}) }; if (v > 0) d.w = v; else delete d.w; setPath(`cols.${ckey(S.col)}`, d); redraw(); }
    else if ((t.dataset.rhr !== undefined || t.dataset.rfug !== undefined || t.dataset.rs !== undefined) && S.row != null) {
      const i = +(t.dataset.rhr ?? t.dataset.rfug ?? t.dataset.rs), k = rk(S.row, i), d = { ...(D.rows[k] || {}) }, v = num(t.value);
      if (t.dataset.rs !== undefined) { if (t.value) d.slope = t.value; else { delete d.slope; delete d.hr; delete d.fuge; } }
      else if (t.dataset.rhr !== undefined) { if (v > 0) d.hr = v; else delete d.hr; } else { if (v >= 0 && t.value.trim() !== '') d.fuge = v; else delete d.fuge; }
      setPath(`rows.${k}`, d); redraw();
    }
    else if (t.dataset.rh !== undefined && S.row != null) { const k = rk(S.row, +t.dataset.rh), v = num(t.value); const d = { ...(D.rows[k] || {}) }; if (v > 0) d.h = v; else delete d.h; setPath(`rows.${k}`, d); redraw(); }
    else if (t.dataset.holeFrom !== undefined || t.dataset.holeMm !== undefined) {
      const i = +(t.dataset.holeFrom ?? t.dataset.holeMm), d = JSON.parse(JSON.stringify(D.cols[ckey(S.col)] || {})); d.holes ||= [];
      if (t.dataset.holeFrom !== undefined) d.holes[i].from = t.value; else { const v = num(t.value); if (v == null || v < 0) return; d.holes[i].mm = v; }
      setPath(`cols.${ckey(S.col)}`, d); redraw();
    }
  });
  side.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]'); if (!t) return; const a = t.dataset.act;
    if (a === 'selapply' || a === 'selclear' || a === 'selall') {
      if (a === 'selclear') S.picked.clear();
      else if (a === 'selall') panels.forEach((p) => { if (!D.off[key(p.c, p.r)]) S.picked.add(key(p.c, p.r)); });
      else { const mv = side.querySelector('#selmat').value, uv = side.querySelector('#seluk').value; for (const k of S.picked) { if (mv) D.mats[k] = +mv; else delete D.mats[k]; if (uv) D.uks[k] = uv; else delete D.uks[k]; } setPath('mats', D.mats); setPath('uks', D.uks); app.toast(`${S.picked.size} Platte(n) zugewiesen`, 'ok'); S.picked.clear(); }
      redraw(); return;
    }
    if (a === 'addhole' || a === 'delhole') {
      const d = JSON.parse(JSON.stringify(D.cols[ckey(S.col)] || {})); d.holes ||= [];
      if (a === 'addhole') { const last = d.holes[d.holes.length - 1]; d.holes.push({ from: last?.from || 'L', mm: last ? last.mm + 150 : 150 }); } else d.holes.splice(+t.dataset.i, 1);
      setPath(`cols.${ckey(S.col)}`, d); redraw();
    } else if (a === 'holesall') {
      if (!(await confirmBox(`Das Bohrraster von Spalte ${S.col + 1} auf alle anderen Spalten übertragen?\n(Spaltenbreiten bleiben unverändert.)`, 'Übertragen'))) return;
      const holes = D.cols[ckey(S.col)].holes; for (let c = 0; c < nCols; c++) if (c !== S.col) setPath(`cols.${ckey(c)}`, { ...(D.cols[ckey(c)] || {}), holes: JSON.parse(JSON.stringify(holes)) }); redraw();
    } else if (a === 'rowsall') {
      const st = secStarts(); const hs = st.map((_, i) => D.rows[rk(S.row, i)]?.h);
      if (!hs.some((h) => h > 0)) { app.toast('Erst eine Höhe eingeben'); return; }
      if (!(await confirmBox(`Die Höhe${hs.filter((h) => h > 0).length > 1 ? 'n' : ''} ${hs.filter((h) => h > 0).join(' / ')} mm auf alle Zeilen übertragen?`, 'Übertragen'))) return;
      for (let r = 0; r < nRows; r++) hs.forEach((h, i) => { if (h > 0) setPath(`rows.${rk(r, i)}`, { ...(D.rows[rk(r, i)] || {}), h }); }); redraw();
    } else if (a === 'addsec' || a === 'addsecat') {
      let c = a === 'addsec' ? +t.dataset.c : null;
      if (c == null) { const v = await promptBox('Abschnitt anlegen', 'Ab welcher Spalte beginnt der neue Abschnitt? (Nummer, z. B. 13)', ''); c = num(v) - 1; }
      if (!(c >= 1 && c < nCols) || D.secs.includes(c)) { app.toast('Ungültige Spalte'); return; }
      D.secs = [...D.secs, c].sort((x, y) => x - y); setPath('secs', D.secs); layout(); fitView(); redraw();
    } else if (a === 'addrsec') {
      const r = +t.dataset.r; if (!(r >= 1 && r < nRows) || D.rsecs.includes(r)) { app.toast('Ungültige Zeile'); return; }
      D.rsecs = [...D.rsecs, r].sort((x, y) => x - y); setPath('rsecs', D.rsecs); S.csec = 0; layout(); fitView(); redraw(); app.toast('Höhenabschnitt angelegt – Spaltenbreiten je Abschnitt in der Spalte eingeben', 'ok');
    } else if (a === 'delrsec') {
      if (!(await confirmBox(`Höhenabschnitt ab Z${+t.dataset.r + 1} entfernen? Seine Spaltenbreiten und Bohrraster gehen verloren.`, 'Entfernen'))) return;
      const r = +t.dataset.r, i = D.rsecs.indexOf(r) + 1;
      Object.keys(D.cols).filter((k) => k.endsWith('_' + i)).forEach((k) => delPath('cols.' + k));
      const hi = D.rsecs.length; for (let j = i + 1; j <= hi; j++) Object.keys(D.cols).filter((k) => k.endsWith('_' + j)).forEach((k) => { const v = D.cols[k], nk = k.replace(/_\d+$/, '_' + (j - 1)); delPath('cols.' + k); setPath('cols.' + nk, v); });
      D.rsecs = D.rsecs.filter((x) => x !== r); setPath('rsecs', D.rsecs); S.csec = 0; layout(); fitView(); redraw();
    } else if (a === 'delsec') {
      if (!(await confirmBox(`Abschnitt ab S${+t.dataset.c + 1} entfernen? Die Höhen dieses Abschnitts gehen verloren.`, 'Entfernen'))) return;
      const c = +t.dataset.c, i = D.secs.indexOf(c) + 1;
      Object.keys(D.rows).filter((k) => k.endsWith('_' + i)).forEach((k) => delPath('rows.' + k));
      // höhere Abschnittsnummern rücken nach
      const hi = D.secs.length; for (let j = i + 1; j <= hi; j++) Object.keys(D.rows).filter((k) => k.endsWith('_' + j)).forEach((k) => { const v = D.rows[k], nk = k.replace(/_\d+$/, '_' + (j - 1)); delPath('rows.' + k); setPath('rows.' + nk, v); });
      D.secs = D.secs.filter((x) => x !== c); setPath('secs', D.secs); layout(); fitView(); redraw();
    }
  });

  // ---- Kopfleiste ----
  const csv = () => { const L = plateList(D); const head = ['Spalte', 'Zeile', 'Stand', 'Breite mm', 'Höhe mm', 'Ecken', 'Bohrungen', 'Ausschnitte', 'Notiz']; return '﻿' + [head, ...L.map((p) => [p.c, p.r, { dims: 'Spalte/Zeile', indiv: 'individuell', open: 'offen' }[p.state], p.w, p.h, p.points, p.holes, p.cuts, p.note])].map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\r\n'); };
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    try {
      switch (t.dataset.act) {
        case 'sel': S.sel = !S.sel; if (!S.sel) S.picked.clear(); el.querySelector('#svselb').classList.toggle('pri', S.sel); redraw(); break;
        case 'back': flush(); await chain; app.go('#/survey/site/' + V.siteId); break;
        case 'zin': zoomAt(1.3, stage.clientWidth / 2, stage.clientHeight / 2); break;
        case 'zout': zoomAt(1 / 1.3, stage.clientWidth / 2, stage.clientHeight / 2); break;
        case 'zfit': fitView(); break;
        case 'renameview': { const n = await promptBox('Ansicht umbenennen', 'Name', V.name); if (n && n.trim()) { await put('/api/sv/views/' + id, { name: n.trim() }); V.name = n.trim(); el.querySelector('.svtitle').textContent = V.name; } break; }
        case 'delview': if (await confirmBox(`Ansicht „${V.name}“ mit allen Maßen löschen?`, 'Löschen', 'Abbrechen', true)) { await del('/api/sv/views/' + id); app.go('#/survey/site/' + V.siteId); } break;
        case 'bg': S.bg = !S.bg; localStorage.setItem('svbg', S.bg ? '1' : '0'); applyBg(); redraw(); break;
        case 'raster': await rasterDialog(); break;
        case 'nums': {
          await loadNumBase(); redraw(); const N = numbers(); const L = panels.filter((p) => N.has(key(p.c, p.r))).sort((a, b) => a.r - b.r || a.c - b.c);
          const auto = (k) => { const o = { ...D.nums }; const sv = D.nums; D.nums = {}; const n = numberPlates(D, cloneNumbering(numBase)).get(k)?.n || ''; D.nums = sv; return n; };
          const rows = L.map((p) => { const k = key(p.c, p.r), e = effectivePlate(D, p.c, p.r), bb = e.poly ? e.poly : null; return `<tr><td>S${p.c + 1} / Z${p.r + 1}</td><td>${e.w ? r1(e.w) : ''} × ${e.h ? r1(e.h) : ''}</td><td><input data-numk="${k}" value="${esc(D.nums?.[k] ?? '')}" placeholder="${esc(auto(k))}" style="width:90px"></td></tr>`; }).join('');
          const ok = await modal({ title: `Plattennummern · ${V.name}`, wide: true, html: `<div class="hint" style="margin-bottom:8px">Gleiche Platten (Form, Bohrungen, Ausschnitte) bekommen automatisch dieselbe Nummer – grau vorgegeben. Hier kannst du einzelne Nummern von Hand ändern; leer = automatisch. Nur Platten mit Maßen werden nummeriert.</div><div style="max-height:60vh;overflow:auto"><table class="t"><thead><tr><th>Platte</th><th>B × H (mm)</th><th>Nummer</th></tr></thead><tbody>${rows || '<tr><td colspan="3">Noch keine Platte mit Maßen.</td></tr>'}</tbody></table></div>`, buttons: [{ label: 'Abbrechen', value: false }, { label: 'Übernehmen', value: true, cls: 'pri' }],
            onClose: (d) => { S._nums = [...d.querySelectorAll('[data-numk]')].map((i) => [i.dataset.numk, i.value.trim()]); } });
          if (ok) { for (const [k, v] of S._nums) { const cur = D.nums?.[k] ?? ''; if (v === cur) continue; if (!v || v === auto(k)) { if (D.nums) delete D.nums[k]; delPath('nums.' + k); } else { D.nums ||= {}; D.nums[k] = v; setPath('nums.' + k, v); } } redraw(); app.toast('Nummern gespeichert', 'ok'); }
          break;
        }
        case 'dxf': {
          await loadNumBase(); const probe = buildDxf(D, { gap: 100, numbering: cloneNumbering(numBase) });
          const ok = await modal({ title: `DXF-Export · ${V.name}`, html: `<div class="hint" style="margin-bottom:8px">Neue Zeichnung mit den eingegebenen Maßen (mm), Format DXF R12 (öffnet in jedem CAD; ggf. „Zoom Grenzen“). Das Raster der Ansicht bleibt erkennbar; die Platten können auseinandergezogen werden. ${probe.count} Platten${probe.skipped ? `, <b>${probe.skipped} ohne Maße werden ausgelassen</b>` : ''}.</div>
            <label class="f">Abstand zwischen den Platten (mm)<input id="dxgap" inputmode="decimal" value="100"></label><label class="f">Zusätzlicher Abstand zwischen Abschnitten (mm)<input id="dxsec" inputmode="decimal" value="600"></label>
            <label class="row" style="gap:8px;margin-top:8px"><input type="checkbox" id="dxh" checked> Bohrungen (Kreis ⌀5)</label><label class="row" style="gap:8px"><input type="checkbox" id="dxc" checked> Ausschnitte</label><label class="row" style="gap:8px"><input type="checkbox" id="dxl" checked> Beschriftung (Nummer, S/Z, Maße)</label>
            <div class="hint" style="margin-top:8px">Ebenen: PLATTEN, BOHRUNG, AUSSCHNITT, TEXT. Als DWG: in CAD „Speichern unter“.</div>`,
            buttons: [{ label: 'Abbrechen', value: false }, { label: 'DXF laden', value: true, cls: 'pri' }], onClose: (d) => { S._dx = { gap: num(d.querySelector('#dxgap').value) ?? 100, secGap: (num(d.querySelector('#dxsec').value) ?? 600) + (num(d.querySelector('#dxgap').value) ?? 100), holes: d.querySelector('#dxh').checked, cuts: d.querySelector('#dxc').checked, labels: d.querySelector('#dxl').checked }; } });
          if (ok) { const r = buildDxf(D, { ...S._dx, numbering: cloneNumbering(numBase) }); if (!r.count) { app.toast('Keine Platte mit Maßen – zuerst Spalten und Zeilen vermessen', 'err'); break; } dl(`${V.name.replace(/[^\w\-äöüÄÖÜß]+/g, '_')}.dxf`, new Blob([r.dxf], { type: 'application/dxf' })); app.toast(`${r.count} Platten exportiert`, 'ok'); }
          break;
        }
        case 'list': {
          const L = plateList(D); const lab = { dims: 'Spalte/Zeile', indiv: 'individuell', open: 'offen' };
          const ok = await modal({ title: `Platten · ${V.name}`, wide: true, html: `<div style="max-height:60vh;overflow:auto"><table class="t"><thead><tr><th>Sp.</th><th>Zeile</th><th>Stand</th><th>B × H (mm)</th><th>Ecken</th><th>Bohr.</th></tr></thead><tbody>${L.map((p) => `<tr><td>${p.c}</td><td>${p.r}</td><td>${lab[p.state]}</td><td>${p.w !== '' ? `${p.w} × ${p.h}` : '–'}</td><td>${p.points}</td><td>${p.holes}</td></tr>`).join('')}</tbody></table></div>`, buttons: [{ label: 'Schließen', value: false }, { label: 'CSV laden', value: true, cls: 'pri' }] });
          if (ok) dl(`${V.name.replace(/[^\w\-äöüÄÖÜß]+/g, '_')}.csv`, new Blob([csv()], { type: 'text/csv;charset=utf-8' })); break;
        }
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });

  async function rasterDialog() {
    const rows = JSON.parse(JSON.stringify(D.raster));
    const html = () => `<div class="hint" style="margin-bottom:8px">Höhenraster: senkrechte Lage der Bohrungen in der Platte (gilt für alle Platten dieser Ansicht, solange eine Platte keine eigenen Maße hat).</div>${rows.map((r, i) => `<div class="row" style="flex-wrap:nowrap;gap:6px;margin-bottom:6px"><select data-rf="${i}"><option value="T" ${r.from !== 'B' ? 'selected' : ''}>von oben</option><option value="B" ${r.from === 'B' ? 'selected' : ''}>von unten</option></select><input data-rm="${i}" inputmode="decimal" value="${r.mm}" style="width:90px"><span>mm</span><button data-rd="${i}">✕</button></div>`).join('') || '<div class="hint">Kein eigenes Raster: Standard 80 mm von oben und 80 mm von unten.</div>'}<button data-radd>＋ Rasterlinie</button>`;
    const ok = await modal({ title: 'Höhenraster', html: `<div data-rbox>${html()}</div>`, buttons: [{ label: 'Abbrechen', value: false }, { label: 'Übernehmen', value: true, cls: 'pri' }],
      onOpen: (d) => {
        const rerender = () => { d.querySelector('[data-rbox]').innerHTML = html(); };
        d.addEventListener('click', (e) => { const t = e.target.closest('button'); if (!t) return; if (t.dataset.radd !== undefined) { rows.push({ from: 'T', mm: rows.length ? rows[rows.length - 1].mm + 100 : 100 }); rerender(); } else if (t.dataset.rd !== undefined) { rows.splice(+t.dataset.rd, 1); rerender(); } });
        d.addEventListener('change', (e) => { const t = e.target; if (t.dataset.rf !== undefined) rows[+t.dataset.rf].from = t.value; if (t.dataset.rm !== undefined) { const v = num(t.value); if (v != null && v >= 0) rows[+t.dataset.rm].mm = v; } });
      } });
    if (ok) { setPath('raster', rows); redraw(); }
  }

  const onResize = () => fitView(); window.addEventListener('resize', onResize);
  let fitted = false; const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (!fitted && stage.clientWidth > 50) { fitted = true; fitView(); } }) : null; ro?.observe(stage);
  applyBg(); redraw(); setTimeout(fitView, 30); loadNumBase().then(redraw);
  return { destroy() { window.removeEventListener('resize', onResize); ro?.disconnect(); flush(); } };
}
