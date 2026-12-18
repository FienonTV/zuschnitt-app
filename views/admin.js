import { esc, fmtDateTime, isoDay, num } from '../lib/util.js?v=mxt383t6';
import { get, post, put, del, session } from '../lib/api.js?v=mxt383t6';
import { VARIABLES, SAMPLE_VARS, previewHTML, toZPL } from '../lib/label.js?v=mxt383t6';
import { printZpl } from '../lib/printer.js?v=mxt383t6';
import { modal, confirmBox, dl } from '../ui.js?v=mxt383t6';
import { LOGO } from '../lib/assets.js?v=mxt383t6';

const TABS = [['materials', 'Materialien'], ['remnants', 'Reste'], ['prodmode', 'Produktion'], ['blech', 'Blech'], ['users', 'Mitarbeiter'], ['labels', 'Etiketten'], ['times', 'Zeiten'], ['settings', 'Mail &amp; Firma'], ['sim', 'Drucker-Simulator']];

export async function mount(el, args, app) {
  const tab = args[0] || 'materials';
  const head = `<h1 style="font-size:22px;margin-bottom:10px">Büro</h1><div class="chips">${TABS.map(([id, l]) => `<a class="fchip ${id === tab ? 'on' : ''}" href="#/admin/${id}">${l}</a>`).join('')}</div><div id="tab"></div>`;
  el.innerHTML = head;
  const box = el.querySelector('#tab'); box.innerHTML = '<div class="loading">Lade …</div>';
  const fn = { materials, remnants, prodmode, blech, users, labels, times, settings, sim }[tab] || materials;
  return (await fn(box, app)) || null;
}

// ---------------- Mitarbeiter ----------------
async function users(box, app) {
  let list = await get('/api/users');
  const row = (u) => `<tr data-id="${u.id ?? ''}"><td><input data-f="name" value="${esc(u.name)}" placeholder="Name"></td>
    <td style="width:110px"><input data-f="pin" value="${esc(u.pin)}" maxlength="5" inputmode="numeric" placeholder="5 Ziffern"></td>
    <td><label class="chk"><input type="checkbox" data-f="isCapture" ${u.isCapture ? 'checked' : ''}>Erfassung</label></td>
    <td><label class="chk"><input type="checkbox" data-f="isProduction" ${u.isProduction ? 'checked' : ''}>Produktion</label></td>
    <td><label class="chk"><input type="checkbox" data-f="isOffice" ${u.isOffice ? 'checked' : ''}>Büro/Admin</label></td>
    <td><label class="chk"><input type="checkbox" data-f="active" ${u.active !== false ? 'checked' : ''}>aktiv</label></td>
    <td><button class="pri" data-act="save">Speichern</button></td></tr>`;
  const draw = () => {
    box.innerHTML = `<div class="card"><h2>Mitarbeiter &amp; PINs</h2><p class="hint">Jeder Mitarbeiter meldet sich mit seiner eigenen 5-stelligen PIN an. Die Zeiterfassung läuft automatisch auf diesen Namen.</p>
      <table class="t edit">${list.map(row).join('')}${row({ name: '', pin: '', isCapture: true, active: true })}</table></div>`;
  };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act=save]'); if (!b) return;
    const tr = b.closest('tr'); const g = (f) => tr.querySelector(`[data-f=${f}]`);
    const body = { name: g('name').value, pin: g('pin').value, isCapture: g('isCapture').checked, isProduction: g('isProduction').checked, isOffice: g('isOffice').checked, active: g('active').checked };
    try {
      if (tr.dataset.id) await put('/api/users/' + tr.dataset.id, body); else await post('/api/users', body);
      list = await get('/api/users'); draw(); app.toast('Gespeichert', 'ok');
    } catch (err) { app.toast(err.message, 'err'); }
  });
  draw();
}

// ---------------- Materialien ----------------
async function materials(outer, app) {
  const box = document.createElement('div'), fbox = document.createElement('div'); outer.append(box, fbox); facadeMaterials(fbox, app);
  const fetchList = async () => (await get('/api/materials')).filter((m) => m.kind !== 'facade');
  let list = await fetchList();
  const card = (m) => `<div class="card" data-id="${m.id ?? ''}"><div class="row">
    <label class="f" style="flex:1;min-width:200px">Material<input data-k="name" value="${esc(m.name)}" style="font-weight:600"></label>
    <label class="f" style="width:110px">Schnittbreite<input data-k="kerf" inputmode="decimal" value="${esc(m.kerf)}"></label>
    <label class="chk"><input type="checkbox" data-k="active" ${m.active !== false ? 'checked' : ''}>aktiv</label></div>
    <table class="t edit" style="margin-top:6px"><tr><th>Rohlänge</th><th>Bestand (leer = unbegrenzt)</th><th>Preis/Stück (optional)</th><th></th></tr>
    ${m.stocks.map((s, i) => `<tr data-i="${i}"><td><input data-f="len" inputmode="decimal" value="${esc(s.len)}"></td><td><input data-f="qty" inputmode="numeric" value="${esc(s.qty ?? '')}"></td><td><input data-f="price" inputmode="decimal" value="${esc(s.price ?? '')}"></td><td><button class="ghost danger" data-act="dels">✕</button></td></tr>`).join('')}</table>
    <div class="toolbar"><button class="ghost" data-act="adds">+ Rohlänge</button><span class="sp"></span>${m.id ? '<button class="danger" data-act="delete">Löschen</button>' : ''}<button class="pri" data-act="save">Speichern</button></div></div>`;
  const blank = () => ({ name: '', kerf: 3, stocks: [{ len: '', qty: '', price: '' }], active: true });
  let fresh = blank();
  const draw = () => { box.innerHTML = `<div class="info">Hier pflegt das Büro die Materialien mit ihren verfügbaren Rohlängen. Bei der Auftragserfassung werden sie ausgewählt.</div>${list.map(card).join('')}<h2 style="margin:16px 0 6px">Neues Material</h2>${card(fresh)}`; };
  const find = (c) => (c.dataset.id ? list.find((m) => m.id === +c.dataset.id) : fresh);
  const sync = (c) => { const m = find(c); c.querySelectorAll('[data-k]').forEach((i) => { m[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; }); c.querySelectorAll('tr[data-i]').forEach((tr) => { const s = m.stocks[+tr.dataset.i]; tr.querySelectorAll('[data-f]').forEach((i) => { s[i.dataset.f] = i.value; }); }); return m; };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return; const c = b.closest('.card'); const m = sync(c);
    try {
      if (b.dataset.act === 'adds') { m.stocks.push({ len: '', qty: '', price: '' }); draw(); }
      else if (b.dataset.act === 'dels') { m.stocks.splice(+b.closest('tr').dataset.i, 1); draw(); }
      else if (b.dataset.act === 'delete') { if (await confirmBox(`Material „${m.name}“ löschen? (Bestehende Aufträge behalten ihre Daten.)`, 'Löschen', 'Abbrechen', true)) { await del('/api/materials/' + m.id); list = await fetchList(); draw(); } }
      else if (b.dataset.act === 'save') {
        const body = { name: m.name, kerf: num(m.kerf) || 0, active: m.active !== false, stocks: m.stocks.map((s) => ({ len: num(s.len), qty: num(s.qty), price: num(s.price) })).filter((s) => s.len > 0) };
        if (m.id) await put('/api/materials/' + m.id, body); else { await post('/api/materials', body); fresh = blank(); }
        list = await fetchList(); draw(); app.toast('Gespeichert', 'ok');
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });
  draw();
}

// ---------------- Produktionsmodus ----------------
async function prodmode(box, app) {
  const s = await get('/api/settings');
  box.innerHTML = `<div class="card"><h2>Modus für die Produktions-Tablets</h2>
    <label class="card" style="display:block;cursor:pointer"><input type="radio" name="pm" value="1" ${s.prod_mode !== '2' ? 'checked' : ''}> <b>Modus 1 – Liste</b>
      <div class="hint">Alle Zuschnittpläne als Liste. Pro Rohstück abhaken; Etiketten werden je Rohstück (bzw. je Teil des Rohstücks) gedruckt.</div></label>
    <label class="card" style="display:block;cursor:pointer"><input type="radio" name="pm" value="2" ${s.prod_mode === '2' ? 'checked' : ''}> <b>Modus 2 – Geführter Ablauf</b>
      <div class="hint">Das Tablet zeigt oben das aktuelle Rohstück mit Einteilung, unten das nächste Teil. Tippen = Teil fertig, Etikett wird gedruckt, danach kommt automatisch das nächste Teil. Fertige Teile werden oben farbig markiert.</div></label>
    <h2 style="margin-top:14px">Reste</h2>
    <label class="f" style="max-width:360px">Mindestlänge für ein Restlager-Stück (mm)<input id="rmin" inputmode="numeric" value="${esc(s.remnant_min || '300')}"></label>
    <div class="hint">Beim Beenden der Produktion werden Verschnitt-Stücke ab dieser Länge automatisch ins Restlager gebucht. Kürzere gelten als Abfall.</div>
    <div class="toolbar"><button class="pri" id="save">Speichern</button></div></div>`;
  box.querySelector('#save').onclick = async () => {
    try { await put('/api/settings', { prod_mode: box.querySelector('input[name=pm]:checked').value, remnant_min: box.querySelector('#rmin').value }); app.toast('Gespeichert – gilt beim nächsten Öffnen eines Auftrags auf dem Tablet', 'ok'); }
    catch (e) { app.toast(e.message, 'err'); }
  };
}

// ---------------- Blech (Kantteile) ----------------
async function blech(box, app) {
  const s = await get('/api/settings'); const pj = (v, d) => { try { return JSON.parse(v); } catch { return d; } };
  const cfg = await get('/api/config'); const o = cfg.bend;
  box.innerHTML = `<div class="card"><h2>Blech &amp; Kantteile</h2>
    <p class="hint">Auswahllisten für die Kantteil-Erfassung auf dem Tablet. Das Tablet kann zusätzlich neue Einträge anlegen, die hier erscheinen.</p>
    <label class="f">Materialien – eine Zeile je Material: <code>Bezeichnung; Stärke mm; Biegeabzug je 90° mm; Tafellänge; Tafelbreite</code> (Tafelgröße optional, Standard 3000; 1500)
      <textarea id="bm" rows="7" style="font-family:monospace">${esc(o.materials.map((m) => `${m.name}; ${m.thickness}; ${m.deduct90}; ${m.sheetL || 3000}; ${m.sheetW || 1500}`).join('\n'))}</textarea></label>
    <div class="hint">Biegeabzug: Wie viel mm von der Summe der Schenkel je 90°-Biegung abgezogen werden (ca. 1,6–2 × Blechstärke). Daraus wird die Abwicklung (Zuschnittbreite) berechnet.</div>
    <label class="f" style="margin-top:10px">Farben (RAL), mit Komma getrennt<input id="bc" value="${esc(o.colors.join(', '))}"></label>
    <label class="f" style="margin-top:10px">Teil-Längen in mm, mit Komma getrennt<input id="bl" value="${esc(o.lengths.join(', '))}"></label>
    <div class="toolbar"><button class="pri" id="save">Speichern</button></div></div>`;
  box.querySelector('#save').onclick = async () => {
    const mats = box.querySelector('#bm').value.split(/\n+/).map((l) => l.split(';').map((x) => x.trim())).filter((a) => a[0]).map((a) => ({ name: a[0], thickness: num(a[1]) || 1, deduct90: num(a[2]) ?? Math.round((num(a[1]) || 1) * 1.8 * 100) / 100, sheetL: num(a[3]) || 3000, sheetW: num(a[4]) || 1500 }));
    const cols = box.querySelector('#bc').value.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    const lens = box.querySelector('#bl').value.split(/[,;\s]+/).map((x) => num(x)).filter((x) => x > 0);
    try { await put('/api/settings', { bend_materials: JSON.stringify(mats), bend_colors: JSON.stringify(cols), bend_lengths: JSON.stringify(lens) }); app.toast('Gespeichert', 'ok'); }
    catch (e) { app.toast(e.message, 'err'); }
  };
}

// ---------------- Restlager ----------------
async function remnants(box, app) {
  let mats = [], list = [], matSel = '', showUsed = false;
  const load = async () => { list = await get('/api/remnants?all=1'); draw(); };
  const stat = (r) => (r.status === 'available' ? '<span class="tag done">verfügbar</span>' : r.status === 'reserved' ? `<span class="tag in_production" title="für Auftrag reserviert">reserviert: ${esc(r.reservedOrderNumber || '#' + r.reservedOrderId)}</span>` : `<span class="tag">verbraucht${r.usedOrderNumber ? ': ' + esc(r.usedOrderNumber) : ''}</span>`);
  const draw = () => {
    const rows = list.filter((r) => (!matSel || String(r.materialId) === matSel || (matSel === 'none' && !r.materialId)) && (showUsed || r.status !== 'used'));
    const groups = new Map(); rows.forEach((r) => { (groups.get(r.materialName) || groups.set(r.materialName, []).get(r.materialName)).push(r); });
    box.innerHTML = `<div class="info">Restlager: Verschnitt-Stücke aus abgeschlossenen Aufträgen. Beim Optimieren (Büro) werden sie automatisch mit verplant; mit Freigabe des Auftrags werden sie dafür <b>reserviert</b>.</div>
      <div class="card"><div class="row mid"><label class="f" style="min-width:220px">Material<select id="msel"><option value="">Alle Materialien</option>${mats.map((m) => `<option value="${m.id}" ${String(m.id) === matSel ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
        <label class="chk"><input type="checkbox" id="used" ${showUsed ? 'checked' : ''}>verbrauchte anzeigen</label><span class="sp"></span><button class="pri" data-act="add">＋ Rest anlegen</button></div></div>
      ${[...groups.entries()].map(([name, rs]) => `<div class="card"><h2>${esc(name)} <span class="hint">· ${rs.filter((r) => r.status !== 'used').length} Stück, ${rs.filter((r) => r.status !== 'used').reduce((a, r) => a + r.len, 0)} mm gesamt</span></h2>
        <table class="t"><tr><th>Nr.</th><th>Länge (mm)</th><th>Status</th><th>Herkunft</th><th>Bemerkung</th><th></th></tr>
        ${rs.map((r) => `<tr data-id="${r.id}"><td>R${r.id}</td><td><b>${r.len}</b></td><td>${stat(r)}</td><td class="hint">${esc(r.sourceLabel)}</td><td class="hint">${esc(r.note)}</td>
          <td style="white-space:nowrap"><button class="ghost" data-act="edit">✎ Ändern</button><button class="ghost danger" data-act="del">Entfernen</button></td></tr>`).join('')}</table></div>`).join('') || '<div class="hint" style="padding:10px">Keine Reste vorhanden.</div>'}`;
  };
  const form = async (r) => {
    let v = {};
    const ok = await modal({ title: r ? `Rest R${r.id} ändern` : 'Rest anlegen',
      html: `${r ? '' : `<label class="f">Material<select id="fm">${mats.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label>`}
        <div class="row" style="margin-top:8px"><label class="f" style="width:150px">Länge (mm)<input id="fl" inputmode="decimal" value="${r ? esc(r.len) : ''}"></label>
        ${r ? '' : '<label class="f" style="width:110px">Anzahl<input id="fc" inputmode="numeric" value="1"></label>'}</div>
        <label class="f" style="margin-top:8px">Bemerkung<input id="fn" value="${r ? esc(r.note) : ''}"></label>
        ${r ? `<label class="f" style="margin-top:8px;max-width:240px">Status<select id="fs"><option value="available" ${r.status !== 'used' ? 'selected' : ''}>verfügbar</option><option value="used" ${r.status === 'used' ? 'selected' : ''}>verbraucht</option></select></label>` : ''}`,
      buttons: [{ label: 'Abbrechen', value: false }, { label: 'Speichern', value: true, cls: 'pri' }],
      onClose: (d) => { const g = (i) => d.querySelector('#' + i); v = { materialId: g('fm')?.value, len: num(g('fl').value), count: num(g('fc')?.value) || 1, note: g('fn').value, status: g('fs')?.value }; } });
    return ok ? v : null;
  };
  const guarded = async (fn) => {
    try { await fn(false); } catch (e) {
      if (e.code === 'reserved' && await confirmBox(e.message + '\n\nTrotzdem fortfahren?', 'Ja, Auftrag zurückgeben', 'Abbrechen', true)) await fn(true); else if (e.code !== 'reserved') throw e;
    }
  };
  box.addEventListener('change', (e) => { if (e.target.id === 'msel') { matSel = e.target.value; draw(); } if (e.target.id === 'used') { showUsed = e.target.checked; draw(); } });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return; const id = b.closest('tr')?.dataset.id; const r = id && list.find((x) => x.id === +id);
    try {
      if (b.dataset.act === 'add') { const v = await form(null); if (v) { await post('/api/remnants', { materialId: v.materialId, len: v.len, count: v.count, note: v.note }); await load(); app.toast('Rest angelegt', 'ok'); } }
      if (b.dataset.act === 'edit') { const v = await form(r); if (v) { await guarded((f) => put(`/api/remnants/${r.id}${f ? '?force=1' : ''}`, { len: v.len, note: v.note, status: v.status })); await load(); app.toast('Gespeichert', 'ok'); } }
      if (b.dataset.act === 'del') { if (await confirmBox(`Rest R${r.id} (${r.len} mm ${r.materialName}) entfernen?`, 'Entfernen', 'Abbrechen', true)) { await guarded((f) => del(`/api/remnants/${r.id}${f ? '?force=1' : ''}`)); await load(); } }
    } catch (err) { app.toast(err.message, 'err'); }
  });
  [mats, list] = await Promise.all([get('/api/materials').then((l) => l.filter((m) => m.kind !== 'facade')), get('/api/remnants?all=1')]); draw();
}

// ---------------- Zeiten ----------------
async function times(box, app) {
  const from = new Date(); from.setDate(1);
  box.innerHTML = `<div class="card"><h2>Zeiterfassung exportieren</h2><p class="hint">Alle erfassten Arbeitszeiten je Auftrag und Mitarbeiter als CSV (für Excel / Nachkalkulation). Einzelne Aufträge: im Auftrag auf „Bericht“.</p>
    <div class="row"><label class="f">Von<input type="date" id="from" value="${isoDay(from)}"></label><label class="f">Bis<input type="date" id="to" value="${isoDay()}"></label>
    <button class="pri" id="csv">CSV herunterladen</button></div></div>`;
  box.querySelector('#csv').onclick = async () => {
    try {
      const r = await fetch(`${session.base}/api/time.csv?from=${box.querySelector('#from').value}&to=${box.querySelector('#to').value}`, { headers: { authorization: 'Bearer ' + session.token } });
      if (!r.ok) throw new Error('Export fehlgeschlagen'); dl('zeiten.csv', await r.blob());
    } catch (e) { app.toast(e.message, 'err'); }
  };
}

// ---------------- Mail & Firma ----------------
async function settings(box, app) {
  const [s, ob] = await Promise.all([get('/api/settings'), get('/api/outbox')]); let outbox = ob;
  const draw = () => {
    box.innerHTML = `<div class="card"><h2>Firma</h2><div class="row"><label class="f" style="flex:1;min-width:220px">Name in der Kopfzeile<input id="app_name" value="${esc(s.app_name)}" placeholder="Zuschnitt"></label>
      <div><div class="hint">Logo für Ausdrucke</div><div class="logo" style="width:150px"><img src="${app.config.logo || LOGO}"></div></div>
      <div><input type="file" id="logo" accept="image/*" hidden><button id="logobtn">Logo wählen …</button>${app.config.logo ? '<button class="ghost danger" id="logodel">entfernen</button>' : ''}</div></div></div>
    <div class="card"><h2>E-Mail-Benachrichtigungen</h2>
      <label class="f">Empfänger (mehrere mit Komma trennen)<input id="notify_emails" value="${esc(s.notify_emails)}" placeholder="buero@firma.de, chef@firma.de"></label>
      <div class="row" style="margin-top:8px"><label class="chk"><input type="checkbox" id="notify_on_submit" ${s.notify_on_submit !== '0' ? 'checked' : ''}>Mail bei neu eingereichtem Auftrag</label>
        <label class="chk"><input type="checkbox" id="notify_on_done" ${s.notify_on_done !== '0' ? 'checked' : ''}>Mail bei abgeschlossenem Auftrag (mit Zusammenfassung)</label></div>
      <h3 style="margin:14px 0 6px;font-size:14px">Mailserver (SMTP)</h3>
      ${s.smtp_env ? '<div class="info">Der Mailserver ist über Umgebungsvariablen des Servers konfiguriert.</div>' : ''}
      <div class="row" style="margin-bottom:8px"><label class="f" style="flex:1;min-width:260px">Resend-API-Schlüssel (empfohlen für die Cloud-Version; ersetzt SMTP) ${s.resend_key_set ? '(gespeichert – leer lassen = unverändert)' : ''}<input id="resend_key" type="password" autocomplete="new-password" placeholder="re_…"></label></div>
      <div class="row"><label class="f" style="flex:2;min-width:200px">SMTP-Server (Alternative)<input id="smtp_host" value="${esc(s.smtp_host)}" placeholder="smtp.beispiel.de"></label>
        <label class="f" style="width:100px">Port<input id="smtp_port" value="${esc(s.smtp_port || '587')}"></label>
        <label class="chk" style="padding-bottom:6px"><input type="checkbox" id="smtp_secure" ${s.smtp_secure === '1' ? 'checked' : ''}>SSL (Port 465)</label></div>
      <div class="row" style="margin-top:8px"><label class="f" style="flex:1;min-width:180px">Benutzer<input id="smtp_user" value="${esc(s.smtp_user)}" autocomplete="off"></label>
        <label class="f" style="flex:1;min-width:180px">Passwort ${s.smtp_pass_set ? '(gespeichert – leer lassen = unverändert)' : ''}<input id="smtp_pass" type="password" autocomplete="new-password"></label>
        <label class="f" style="flex:1;min-width:180px">Absender<input id="smtp_from" value="${esc(s.smtp_from)}" placeholder="zuschnitt@firma.de"></label></div>
      <div class="toolbar"><button class="pri" id="save">Speichern</button><button id="test">Testmail senden</button></div></div>
    <div class="card"><h2>Mail-Protokoll</h2><table class="t">${outbox.map((m) => `<tr><td class="hint" style="width:130px">${fmtDateTime(m.ts)}</td><td>${esc(m.to_addr)}</td><td>${esc(m.subject)}</td><td><span class="tag ${m.status === 'gesendet' ? 'done' : m.status === 'Fehler' ? 'submitted' : ''}">${esc(m.status)}</span>${m.error ? `<div class="hint">${esc(m.error)}</div>` : ''}</td></tr>`).join('') || '<tr><td class="hint">Noch keine Mails.</td></tr>'}</table>
      <div class="hint">Status „nicht konfiguriert“: Mail wurde nur protokolliert, weil noch kein Mailserver eingetragen ist.</div></div>`;
  };
  const collect = () => { const v = (id) => box.querySelector('#' + id); return { app_name: v('app_name').value, notify_emails: v('notify_emails').value, notify_on_submit: v('notify_on_submit').checked ? '1' : '0', notify_on_done: v('notify_on_done').checked ? '1' : '0', smtp_host: v('smtp_host').value, smtp_port: v('smtp_port').value, smtp_secure: v('smtp_secure').checked ? '1' : '0', smtp_user: v('smtp_user').value, smtp_pass: v('smtp_pass').value, smtp_from: v('smtp_from').value, resend_key: v('resend_key').value }; };
  const saveAll = async () => { await put('/api/settings', collect()); Object.assign(s, await get('/api/settings')); };
  const setLogo = async (data) => { await put('/api/settings', { logo: data }); app.config = await get('/api/config'); app.refreshNav(); draw(); };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.id === 'save') { await saveAll(); app.config = await get('/api/config'); app.refreshNav(); app.toast('Gespeichert', 'ok'); }
      if (b.id === 'test') { await saveAll(); const r = await post('/api/settings/test-mail', {}); app.toast(r.status === 'gesendet' ? 'Testmail gesendet' : `Testmail: ${r.status}${r.error ? ' – ' + r.error : ''}`, r.status === 'gesendet' ? 'ok' : 'err'); outbox = await get('/api/outbox'); draw(); }
      if (b.id === 'logobtn') box.querySelector('#logo').click();
      if (b.id === 'logodel') await setLogo('');
    } catch (err) { app.toast(err.message, 'err'); }
  });
  box.addEventListener('change', (e) => {
    if (e.target.id !== 'logo' || !e.target.files[0]) return;
    const img = new Image(); const url = URL.createObjectURL(e.target.files[0]);
    img.onload = async () => {
      const k = Math.min(1, 400 / img.width); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      try { await setLogo(c.toDataURL('image/png')); app.toast('Logo gespeichert', 'ok'); } catch (err) { app.toast(err.message, 'err'); }
    };
    img.src = url;
  });
  draw();
}

// ---------------- Drucker-Simulator ----------------
async function sim(box) {
  const draw = async () => {
    const list = await get('/api/dev/prints');
    box.innerHTML = `<div class="card"><div class="row mid"><h2>Drucker-Simulator</h2><span class="sp"></span><button data-act="clear">Leeren</button></div>
      <p class="hint">Hier erscheinen Etiketten, die ein Tablet im Simulationsmodus „gedruckt“ hat (Vorschau schematisch; gedruckt wird das ZPL darunter).</p>
      <div class="simlist">${list.map((p) => `<div class="simitem"><div class="hint">${fmtDateTime(p.ts)} · ${esc(p.user)}</div>${p.preview ? previewHTML(p.preview.template, p.preview.vars, 4) : ''}<details><summary class="hint">ZPL</summary><div class="zpl">${esc(p.zpl)}</div></details></div>`).join('') || '<p class="hint">Noch nichts gedruckt.</p>'}</div></div>`;
  };
  box.addEventListener('click', async (e) => { if (e.target.closest('[data-act=clear]')) { await del('/api/dev/prints'); draw(); } });
  await draw();
  return { onEvent: (m) => { if (m.type === 'sim') draw().catch(() => {}); } };
}

// ---------------- Etiketten-Designer ----------------
async function labels(box, app) {
  let list = await get('/api/labels'); let cur = null; let sel = -1; const S = 7;
  const fresh = () => ({ id: null, name: 'Neue Vorlage', template: { scope: 'part', width_mm: 70, height_mm: 40, dpi: 203, darkness: 20, elements: [{ type: 'text', x: 3, y: 3, w: 60, size: 5, bold: true, text: '{{auftrag.nummer}}' }] } });
  const pick = (id) => { const l = list.find((x) => x.id === id); cur = l ? JSON.parse(JSON.stringify(l)) : fresh(); sel = -1; };
  pick(list[0]?.id);
  const T = () => cur.template;
  const fld = (label, key, val, w = 90, attrs = '') => `<label class="f" style="width:${w}px">${label}<input data-ek="${key}" value="${esc(val ?? '')}" ${attrs}></label>`;
  const editor = () => {
    const e = T().elements[sel]; if (!e) return '<p class="hint">Element auf dem Etikett anklicken oder unten hinzufügen. Verschieben per Ziehen.</p>';
    const varSel = `<select data-var style="width:auto"><option value="">＋ Variable einfügen</option>${VARIABLES.map(([k, l]) => `<option value="${k}">${esc(l)} {{${k}}}</option>`).join('')}</select>`;
    let h = `<div class="row">${fld('X (mm)', 'x', e.x, 80)}${fld('Y (mm)', 'y', e.y, 80)}`;
    if (e.type === 'text') h += `${fld('Breite (mm, 0=frei)', 'w', e.w, 130)}${fld('Schrifthöhe (mm)', 'size', e.size, 120)}${fld('Zeilen', 'lines', e.lines || 1, 70)}
      <label class="f" style="width:100px">Ausrichtung<select data-ek="align"><option value="L" ${e.align !== 'C' && e.align !== 'R' ? 'selected' : ''}>links</option><option value="C" ${e.align === 'C' ? 'selected' : ''}>mittig</option><option value="R" ${e.align === 'R' ? 'selected' : ''}>rechts</option></select></label>
      <label class="chk"><input type="checkbox" data-ek="bold" ${e.bold ? 'checked' : ''}>fett</label></div>
      <label class="f" style="margin-top:8px">Text (Variablen: {{…}})<input data-ek="text" value="${esc(e.text)}"></label><div style="margin-top:6px">${varSel}</div>`;
    else if (e.type === 'qr') h += `${fld('Größe (mm)', 'size', e.size, 100)}</div><label class="f" style="margin-top:8px">QR-Inhalt<input data-ek="data" value="${esc(e.data)}"></label><div style="margin-top:6px">${varSel}</div>`;
    else if (e.type === 'barcode') h += `${fld('Höhe (mm)', 'h', e.h, 90)}${fld('Strichbreite (Punkte)', 'module', e.module || 2, 130)}</div><label class="f" style="margin-top:8px">Barcode-Inhalt (Code 128)<input data-ek="data" value="${esc(e.data)}"></label><div style="margin-top:6px">${varSel}</div>`;
    else h += `${fld('Breite (mm)', 'w', e.w, 90)}${fld('Höhe (mm)', 'h', e.h, 90)}${fld('Linie (mm)', 'border', e.border, 90)}</div>`;
    return h + `<div class="toolbar"><button data-act="dup">Duplizieren</button><button data-act="up">↑ nach vorn</button><button data-act="down">↓ nach hinten</button><button class="danger" data-act="rm">Element löschen</button></div>`;
  };
  const draw = () => {
    const t = T();
    box.innerHTML = `<div class="card"><div class="row">
      <label class="f" style="min-width:240px">Vorlage<select id="pick"><option value="">— Neue Vorlage —</option>${list.map((l) => `<option value="${l.id}" ${l.id === cur.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      ${fld('Name', 'name', cur.name, 220).replace('data-ek="name"', 'id="lname"')}
      ${fld('Breite (mm)', 'width_mm', t.width_mm, 90, 'data-t="1"')}${fld('Höhe (mm)', 'height_mm', t.height_mm, 90, 'data-t="1"')}
      <label class="f" style="width:100px">Auflösung<select data-t="1" data-ek="dpi"><option value="203" ${t.dpi !== 300 ? 'selected' : ''}>203 dpi</option><option value="300" ${t.dpi === 300 ? 'selected' : ''}>300 dpi</option></select></label>
      ${fld('Dunkelheit (−30…30)', 'darkness', t.darkness ?? 0, 130, 'data-t="1"')}
      <label class="f" style="width:190px">Druckverfahren<select data-t="1" data-ek="media"><option value="T" ${t.media !== 'D' ? 'selected' : ''}>Thermotransfer (Farbband)</option><option value="D" ${t.media === 'D' ? 'selected' : ''}>Direktthermo (ohne Band)</option></select></label>
      <label class="f" style="width:230px">Ein Etikett je …<select data-t="1" data-ek="scope"><option value="part" ${t.scope !== 'bar' ? 'selected' : ''}>Teil (jedes Teil im Rohstück)</option><option value="bar" ${t.scope === 'bar' ? 'selected' : ''}>Rohstück (ein Etikett je Abhaken)</option><option value="bend" ${t.scope === 'bend' ? 'selected' : ''}>Kantteil (ein Etikett je Stück)</option></select></label></div>
      <div class="toolbar"><button class="pri" data-act="save">Speichern</button><button data-act="test">Testdruck</button><button data-act="zpl">ZPL ansehen</button><button data-act="dupt">Vorlage duplizieren</button>${cur.id ? '<button class="danger" data-act="delt">Vorlage löschen</button>' : ''}</div></div>
      <div class="designer"><div class="canvasbox" id="canvas">${previewHTML(t, SAMPLE_VARS, S, { selected: sel })}</div>
      <div class="card"><h2>Element${sel >= 0 ? ' ' + (sel + 1) + ' (' + { text: 'Text', qr: 'QR-Code', barcode: 'Barcode', box: 'Rahmen' }[T().elements[sel].type] + ')' : ''}</h2><div id="ed">${editor()}</div>
        <hr style="border:0;border-top:1px solid var(--line);margin:12px 0"><div class="toolbar"><button data-add="text">＋ Text</button><button data-add="qr">＋ QR-Code</button><button data-add="barcode">＋ Barcode</button><button data-add="sketch">＋ Kantteil-Skizze</button><button data-add="box">＋ Rahmen/Linie</button></div>
        <div class="hint">Vorschau schematisch (QR echt, Barcode angedeutet). Beispieldaten werden eingesetzt. Variablen in {{…}}.</div></div></div>`;
  };
  const drawCanvas = () => { box.querySelector('#canvas').innerHTML = previewHTML(T(), SAMPLE_VARS, S, { selected: sel }); };
  const num2 = (v) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };

  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'lname') { cur.name = t.value; return; }
    if (t.dataset.t) { const k = t.dataset.ek; T()[k] = ['scope', 'media'].includes(k) ? t.value : num2(t.value); if (t.tagName !== 'SELECT') drawCanvas(); return; }
    if (t.dataset.ek && sel >= 0) {
      const el2 = T().elements[sel]; const k = t.dataset.ek;
      el2[k] = t.type === 'checkbox' ? t.checked : (['text', 'data', 'align'].includes(k) ? t.value : num2(t.value));
      drawCanvas();
    }
  });
  box.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'pick') { pick(t.value ? +t.value : null); draw(); return; }
    if (t.dataset.t && t.tagName === 'SELECT') { T()[t.dataset.ek] = ['scope', 'media'].includes(t.dataset.ek) ? t.value : num2(t.value); drawCanvas(); }
    if (t.dataset.var) {
      const inp = box.querySelector('[data-ek=text],[data-ek=data]'); if (!inp || !t.value) return;
      inp.value += `{{${t.value}}}`; inp.dispatchEvent(new Event('input', { bubbles: true })); t.value = '';
    }
  });
  // Ziehen der Elemente
  box.addEventListener('pointerdown', (e) => {
    const n = e.target.closest('.le'); if (!n || !box.contains(n)) return;
    const i = +n.dataset.i; sel = i; const el2 = T().elements[i]; const sx = e.clientX, sy = e.clientY, x0 = el2.x, y0 = el2.y; let moved = false;
    drawCanvas(); const node = box.querySelector(`.le[data-i="${i}"]`); box.querySelector('#ed').innerHTML = editor();
    const mv = (ev) => { moved = true; el2.x = Math.round((x0 + (ev.clientX - sx) / S) * 2) / 2; el2.y = Math.round((y0 + (ev.clientY - sy) / S) * 2) / 2; node.style.left = el2.x * S + 'px'; node.style.top = el2.y * S + 'px'; };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); draw(); void moved; };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); e.preventDefault();
  });
  box.addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add]');
    if (add) {
      const k = add.dataset.add; const base = { x: 3, y: 3 };
      const el2 = { text: { ...base, type: 'text', w: 40, size: 4, text: '{{teil.laenge}} mm' }, qr: { ...base, type: 'qr', size: 15, data: '{{auftrag.nummer}}|{{plan.nr}}' }, barcode: { ...base, type: 'barcode', h: 10, module: 2, data: '{{auftrag.nummer}}' }, box: { ...base, type: 'box', w: 30, h: 10, border: 0.4 }, sketch: { ...base, type: 'sketch', w: 40, h: 18, border: 0.6 } }[k];
      T().elements.push(el2); sel = T().elements.length - 1; draw(); return;
    }
    const b = e.target.closest('button[data-act]'); if (!b) { if (!e.target.closest('.le') && e.target.closest('#canvas')) { sel = -1; draw(); } return; }
    const els = T().elements;
    try {
      switch (b.dataset.act) {
        case 'rm': els.splice(sel, 1); sel = -1; draw(); break;
        case 'dup': els.push({ ...els[sel], x: els[sel].x + 2, y: els[sel].y + 2 }); sel = els.length - 1; draw(); break;
        case 'up': if (sel >= 0 && sel < els.length - 1) { [els[sel], els[sel + 1]] = [els[sel + 1], els[sel]]; sel++; draw(); } break;
        case 'down': if (sel > 0) { [els[sel], els[sel - 1]] = [els[sel - 1], els[sel]]; sel--; draw(); } break;
        case 'save': {
          const body = { name: cur.name, template: T() };
          if (cur.id) await put('/api/labels/' + cur.id, body); else { const r = await post('/api/labels', body); cur.id = r.id; }
          list = await get('/api/labels'); const id = cur.id; pick(id); draw(); app.toast('Vorlage gespeichert', 'ok'); break;
        }
        case 'dupt': cur.id = null; cur.name += ' (Kopie)'; draw(); app.toast('Kopie – bitte speichern'); break;
        case 'delt': if (await confirmBox(`Vorlage „${cur.name}“ löschen?`, 'Löschen', 'Abbrechen', true)) { await del('/api/labels/' + cur.id); list = await get('/api/labels'); pick(list[0]?.id); draw(); } break;
        case 'zpl': await modal({ title: 'ZPL (Beispieldaten)', wide: true, html: `<div class="zpl">${esc(toZPL(T(), SAMPLE_VARS))}</div>` }); break;
        case 'test': { const zpl = toZPL(T(), SAMPLE_VARS); await printZpl(zpl, [{ zpl, template: T(), vars: SAMPLE_VARS }]); app.toast('Testetikett gesendet (Einstellungen → Drucker beachten)', 'ok'); break; }
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });
  draw();
}

// Fassadenmaterialien (Aufmaß): Dicke, Maximalformate, Randabstände, Lochabstand min/max, Bohrdurchmesser je Unterkonstruktion
async function facadeMaterials(box, app) {
  const blank = () => ({ name: '', kind: 'facade', active: true, facade: { thickness: '', formats: [{ w: '', h: '' }], margins: { top: '', bottom: '', left: '', right: '' }, holeMin: '', holeMax: '', dia: { wood: '', alu: '' } } });
  let list = [], fresh = blank();
  const v = (x) => esc(x ?? '');
  const card = (m) => { const f = m.facade; return `<div class="card" data-id="${m.id ?? ''}"><div class="row">
    <label class="f" style="flex:1;min-width:200px">Fassadenmaterial<input data-k="name" value="${v(m.name)}" style="font-weight:600" placeholder="z. B. Equitone Natura 8 mm"></label>
    <label class="f" style="width:110px">Dicke (mm)<input data-f="thickness" inputmode="decimal" value="${v(f.thickness)}"></label>
    <label class="chk"><input type="checkbox" data-k="active" ${m.active !== false ? 'checked' : ''}>aktiv</label></div>
    <div class="hint" style="margin:8px 0 2px">MAXIMALE PLATTENFORMATE (Breite × Höhe, mm)</div>
    ${f.formats.map((x, i) => `<div class="row mid" data-i="${i}" style="margin-bottom:4px"><input data-fw inputmode="decimal" value="${v(x.w)}" placeholder="Breite" style="width:110px"> × <input data-fh inputmode="decimal" value="${v(x.h)}" placeholder="Höhe" style="width:110px"><button class="ghost danger" data-act="delfmt">✕</button></div>`).join('')}
    <button class="ghost" data-act="addfmt">+ Format</button>
    <div class="hint" style="margin:10px 0 2px">BOHRRASTER – Mindestabstand der Bohrungen zum Plattenrand (mm)</div>
    <div class="row">${[['top', 'oben'], ['bottom', 'unten'], ['left', 'links'], ['right', 'rechts']].map(([k, l]) => `<label class="f" style="width:100px">${l}<input data-m="${k}" inputmode="decimal" value="${v(f.margins[k])}"></label>`).join('')}
      <label class="f" style="width:150px">Lochabstand min (mm)<input data-f="holeMin" inputmode="decimal" value="${v(f.holeMin)}"></label><label class="f" style="width:150px">Lochabstand max (mm)<input data-f="holeMax" inputmode="decimal" value="${v(f.holeMax)}"></label></div>
    <div class="hint" style="margin:10px 0 2px">BOHRDURCHMESSER (mm) je Unterkonstruktion</div>
    <div class="row"><label class="f" style="width:150px">Holz-UK<input data-d="wood" inputmode="decimal" value="${v(f.dia.wood)}"></label><label class="f" style="width:150px">Aluminium-UK<input data-d="alu" inputmode="decimal" value="${v(f.dia.alu)}"></label></div>
    <div class="toolbar"><span class="sp"></span>${m.id ? '<button class="danger" data-act="delete">Löschen</button>' : ''}<button class="pri" data-act="save">Speichern</button></div></div>`; };
  const draw = () => { box.innerHTML = `<h2 style="margin:24px 0 6px">Fassadenmaterialien (Aufmaß)</h2><div class="info">Für die Fassadenplatten: Dicke, größtes Plattenformat, Bohrregeln und Bohrdurchmesser je Unterkonstruktion. Im Aufmaß werden die Materialien den Platten zugewiesen.</div>${list.map(card).join('')}<h2 style="margin:16px 0 6px">Neues Fassadenmaterial</h2>${card(fresh)}`; };
  const find = (c) => (c.dataset.id ? list.find((m) => m.id === +c.dataset.id) : fresh);
  const sync = (c) => { const m = find(c), f = m.facade; c.querySelectorAll('[data-k]').forEach((i) => { m[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; });
    c.querySelectorAll('[data-f]').forEach((i) => { f[i.dataset.f] = i.value; }); c.querySelectorAll('[data-m]').forEach((i) => { f.margins[i.dataset.m] = i.value; }); c.querySelectorAll('[data-d]').forEach((i) => { f.dia[i.dataset.d] = i.value; });
    c.querySelectorAll('[data-i]').forEach((r) => { const x = f.formats[+r.dataset.i]; x.w = r.querySelector('[data-fw]').value; x.h = r.querySelector('[data-fh]').value; }); return m; };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return; const c = b.closest('.card'); const m = sync(c);
    try {
      if (b.dataset.act === 'addfmt') { m.facade.formats.push({ w: '', h: '' }); draw(); }
      else if (b.dataset.act === 'delfmt') { m.facade.formats.splice(+b.closest('[data-i]').dataset.i, 1); draw(); }
      else if (b.dataset.act === 'delete') { if (await confirmBox(`Fassadenmaterial „${m.name}“ löschen? (Zuweisungen in Aufmaßen gehen verloren.)`, 'Löschen', 'Abbrechen', true)) { await del('/api/materials/' + m.id); await load(); } }
      else if (b.dataset.act === 'save') {
        const body = { name: m.name, kind: 'facade', active: m.active !== false, facade: m.facade };
        if (m.id) await put('/api/materials/' + m.id, body); else { await post('/api/materials', body); fresh = blank(); }
        await load(); app.toast('Gespeichert', 'ok');
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });
  const load = async () => { list = (await get('/api/materials')).filter((m) => m.kind === 'facade').map((m) => ({ ...m, facade: { thickness: m.facade.thickness ?? '', formats: m.facade.formats?.length ? m.facade.formats : [{ w: '', h: '' }], margins: { top: m.facade.margins?.top ?? '', bottom: m.facade.margins?.bottom ?? '', left: m.facade.margins?.left ?? '', right: m.facade.margins?.right ?? '' }, holeMin: m.facade.holeMin ?? '', holeMax: m.facade.holeMax ?? '', dia: { wood: m.facade.dia?.wood ?? '', alu: m.facade.dia?.alu ?? '' } } })); draw(); };
  await load();
}
