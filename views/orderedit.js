import { esc, num, isoDay } from '../lib/util.js?v=mxt383t6';
import { get, post, put } from '../lib/api.js?v=mxt383t6';
import { optimizeMaterial } from '../lib/optimizer.js?v=mxt383t6';
import { planHTML } from '../lib/planview.js?v=mxt383t6';
import { modal, confirmBox } from '../ui.js?v=mxt383t6';
import { bendSVG, openBendEditor, abwicklung, maßText, colorHex, lensText, seqText } from '../lib/bend.js?v=mxt383t6';
import { planSheets, sheetHTML } from '../lib/sheetplan.js?v=mxt383t6';

const blankMat = () => ({ materialId: null, name: '', kerf: 3, stocks: [{ len: '', qty: '', price: '' }], parts: [{ label: '', len: '', qty: '' }] });

export async function mount(el, args, app) {
  const isNew = !args[0] || args[0] === 'new';
  const id = isNew ? null : Number(args[0]);
  const preSite = isNew && args[1] && args[1] !== '0' ? Number(args[1]) : null; // #/edit/new/<Baustelle>/<Art>
  const preKind = isNew && ['profile', 'bend'].includes(args[2]) ? args[2] : null;
  const sitesList = (await get('/api/sites').catch(() => [])).filter((x) => x.id && (!x.closed || x.id === preSite));
  const office = !!app.user.isOffice; // Büro: Optimieren mit Resten; Tablet: nur Aufträge erfassen
  let masters = (await get('/api/materials')).filter((m) => m.active && m.kind !== 'facade');
  let o = { number: '', orderer: '', note: '', dueDate: '', coating: false, status: 'draft', data: { materials: [blankMat()] }, plan: null };
  if (id) {
    o = await get('/api/orders/' + id);
    const editable = (o.status === 'draft' && (o.createdBy === app.user.id || app.user.isOffice)) || (o.status === 'submitted' && app.user.isOffice);
    if (!editable) { app.go('#/order/' + id); return; }
    o.data ||= { materials: [blankMat()] }; o.data.materials ||= [];
    if (!o.data.materials.length) o.data.materials.push(blankMat());
    o.dueDate ||= '';
  }
  o.data.bends ||= [];
  if (preSite) { o.siteId = preSite; const st = sitesList.find((x) => x.id === preSite); if (st && !o.number) o.number = st.ref || ''; }
  const hasPrioParts = () => o.data.materials.some((m) => m.parts.some((p) => num(p.prio) > 0 && p.len !== '' && p.qty !== ''));
  const hasProf = () => o.data.materials.some((m) => m.parts.some((p) => p.len !== '' || p.qty !== '' || p.label !== ''));
  let kind = preKind || o.data.kind || (id ? (o.data.bends.length && hasProf() ? 'both' : o.data.bends.length ? 'bend' : 'profile') : null); // null = noch nicht gewählt
  let stale = !o.plan, busy = false, budget = 1500, prioTol = Number(localStorage.getItem('prioTol') ?? 3);
  const bendOpt = () => app.config.bend || { materials: [] };
  const bendCards = () => o.data.bends.map((b, i) => { const mt = bendOpt().materials.find((x) => x.name === b.material); const ab = abwicklung(b.pts, mt?.deduct90 || 0);
    return `<div class="bendcard" data-b="${i}"><div class="thumbbox">${bendSVG(b.pts, { w: 150, h: 96, color: b.color, side: b.side })}</div>
      <div style="flex:1;min-width:200px"><b style="font-size:16px">${esc(b.bez || 'Kantteil ' + (i + 1))}</b> <span class="hint">· Pos. ${i + 1}</span><div>${esc(b.material)} · RAL ${esc(b.color)} · <b>${esc(lensText(b))}</b> mm</div>
      <div class="hint">${esc(maßText(b.pts))} · Breite ${esc(b.abw ?? ab.ab)} mm · ${esc(seqText(b))}</div></div>
      <div class="row" style="gap:6px"><button class="big" data-act="bedit">✏️ Bearbeiten</button><button class="ghost" data-act="bdup">Kopie</button><button class="ghost danger" data-act="bdel">✕</button></div></div>`; }).join('');

  const matHTML = (m, mi) => `<div class="card" data-m="${mi}">
    <div class="row" style="margin-bottom:10px">
      <label class="f" style="flex:1;min-width:200px">Material${m.materialId ? ' (aus Stammdaten)' : ''}<input data-k="name" value="${esc(m.name)}" style="font-weight:600;font-size:16px" ${!office && m.materialId ? 'readonly' : ''}></label>
      ${office ? `<label class="f" style="width:110px">Schnittbreite<input data-k="kerf" inputmode="decimal" value="${esc(m.kerf)}"></label>` : ''}
      <button class="ghost danger" data-act="delm" ${o.data.materials.length < 2 ? 'disabled' : ''}>Material entfernen</button></div>
    <div class="cols">${office ? `<div><div class="hint" style="margin-bottom:4px">VERFÜGBARE ROHLÄNGEN</div>
      <table class="t edit"><tr><th>Länge</th><th>Bestand (leer = unbegrenzt)</th><th>Preis (optional)</th><th></th></tr>
      ${m.stocks.map((s, i) => `<tr data-list="stocks" data-i="${i}"><td><input data-f="len" inputmode="decimal" value="${esc(s.len)}"></td><td><input data-f="qty" inputmode="numeric" value="${esc(s.qty ?? '')}"></td><td><input data-f="price" inputmode="decimal" value="${esc(s.price ?? '')}"></td><td><button class="ghost danger" data-act="del">✕</button></td></tr>`).join('')}</table>
      <button class="ghost" data-act="adds">+ Rohlänge</button></div>` : ''}
    <div><div class="hint" style="margin-bottom:4px">BENÖTIGTE TEILE</div>
      <table class="t edit"><tr><th>Bezeichnung</th><th>Länge</th><th>Anzahl</th><th title="1 = höchste Priorität, je größer die Zahl desto niedriger; leer = keine">Prio</th><th></th></tr>
      ${m.parts.map((p, i) => `<tr data-list="parts" data-i="${i}"><td><input data-f="label" value="${esc(p.label)}"></td><td><input data-f="len" inputmode="decimal" value="${esc(p.len)}"></td><td><input data-f="qty" inputmode="numeric" value="${esc(p.qty)}"></td><td><input class="prio-in" data-f="prio" inputmode="numeric" placeholder="–" title="Priorität: 1 = höchste, größere Zahl = niedrigere Priorität, leer = keine" value="${esc(p.prio ?? '')}"></td><td><button class="ghost danger" data-act="del">✕</button></td></tr>`).join('')}</table>
      <button class="ghost" data-act="addp">+ Teil</button><button class="ghost" data-act="paste">Aus Text/Excel einfügen…</button></div></div></div>`;

  const chooseHTML = () => `<div class="row mid" style="margin-bottom:14px"><h1 style="font-size:22px">Neuer Auftrag</h1><span class="sp"></span><button data-act="back" class="ghost">Abbrechen</button></div>
    <h2 style="margin:6px 0 12px">Was soll gefertigt werden?</h2>
    <div class="row" style="gap:16px;align-items:stretch">
      <button class="kindtile" data-act="kind" data-kind="profile"><span class="kt1">Verschnitt / Zuschnitt</span><span class="kt2">Profile auf Länge schneiden – Material, Längen und Anzahl erfassen. Das Büro erstellt den Zuschnittplan.</span></button>
      <button class="kindtile" data-act="kind" data-kind="bend"><span class="kt1">Kantteile</span><span class="kt2">Abgekantete Blechteile – Form zeichnen, Maße, Material, RAL-Farbe, Länge und Stückzahl.</span></button></div>`;
  const draw = () => {
    if (!kind) { el.innerHTML = chooseHTML(); return; }
    const showProf = kind !== 'bend', showBend = kind !== 'profile';
    el.innerHTML = `<div class="row mid" style="margin-bottom:10px"><h1 style="font-size:22px">${id ? 'Auftrag bearbeiten' : kind === 'bend' ? 'Neuer Auftrag · Kantteile' : 'Neuer Auftrag · Zuschnitt'}</h1><span class="sp"></span>
      <button data-act="back" class="ghost">Abbrechen</button></div>
      ${o.rejectComment ? `<div class="warnbox"><b>Zurückgewiesen vom Büro:</b> ${esc(o.rejectComment)}</div>` : ''}
      <div class="card"><div class="row">
        <label class="f" style="flex:1;min-width:180px">Vorgangsnummer *<input id="number" value="${esc(o.number)}"></label>
        <label class="f" style="flex:1;min-width:180px">Besteller *<input id="orderer" value="${esc(o.orderer)}"></label>
        <label class="f" style="flex:1;min-width:180px">Baustelle<select id="siteId"><option value="">– ohne Baustelle –</option>${sitesList.map((x) => `<option value="${x.id}" ${o.siteId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label class="f" style="width:180px">Wunschtermin<input id="dueDate" type="date" value="${esc(o.dueDate)}" min="${isoDay()}"></label></div>
        <div class="row" style="margin-top:10px"><label class="f" style="flex:1;min-width:260px">Bemerkung<textarea id="note" rows="2">${esc(o.note)}</textarea></label>
        <label class="chk" style="padding-bottom:6px"><input type="checkbox" id="coating" ${o.coating ? 'checked' : ''}>🎨 Beschichtung in Farbe<span class="hint" style="margin-left:6px">(zusätzlicher Schritt vor „Abgeschlossen“)</span></label></div></div>
      ${showProf ? `<div id="mats">${o.data.materials.map(matHTML).join('')}</div>` : ''}
      ${showProf ? `<div class="row mid" style="margin-bottom:14px"><select id="addm" style="max-width:340px"><option value="">＋ Material hinzufügen …</option>
        ${masters.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}${office ? '<option value="free">Freies Material (manuell eingeben)</option>' : ''}</select>
        <button class="ghost" data-act="newmat">＋ Neues Material anlegen …</button>
        ${office ? `<span class="sp"></span><label class="chk"><input type="checkbox" id="userem" ${o.data.useRemnants !== false ? 'checked' : ''}>♻ Reststücke verwenden</label>
        <label class="f" style="flex-direction:row;align-items:center;gap:6px">Rechenzeit
        <select id="budget" style="width:auto"><option value="500">0,5 s</option><option value="1500">1,5 s</option><option value="5000">5 s</option></select></label>
        ${hasPrioParts() ? `<label class="f" style="flex-direction:row;align-items:center;gap:6px" title="Wie viel mehr Rohmaterial darf verbraucht werden, damit Teile mit Priorität gebündelt und zuerst geschnitten werden">Mehr Verschnitt für Prioritäten bis<select id="ptol" style="width:auto">${[0, 1, 2, 3, 5, 8, 10, 15, 25].map((v) => `<option value="${v}" ${v === prioTol ? 'selected' : ''}>${v} %</option>`).join('')}</select></label>` : ''}
        <button class="big" data-act="opt" id="optbtn">Optimieren</button>` : ''}</div>` : ''}
      ${showBend ? `<div class="card"><div class="row mid"><h3 style="margin:0">Kantteile (Blech)</h3><span class="sp"></span><button class="big" data-act="badd">＋ Kantteil zeichnen</button></div>
        <div id="bends">${o.data.bends.length ? bendCards() : '<div class="hint" style="margin-top:8px">Keine Kantteile. Mit „Kantteil zeichnen“ Form, Maße, Material und Farbe erfassen.</div>'}</div></div>
      ${office && o.data.bends.length ? `<div id="sheets">${sheetHTML(o.data.sheetPlan, esc)}</div>` : ''}` : ''}
      ${office && showProf ? `<div id="plan">${planBlock()}</div>` : showProf ? '<div class="info">Hier werden nur die benötigten Teile erfasst. Die Optimierung (Zuschnittplan, Reste) macht das Büro nach dem Einreichen.</div>' : ''}
      <div class="row" style="justify-content:flex-end;margin:10px 0 30px">
        <button class="big" data-act="save">Entwurf speichern</button>
        ${o.status === 'draft' ? '<button class="big pri" data-act="submit">Speichern &amp; einreichen</button>' : ''}</div>`;
    if (office && showProf) el.querySelector('#budget').value = String(budget);
    if (office && o.data.bends.length) calcSheets();
  };
  const planBlock = () => (o.plan ? (stale ? '<div class="warnbox">⚠ Eingaben wurden geändert – der Plan ist veraltet und wird beim Speichern neu berechnet.</div>' : '') + planHTML(o.plan)
    : '<div class="info">Noch kein Zuschnitt berechnet. „Optimieren“ drücken – oder beim Speichern wird automatisch gerechnet.</div>');
  const redrawPlan = () => { const pl = el.querySelector('#plan'); if (pl) pl.innerHTML = planBlock(); };

  const readTop = () => { for (const k of ['number', 'orderer', 'note', 'dueDate']) o[k] = el.querySelector('#' + k).value; o.coating = el.querySelector('#coating').checked; const sv = el.querySelector('#siteId'); if (sv) o.siteId = sv.value ? Number(sv.value) : null; };

  function toInput() {
    // Rohlängen aus den aktuellen Stammdaten übernehmen (Büro pflegt sie)
    o.data.materials.forEach((m) => { const ms = m.materialId && masters.find((x) => x.id === m.materialId); if (ms) { m.stocks = ms.stocks.map((s) => ({ len: s.len, qty: s.qty ?? '', price: s.price ?? '' })); m.kerf = ms.kerf; } });
    return o.data.materials.map((m) => ({
      materialId: m.materialId || null, name: m.name || 'Material', kerf: num(m.kerf) || 0,
      stocks: m.stocks.map((s) => ({ len: num(s.len), qty: num(s.qty), price: num(s.price) })).filter((s) => s.len > 0),
      parts: m.parts.map((p) => ({ label: (p.label || '').trim(), len: num(p.len), qty: num(p.qty), prio: num(p.prio) > 0 ? Math.floor(num(p.prio)) : null })).filter((p) => p.len > 0 && p.qty > 0),
    })).filter((m) => m.parts.length);
  }
  const calcSheets = (ms = 80) => { if (o.data.bends.length) o.data.sheetPlan = planSheets(o.data.bends, bendOpt(), ms); else delete o.data.sheetPlan; const sh = el.querySelector('#sheets'); if (sh) sh.innerHTML = sheetHTML(o.data.sheetPlan, esc); };
  async function optimize() {
    calcSheets();
    const inputs = toInput();
    if (!inputs.length) { o.plan = o.data.bends.length ? [] : o.plan; if (o.data.bends.length) { stale = false; redrawPlan(); return true; } app.toast('Bitte mindestens ein Teil mit Länge und Anzahl eintragen', 'err'); return false; }
    busy = true; const btn = el.querySelector('#optbtn'); btn.disabled = true; btn.textContent = 'Rechne …';
    if (o.data.useRemnants !== false) {
      const rems = await get('/api/remnants?forOrder=' + (o.id || id || 0));
      const norm = (t) => String(t || '').trim().toLowerCase();
      for (const m of inputs) {
        const minPart = Math.min(...m.parts.map((p) => p.len));
        const mine = rems.filter((r) => (r.materialId && m.materialId ? r.materialId === m.materialId : norm(r.materialName) === norm(m.name)) && r.len >= minPart)
          .sort((a, b) => b.len - a.len).slice(0, 60);
        mine.forEach((r) => m.stocks.push({ len: r.len, qty: 1, price: null, remId: r.id }));
      }
    }
    await new Promise((r) => setTimeout(r, 30));
    o.plan = inputs.map((m) => optimizeMaterial(m, Math.max(400, budget / inputs.length), { prioTol }));
    stale = false; busy = false; btn.disabled = false; btn.textContent = 'Optimieren'; redrawPlan();
    return true;
  }
  const planProblems = () => (o.plan || []).flatMap((m) => m.errors.map((e) => `${m.material}: ${e}`));

  async function save() {
    readTop();
    if (office && (stale || !o.plan)) { if (!(await optimize())) return null; }
    if (!office) {
      if (!toInput().length && !o.data.bends.length) { app.toast('Bitte mindestens ein Teil mit Länge und Anzahl eintragen', 'err'); return null; }
      o.plan = null; // Plan entsteht im Büro
    }
    if (office) calcSheets(300);
    if (kind && kind !== 'both') o.data.kind = kind;
    const body = { number: o.number, orderer: o.orderer, note: o.note, dueDate: o.dueDate || null, coating: o.coating, siteId: o.siteId || null, data: o.data, plan: o.plan };
    const r = id || o.id ? await put('/api/orders/' + (id || o.id), body) : await post('/api/orders', body);
    o.id = r.id; return r;
  }

  el.addEventListener('input', (e) => {
    const t = e.target;
    if (['number', 'orderer', 'note', 'dueDate', 'userem', 'siteId'].includes(t.id)) return;
    const card = t.closest('[data-m]'); if (!card) return;
    const m = o.data.materials[+card.dataset.m];
    if (t.dataset.k) m[t.dataset.k] = t.value;
    else { const tr = t.closest('tr'); m[tr.dataset.list][+tr.dataset.i][t.dataset.f] = t.value; }
    if (!stale && o.plan) { stale = true; redrawPlan(); }
  });
  el.addEventListener('change', (e) => {
    if (e.target.dataset.f === 'prio') { draw(); return; }
    if (e.target.id === 'budget') budget = +e.target.value;
    if (e.target.id === 'ptol') { prioTol = +e.target.value; localStorage.setItem('prioTol', String(prioTol)); if (o.plan) { stale = true; redrawPlan(); } }
    if (e.target.id === 'userem') { o.data.useRemnants = e.target.checked; if (o.plan && !stale) { stale = true; redrawPlan(); } }
    if (e.target.id === 'addm') {
      const v = e.target.value; if (!v) return; readTop();
      const first = o.data.materials.length === 1 && !o.data.materials[0].name && !o.data.materials[0].parts[0].len;
      const nm = v === 'free' ? blankMat() : (() => { const ms = masters.find((x) => x.id === +v); return { materialId: ms.id, name: ms.name, kerf: ms.kerf, stocks: ms.stocks.map((s) => ({ len: s.len, qty: s.qty ?? '', price: s.price ?? '' })), parts: [{ label: '', len: '', qty: '' }] }; })();
      if (first) o.data.materials[0] = nm; else o.data.materials.push(nm);
      stale = true; draw();
    }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b || busy) return;
    const act = b.dataset.act; const card = b.closest('[data-m]'); const m = card ? o.data.materials[+card.dataset.m] : null;
    if (['del', 'adds', 'addp', 'delm', 'paste'].includes(act)) readTop();
    try {
      switch (act) {
        case 'kind': kind = b.dataset.kind; o.data.kind = kind; draw(); return;
        case 'back': app.go(id ? '#/order/' + id : o.siteId ? '#/sites/' + o.siteId : '#/orders'); return;
        case 'newmat': {
          readTop(); let v = {};
          const r = await modal({ title: 'Neues Material anlegen', html: `<label class="f">Bezeichnung<input id="nm" placeholder="z. B. Alu 20×20"></label>
            <label class="f" style="margin-top:8px">Verfügbare Rohlängen in mm (mehrere mit Komma)<input id="nl" inputmode="decimal" placeholder="6000, 3000"></label>
            <label class="f" style="margin-top:8px;max-width:160px">Schnittbreite (mm)<input id="nk" inputmode="decimal" value="3"></label>
            <p class="hint">Das Material steht danach allen zur Verfügung. Das Büro kann es später ergänzen (Bestand, Preis).</p>`,
            buttons: [{ label: 'Abbrechen', value: false }, { label: 'Anlegen', value: true, cls: 'pri' }],
            onClose: (d) => { v = { name: d.querySelector('#nm').value, lens: d.querySelector('#nl').value, kerf: d.querySelector('#nk').value }; } });
          if (!r) return;
          const stocks = String(v.lens).split(/[,;\s]+/).map((x) => num(x)).filter((x) => x > 0).map((len) => ({ len, qty: null, price: null }));
          const created = await post('/api/materials', { name: v.name, kerf: num(v.kerf) || 0, stocks });
          masters = [...masters, created].sort((a, b) => a.name.localeCompare(b.name));
          const first = o.data.materials.length === 1 && !o.data.materials[0].name && !o.data.materials[0].parts[0].len;
          const nm = { materialId: created.id, name: created.name, kerf: created.kerf, stocks: created.stocks.map((x) => ({ len: x.len, qty: x.qty ?? '', price: x.price ?? '' })), parts: [{ label: '', len: '', qty: '' }] };
          if (first) o.data.materials[0] = nm; else o.data.materials.push(nm);
          stale = true; draw(); app.toast('Material angelegt', 'ok'); return;
        }
        case 'del': { const tr = b.closest('tr'); m[tr.dataset.list].splice(+tr.dataset.i, 1); if (!m[tr.dataset.list].length) m[tr.dataset.list].push(tr.dataset.list === 'parts' ? { label: '', len: '', qty: '' } : { len: '', qty: '', price: '' }); stale = true; draw(); return; }
        case 'adds': m.stocks.push({ len: '', qty: '', price: '' }); draw(); return;
        case 'addp': m.parts.push({ label: '', len: '', qty: '' }); draw(); return;
        case 'delm': o.data.materials.splice(+card.dataset.m, 1); stale = true; draw(); return;
        case 'paste': {
          let txt = '';
          const r = await modal({ title: 'Teile aus Text einfügen', html: `<p class="hint">Eine Zeile pro Teil: <code>Länge Anzahl Bezeichnung(optional)</code>, getrennt durch Leerzeichen, Tab oder Semikolon (z. B. aus Excel kopiert).</p><textarea id="pt" rows="8" style="font-family:monospace" placeholder="1200 4 Rahmen&#10;850;6&#10;430&#9;10&#9;Strebe"></textarea>`, buttons: [{ label: 'Abbrechen', value: false }, { label: 'Hinzufügen', value: true, cls: 'pri' }], onClose: (d) => { txt = d.querySelector('#pt').value; } });
          if (!r) return;
          m.parts = m.parts.filter((p) => p.len !== '' || p.qty !== '' || p.label !== '');
          txt.split(/\r?\n/).forEach((line) => { const c = line.trim().split(/[;\t]+|\s+/).filter((x) => x !== ''); if (c.length && num(c[0]) != null) m.parts.push({ len: num(c[0]), qty: c.length > 1 && num(c[1]) != null ? num(c[1]) : 1, label: c.slice(2).join(' ') }); });
          if (!m.parts.length) m.parts.push({ label: '', len: '', qty: '' });
          stale = true; draw(); return;
        }
        case 'badd': case 'bedit': case 'bdup': case 'bdel': {
          readTop(); const bi = +(b.closest('[data-b]')?.dataset.b ?? -1);
          if (act === 'bdel') { if (await confirmBox('Kantteil entfernen?', 'Entfernen', 'Abbrechen', true)) { o.data.bends.splice(bi, 1); stale = true; draw(); } return; }
          if (act === 'bdup') { o.data.bends.splice(bi + 1, 0, JSON.parse(JSON.stringify(o.data.bends[bi]))); draw(); return; }
          const last = o.data.bends[o.data.bends.length - 1];
          const base = act === 'bedit' ? o.data.bends[bi] : last ? { ...JSON.parse(JSON.stringify(last)), pts: [], bez: '', qty: 1, lengths: undefined, abwManual: null } : null;
          const res = await openBendEditor(app, base, { title: act === 'bedit' ? 'Kantteil bearbeiten' : 'Neues Kantteil' });
          if (res) { res.id ||= 'b' + Date.now().toString(36); if (act === 'bedit') o.data.bends[bi] = res; else o.data.bends.push(res); stale = true; draw(); }
          return;
        }
        case 'opt': readTop(); await optimize(); return;
        case 'save': { const r = await save(); if (r) { app.toast('Entwurf gespeichert', 'ok'); app.go('#/order/' + r.id); } return; }
        case 'submit': {
          const r = await save(); if (!r) return;
          const probs = office ? planProblems() : [];
          if (probs.length) { app.toast('Einreichen nicht möglich: ' + probs[0], 'err'); return; }
          if (!(await confirmBox(`Auftrag „${o.number}“ jetzt an das Büro einreichen?`, 'Einreichen'))) { app.go('#/order/' + r.id); return; }
          try { await post(`/api/orders/${r.id}/action`, { action: 'submit' }); } catch (err) { if (err.code === 'remnant') stale = true; throw err; }
          app.toast('Auftrag eingereicht – das Büro wurde benachrichtigt', 'ok'); app.go('#/order/' + r.id); return;
        }
      }
    } catch (err) { busy = false; app.toast(err.message, 'err'); const bb = el.querySelector('#optbtn'); if (bb) { bb.disabled = false; bb.textContent = 'Optimieren'; } }
  });
  draw();
}
