// Drucker-Schicht: in der Android-App direkt per Netzwerk (Port 9100) an den Zebra,
// im Browser nur im Simulationsmodus (Etiketten erscheinen im Drucker-Simulator des Büros).
import { post } from './api.js?v=mxrbvimx';

const LS = window.localStorage;
export const isNative = () => !!(window.Capacitor?.isNativePlatform?.());
const plugin = () => window.Capacitor?.Plugins?.ZplPrinter;

export function getCfg() {
  try { return { host: '', port: 9100, ssid: '', sim: false, ...JSON.parse(LS.getItem('printer') || '{}') }; } catch { return { host: '', port: 9100, ssid: '', sim: false }; }
}
export const setCfg = (c) => LS.setItem('printer', JSON.stringify({ ...getCfg(), ...c }));

// zpl = alle Etiketten dieses Vorgangs hintereinander; items = [{zpl, template, vars}] (nur für die Simulation)
export async function printZpl(zpl, items = []) {
  const c = getCfg();
  if (c.sim) { for (const it of (items.length ? items : [{ zpl }])) await post('/api/dev/print', { zpl: it.zpl, preview: it.template ? { template: it.template, vars: it.vars } : null }); return; }
  if (!isNative()) throw new Error('Etikettendruck funktioniert nur in der Android-App. (Zum Testen: Drucker-Simulation einschalten.)');
  if (!c.host) throw new Error('Es ist kein Drucker eingerichtet (Einstellungen → Drucker).');
  try { await plugin().print({ host: c.host, port: Number(c.port) || 9100, data: zpl, timeoutMs: 4000 }); }
  catch (e) { throw new Error(`Drucker ${c.host} nicht erreichbar: ${e.message || e}`); }
}

// Prüft WLAN und Drucker; liefert { ok, steps:[{ok,text}] }
export async function checkPrinter() {
  const c = getCfg(); const steps = [];
  if (c.sim) return { ok: true, steps: [{ ok: true, text: 'Drucker-Simulation aktiv (kein echter Druck)' }] };
  if (!isNative()) return { ok: false, steps: [{ ok: false, text: 'Nur in der Android-App möglich. Zum Testen die Simulation einschalten.' }] };
  if (!c.host) return { ok: false, steps: [{ ok: false, text: 'Kein Drucker eingerichtet (Einstellungen → Drucker).' }] };
  let ssid = '';
  try { const w = await plugin().wifiInfo(); ssid = w.ssid || ''; } catch { /* ignore */ }
  if (c.ssid) {
    const same = ssid && ssid.toLowerCase() === c.ssid.toLowerCase();
    steps.push({ ok: !!same, text: same ? `WLAN „${ssid}“ ✓` : `Falsches WLAN: verbunden mit „${ssid || 'keinem WLAN'}“, erwartet „${c.ssid}“` });
  } else steps.push({ ok: true, text: ssid ? `WLAN „${ssid}“` : 'WLAN-Name unbekannt (nicht geprüft)' });
  try { await plugin().ping({ host: c.host, port: Number(c.port) || 9100, timeoutMs: 2500 }); steps.push({ ok: true, text: `Drucker ${c.host} erreichbar ✓` }); }
  catch { steps.push({ ok: false, text: `Drucker ${c.host}:${c.port} antwortet nicht` }); }
  return { ok: steps.every((s) => s.ok), steps };
}

export async function scanPrinters() {
  if (!isNative()) throw new Error('Netzwerk-Suche funktioniert nur in der Android-App.');
  const r = await plugin().scan({ port: Number(getCfg().port) || 9100 });
  return r.hosts || [];
}
export async function currentSsid() {
  if (!isNative()) return '';
  try { await plugin().requestPermissions?.(); const w = await plugin().wifiInfo(); return w.ssid || ''; } catch { return ''; }
}
