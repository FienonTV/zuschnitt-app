// Zugriff auf das Backend. Im Browser (vom Server ausgeliefert) ist die Basis-URL leer,
// in der Android-App wird die Server-Adresse einmalig eingegeben und gespeichert.
const LS = window.localStorage;
export const session = {
  get base() { return (LS.getItem('apiBase') || (window.ZUSCHNITT_CONFIG && window.ZUSCHNITT_CONFIG.apiBase) || '').replace(/\/+$/, ''); },
  set base(v) { LS.setItem('apiBase', v); },
  get token() { return LS.getItem('token') || ''; },
  set token(v) { v ? LS.setItem('token', v) : LS.removeItem('token'); },
  get user() { try { return JSON.parse(LS.getItem('user')); } catch { return null; } },
  set user(v) { v ? LS.setItem('user', JSON.stringify(v)) : LS.removeItem('user'); },
};
const listeners = { unauth: [] };
export const onUnauth = (fn) => listeners.unauth.push(fn);

export const isTablet = () => !!(window.ZUSCHNITT_CONFIG && window.ZUSCHNITT_CONFIG.device === 'tablet');

export async function api(method, path, body) {
  let r;
  // Lesende Abfragen bei kurzen Netz-/Serveraussetzern bis zu 3× automatisch wiederholen
  for (let attempt = 0; ; attempt++) {
    try {
      r = await fetch(session.base + path, {
        method, headers: { 'content-type': 'application/json', ...(session.token ? { authorization: 'Bearer ' + session.token } : {}), ...(isTablet() ? { 'x-device': 'tablet' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (method === 'GET' && r.status >= 500 && attempt < 3) { await new Promise((ok) => setTimeout(ok, 400 * (attempt + 1))); continue; }
      break;
    } catch {
      if (method === 'GET' && attempt < 3) { await new Promise((ok) => setTimeout(ok, 400 * (attempt + 1))); continue; }
      throw new Error('Server nicht erreichbar – bitte Netzwerk prüfen');
    }
  }
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (r.status === 401 && path !== '/api/login') { listeners.unauth.forEach((f) => f()); }
  if (!r.ok) { const er = new Error((data && data.error) || `Fehler ${r.status}`); er.code = data && data.code; throw er; }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b = {}) => api('POST', p, b);
export const put = (p, b = {}) => api('PUT', p, b);
export const del = (p) => api('DELETE', p);

// Live-Updates per Abfrage (Polling): der Server liefert einen Änderungszähler (/api/pulse).
// Bei Änderung werden die Meldungen "orders/order/queue/sim" ausgelöst, die Ansichten laden dann neu.
let timer = null, lastRev = null;
export function connectEvents(onMsg) {
  closeEvents();
  if (!session.token) return;
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      const { rev } = await get('/api/pulse');
      if (lastRev !== null && rev !== lastRev) for (const type of ['orders', 'order', 'queue', 'sim']) { try { onMsg({ type }); } catch { /* ignore */ } }
      lastRev = rev;
    } catch { /* offline: später erneut */ }
    if (!stopped) timer = setTimeout(tick, document.hidden ? 15000 : 3000);
  };
  lastRev = null; tick();
  closeEvents.stop = () => { stopped = true; };
}
export function closeEvents() { closeEvents.stop?.(); closeEvents.stop = null; clearTimeout(timer); timer = null; }
