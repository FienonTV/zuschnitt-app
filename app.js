import { $, esc } from './lib/util.js?v=mxrke5e5';
import { session, isTablet, get, post, onUnauth, connectEvents, closeEvents } from './lib/api.js?v=mxrke5e5';
import { isNative } from './lib/printer.js?v=mxrke5e5';
import { toast, modal, confirmBox } from './ui.js?v=mxrke5e5';
import { LOGO, LOGO_MINI } from './lib/assets.js?v=mxrke5e5';

const content = $('#content'), nav = $('#nav');
export const app = { user: null, config: {}, toast, modal, confirmBox, go: (h) => { location.hash = h; }, refreshNav: () => renderNav() };

const has = (r) => app.user && (app.user.isOffice || app.user['is' + r]);
const home = () => (isTablet() && has('Capture') ? 'sites' : has('Capture') ? 'orders' : has('Production') ? 'prod' : 'orders');
const LOADERS = {
  orders: () => import('./views/orders.js?v=mxrke5e5').then((m) => m.mount),
  prod: () => import('./views/orders.js?v=mxrke5e5').then((m) => m.mountProd),
  edit: () => import('./views/orderedit.js?v=mxrke5e5').then((m) => m.mount),
  order: () => import('./views/orderview.js?v=mxrke5e5').then((m) => m.mount),
  print: () => import('./views/orderview.js?v=mxrke5e5').then((m) => m.mountPrint),
  report: () => import('./views/orderview.js?v=mxrke5e5').then((m) => m.mountReport),
  produce: () => import('./views/production.js?v=mxrke5e5').then((m) => m.mount),
  warehouse: () => import('./views/warehouse.js?v=mxrke5e5').then((m) => m.mount),
  sites: () => import('./views/sites.js?v=mxrke5e5').then((m) => m.mount),
  survey: () => import('./views/survey.js?v=mxrke5e5').then((m) => m.mount),
  admin: () => import('./views/admin.js?v=mxrke5e5').then((m) => m.mount),
  settings: () => import('./views/settings.js?v=mxrke5e5').then((m) => m.mount),
};
let current = null, badge = 0;

function renderNav(active = location.hash.replace(/^#\/?/, '').split('/')[0] || home()) {
  if (!app.user) { nav.innerHTML = ''; return; }
  const tab = (id, label, show = true, extra = '') => (show ? `<a href="#/${id}" class="${active === id || (id === 'edit' && active === 'edit') ? 'on' : ''}">${label}${extra}</a>` : '');
  nav.innerHTML = `<span class="brand">✂ ${esc(app.config.appName || 'Zuschnitt')}</span>
    ${tab('sites', 'Baustellen', has('Capture') || has('Production'))}
    ${tab('orders', 'Aufträge', true, app.user.isOffice && badge ? `<span class="badge">${badge}</span>` : '')}
    ${tab('edit', '＋ Neuer Auftrag', has('Capture'))}
    ${tab('prod', 'Produktion', has('Production'))}
    ${tab('warehouse', 'Lager')}
    ${tab('admin', 'Büro', app.user.isOffice)}
    <span class="sp"></span>${tab('settings', '⚙ Drucker &amp; Gerät')}
    <span class="who">${esc(app.user.name)}</span><button id="logout">Wechseln</button>
    <span class="navlogo"><img class="full" src="${app.config.logo || LOGO}" alt="Logo"><img class="mini" src="${LOGO_MINI}" alt="Logo"></span>`;
  $('#logout').onclick = logout;
}

async function refreshBadge() {
  if (!app.user?.isOffice) return;
  try { badge = (await get('/api/orders?status=submitted')).length; renderNav(); } catch { /* ignore */ }
}

async function logout() {
  try { await post('/api/logout'); } catch { /* ignore */ }
  session.token = ''; session.user = null; app.user = null; closeEvents(); current?.destroy?.(); current = null;
  renderNav(); renderLogin();
}
onUnauth(() => { if (app.user) { toast('Sitzung abgelaufen – bitte neu anmelden', 'err'); session.token = ''; app.user = null; closeEvents(); renderNav(); renderLogin(); } });

function renderLogin() {
  let pin = '';
  content.innerHTML = `<div class="login card"><img class="loginlogo" src="${app.config.logo || LOGO}" alt="Logo"><h1>✂ ${esc(app.config.appName || 'Zuschnitt')}</h1><div class="hint">Bitte 5-stellige PIN eingeben</div>
    <div class="pinbox">${'<i></i>'.repeat(5)}</div><div id="lerr" class="err" style="display:none"></div>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, ''].map((k) => (k === '' ? '<span></span>' : `<button data-k="${k}">${k}</button>`)).join('')}</div>
    ${isNative() ? `<p><button class="ghost" id="chgsrv">Server: ${esc(session.base)} ändern</button></p>` : ''}</div>`;
  const dots = () => [...content.querySelectorAll('.pinbox i')].forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = async (k) => {
    if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 5) pin += k;
    dots();
    if (pin.length === 5) {
      try {
        const r = await post('/api/login', { pin });
        session.token = r.token; session.user = r.user; app.user = r.user;
        document.removeEventListener('keydown', key);
        connectEvents(onEvent); refreshBadge(); route();
      } catch (e) { pin = ''; dots(); const el = $('#lerr'); el.textContent = e.message; el.style.display = ''; }
    }
  };
  const key = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); };
  document.addEventListener('keydown', key);
  content.querySelector('.pad').onclick = (e) => { const b = e.target.closest('button'); if (b) press(b.dataset.k); };
  $('#chgsrv')?.addEventListener('click', () => { document.removeEventListener('keydown', key); serverSetup(); });
}

function serverSetup() {
  content.innerHTML = `<div class="login card"><h1>Server verbinden</h1><p class="hint">Adresse des Zuschnitt-Servers, z. B. https://zuschnitt.meinefirma.de oder http://192.168.0.10:8080</p>
    <input id="srv" value="${esc(session.base)}" placeholder="https://…" inputmode="url" autocapitalize="off"><div id="serr" class="err" style="display:none"></div>
    <p><button class="pri big" id="srvok">Verbinden</button></p></div>`;
  $('#srvok').onclick = async () => {
    let v = $('#srv').value.trim().replace(/\/+$/, ''); if (v && !/^https?:\/\//.test(v)) v = 'http://' + v;
    session.base = v;
    try { await get('/api/health'); app.config = await get('/api/config').catch(() => ({})); renderLogin(); }
    catch (e) { const el = $('#serr'); el.textContent = 'Keine Verbindung: ' + e.message; el.style.display = ''; }
  };
}

function onEvent(msg) {
  if (msg.type === 'orders' || msg.type === 'order') refreshBadge();
  current?.onEvent?.(msg);
}

let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  current?.destroy?.(); current = null;
  if (!app.user) return renderLogin();
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const name = parts[0] || home();
  renderNav(name);
  const load = LOADERS[name];
  if (!load) { location.hash = '#/' + home(); return; }
  const v = document.createElement('div'); v.innerHTML = '<div class="loading">Lade …</div>'; content.replaceChildren(v);
  try {
    const mount = await load();
    const res = (await mount(v, parts.slice(1), app)) || null;
    if (seq !== routeSeq) { res?.destroy?.(); return; } // inzwischen anderer Tab geöffnet
    current = res;
  } catch (e) { console.error(e); v.innerHTML = `<div class="err">Fehler: ${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

(async function boot() {
  if (isNative() && !session.base) return serverSetup();
  try { app.config = await get('/api/config'); } catch { if (isNative()) return serverSetup(); }
  if (session.token) {
    try { app.user = (await get('/api/me')).user; session.user = app.user; connectEvents(onEvent); refreshBadge(); }
    catch { session.token = ''; }
  }
  route();
})();
