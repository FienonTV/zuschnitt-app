import { esc } from '../lib/util.js?v=mxqdgnyb';
import { get, session } from '../lib/api.js?v=mxqdgnyb';
import { getCfg, setCfg, isNative, checkPrinter, scanPrinters, currentSsid, printZpl } from '../lib/printer.js?v=mxqdgnyb';
import { toZPL, SAMPLE_VARS } from '../lib/label.js?v=mxqdgnyb';
import { modal } from '../ui.js?v=mxqdgnyb';

export async function mount(el, _args, app) {
  const labels = await get('/api/labels');
  let result = null;
  const draw = () => {
    const c = getCfg();
    el.innerHTML = `<h1 style="font-size:22px;margin-bottom:10px">Drucker &amp; Gerät</h1>
      <div class="info">Diese Einstellungen gelten nur für <b>dieses Tablet</b>. Der Drucker muss im selben WLAN erreichbar sein.</div>
      <div class="card"><h2>🏷 Etikettendrucker (Zebra, Netzwerk)</h2>
        <div class="row"><label class="f" style="flex:1;min-width:200px">Drucker-Adresse (IP)<input id="host" value="${esc(c.host)}" placeholder="z. B. 192.168.0.50" inputmode="decimal"></label>
          <label class="f" style="width:110px">Port<input id="port" value="${esc(c.port)}" inputmode="numeric"></label>
          <label class="f" style="flex:1;min-width:200px">Erwartetes WLAN (optional)<input id="ssid" value="${esc(c.ssid)}" placeholder="Name des Werkstatt-WLANs"></label></div>
        <div class="toolbar"><button data-act="scan">🔍 Drucker im WLAN suchen</button><button data-act="ssid">Aktuelles WLAN übernehmen</button>
          <button data-act="check">Verbindung testen</button><button data-act="test">Testetikett drucken</button></div>
        <label class="f" style="max-width:360px">Vorlage für Testetikett<select id="tpl">${labels.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></label>
        <div id="res">${result || ''}</div>
        <label class="chk" style="margin-top:12px"><input type="checkbox" id="sim" ${c.sim ? 'checked' : ''}>Drucker-Simulation (kein echter Druck – Etiketten erscheinen im Büro unter „Drucker-Simulator“)</label>
        ${isNative() ? '' : '<div class="hint">Hinweis: Direkter Etikettendruck funktioniert nur in der Android-App. Im Browser kann nur simuliert werden.</div>'}</div>
      ${isNative() ? `<div class="card"><h2>Server</h2><p>Verbunden mit <b>${esc(session.base)}</b></p><button data-act="server">Server-Adresse ändern</button></div>` : ''}`;
  };
  const save = () => setCfg({ host: el.querySelector('#host').value.trim(), port: Number(el.querySelector('#port').value) || 9100, ssid: el.querySelector('#ssid').value.trim(), sim: el.querySelector('#sim').checked });
  const show = (html) => { result = html; el.querySelector('#res').innerHTML = html; };
  el.addEventListener('change', save);
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return; save();
    try {
      switch (b.dataset.act) {
        case 'check': { show('<div class="info">Prüfe …</div>'); const r = await checkPrinter(); show(r.steps.map((s) => `<div class="${s.ok ? 'okbox' : 'err'}">${s.ok ? '✓' : '✗'} ${esc(s.text)}</div>`).join('')); break; }
        case 'ssid': { const s = await currentSsid(); if (!s) { app.toast('WLAN-Name nicht lesbar (Standort-Berechtigung und Standortdienst nötig)', 'err'); break; } setCfg({ ssid: s }); draw(); break; }
        case 'scan': {
          show('<div class="info">Suche im WLAN … (ca. 5 Sekunden)</div>');
          const hosts = await scanPrinters();
          show(hosts.length ? `<div class="okbox">Gefunden: ${hosts.map((h) => `<button data-act="pick" data-h="${esc(h)}">${esc(h)}</button>`).join(' ')}</div>` : '<div class="err">Kein Drucker mit offenem Port gefunden.</div>');
          break;
        }
        case 'pick': setCfg({ host: b.dataset.h }); draw(); app.toast('Adresse übernommen', 'ok'); break;
        case 'test': {
          const t = labels.find((l) => l.id === +el.querySelector('#tpl').value) || labels[0]; if (!t) return;
          const zpl = toZPL(t.template, SAMPLE_VARS);
          await printZpl(zpl, [{ zpl, template: t.template, vars: SAMPLE_VARS }]); app.toast('Testetikett gesendet', 'ok'); break;
        }
        case 'server': { await modal({ title: 'Server ändern', html: '<p>Die App meldet sich ab und fragt die neue Adresse ab.</p>', buttons: [{ label: 'Abbrechen', value: false }, { label: 'Ändern', value: true, cls: 'pri' }] }).then((v) => { if (v) { session.base = ''; session.token = ''; location.reload(); } }); break; }
      }
    } catch (err) { show(`<div class="err">${esc(err.message)}</div>`); }
  });
  draw();
}
