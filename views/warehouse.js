// Lager: Grundriss mit Regalen, Frontansicht je Regal, Einlagern/Umlagern/Entnehmen, Suche, Bestandsliste, Material, Protokoll.
import { esc, num, fmtDateTime } from '../lib/util.js?v=mxr59hod';
import { get, post, put, del } from '../lib/api.js?v=mxr59hod';
import { modal, confirmBox, promptBox, dl } from '../ui.js?v=mxr59hod';
import { colorHex } from '../lib/bendgeo.js?v=mxr59hod';

const RAL_KNOWN = new Set(['9005', '9006', '9007', '7016', '7035', '9010', '9016', '8019', '3000', '5010', '6005']);
const hueColor = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 45% 72%)`; };
const norm = (t) => String(t || '').toLowerCase().replace(/[×*]/g, 'x');
const SNAP = 100;

export async function mount(el, args, app) {
  const office = !!app.user.isOffice;
  let D = { hall: { w: 30000, d: 20000 }, racks: [], manufacturers: [], products: [], materials: [], pallets: [] };
  let logRows = null;
  const S = { multi: false, msel: new Set(), pmulti: false, psel: new Set(), lsel: new Set(), q: '', edit: false, selRack: null, selPal: null, hl: null, sel: null };
  let drag = null, busy = false;

  const load = async () => { D = await get('/api/wh'); };
  const rackById = (id) => D.racks.find((r) => r.id === id);
  const matById = (id) => D.materials.find((m) => m.id === id);
  const palsOf = (rid) => D.pallets.filter((p) => p.rackId === rid);
  const stackNote = (p) => (p.stack ? ` (Stapel ${p.stack + 1})` : '');
  const spanTxt = (p) => `Träger ${p.from}${p.to !== p.from ? '–' + p.to : ''}`;
  const locTxt = (p) => `${rackById(p.rackId)?.name || '?'} · Ebene ${p.level + 1} · ${spanTxt(p)}${stackNote(p)}`;
  const palName = (p) => p.label || (p.lines[0] ? `${p.lines[0].materialName}${p.lines.length > 1 ? ` +${p.lines.length - 1}` : ''}` : 'Palette');
  const palColor = (p) => { const l = p.lines[0]; const m = l && matById(l.materialId); const c = m?.color; return c && RAL_KNOWN.has(String(c).replace(/^RAL\s*/i, '')) ? colorHex(c) : hueColor(l?.materialName || p.id); };
  const fillRatio = (r) => { let tot = 0, occ = 0; const ps = palsOf(r.id); r.levels.forEach((lv, i) => { const used = new Set(); ps.filter((p) => p.level === i).forEach((p) => { for (let b = p.from; b <= p.to; b++) used.add(b); }); tot += lv.beams; occ += used.size; }); return tot ? occ / tot : 0; };
  const qty = (n) => String(Math.round(n * 1000) / 1000).replace('.', ',');

  // ---------- Suche ----------
  const tokens = () => norm(S.q).split(/[\s,]+/).filter(Boolean);
  const matches = () => {
    const t = tokens(); if (!t.length) return [];
    return D.pallets.filter((p) => { const h = norm([rackById(p.rackId)?.name, p.label, p.note, ...p.lines.map((l) => l.materialName + ' ' + l.size)].join(' ')); return t.every((w) => h.includes(w)); });
  };
  const lineHit = (l) => { const t = tokens(); const h = norm(l.materialName + ' ' + l.size); return t.some((w) => h.includes(w)); };
  const resultsHTML = () => {
    const m = matches(); if (!tokens().length) return '';
    if (!m.length) return '<div class="card whres"><span class="hint">Nichts gefunden.</span></div>';
    return `<div class="card whres"><div class="hint" style="margin-bottom:4px">${m.length} Treffer – antippen zeigt das Regal</div>${m.slice(0, 14).map((p) => `<a class="whhit" href="#/warehouse/rack/${p.rackId}/${p.id}"><b>${esc(locTxt(p))}</b><span>${p.lines.map((l) => `<span class="${lineHit(l) ? 'hot' : ''}">${qty(l.qty)}× ${esc(l.materialName)}${l.size ? ' ' + esc(l.size) : ''}</span>`).join(' · ')}</span></a>`).join('')}${m.length > 14 ? '<div class="hint">… weitere in der Bestandsliste.</div>' : ''}</div>`;
  };

  // ---------- Rahmen ----------
  const sub = args[0] || 'plan';
  const frame = (inner) => {
    el.innerHTML = `<div class="row mid" style="margin-bottom:8px;gap:10px"><h1 style="font-size:22px">Lager</h1>
      <nav class="chips" style="margin:0">${[['plan', 'Grundriss'], ['list', 'Bestand'], ['materials', 'Material'], ['log', 'Protokoll']].map(([k, l]) => `<a class="fchip ${sub === k || (sub === 'rack' && k === 'plan') ? 'on' : ''}" href="#/warehouse${k === 'plan' ? '' : '/' + k}">${l}</a>`).join('')}</nav>
      <span class="sp"></span><input id="wq" type="search" placeholder="Suchen: z. B. 9006 3 mm" value="${esc(S.q)}" style="max-width:340px;min-width:200px;flex:1"></div>
      <div id="wres">${resultsHTML()}</div><div id="wview">${inner}</div>`;
    const wq = el.querySelector('#wq');
    wq.oninput = () => { S.q = wq.value; el.querySelector('#wres').innerHTML = resultsHTML(); if (sub === 'plan') paintPlanHits(); if (sub === 'list') el.querySelector('#wview').innerHTML = listHTML(); };
  };
  const paintPlanHits = () => {
    const hit = new Map(); matches().forEach((p) => hit.set(p.rackId, (hit.get(p.rackId) || 0) + 1));
    el.querySelectorAll('[data-rack]').forEach((g) => { const n = hit.get(+g.dataset.rack) || 0; g.classList.toggle('whhl', n > 0); const b = g.querySelector('.whbadge'); if (b) b.textContent = n ? String(n) : ''; });
  };

  // ---------- Grundriss ----------
  const svgPt = (svg, ev) => { const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); };
  const rackG = (r) => {
    const cx = r.w / 2, cy = r.d / 2, fs = Math.max(260, Math.min(r.w, r.d) * 0.42), pct = Math.round(fillRatio(r) * 100); const front = Math.min(160, r.d * 0.2);
    const fill = r.kind === 'long' ? '#dff2e3' : '#dbe7fb'; const stroke = r.kind === 'long' ? '#3f8f5a' : '#3a5fa8';
    return `<g data-rack="${r.id}" class="whrack${S.selRack === r.id ? ' sel' : ''}" transform="translate(${r.x} ${r.y}) rotate(${r.rot} ${cx} ${cy})" style="cursor:${S.edit ? 'move' : 'pointer'}">
      <rect width="${r.w}" height="${r.d}" fill="${fill}" stroke="${stroke}" stroke-width="40" rx="30"/>
      <rect y="${r.d - front}" width="${r.w}" height="${front}" fill="#1d2330" opacity=".85" rx="20"/>
      <g transform="rotate(${-r.rot} ${cx} ${cy})"><text x="${cx}" y="${cy + fs * 0.12}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#1d2330" pointer-events="none">${esc(r.name)}</text>
      <text x="${cx}" y="${cy + fs * 0.62}" text-anchor="middle" font-size="${fs * 0.5}" fill="#445" pointer-events="none">${pct} % belegt</text>
      <circle cx="${r.rot === 90 || r.rot === 270 ? cy : cx}" cy="0" r="0" fill="none"/></g>
      <g class="whbadgeg" transform="rotate(${-r.rot} ${cx} ${cy})"><text class="whbadge" x="${cx}" y="${cy - fs * 0.7}" text-anchor="middle" font-size="${fs * 0.7}" font-weight="800" fill="#d9480f" pointer-events="none"></text></g>
    </g>`;
  };
  const planHTML = () => {
    const { w, d } = D.hall;
    const rp = S.selRack && office && S.edit ? rackPanel(rackById(S.selRack)) : '';
    return `<div class="card" style="padding:10px">
      <div class="row mid" style="margin-bottom:8px;gap:8px"><span class="hint">Halle ${w / 1000} × ${d / 1000} m · dunkle Kante = Seite zum Be- und Entladen</span><span class="sp"></span>
        ${office ? `<button class="ghost" data-act="hall">Halle ändern</button><label class="chk"><input type="checkbox" id="wedit" ${S.edit ? 'checked' : ''}>Grundriss bearbeiten</label>${S.edit ? '<button class="pri" data-act="addrack">＋ Regal anlegen</button>' : ''}` : ''}</div>
      <svg id="whplan" viewBox="0 0 ${w} ${d}" style="width:100%;display:block;background:#fff;border:1px solid #d5d9e3;border-radius:10px;touch-action:pan-y;user-select:none">
        <defs><pattern id="g1" width="1000" height="1000" patternUnits="userSpaceOnUse"><path d="M1000 0H0V1000" fill="none" stroke="#eef0f5" stroke-width="12"/></pattern></defs>
        <rect width="${w}" height="${d}" fill="url(#g1)"/>
        ${D.racks.map(rackG).join('')}
      </svg>${D.racks.length ? '' : `<div class="info" style="margin-top:8px">Noch keine Regale. ${office ? 'Haken bei „Grundriss bearbeiten“ setzen und „＋ Regal anlegen“ drücken.' : 'Das Büro legt die Regale im Grundriss an.'}</div>`}
    </div>${rp}`;
  };
  const levelEditor = (lv) => `<div id="lvs">${lv.map((l, i) => `<div class="row mid" style="gap:8px;margin:3px 0"><b style="width:70px">Ebene ${i + 1}</b><input data-beams="${i}" inputmode="numeric" value="${l.beams}" style="width:80px"> Träger<span class="sp"></span><button class="ghost danger" data-act="lvdel" data-i="${i}" ${lv.length < 2 ? 'disabled' : ''}>✕</button></div>`).join('')}</div>`;
  let rackDraft = null;
  const rackPanel = (r) => {
    rackDraft = JSON.parse(JSON.stringify(r));
    return `<div class="card" id="rpanel"><h2>Regal ${esc(r.name)} bearbeiten</h2>
      <div class="row" style="gap:10px"><label class="f" style="flex:1;min-width:140px">Name<input data-r="name" value="${esc(r.name)}"></label>
      <label class="f" style="width:190px">Art<select data-r="kind"><option value="pallet" ${r.kind === 'pallet' ? 'selected' : ''}>Palettenregal</option><option value="long" ${r.kind === 'long' ? 'selected' : ''}>Langgutregal</option></select></label>
      <label class="f" style="width:130px">Breite (mm)<input data-r="w" inputmode="numeric" value="${r.w}"></label><label class="f" style="width:130px">Tiefe (mm)<input data-r="d" inputmode="numeric" value="${r.d}"></label>
      <label class="f" style="width:110px">X (mm)<input data-r="x" inputmode="numeric" value="${Math.round(r.x)}"></label><label class="f" style="width:110px">Y (mm)<input data-r="y" inputmode="numeric" value="${Math.round(r.y)}"></label></div>
      <div class="row mid" style="margin:8px 0;gap:8px"><button data-act="rot">↻ 90° drehen (aktuell ${r.rot}°)</button><span class="hint">Die dunkle Kante zeigt die Seite, von der aus be- und entladen wird.</span></div>
      <div class="hint" style="margin:6px 0 2px">EBENEN VON UNTEN NACH OBEN · Träger = gleichmäßig verteilte Auflagepunkte je Ebene</div>${levelEditor(r.levels)}
      <div class="toolbar"><button data-act="lvadd">＋ Ebene</button><button data-act="lvall">Alle Ebenen auf <b id="lvallv">14</b> Träger</button><span class="sp"></span><button class="danger" data-act="rackdel">Regal löschen</button><button class="pri" data-act="racksave">Speichern</button></div></div>`;
  };
  const wirePlan = () => {
    const svg = el.querySelector('#whplan'); if (!svg) return; paintPlanHits();
    svg.addEventListener('pointerdown', (e) => {
      const g = e.target.closest('[data-rack]'); if (!g) { if (S.edit && S.selRack) { S.selRack = null; renderView(); } return; }
      const id = +g.dataset.rack;
      if (!S.edit) { app.go(`#/warehouse/rack/${id}`); return; }
      const r = rackById(id); const p = svgPt(svg, e); drag = { id, g, dx: p.x - r.x, dy: p.y - r.y, moved: false, r };
      try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return; const p = svgPt(svg, e); const r = drag.r;
      const nx = Math.round((p.x - drag.dx) / SNAP) * SNAP, ny = Math.round((p.y - drag.dy) / SNAP) * SNAP; if (nx === r.x && ny === r.y) return;
      r.x = nx; r.y = ny; drag.moved = true; drag.g.setAttribute('transform', `translate(${r.x} ${r.y}) rotate(${r.rot} ${r.w / 2} ${r.d / 2})`);
    });
    const end = async () => {
      if (!drag) return; const d = drag; drag = null;
      if (d.moved) { try { await put('/api/wh/racks/' + d.id, { x: d.r.x, y: d.r.y }); } catch (e) { app.toast(e.message, 'err'); await load(); } }
      S.selRack = d.id; renderView();
    };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  };
  const planClick = async (b) => {
    const act = b.dataset.act;
    if (act === 'hall') {
      const r = await formModal({ title: 'Halle', html: `<div class="row" style="gap:10px"><label class="f">Breite (m)<input id="hw" inputmode="decimal" value="${D.hall.w / 1000}"></label><label class="f">Tiefe (m)<input id="hd" inputmode="decimal" value="${D.hall.d / 1000}"></label></div>`,
        onOpen: (d, close) => d.querySelector('#hsave').onclick = () => close({ w: num(d.querySelector('#hw').value) * 1000, d: num(d.querySelector('#hd').value) * 1000 }), save: 'hsave' });
      if (r) { await put('/api/wh/hall', r); await reload(); }
    } else if (act === 'addrack') {
      let n = 1; while (D.racks.some((x) => x.name.toLowerCase() === 'r' + n)) n++; // kleinste freie Nummer
      const y = Math.min(D.hall.d - 1500, 500 + (D.racks.length % 8) * 1300);
      const nr = await post('/api/wh/racks', { name: 'R' + n, kind: 'pallet', x: 500, y, w: 2700, d: 1100, rot: 0, levels: [{ beams: 14 }, { beams: 14 }, { beams: 14 }, { beams: 14 }] });
      S.selRack = nr.id; await reload();
    } else if (act === 'rot') { readRackDraft(); rackDraft.rot = (rackDraft.rot + 90) % 360; await saveRack(); }
    else if (act === 'lvadd') { readRackDraft(); rackDraft.levels.push({ beams: rackDraft.levels.at(-1)?.beams || 14 }); await saveRack(); }
    else if (act === 'lvdel') { readRackDraft(); rackDraft.levels.splice(+b.dataset.i, 1); await saveRack(); }
    else if (act === 'lvall') { readRackDraft(); const n = num(await askNumber('Träger je Ebene', 'Anzahl Träger für alle Ebenen', rackDraft.levels[0]?.beams || 14)); if (n > 0) { rackDraft.levels = rackDraft.levels.map(() => ({ beams: n })); await saveRack(); } }
    else if (act === 'racksave') { readRackDraft(); await saveRack(true); }
    else if (act === 'rackdel') {
      const r = rackById(S.selRack); const n = palsOf(r.id).length;
      if (!(await confirmBox(`Regal „${r.name}“ löschen?${n ? `\nDarin liegen ${n} Palette(n); sie werden aus dem Lagerbestand entfernt.` : ''}`, 'Löschen', 'Abbrechen', true))) return;
      await del(`/api/wh/racks/${r.id}${n ? '?force=1' : ''}`); S.selRack = null; await reload();
    }
  };
  const readRackDraft = () => {
    const p = el.querySelector('#rpanel'); if (!p) return;
    p.querySelectorAll('[data-r]').forEach((i) => { const k = i.dataset.r; rackDraft[k] = ['name', 'kind'].includes(k) ? i.value : num(i.value) ?? rackDraft[k]; });
    p.querySelectorAll('[data-beams]').forEach((i) => { rackDraft.levels[+i.dataset.beams] = { beams: Math.max(1, Math.floor(num(i.value) || 1)) }; });
  };
  const saveRack = async (toast) => { const r = rackDraft; await put('/api/wh/racks/' + r.id, { name: r.name, kind: r.kind, x: r.x, y: r.y, w: r.w, d: r.d, rot: r.rot, levels: r.levels }); if (toast) app.toast('Regal gespeichert', 'ok'); await reload(); };

  // ---------- Regal-Frontansicht ----------
  const PAD = 74, IW = 880, VW = 1000;
  const geom = (r) => {
    const ps = palsOf(r.id); let y = 46; const out = [];
    for (let i = r.levels.length - 1; i >= 0; i--) {
      const lanes = Math.max(1, ...ps.filter((p) => p.level === i).map((p) => p.stack + 1)); const areaH = Math.max(110, lanes * 78); const h = areaH + 32 + 10;
      out[i] = { i, top: y, areaH, h, lanes, beams: r.levels[i].beams, cw: IW / r.levels[i].beams }; y += h + 8;
    }
    return { lv: out, H: y + 10 };
  };
  const clipText = (t, maxChars) => (t.length > maxChars ? t.slice(0, Math.max(1, maxChars - 1)) + '…' : t);
  const rackSVG = (r) => {
    const G = geom(r); const ps = palsOf(r.id); const hlIds = new Set(matches().map((p) => p.id)); if (S.hl) hlIds.add(S.hl);
    let s = `<svg id="whfront" viewBox="0 0 ${VW} ${G.H}" style="width:100%;display:block;background:#f7f8fb;border:1px solid #d5d9e3;border-radius:10px;touch-action:pan-y;user-select:none">
      <text x="${PAD}" y="30" font-size="26" font-weight="800" fill="#1d2330">${esc(r.name)} <tspan font-size="18" font-weight="400" fill="#667">${r.kind === 'long' ? 'Langgutregal' : 'Palettenregal'} · Blick von der Beladeseite</tspan></text>
      <rect x="${PAD - 14}" y="40" width="12" height="${G.H - 50}" fill="#3b4a6b" rx="3"/><rect x="${PAD + IW + 2}" y="40" width="12" height="${G.H - 50}" fill="#3b4a6b" rx="3"/>`;
    for (const L of G.lv) {
      const base = L.top + L.areaH; s += `<text x="8" y="${L.top + L.areaH / 2 + 6}" font-size="20" font-weight="700" fill="#445">E${L.i + 1}</text><text x="8" y="${L.top + L.areaH / 2 + 28}" font-size="13" fill="#889">${L.beams} Träger</text>`;
      for (let b = 1; b <= L.beams; b++) {
        const x = PAD + (b - 1) * L.cw;
        s += `<rect data-lv="${L.i}" data-bm="${b}" x="${x}" y="${L.top}" width="${L.cw}" height="${L.areaH}" fill="${b % 2 ? '#fff' : '#fafbfd'}" stroke="#e6e9f0" stroke-width="1"/>`;
        s += `<rect data-lv="${L.i}" data-bm="${b}" x="${x}" y="${base + 8}" width="${L.cw}" height="32" fill="${b % 2 ? '#eef2fa' : '#e4eaf6'}" stroke="#d3dbeb" stroke-width="1" style="cursor:crosshair"/><text x="${x + L.cw / 2}" y="${base + 30}" text-anchor="middle" font-size="${L.cw < 40 ? 13 : 16}" fill="#445" pointer-events="none">${b}</text>`;
      }
      s += `<rect x="${PAD - 12}" y="${base}" width="${IW + 24}" height="8" fill="#e8710a" rx="2" pointer-events="none"/>`;
    }
    for (const p of ps) {
      const L = G.lv[p.level]; if (!L) continue; const laneH = L.areaH / L.lanes; const x = PAD + (p.from - 1) * L.cw + 3, w = (p.to - p.from + 1) * L.cw - 6, y = L.top + L.areaH - (p.stack + 1) * laneH + 3, h = laneH - 6;
      const ms = S.multi && S.msel.has(p.id); const sel = (S.selPal === p.id && !S.multi) || ms, hl = hlIds.has(p.id); const cid = 'c' + p.id; const chars = Math.max(4, Math.floor(w / 9.5));
      const l0 = p.lines[0]; const more = p.lines.length > 1 ? ` +${p.lines.length - 1}` : '';
      s += `<g data-pal="${p.id}" class="whpal${hl ? ' whpulse' : ''}" style="cursor:pointer"><clipPath id="${cid}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8"/></clipPath>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${palColor(p)}" stroke="${ms ? '#c62828' : sel ? '#1a73e8' : hl ? '#d9480f' : '#344'}" stroke-width="${sel || hl ? 5 : 2}"/>${S.multi ? `<circle cx="${x + w - 14}" cy="${y + 14}" r="11" fill="${ms ? '#c62828' : '#fff'}" stroke="${ms ? '#c62828' : '#667'}" stroke-width="2"/>${ms ? `<text x="${x + w - 14}" y="${y + 19}" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">✓</text>` : ''}` : ''}
        <g clip-path="url(#${cid})" pointer-events="none"><text x="${x + 8}" y="${y + 22}" font-size="17" font-weight="800" fill="#111">${esc(clipText(l0?.materialName || '', chars))}</text>
        <text x="${x + 8}" y="${y + 42}" font-size="15" fill="#111">${esc(clipText(`${l0 ? qty(l0.qty) + '× ' + l0.size : ''}${more}`, chars + 2))}</text>
        ${h > 62 ? `<text x="${x + 8}" y="${y + 61}" font-size="13" fill="#333">${esc(clipText(palName(p), chars + 4))}</text>` : ''}</g></g>`;
    }
    if (S.sel) { const L = G.lv[S.sel.level]; const a = Math.min(S.sel.a, S.sel.b), b = Math.max(S.sel.a, S.sel.b); s += `<rect x="${PAD + (a - 1) * L.cw}" y="${L.top}" width="${(b - a + 1) * L.cw}" height="${L.areaH + 40}" fill="#1a73e8" opacity=".18" stroke="#1a73e8" stroke-width="3" pointer-events="none"/>`; }
    return s + '</svg>';
  };
  const palPanel = (p) => {
    if (!p) return '<div class="card"><h2>Einlagern</h2><p class="hint">Über die Träger-Nummern (unter jeder Ebene) oder in die freie Fläche ziehen, um eine Spanne zu markieren, z. B. Träger 6 bis 8. Ein Tipp auf eine Palette zeigt ihren Inhalt.</p><div class="toolbar"><button class="pri" data-act="store">＋ Einlagern …</button></div></div>';
    return `<div class="card"><div class="row mid"><h2 style="margin:0">${esc(palName(p))}</h2><span class="sp"></span><button class="ghost" data-act="palclose">✕</button></div>
      <div class="hint" style="margin:2px 0 8px">${esc(locTxt(p))} · eingelagert ${fmtDateTime(p.createdAt)}</div>${p.note ? `<div class="info">${esc(p.note)}</div>` : ''}
      <table class="t"><tr><th>Material</th><th>Größe</th><th>Menge</th><th></th></tr>${p.lines.map((l) => `<tr><td>${esc(l.materialName)}</td><td>${esc(l.size) || '–'}</td><td><b>${qty(l.qty)}</b></td><td style="white-space:nowrap"><button data-act="linedit" data-idx="${p.lines.indexOf(l)}">✎ Ändern</button> <button data-act="take" data-line="${l.id}">Entnehmen</button></td></tr>`).join('')}</table><div class="toolbar" style="margin-top:6px"><button data-act="lineadd">＋ Platte / Größe hinzufügen</button></div>
      <div class="toolbar"><button class="pri" data-act="paledit">✎ Alles bearbeiten</button><button data-act="palmove">⇄ Umlagern</button><button class="ghost danger" data-act="paldel">Entfernen</button></div>
      ${(() => { const here = D.pallets.filter((x) => x.rackId === p.rackId && x.level === p.level && x.from <= p.to && x.to >= p.from).sort((x, y) => y.stack - x.stack); return `<div class="hint" style="margin:12px 0 4px">AUF DIESEM PLATZ (${here.length} Palette${here.length > 1 ? 'n' : ''}, oberste zuerst)</div>${here.map((x) => `<a class="whhit" href="#/warehouse/rack/${x.rackId}/${x.id}" style="${x.id === p.id ? 'background:#eef4ff' : ''}"><b>${esc(palName(x))} · Stapel ${x.stack + 1}</b><span>${x.lines.map((l) => esc(l.materialName) + ' ' + esc(l.size)).join(' · ')}</span></a>`).join('')}<div class="toolbar"><button class="pri" data-act="stackon">＋ Weitere Palette auf diesen Platz</button></div>`; })()}</div>`;
  };
  const multiPanel = (r) => {
    const sel = palsOf(r.id).filter((p) => S.msel.has(p.id)); const n = sel.length;
    return `<div class="card"><h2>Mehrfachauswahl</h2><p class="hint">Paletten antippen, um sie an- oder abzuwählen. ${n ? '' : 'Noch nichts ausgewählt.'}</p>
      ${n ? `<div style="max-height:260px;overflow:auto;margin-bottom:6px">${sel.map((p) => `<div class="whhit" style="min-height:0;padding:4px 6px"><b>${esc(spanTxt(p))} · Ebene ${p.level + 1}${stackNote(p)}</b><span>${p.lines.map((l) => esc(l.materialName) + ' ' + esc(l.size) + ' ×' + qty(l.qty)).join(' · ')}</span></div>`).join('')}</div>` : ''}
      <div class="toolbar"><button data-act="msall">Alle in diesem Regal</button><button data-act="msnone" ${n ? '' : 'disabled'}>Keine</button><span class="sp"></span><button class="danger" data-act="mdel" ${n ? '' : 'disabled'}>🗑 ${n} Palette${n === 1 ? '' : 'n'} löschen</button></div></div>`;
  };
  const rackHTML = (r) => {
    if (!r) return '<div class="err">Regal nicht gefunden.</div>';
    const p = D.pallets.find((x) => x.id === S.selPal && x.rackId === r.id);
    return `<div class="row mid" style="margin-bottom:8px;gap:8px"><a class="ghost" href="#/warehouse" style="text-decoration:none"><button class="ghost">← Grundriss</button></a><span class="sp"></span><button data-act="multi" class="${S.multi ? 'on' : ''}" style="${S.multi ? 'background:#c62828;color:#fff;border-color:#c62828' : ''}">${S.multi ? 'Auswahl beenden' : '☑ Mehrere auswählen'}</button><button class="pri" data-act="store">＋ Einlagern</button></div>
      <div class="row" style="align-items:flex-start;gap:12px;flex-wrap:wrap"><div style="flex:1 1 560px;min-width:0">${rackSVG(r)}</div><div style="flex:0 1 420px;min-width:300px" id="ppanel">${S.multi ? multiPanel(r) : palPanel(p)}</div></div>`;
  };
  const wireRack = (r) => {
    const svg = el.querySelector('#whfront'); if (!svg) return;
    const G = geom(r); const beamAt = (e, L) => { const p = svgPt(svg, e); return Math.max(1, Math.min(L.beams, Math.floor((p.x - PAD) / L.cw) + 1)); };
    svg.addEventListener('pointerdown', (e) => {
      const pal = e.target.closest('[data-pal]');
      if (S.multi) { if (pal) { const id = +pal.dataset.pal; S.msel.has(id) ? S.msel.delete(id) : S.msel.add(id); renderView(); } return; }
      if (pal) { S.selPal = +pal.dataset.pal; S.sel = null; S.hl = null; S.scroll = true; renderView(); return; }
      const c = e.target.closest('[data-lv]'); if (!c) return; const L = G.lv[+c.dataset.lv]; const b = +c.dataset.bm;
      S.sel = { level: L.i, a: b, b, down: true }; S.selPal = null; try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      el.querySelector('#whfront').outerHTML = rackSVG(r); wireRack(r);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!S.sel?.down) return; const L = G.lv[S.sel.level]; const b = beamAt(e, L); if (b === S.sel.b) return; S.sel.b = b;
      const old = el.querySelector('#whfront'); const tmp = document.createElement('div'); tmp.innerHTML = rackSVG(r); const nsvg = tmp.firstChild; // nur Auswahl-Rechteck austauschen (Zeigerfang bleibt)
      old.querySelectorAll('rect[data-sel]').forEach((x) => x.remove()); const a = Math.min(S.sel.a, S.sel.b), bb = Math.max(S.sel.a, S.sel.b);
      const rc = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); rc.setAttribute('data-sel', '1'); rc.setAttribute('x', PAD + (a - 1) * L.cw); rc.setAttribute('y', L.top); rc.setAttribute('width', (bb - a + 1) * L.cw); rc.setAttribute('height', L.areaH + 40); rc.setAttribute('fill', '#1a73e8'); rc.setAttribute('opacity', '.18'); rc.setAttribute('stroke', '#1a73e8'); rc.setAttribute('stroke-width', '3'); rc.setAttribute('pointer-events', 'none'); old.appendChild(rc); void nsvg;
    });
    const end = async () => { if (!S.sel?.down) return; const s = S.sel; s.down = false; const a = Math.min(s.a, s.b), b = Math.max(s.a, s.b); await storeDialog({ rackId: r.id, level: s.level, from: a, to: b }); S.sel = null; renderView(); };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', () => { if (S.sel) { S.sel = null; renderView(); } });
  };

  // ---------- Dialoge ----------
  async function formModal({ title, html, onOpen, save = 'fsave', saveLabel = 'Speichern', wide = false }) {
    return modal({ title, wide, html: html + `<div class="toolbar" style="margin-top:12px"><button data-cancel>Abbrechen</button><span class="sp"></span><button class="pri" id="${save}">${saveLabel}</button></div>`, buttons: [], onOpen: (d, close) => { d.querySelector('[data-cancel]').onclick = () => close(null); onOpen(d, close); } });
  }
  const askNumber = (title, label, val) => modal({ title, html: `<label class="f">${esc(label)}<input id="an" inputmode="decimal" value="${esc(val)}"></label>`, buttons: [{ label: 'Abbrechen', value: null }, { label: 'OK', value: true, cls: 'pri' }], onClose: (d) => { askNumber.v = d.querySelector('#an').value; } }).then((r) => (r ? askNumber.v : null));

  const mfrLabel = (id) => (id ? D.manufacturers.find((f) => f.id === id)?.name || '?' : 'Ohne Hersteller');
  // Platte (Produkt) anlegen/ändern: Hersteller, Name, Dicken mit Rohgrößen, Farben. Ergebnis: gespeichertes Produkt oder null.
  async function productDialog(prod, pre = {}) {
    const tk = (v) => (v === '' || v == null ? '' : String(Number(String(v).replace(',', '.'))));
    const base = prod || pre;
    const st = { mfr: base.manufacturerId || (D.manufacturers.length === 1 && !prod ? D.manufacturers[0].id : ''), name: base.name || '',
      variants: prod ? prod.variants.map((v) => ({ t: v.thickness ?? '', sizes: v.sizes.join(', ') })) : [{ t: '', sizes: '' }],
      csel: new Set(), colors: prod ? prod.colors.map((c) => ({ name: c.name, th: c.thicknesses ? prod.variants.map((v, i) => (c.thicknesses.includes(tk(v.thickness)) ? i : -1)).filter((i) => i >= 0) : null })) : [], add: '' };
    const r = await formModal({ title: prod ? `Platte ändern: ${prod.name}` : 'Neue Platte anlegen', wide: true, saveLabel: 'Speichern', html: '<div id="pf"></div>', onOpen: (d, close) => {
      const box = d.querySelector('#pf');
      const render = () => {
        const nv = st.variants.length; const restricted = st.colors.some((c) => c.th);
        box.innerHTML = `<div class="row" style="gap:10px;align-items:flex-end">
          <label class="f" style="flex:1;min-width:190px">Hersteller<select data-p="mfr"><option value="">– ohne Hersteller –</option>${D.manufacturers.map((f) => `<option value="${f.id}" ${f.id === +st.mfr ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}<option value="new">＋ Neuen Hersteller anlegen …</option></select></label>
          <label class="f" style="flex:1;min-width:190px">Name der Platte *<input data-p="name" value="${esc(st.name)}" placeholder="z. B. Natura Pro, Tectiva, Linea"></label></div>
          <div class="hint" style="margin:12px 0 4px">DICKEN UND ROHPLATTEN-GRÖSSEN <span style="text-transform:none">(Größen mit Komma trennen)</span></div>
          ${st.variants.map((v, i) => `<div class="row mid" style="gap:8px;margin:4px 0"><label class="f" style="width:110px">Dicke (mm)<input data-v="t" data-i="${i}" inputmode="decimal" value="${esc(v.t)}"></label><label class="f" style="flex:1;min-width:200px">Rohgrößen<input data-v="sizes" data-i="${i}" value="${esc(v.sizes)}" placeholder="z. B. 3100×1250, 2500×1250"></label><button class="ghost danger" data-vrm="${i}" ${nv < 2 ? 'disabled' : ''}>✕</button></div>`).join('')}
          <button class="ghost" data-vadd>＋ Weitere Dicke</button>
          <div class="hint" style="margin:12px 0 4px">FARBEN <span style="text-transform:none">(${st.colors.length})</span></div>
          <div class="row" style="gap:6px">${st.colors.map((c, i) => `<span class="tag" style="font-size:14px;padding:2px 4px 2px 4px;${st.csel.has(i) ? 'background:#c62828;color:#fff' : ''}"><button class="ghost" data-csel="${i}" style="min-height:32px;padding:0 8px;${st.csel.has(i) ? 'color:#fff' : ''}">${esc(c.name) || 'ohne Farbe'}</button><button class="ghost" data-crm="${i}" style="min-height:32px;padding:0 6px;${st.csel.has(i) ? 'color:#fff' : ''}">✕</button></span>`).join('') || '<span class="hint">Noch keine Farbe.</span>'}</div>
          ${st.colors.length > 1 ? `<div class="row mid" style="gap:8px;margin-top:6px"><span class="hint">Farben antippen, um mehrere auszuwählen.</span><span class="sp"></span><button class="ghost" data-call>Alle auswählen</button>${st.csel.size ? `<button class="danger" data-cdel>🗑 ${st.csel.size} Farbe${st.csel.size === 1 ? '' : 'n'} entfernen</button>` : ''}</div>` : ''}
          <div class="row" style="gap:8px;margin-top:8px"><input data-p="add" value="${esc(st.add)}" placeholder="Farben hinzufügen, mehrere mit Komma: NU073, NU074, 9006" style="flex:1;min-width:220px"><button class="pri" data-cadd>Hinzufügen</button></div>
          ${nv > 1 && st.colors.length ? `<details style="margin-top:10px" ${restricted ? 'open' : ''}><summary class="hint" style="cursor:pointer;padding:6px 0">Nicht jede Farbe gibt es in jeder Dicke? Hier abwählen</summary><div style="overflow:auto;max-height:240px"><table class="t"><tr><th>Farbe</th>${st.variants.map((v) => `<th>${esc(v.t) || '–'} mm</th>`).join('')}</tr>${st.colors.map((c, ci) => `<tr><td>${esc(c.name) || 'ohne Farbe'}</td>${st.variants.map((v, vi) => `<td><input type="checkbox" data-th="${ci}:${vi}" ${!c.th || c.th.includes(vi) ? 'checked' : ''} style="width:22px;height:22px"></td>`).join('')}</tr>`).join('')}</table></div></details>` : ''}`;
      };
      render();
      const addColors = () => { const names = st.add.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean); for (const n of names) if (!st.colors.some((c) => c.name.toLowerCase() === n.toLowerCase())) st.colors.push({ name: n, th: null }); st.add = ''; };
      box.addEventListener('input', (e) => { const t = e.target; if (t.dataset.p && t.dataset.p !== 'mfr') st[t.dataset.p] = t.value; if (t.dataset.v) st.variants[+t.dataset.i][t.dataset.v] = t.value; });
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.p === 'add') { e.preventDefault(); addColors(); render(); } });
      box.addEventListener('change', async (e) => {
        const t = e.target;
        if (t.dataset.th) { const [ci, vi] = t.dataset.th.split(':').map(Number); const c = st.colors[ci]; const all = st.variants.map((_, i) => i); const cur = new Set(c.th || all); t.checked ? cur.add(vi) : cur.delete(vi); c.th = cur.size === all.length ? null : [...cur]; return; }
        if (t.dataset.p !== 'mfr') return;
        if (t.value === 'new') { const name = await promptBox('Neuer Hersteller', 'Name des Herstellers'); st.mfr = ''; if (name?.trim()) { try { const f = await post('/api/wh/manufacturers', { name }); await load(); st.mfr = f.id; } catch (err) { app.toast(err.message, 'err'); } } }
        else st.mfr = t.value;
        render();
      });
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if ('vadd' in b.dataset) { st.variants.push({ t: '', sizes: st.variants.at(-1)?.sizes || '' }); render(); }
        else if (b.dataset.vrm != null) { const i = +b.dataset.vrm; st.variants.splice(i, 1); st.colors.forEach((c) => { if (c.th) { c.th = c.th.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)); if (!c.th.length || c.th.length === st.variants.length) c.th = c.th.length ? null : []; } }); st.colors = st.colors.filter((c) => !c.th || c.th.length); st.csel = new Set(); render(); }
        else if ('cadd' in b.dataset) { addColors(); render(); }
        else if (b.dataset.crm != null) { st.colors.splice(+b.dataset.crm, 1); st.csel = new Set(); render(); }
        else if (b.dataset.csel != null) { const i = +b.dataset.csel; st.csel.has(i) ? st.csel.delete(i) : st.csel.add(i); render(); }
        else if ('call' in b.dataset) { st.csel = st.csel.size === st.colors.length ? new Set() : new Set(st.colors.map((_, i) => i)); render(); }
        else if ('cdel' in b.dataset) { st.colors = st.colors.filter((_, i) => !st.csel.has(i)); st.csel = new Set(); render(); }
      });
      d.querySelector('#fsave').onclick = async () => {
        addColors();
        const variants = st.variants.map((v) => ({ thickness: v.t === '' ? null : num(v.t), sizes: v.sizes }));
        const colors = st.colors.map((c) => ({ name: c.name, thicknesses: c.th ? c.th.map((i) => tk(variants[i]?.thickness)) : null }));
        const body = { manufacturerId: st.mfr || null, name: st.name, variants, colors };
        try { close(prod ? await put('/api/wh/products/' + prod.id, body) : await post('/api/wh/products', body)); } catch (e) { app.toast(e.message, 'err'); }
      };
    } });
    if (r) { await reload(); app.toast('Platte gespeichert', 'ok'); }
    return r;
  }
  async function mfrDialog() {
    await modal({ title: 'Hersteller', html: '<div id="mfl"></div>', buttons: [{ label: 'Schließen', value: true, cls: 'pri' }], onOpen: (d) => {
      const box = d.querySelector('#mfl');
      const render = () => { box.innerHTML = (D.manufacturers.map((f) => `<div class="row mid" style="gap:8px;padding:4px 0;border-bottom:1px solid #eef0f4"><b style="flex:1">${esc(f.name)}</b><span class="hint">${D.materials.filter((x) => x.manufacturerId === f.id).length} Material(ien)</span><button class="ghost" data-ren="${f.id}">✎ Umbenennen</button><button class="ghost danger" data-del="${f.id}">✕</button></div>`).join('') || '<div class="hint">Noch kein Hersteller.</div>') + '<div class="row" style="gap:8px;margin-top:10px"><input id="nm" placeholder="Neuer Hersteller" style="flex:1"><button class="pri" data-add>Hinzufügen</button></div>'; };
      render();
      box.onclick = async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        try {
          if ('add' in b.dataset) { const n = box.querySelector('#nm').value.trim(); if (n) await post('/api/wh/manufacturers', { name: n }); }
          else if (b.dataset.ren) { const f = D.manufacturers.find((x) => x.id === +b.dataset.ren); const n = await promptBox('Hersteller umbenennen', 'Name', f.name); if (n?.trim()) await put('/api/wh/manufacturers/' + f.id, { name: n }); }
          else if (b.dataset.del) { if (!(await confirmBox('Hersteller löschen?', 'Löschen', 'Abbrechen', true))) return; await del('/api/wh/manufacturers/' + b.dataset.del); }
          else return; await load(); render();
        } catch (err) { app.toast(err.message, 'err'); }
      };
    } });
    await reload();
  }

  // Einlagern / Bearbeiten / Umlagern einer Palette
  async function storeDialog(init, pal, mode = pal ? 'edit' : 'new') {
    const st = { rackId: init.rackId, level: init.level, from: init.from, to: init.to, label: pal?.label || '', note: pal?.note || '', locOpen: !!init.open || mode === 'move', count: 1, only: null, lines: pal ? pal.lines.map((l) => ({ materialId: l.materialId, size: l.size, qty: l.qty })) : [{ materialId: null, size: '', qty: '' }] };
    if (init.addLine) { const last = st.lines.at(-1); st.lines.push({ materialId: last?.materialId || null, size: '', qty: '' }); st.only = st.lines.length - 1; }
    else if (init.onlyLine != null) st.only = init.onlyLine;
    // Material wählen: Hersteller › Produkt › Farbe › Dicke – jeweils nur die Möglichkeiten, die es wirklich gibt
    const mk = (x) => x.manufacturerId || 0; const lc = (t) => String(t ?? '').toLowerCase();
    const avail = (l) => D.materials.filter((x) => x.active || x.id === l.materialId);
    const autoFill = (l) => {
      const A = avail(l);
      if (l.materialId) { const m = matById(l.materialId); if (m) { l.mfr = mk(m); l.prod = m.name; l.color = m.color; } }
      for (let g = 0; g < 5; g++) {
        if (l.mfr === undefined) { const o = [...new Set(A.map(mk))]; if (o.length === 1) l.mfr = o[0]; else break; }
        if (l.prod === undefined) { const o = [...new Map(A.filter((x) => mk(x) === l.mfr).map((x) => [lc(x.name), x.name])).values()]; if (o.length === 1) l.prod = o[0]; else break; }
        if (l.color === undefined) { const o = [...new Set(A.filter((x) => mk(x) === l.mfr && lc(x.name) === lc(l.prod)).map((x) => x.color))]; if (o.length === 1) l.color = o[0]; else break; }
        if (!l.materialId) { const o = A.filter((x) => mk(x) === l.mfr && lc(x.name) === lc(l.prod) && x.color === l.color); if (o.length === 1) l.materialId = o[0].id; else break; }
        if (l.materialId && !l.size) { const m = matById(l.materialId); if (m?.sizes.length === 1) l.size = m.sizes[0]; }
        break;
      }
    };
    const resetFrom = (l, step) => {
      const order = ['mfr', 'prod', 'color', 'mat']; const i = order.indexOf(step);
      if (i <= 0) l.mfr = undefined; if (i <= 1) l.prod = undefined; if (i <= 2) l.color = undefined; l.materialId = null; l.size = '';
    };
    const dot = (c) => (c ? `<span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${RAL_KNOWN.has(String(c).replace(/^RAL\s*/i, '')) ? colorHex(c) : '#ccc'};border:1px solid #0003;vertical-align:-1px;margin-right:4px"></span>` : '');
    const recent = () => { const seen = new Set(); const out = []; for (const p of [...D.pallets].sort((a, b) => b.updatedAt - a.updatedAt)) for (const l of p.lines) { const k = l.materialId + '|' + l.size; if (!seen.has(k) && matById(l.materialId)?.active) { seen.add(k); out.push({ id: l.materialId, size: l.size }); } } return out.slice(0, 5); };
    const lineHTML = (l, i) => {
      autoFill(l); const A = avail(l); const m = l.materialId ? matById(l.materialId) : null;
      const sel = []; const many = { mfr: new Set(A.map(mk)).size > 1, prod: new Set(A.filter((x) => mk(x) === l.mfr).map((x) => lc(x.name))).size > 1, color: new Set(A.filter((x) => mk(x) === l.mfr && lc(x.name) === lc(l.prod)).map((x) => x.color)).size > 1, mat: A.filter((x) => mk(x) === l.mfr && lc(x.name) === lc(l.prod) && x.color === l.color).length > 1 };
      const crumb = (step, label) => sel.push(many[step] ? `<button class="sm on" data-reset="${i}:${step}">${label} ✕</button>` : `<span class="tag" style="font-size:14px">${label}</span>`);
      if (l.mfr !== undefined) crumb('mfr', esc(mfrLabel(l.mfr)));
      if (l.prod !== undefined) crumb('prod', esc(l.prod));
      if (l.color !== undefined) crumb('color', l.color ? dot(l.color) + esc(l.color) : 'ohne Farbe');
      if (m) crumb('mat', m.thickness ? m.thickness + ' mm' : 'Standard');
      let step = '', opts = '';
      const chip = (st2, v, label) => `<button class="sm" data-pick="${i}:${st2}:${encodeURIComponent(v)}">${label}</button>`;
      if (!m) {
        if (l.mfr === undefined) { step = 'Hersteller'; opts = [...new Set(A.map(mk))].sort((a, b) => mfrLabel(a).localeCompare(mfrLabel(b))).map((id) => chip('mfr', id, esc(mfrLabel(id)))).join(''); }
        else if (l.prod === undefined) { step = 'Produkt'; opts = [...new Map(A.filter((x) => mk(x) === l.mfr).map((x) => [lc(x.name), x.name])).values()].sort().map((n) => chip('prod', n, esc(n))).join(''); }
        else if (l.color === undefined) { step = 'Farbe'; opts = [...new Set(A.filter((x) => mk(x) === l.mfr && lc(x.name) === lc(l.prod)).map((x) => x.color))].sort().map((c) => chip('color', c, c ? dot(c) + esc(c) : 'ohne Farbe')).join(''); }
        else { step = 'Dicke'; opts = A.filter((x) => mk(x) === l.mfr && lc(x.name) === lc(l.prod) && x.color === l.color).sort((a, b) => a.thickness - b.thickness).map((x) => chip('mat', x.id, `${x.thickness ? x.thickness + ' mm' : 'Standard'}${x.sizes.length ? ' · ' + esc(x.sizes.join(' / ')) : ''}`)).join(''); }
      }
      const rec = !m && l.mfr === undefined && i === 0 && mode === 'new' ? recent() : [];
      return `<div class="card" style="margin:6px 0;padding:8px" data-line="${i}">
        <div class="row mid" style="gap:6px;flex-wrap:wrap">${sel.join('<span class="hint">›</span>') || '<span class="hint">Material wählen</span>'}<span class="sp"></span>${st.only == null ? `<button class="ghost danger" data-lrm="${i}" ${st.lines.length < 2 ? 'disabled' : ''}>✕</button>` : ''}</div>
        ${rec.length ? `<div class="hint" style="margin-top:6px">ZULETZT VERWENDET</div><div class="row" style="gap:6px">${rec.map((r) => `<button class="sm" data-recent="${r.id}|${encodeURIComponent(r.size)}">${esc(matById(r.id).label)}${r.size ? ' · ' + esc(r.size) : ''}</button>`).join('')}</div>` : ''}
        ${!m ? `<div class="hint" style="margin:8px 0 4px">${step.toUpperCase()} WÄHLEN</div><div class="row" style="gap:6px">${opts}<button class="sm ghost" data-newmat="${i}">${l.prod === undefined ? '＋ Neue Platte anlegen …' : '＋ Farbe / Dicke ergänzen …'}</button></div>` : `
        <div class="row" style="gap:8px;align-items:flex-end;margin-top:8px"><label class="f" style="width:170px">Größe<input data-l="size" value="${esc(l.size)}" placeholder="z. B. 3000×1250"></label><label class="f" style="width:110px">Menge (${esc(m.unit)})<input data-l="qty" inputmode="decimal" value="${esc(l.qty)}"></label></div>
        ${m.sizes.length ? `<div class="row" style="gap:6px;margin-top:6px">${m.sizes.map((z) => `<button class="sm" data-sz="${i}" data-v="${esc(z)}" style="${z === l.size ? 'background:#eef4ff;border-color:#1a73e8' : ''}">${esc(z)}</button>`).join('')}</div>` : ''}`}</div>`;
    };
    const res = await formModal({ title: mode === 'move' ? `${palName(pal)} umlagern` : init.addLine ? 'Platte zur Palette hinzufügen' : init.onlyLine != null ? 'Platte ändern' : pal ? `${palName(pal)} bearbeiten` : 'Neue Palette einlagern', wide: true, saveLabel: mode === 'move' ? 'Umlagern' : pal ? 'Speichern' : 'Einlagern', html: '<div id="sf"></div>', onOpen: (d, close) => {
      const box = d.querySelector('#sf');
      const render = () => {
        const rk = rackById(st.rackId); const lv = rk.levels[st.level] || rk.levels[0];
        const under = D.pallets.filter((x) => x.id !== pal?.id && x.rackId === st.rackId && x.level === st.level && x.from <= Math.max(st.from, st.to) && x.to >= st.from).length;
        const stackHint = under ? `<span class="tag" style="background:#fff0c2;color:#7a5a00">dort liegen schon ${under} Palette${under > 1 ? 'n' : ''} – diese kommt darauf</span>` : '<span class="tag">Platz ist frei</span>';
        const locFull = `<div class="row" style="gap:10px;align-items:flex-end">
          <label class="f" style="min-width:140px">Regal<select data-s="rackId">${D.racks.map((x) => `<option value="${x.id}" ${x.id === st.rackId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
          <label class="f" style="min-width:150px">Ebene<select data-s="level">${rk.levels.map((l, i) => `<option value="${i}" ${i === st.level ? 'selected' : ''}>Ebene ${i + 1} (${l.beams} Träger)</option>`).join('')}</select></label>
          <div class="f">Von Träger<div class="row" style="flex-wrap:nowrap;gap:4px"><button data-step="from:-1">−</button><input data-s="from" inputmode="numeric" value="${st.from}" style="width:64px;text-align:center"><button data-step="from:1">＋</button></div></div>
          <div class="f">Bis Träger<div class="row" style="flex-wrap:nowrap;gap:4px"><button data-step="to:-1">−</button><input data-s="to" inputmode="numeric" value="${st.to}" style="width:64px;text-align:center"><button data-step="to:1">＋</button></div></div></div>
          <div class="row mid" style="margin-top:6px;gap:8px">${stackHint}</div>`;
        const locSum = `<div class="row mid" style="gap:10px"><span style="font-size:17px">📍 <b>${esc(rk.name)} · Ebene ${st.level + 1} · Träger ${st.from}${st.to !== st.from ? '–' + st.to : ''}</b></span>${stackHint}<span class="sp"></span><button class="ghost" data-locopen>Platz ändern</button></div>`;
        const locBox = `<div class="card" style="padding:10px;margin:0 0 10px"><div class="hint" style="margin-bottom:6px">1 · PLATZ IM REGAL</div>${st.locOpen ? locFull : locSum}</div>`;
        if (mode === 'move') { box.innerHTML = locBox; return; }
        if (st.only != null) { box.innerHTML = lineHTML(st.lines[st.only], st.only); return; }
        box.innerHTML = (mode === 'new' ? locBox : `<div class="hint" style="margin-bottom:6px">Liegt auf: ${esc(rk.name)} · Ebene ${st.level + 1} · Träger ${st.from}${st.to !== st.from ? '–' + st.to : ''} (zum Verschieben „Umlagern“ nutzen)</div>`) + `
          <div class="hint" style="margin-bottom:2px">${mode === 'new' ? '2 · ' : ''}INHALT DER PALETTE <span style="text-transform:none">(eine Zeile je Größe)</span></div>
          ${st.lines.map((l, i) => lineHTML(l, i)).join('')}
          ${mode === 'new' ? `<div class="card" style="margin:8px 0;padding:8px"><div class="row mid" style="gap:10px"><b>Anzahl gleicher Paletten</b><div class="row" style="flex-wrap:nowrap;gap:4px"><button data-cnt="-1">−</button><input data-s="count" inputmode="numeric" value="${st.count}" style="width:64px;text-align:center"><button data-cnt="1">＋</button></div><span class="hint">${st.count > 1 ? `${st.count} Paletten mit genau diesem Inhalt, übereinander auf diesem Platz` : 'z. B. 3, wenn drei gleiche Paletten kommen'}</span></div></div>` : ''}
          <div class="row" style="gap:8px"><button class="ghost" data-ladd="same">＋ Weitere Größe (gleiches Material)</button><button class="ghost" data-ladd="other">＋ Anderes Material</button></div>
          <details style="margin-top:10px" ${st.label || st.note ? 'open' : ''}><summary class="hint" style="cursor:pointer;padding:6px 0">Bezeichnung / Bemerkung (optional)</summary><div class="row" style="gap:10px"><label class="f" style="flex:1;min-width:160px">Bezeichnung<input data-s="label" value="${esc(st.label)}" placeholder="z. B. Lieferung 4711"></label><label class="f" style="flex:2;min-width:200px">Bemerkung<input data-s="note" value="${esc(st.note)}"></label></div></details>`;
      };
      const read = () => {
        box.querySelectorAll('[data-s]').forEach((i) => { const k = i.dataset.s; st[k] = ['label', 'note'].includes(k) ? i.value : Math.floor(num(i.value) ?? st[k]); });
        box.querySelectorAll('[data-line]').forEach((c) => { const l = st.lines[+c.dataset.line]; c.querySelectorAll('[data-l]').forEach((i) => { const k = i.dataset.l; if (k === 'qty') l.qty = i.value; else l[k] = i.value; }); });
      };
      render();
      box.addEventListener('change', async (e) => {
        read(); const t = e.target; if (t.tagName !== 'SELECT') return;
        if (t.dataset.s === 'rackId') { const rk = rackById(st.rackId); if (st.level >= rk.levels.length) st.level = 0; st.from = Math.min(st.from, rk.levels[st.level].beams); st.to = Math.min(st.to, rk.levels[st.level].beams); }
        if (t.dataset.s === 'level') { const lv = rackById(st.rackId).levels[st.level]; st.from = Math.min(st.from, lv.beams); st.to = Math.min(Math.max(st.to, st.from), lv.beams); }
        render();
      });
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return; read();
        if (b.dataset.step) { const [k, dlt] = b.dataset.step.split(':'); const mx = rackById(st.rackId).levels[st.level].beams; st[k] = Math.max(1, Math.min(mx, st[k] + +dlt)); if (st.to < st.from) { if (k === 'from') st.to = st.from; else st.from = st.to; } render(); }
        else if (b.dataset.sz != null) { st.lines[+b.dataset.sz].size = b.dataset.v; render(); }
        else if (b.dataset.lrm != null) { st.lines.splice(+b.dataset.lrm, 1); render(); }
        else if ('locopen' in b.dataset) { st.locOpen = true; render(); }
        else if (b.dataset.cnt) { st.count = Math.max(1, Math.min(20, (st.count || 1) + +b.dataset.cnt)); render(); }
        else if (b.dataset.pick) { const [i, stp, v] = b.dataset.pick.split(':'); const l = st.lines[+i]; const val = decodeURIComponent(v); if (stp === 'mfr') l.mfr = +val; else if (stp === 'prod') l.prod = val; else if (stp === 'color') l.color = val; else if (stp === 'mat') l.materialId = +val; render(); }
        else if (b.dataset.reset) { const [i, stp] = b.dataset.reset.split(':'); resetFrom(st.lines[+i], stp); render(); }
        else if (b.dataset.recent) { const [id, sz] = b.dataset.recent.split('|'); const l = st.lines[0]; l.materialId = +id; l.size = decodeURIComponent(sz); render(); }
        else if (b.dataset.newmat != null) { const l = st.lines[+b.dataset.newmat]; const cur = l.prod !== undefined ? D.products.find((x) => (x.manufacturerId || 0) === l.mfr && lc(x.name) === lc(l.prod)) : null; productDialog(cur || null, { manufacturerId: l.mfr || '' }).then((r) => { if (r) { Object.assign(l, { mfr: r.manufacturerId || 0, prod: r.name, color: undefined, materialId: null, size: '' }); } render(); }); }
        else if ('ladd' in b.dataset) { const last = st.lines.at(-1); st.lines.push(b.dataset.ladd === 'same' && last?.materialId ? { materialId: last.materialId, size: '', qty: '' } : { materialId: null, size: '', qty: '' }); render(); }
      });
      d.querySelector('#fsave').onclick = async () => {
        read();
        if (mode === 'move') { try { close(await put('/api/wh/pallets/' + pal.id, { rackId: st.rackId, level: st.level, from: st.from, to: Math.max(st.from, st.to) })); } catch (e) { app.toast(e.message, 'err'); } return; }
        const lines = st.lines.map((l) => ({ materialId: l.materialId, size: l.size, qty: num(l.qty) }));
        if (lines.some((l) => !l.materialId || !(l.qty > 0))) { app.toast('Bitte bei jeder Zeile Material und Menge angeben', 'err'); return; }
        const body = { rackId: st.rackId, level: st.level, from: st.from, to: Math.max(st.from, st.to), label: st.label, note: st.note, lines };
        try {
          if (pal) { close(await put('/api/wh/pallets/' + pal.id, body)); return; }
          const n = Math.max(1, Math.min(20, st.count || 1)); let last = null; for (let k = 0; k < n; k++) last = await post('/api/wh/pallets', body); last.count = n; close(last);
        } catch (e) { app.toast(e.message, 'err'); }
      };
    } });
    if (res) { S.selPal = res.id; S.hl = res.id; await reload(); app.toast(mode === 'move' ? `Umgelagert: ${locTxt(res)}` : pal ? 'Gespeichert' : res.count > 1 ? `${res.count} Paletten eingelagert: ${locTxt(res)}` : `Eingelagert: ${locTxt(res)}`, 'ok'); if (res.rackId !== +args[1] && sub === 'rack') app.go(`#/warehouse/rack/${res.rackId}/${res.id}`); }
    return res;
  }

  async function takeDialog(p, line) {
    const r = await formModal({ title: 'Entnehmen', html: `<p><b>${esc(line.materialName)}</b> ${esc(line.size)}<br><span class="hint">Vorhanden: ${qty(line.qty)}</span></p><label class="f">Menge entnehmen<input id="tq" inputmode="decimal" value="${line.qty}"></label>`, saveLabel: 'Entnehmen',
      onOpen: (d, close) => { d.querySelector('#fsave').onclick = () => { const v = num(d.querySelector('#tq').value); if (!(v > 0) || v > line.qty) { app.toast(`Menge zwischen 0 und ${qty(line.qty)} angeben`, 'err'); return; } close(v); }; } });
    if (!r) return; const res = await post(`/api/wh/pallets/${p.id}/take`, { lineId: line.id, qty: r });
    if (res.gone) { S.selPal = null; app.toast('Entnommen – Palette ist leer und wurde entfernt', 'ok'); } else app.toast('Entnommen', 'ok'); await reload();
  }

  // ---------- Bestandsliste / Material / Protokoll ----------
  const listRows = () => {
    const t = tokens(); const rows = [];
    for (const p of D.pallets) for (const l of p.lines) { const h = norm(`${rackById(p.rackId)?.name} ${p.label} ${p.note} ${l.materialName} ${l.size}`); if (t.every((w) => h.includes(w))) rows.push({ p, l }); }
    return rows.sort((a, b) => a.l.materialName.localeCompare(b.l.materialName) || a.l.size.localeCompare(b.l.size) || a.p.rackId - b.p.rackId);
  };
  const listHTML = () => {
    const rows = listRows(); const byMat = new Map();
    rows.forEach(({ l }) => { const k = l.materialName; byMat.set(k, (byMat.get(k) || 0) + l.qty); });
    return `<div class="card"><div class="row mid"><h2 style="margin:0">Bestandsliste</h2><span class="hint">${rows.length} Positionen auf ${new Set(rows.map((r) => r.p.id)).size} Paletten</span><span class="sp"></span>${(() => { const k = new Set(rows.map((r) => r.p.id).filter((id) => S.lsel.has(id))).size; return k ? `<button class="danger" data-act="ldel">🗑 ${k} Palette${k === 1 ? '' : 'n'} löschen</button>` : ''; })()}<button data-act="csv">CSV-Export</button></div>
      ${byMat.size ? `<div class="row" style="gap:8px;margin:8px 0">${[...byMat].map(([k, v]) => `<span class="tag">${esc(k)}: <b>${qty(v)}</b></span>`).join('')}</div>` : ''}
      <div style="overflow-x:auto"><table class="t"><tr><th style="width:34px"><input type="checkbox" data-lall ${rows.length && rows.every(({ p }) => S.lsel.has(p.id)) ? 'checked' : ''} style="width:20px;height:20px"></th><th>Material</th><th>Größe</th><th>Menge</th><th>Lagerplatz</th><th>Palette</th><th>Eingelagert</th></tr>
      ${rows.map(({ p, l }) => `<tr class="clk" data-go="${p.rackId}/${p.id}"><td><input type="checkbox" data-lsel="${p.id}" ${S.lsel.has(p.id) ? 'checked' : ''} style="width:20px;height:20px"></td><td>${esc(l.materialName)}</td><td>${esc(l.size) || '–'}</td><td><b>${qty(l.qty)}</b></td><td>${esc(locTxt(p))}</td><td>${esc(palName(p))}</td><td class="hint">${fmtDateTime(p.createdAt)}</td></tr>`).join('') || '<tr><td colspan="7" class="hint">Keine Einträge.</td></tr>'}</table></div></div>`;
  };
  const matsHTML = () => {
    const stock = new Map(); D.pallets.forEach((p) => p.lines.forEach((l) => stock.set(l.materialId, (stock.get(l.materialId) || 0) + l.qty)));
    const groups = new Map(); D.manufacturers.forEach((f) => groups.set(f.name, []));
    for (const p of D.products) { const g = D.manufacturers.find((f) => f.id === p.manufacturerId)?.name || 'Ohne Hersteller'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); }
    const keys = [...groups.keys()].sort((a, b) => (a === 'Ohne Hersteller') - (b === 'Ohne Hersteller') || a.localeCompare(b));
    const card = (p) => {
      const mats = D.materials.filter((m) => m.productId === p.id && m.active); const per = new Map();
      mats.forEach((m) => per.set(m.color, (per.get(m.color) || 0) + (stock.get(m.id) || 0)));
      const total = [...per.values()].reduce((a, b) => a + b, 0);
      return `<div style="border-top:1px solid #eef0f4;padding:8px 0"><div class="row mid" style="gap:8px">${S.pmulti ? `<input type="checkbox" data-psel="${p.id}" ${S.psel.has(p.id) ? 'checked' : ''} style="width:24px;height:24px">` : ''}<b style="font-size:17px">${esc(p.name)}</b><span class="hint">${p.colors.length} Farben · ${qty(total)} Stk im Lager</span><span class="sp"></span><button class="ghost" data-act="editprod" data-id="${p.id}">✎ Bearbeiten</button>${office && !S.pmulti ? `<button class="ghost danger" data-act="delprod" data-id="${p.id}">✕</button>` : ''}</div>
        <div class="hint" style="margin:4px 0">${p.variants.map((v) => `<b>${v.thickness ? v.thickness + ' mm' : 'Standard'}</b>: ${esc(v.sizes.join(', ')) || 'keine Größe'}`).join(' &nbsp;·&nbsp; ')}</div>
        <div class="row" style="gap:5px">${[...per].sort((a, b) => a[0].localeCompare(b[0])).map(([c, n]) => `<span class="tag" style="${n ? 'background:#d5f0d8;color:#1b6b24' : ''}">${esc(c) || 'ohne Farbe'}${n ? ` · ${qty(n)}` : ''}</span>`).join('')}</div></div>`;
    };
    return `<div class="card"><div class="row mid" style="gap:8px"><h2 style="margin:0">Platten-Katalog</h2><span class="sp"></span>${office ? `<button data-act="mfrs">Hersteller verwalten</button><button data-act="pmulti" style="${S.pmulti ? 'background:#c62828;color:#fff;border-color:#c62828' : ''}">${S.pmulti ? 'Auswahl beenden' : '☑ Mehrere auswählen'}</button>` : ''}<button class="pri" data-act="newprod">＋ Neue Platte</button></div>
      ${S.pmulti ? `<div class="row mid" style="gap:8px;margin-top:8px"><span class="hint">Platten per Haken auswählen.</span><span class="sp"></span><button data-act="pall">Alle</button><button data-act="pnone">Keine</button><button class="danger" data-act="pdel" ${S.psel.size ? '' : 'disabled'}>🗑 ${S.psel.size} Platte${S.psel.size === 1 ? '' : 'n'} löschen</button></div>` : ''}
      <div class="hint" style="margin-top:4px">Hersteller › Platte › Dicken mit Rohgrößen › Farben. Beim Einlagern wählst du nur noch aus. Anlegen und ergänzen kann jeder${office ? '' : ', löschen nur das Büro'}.</div></div>
      ${keys.map((g) => `<div class="card"><h2 style="margin:0 0 4px">${esc(g)}</h2>${(groups.get(g) || []).sort((a, b) => a.name.localeCompare(b.name)).map(card).join('') || '<div class="hint">Noch keine Platte für diesen Hersteller.</div>'}</div>`).join('') || '<div class="card hint">Noch keine Platte angelegt.</div>'}`;
  };
  const logHTML = () => `<div class="card"><h2>Protokoll</h2><table class="t">${(logRows || []).map((r) => `<tr><td class="hint" style="width:150px">${fmtDateTime(r.ts)}</td><td style="width:130px">${esc(r.user)}</td><td>${esc(r.text)}</td></tr>`).join('') || '<tr><td class="hint">Noch keine Bewegungen.</td></tr>'}</table></div>`;

  // ---------- Ablauf ----------
  const reload = async () => { await load(); renderView(); };
  const renderView = () => {
    if (!el.querySelector('#wview')) { frame(''); }
    const v = el.querySelector('#wview');
    if (sub === 'rack') { const r = rackById(+args[1]); if (args[2] && !S.selPal && !S.hlDone) { S.selPal = +args[2]; S.hl = +args[2]; S.hlDone = true; } v.innerHTML = rackHTML(r); if (r) wireRack(r); if (S.scroll) { S.scroll = false; const pp = el.querySelector('#ppanel'); if (pp && pp.getBoundingClientRect().top > innerHeight * 0.6) pp.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
    else if (sub === 'list') v.innerHTML = listHTML();
    else if (sub === 'materials') v.innerHTML = matsHTML();
    else if (sub === 'log') v.innerHTML = logHTML();
    else { v.innerHTML = planHTML(); wirePlan(); }
    el.querySelector('#wres').innerHTML = resultsHTML();
  };
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'wedit') { S.edit = t.checked; S.selRack = null; renderView(); }
    else if (t.dataset.lsel) { const id = +t.dataset.lsel; t.checked ? S.lsel.add(id) : S.lsel.delete(id); renderView(); }
    else if ('lall' in t.dataset) { listRows().forEach(({ p }) => (t.checked ? S.lsel.add(p.id) : S.lsel.delete(p.id))); renderView(); }
    else if (t.dataset.psel) { const id = +t.dataset.psel; t.checked ? S.psel.add(id) : S.psel.delete(id); renderView(); }
  });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('input')) return;
    const go = e.target.closest('[data-go]'); if (go) { app.go('#/warehouse/rack/' + go.dataset.go); return; }
    const b = e.target.closest('button[data-act]'); if (!b || b.disabled || busy) return; const act = b.dataset.act; busy = true;
    try {
      const r = rackById(+args[1]); const p = D.pallets.find((x) => x.id === S.selPal);
      if (['hall', 'addrack', 'rot', 'lvadd', 'lvdel', 'lvall', 'racksave', 'rackdel'].includes(act)) await planClick(b);
      else if (act === 'store') await storeDialog(S.sel ? { rackId: r.id, level: S.sel.level, from: S.sel.a, to: S.sel.b } : { rackId: r.id, level: 0, from: 1, to: 1, open: true });
      else if (act === 'stackon' && p) await storeDialog({ rackId: p.rackId, level: p.level, from: p.from, to: p.to });
      else if (act === 'paledit' && p) await storeDialog({ rackId: p.rackId, level: p.level, from: p.from, to: p.to }, p, 'edit');
      else if (act === 'linedit' && p) await storeDialog({ rackId: p.rackId, level: p.level, from: p.from, to: p.to, onlyLine: +b.dataset.idx }, p, 'edit');
      else if (act === 'lineadd' && p) await storeDialog({ rackId: p.rackId, level: p.level, from: p.from, to: p.to, addLine: true }, p, 'edit');
      else if (act === 'palmove' && p) await storeDialog({ rackId: p.rackId, level: p.level, from: p.from, to: p.to }, p, 'move');
      else if (act === 'palclose') { S.selPal = null; S.hl = null; renderView(); }
      else if (act === 'paldel' && p) { if (await confirmBox(`${palName(p)} komplett aus dem Lager entfernen?`, 'Entfernen', 'Abbrechen', true)) { await del('/api/wh/pallets/' + p.id); S.selPal = null; await reload(); } }
      else if (act === 'take' && p) await takeDialog(p, p.lines.find((l) => l.id === +b.dataset.line));
      else if (act === 'multi') { S.multi = !S.multi; S.msel = new Set(); S.selPal = null; S.sel = null; renderView(); }
      else if (act === 'msall') { S.msel = new Set(palsOf(r.id).map((x) => x.id)); renderView(); }
      else if (act === 'msnone') { S.msel = new Set(); renderView(); }
      else if (act === 'mdel' || act === 'ldel') {
        const ids = act === 'mdel' ? [...S.msel] : [...new Set(listRows().map((x) => x.p.id).filter((id) => S.lsel.has(id)))];
        if (ids.length && await confirmBox(`${ids.length} Palette${ids.length === 1 ? '' : 'n'} mit allem Inhalt komplett aus dem Lager entfernen?`, 'Entfernen', 'Abbrechen', true)) {
          const res = await post('/api/wh/pallets/bulk-delete', { ids }); S.msel = new Set(); S.lsel = new Set(); S.selPal = null; S.multi = false; await reload(); app.toast(`${res.deleted} Palette${res.deleted === 1 ? '' : 'n'} entfernt`, 'ok');
        }
      }
      else if (act === 'pmulti') { S.pmulti = !S.pmulti; S.psel = new Set(); renderView(); }
      else if (act === 'pall') { S.psel = new Set(D.products.map((x) => x.id)); renderView(); }
      else if (act === 'pnone') { S.psel = new Set(); renderView(); }
      else if (act === 'pdel') {
        const ids = [...S.psel]; if (ids.length && await confirmBox(`${ids.length} Platte${ids.length === 1 ? '' : 'n'} mit allen Dicken und Farben löschen? Platten, von denen etwas im Lager liegt, bleiben erhalten.`, 'Löschen', 'Abbrechen', true)) {
          const res = await post('/api/wh/products/bulk-delete', { ids }); S.psel = new Set(); await reload();
          app.toast(res.kept.length ? `${res.deleted} gelöscht, ${res.kept.length} behalten (Bestand im Lager): ${res.kept.join(', ')}` : `${res.deleted} Platte${res.deleted === 1 ? '' : 'n'} gelöscht`, res.kept.length ? 'err' : 'ok');
        }
      }
      else if (act === 'newprod') await productDialog(null);
      else if (act === 'editprod') await productDialog(D.products.find((x) => x.id === +b.dataset.id));
      else if (act === 'mfrs') await mfrDialog();
      else if (act === 'delprod') { if (await confirmBox('Platte mit allen Dicken und Farben löschen?', 'Löschen', 'Abbrechen', true)) { await del('/api/wh/products/' + b.dataset.id); await reload(); } }
      else if (act === 'csv') {
        const rows = [['Material', 'Größe', 'Menge', 'Regal', 'Ebene', 'Träger von', 'Träger bis', 'Palette', 'Eingelagert']].concat(listRows().map(({ p: q2, l }) => [l.materialName, l.size, qty(l.qty), rackById(q2.rackId)?.name, q2.level + 1, q2.from, q2.to, palName(q2), new Date(q2.createdAt).toLocaleString('de-DE')]));
        dl('lagerbestand.csv', new Blob(['﻿' + rows.map((r2) => r2.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      }
    } catch (err) { app.toast(err.message, 'err'); } finally { busy = false; }
  });

  await load(); if (sub === 'log') logRows = await get('/api/wh/log?limit=200');
  frame(''); renderView();
  return {
    onEvent: async () => { if (document.querySelector('.overlay') || drag || S.sel?.down || busy) return; try { await load(); if (sub === 'log') logRows = await get('/api/wh/log?limit=200'); const ae = document.activeElement; if (ae && el.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && ae.id !== 'wq') return; renderView(); } catch { /* ignore */ } },
  };
}
