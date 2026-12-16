// Zeichenfläche für eine einzelne Platte: Polygon (beliebig viele Ecken) + Bohrungen, alles in mm (Ursprung links oben, y nach unten).
// Vorbelegt mit der Platte aus Spalte × Zeile (Rechteck + Bohrraster); jede Änderung macht daraus eine individuelle Platte.
import { esc, num } from './util.js?v=mxqdgnyb';
import { rect, bbox, r1 } from './platemath.js?v=mxqdgnyb';

const NS = 'http://www.w3.org/2000/svg';
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

// opts: { title, poly|null, holes, note, custom, aspect (Breite/Höhe der erkannten Fläche), canReset }
// -> Promise<null | {reset:true} | {poly, holes, note}>
export function openPlateEditor(app, opts) {
  return new Promise((resolve) => {
    const prov = !opts.poly; // keine Maße bekannt: Rechteck nur zur Orientierung, wird nur bei Änderung gespeichert
    let P = (opts.poly || rect(1000, Math.round(1000 / (opts.aspect || 1.5)))).map((p) => ({ ...p }));
    let H = (opts.holes || []).map((h) => ({ ...h })), note = opts.note || '';
    let mode = 'edit', selV = -1, selH = -1, drag = null, pan = null, dirty = false, hist = [], view = { s: 0.2, ox: 0, oy: 0 }, bubCb = null;
    const ov = document.createElement('div'); ov.className = 'bendov plov';
    ov.innerHTML = `<div class="bendhead"><b>${esc(opts.title || 'Platte')}</b><span id="plsz" style="opacity:.8"></span><span class="sp"></span>
        <button class="b" data-a="cancel">Abbrechen</button>${opts.canReset ? '<button class="b" data-a="reset">↺ Standard</button>' : ''}<button class="b pri" data-a="ok">✓ Speichern</button></div>
      <div class="bendbody"><div class="bendcv"><div class="bendtools">
        <button class="b" data-m="edit">✋ Bearbeiten</button><button class="b" data-m="draw">✏️ Neu zeichnen</button><button class="b" data-m="hole">◎ Bohrung setzen</button><span class="bsep"></span>
        <button class="b sm" data-a="zin">＋</button><button class="b sm" data-a="zout">−</button><button class="b sm" data-a="fit">⤢</button><span class="sp" style="flex:1"></span><button class="b" data-a="undo">↶</button></div>
        <svg class="bendcanvas"></svg><div class="bendhint" id="plh"></div>
        <div class="bendbub" id="plb" style="display:none"><div class="bubt" id="plbt"></div><div class="row"><input id="plbi" inputmode="decimal"><button class="b pri" data-a="bbok">OK</button><button class="b" data-a="bbx">✕</button></div></div></div>
      <div class="plpanel" id="plp"></div></div>`;
    document.body.appendChild(ov); document.body.classList.add('noscroll');
    const cv = ov.querySelector('.bendcanvas');
    const SX = (x) => x * view.s + view.ox, SY = (y) => y * view.s + view.oy, WX = (x) => (x - view.ox) / view.s, WY = (y) => (y - view.oy) / view.s;
    const el = (n, a, p = cv) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.appendChild(e); return e; };
    const push = () => { hist.push(JSON.stringify({ P, H })); if (hist.length > 80) hist.shift(); dirty = true; };
    const fit = () => {
      const W = cv.clientWidth || 600, Hh = cv.clientHeight || 400, m = 90;
      const pts = [...P, ...H]; if (!pts.length) { view = { s: 0.2, ox: W / 2, oy: Hh / 2 }; return; }
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys);
      const s = Math.min((W - 2 * m) / Math.max(b - a, 50), (Hh - 2 * m) / Math.max(d - c, 50));
      view = { s, ox: (W - (b - a) * s) / 2 - a * s, oy: (Hh - (d - c) * s) / 2 - c * s };
    };
    const zoom = (f) => { const W = cv.clientWidth, Hh = cv.clientHeight, cx = WX(W / 2), cy = WY(Hh / 2); view.s *= f; view.ox = W / 2 - cx * view.s; view.oy = Hh / 2 - cy * view.s; draw(); };
    const snapStep = () => (view.s > 0.6 ? 1 : view.s > 0.25 ? 5 : 10);
    const snap = (v) => Math.round(v / snapStep()) * snapStep();

    function draw() {
      cv.innerHTML = '';
      const bb = P.length ? bbox(P) : null;
      ov.querySelector('#plsz').textContent = bb ? (prov && !dirty ? ' · ohne Maße' : ` · ${r1(bb.x1 - bb.x0)} × ${r1(bb.y1 - bb.y0)} mm · ${P.length} Ecken · ${H.length} Bohrungen`) : '';
      ov.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
      ov.querySelector('#plh').textContent = mode === 'draw' ? 'Tippen setzt eine Ecke. Zum Schließen den ersten Punkt (grün) antippen.' : mode === 'hole' ? 'Tippen setzt eine Bohrung. Danach Lage rechts eintragen oder mit dem Finger verschieben.' : 'Ecke/Bohrung antippen und verschieben · blaue Länge antippen = Länge eingeben · Linie antippen = Ecke einfügen.';
      if (prov && !dirty) el('text', { x: 16, y: 26, fill: '#b45309', 'font-size': 15, 'font-weight': 700 }).textContent = 'Keine Maße aus Spalte/Zeile – Form nur zur Orientierung. Maße bitte eintragen.';
      if (P.length > 1) {
        const closed = mode !== 'draw';
        const d = P.map((p, i) => `${i ? 'L' : 'M'}${SX(p.x)},${SY(p.y)}`).join(' ') + (closed ? ' Z' : '');
        el('path', { d, fill: closed ? '#dbe9ff' : 'none', stroke: '#1d2330', 'stroke-width': 3, 'stroke-linejoin': 'round' });
        const n = closed ? P.length : P.length - 1;
        for (let i = 0; i < n; i++) {
          const a = P[i], b = P[(i + 1) % P.length]; if (mode === 'edit') el('line', { x1: SX(a.x), y1: SY(a.y), x2: SX(b.x), y2: SY(b.y), stroke: 'transparent', 'stroke-width': 22, 'data-edge': i, style: 'cursor:copy' });
          const mx = (SX(a.x) + SX(b.x)) / 2, my = (SY(a.y) + SY(b.y)) / 2, L = r1(dist(a, b)); if (L < 1 || (prov && !dirty)) continue;
          const g = el('g', { 'data-len': i, style: 'cursor:pointer' }); const w = String(L).length * 9 + 18;
          el('rect', { x: mx - w / 2, y: my - 15, width: w, height: 30, rx: 8, fill: '#fff', stroke: '#1a73e8', 'stroke-width': 2 }, g);
          el('text', { x: mx, y: my + 6, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 800, fill: '#1a73e8', 'pointer-events': 'none' }, g).textContent = L;
        }
      } else if (P.length === 1) { /* nur Punkt */ }
      H.forEach((h, i) => {
        const g = el('g', { 'data-hole': i, style: 'cursor:grab' });
        el('circle', { cx: SX(h.x), cy: SY(h.y), r: 22, fill: 'transparent' }, g);
        el('circle', { cx: SX(h.x), cy: SY(h.y), r: i === selH ? 11 : 8, fill: i === selH ? '#ffe0b2' : '#fff', stroke: '#c2410c', 'stroke-width': 3 }, g);
        el('path', { d: `M${SX(h.x) - 5},${SY(h.y)}H${SX(h.x) + 5}M${SX(h.x)},${SY(h.y) - 5}V${SY(h.y) + 5}`, stroke: '#c2410c', 'stroke-width': 2, 'pointer-events': 'none' }, g);
      });
      P.forEach((p, i) => {
        const first = mode === 'draw' && i === 0 && P.length >= 3;
        const g = el('g', { 'data-pt': i, style: 'cursor:grab' });
        el('circle', { cx: SX(p.x), cy: SY(p.y), r: 24, fill: 'transparent' }, g);
        el('circle', { cx: SX(p.x), cy: SY(p.y), r: i === selV ? 12 : 9, fill: first ? '#2e9d47' : i === selV ? '#1a73e8' : '#fff', stroke: '#1d2330', 'stroke-width': 3 }, g);
      });
      panel();
    }
    function panel() {
      const p = ov.querySelector('#plp'); let h = '';
      const fld = (label, attr, val) => `<label class="f">${label}<input ${attr} inputmode="decimal" value="${esc(val)}"></label>`;
      // Punktliste: Koordinaten relativ zu Punkt 1 (immer 0 / 0), X nach rechts, Y nach unten; alles von Hand änderbar
      const pts = () => P.length ? `<div class="f" style="margin-top:6px"><b>Punkte (X / Y in mm ab Punkt 1)</b></div><div class="ptab">${P.map((q, i) => `<div class="ptrow ${i === selV ? 'on' : ''}"><button class="b sm ptn" data-selpt="${i}">${i + 1}</button><input data-px="${i}" inputmode="decimal" aria-label="X Punkt ${i + 1}" value="${i === 0 ? 0 : r1(q.x - P[0].x)}" ${i === 0 ? 'disabled' : ''}><input data-py="${i}" inputmode="decimal" aria-label="Y Punkt ${i + 1}" value="${i === 0 ? 0 : r1(q.y - P[0].y)}" ${i === 0 ? 'disabled' : ''}></div>`).join('')}</div>` : '';
      if (selV >= 0 && P[selV]) h = `<h3>Punkt ${selV + 1}${selV === 0 ? ' (Nullpunkt)' : ''}</h3>${pts()}<button class="b" data-a="delv" ${P.length <= 3 ? 'disabled' : ''}>Ecke löschen</button>`;
      else if (selH >= 0 && H[selH]) {
        const bb = P.length ? bbox(P) : { x0: 0, x1: 1000, y0: 0, y1: 1000 };
        const fromR = p.dataset.hxs === 'R'; const xv = fromR ? bb.x1 - H[selH].x : H[selH].x - bb.x0; const fromB = p.dataset.hys === 'B'; const yv = fromB ? bb.y1 - H[selH].y : H[selH].y - bb.y0;
        h = `<h3>Bohrung ${selH + 1}</h3><div class="f">X gemessen von<select data-hxs><option value="L">links</option><option value="R" ${fromR ? 'selected' : ''}>rechts</option></select></div>${fld('X (mm)', 'data-hx', r1(xv))}
          <div class="f">Y gemessen von<select data-hys><option value="T">oben</option><option value="B" ${fromB ? 'selected' : ''}>unten</option></select></div>${fld('Y (mm)', 'data-hy', r1(yv))}<button class="b" data-a="delh">Bohrung löschen</button>`;
      } else h = `<h3>Übersicht</h3><div class="hint">Nichts ausgewählt. Ecke oder Bohrung antippen, um die Lage genau einzugeben.</div><label class="f">Notiz zur Platte<textarea data-note rows="3" placeholder="z. B. Ausschnitt für Lüfter">${esc(note)}</textarea></label>
        <button class="b" data-a="addhole">＋ Bohrung in Plattenmitte</button>${pts()}`;
      p.innerHTML = h;
    }
    // iOS öffnet die Tastatur bei programmatischem Fokus oft nicht -> dort der native Eingabedialog (zuverlässig mit Zifferntastatur)
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const openBub = (t, v, cb) => {
      if (isIOS && typeof window.prompt === 'function') { const r = window.prompt(t, String(v)); const n = r == null ? null : num(r); if (n != null) cb(n); return; }
 const b = ov.querySelector('#plb'); b.style.display = 'block'; ov.querySelector('#plbt').textContent = t; const i = ov.querySelector('#plbi'); i.value = v; bubCb = cb; i.focus(); i.select(); /* synchron im Tipp-Ereignis, sonst öffnet iOS/Android die Tastatur nicht */ };
    const closeBub = () => { ov.querySelector('#plb').style.display = 'none'; bubCb = null; };
    const applyBub = () => { const f = bubCb, v = num(ov.querySelector('#plbi').value); closeBub(); if (f && v != null) f(v); };
    // Kantenlänge: Endpunkt (und achsparallel mitgehende Ecken) verschieben, damit Rechtecke Rechtecke bleiben
    const setEdge = (i, v) => {
      const a = P[i], j = (i + 1) % P.length, b = P[j], L = dist(a, b); if (!(v > 0) || L < 1e-6) return; push();
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dy) < 1e-6) { const sh = Math.sign(dx) * v - dx, x0 = b.x; P.forEach((p) => { if (Math.abs(p.x - x0) < 0.5) p.x += sh; }); }
      else if (Math.abs(dx) < 1e-6) { const sh = Math.sign(dy) * v - dy, y0 = b.y; P.forEach((p) => { if (Math.abs(p.y - y0) < 0.5) p.y += sh; }); }
      else { b.x = a.x + dx / L * v; b.y = a.y + dy / L * v; }
      draw();
    };

    let lenHit = null;
    cv.addEventListener('click', (e) => { const len = e.target.closest?.('[data-len]'); if (!len || lenHit == null) return; const i = lenHit; lenHit = null; openBub(`Länge der Kante ${i + 1} (mm)`, r1(dist(P[i], P[(i + 1) % P.length])), (v) => setEdge(i, v)); });
    cv.addEventListener('pointerdown', (e) => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const len = e.target.closest('[data-len]'), pt = e.target.closest('[data-pt]'), ho = e.target.closest('[data-hole]'), ed = e.target.closest('[data-edge]');
      if (len) { lenHit = +len.dataset.len; return; } lenHit = null;
      closeBub();
      if (mode === 'draw') {
        if (pt && +pt.dataset.pt === 0 && P.length >= 3) { mode = 'edit'; draw(); return; }
        push(); P.push({ x: snap(WX(x)), y: snap(WY(y)) }); selV = P.length - 1; selH = -1; draw(); return;
      }
      if (mode === 'hole' && !ho) { push(); H.push({ x: snap(WX(x)), y: snap(WY(y)) }); selH = H.length - 1; selV = -1; draw(); return; }
      if (ho) { selH = +ho.dataset.hole; selV = -1; drag = { t: 'h', i: selH, moved: false }; push(); try { cv.setPointerCapture(e.pointerId); } catch { /* ok */ } draw(); return; }
      if (pt) { selV = +pt.dataset.pt; selH = -1; drag = { t: 'v', i: selV, moved: false }; push(); try { cv.setPointerCapture(e.pointerId); } catch { /* ok */ } draw(); return; }
      if (ed && mode === 'edit') { const i = +ed.dataset.edge; push(); P.splice(i + 1, 0, { x: snap(WX(x)), y: snap(WY(y)) }); selV = i + 1; selH = -1; draw(); return; }
      selV = -1; selH = -1; pan = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy }; try { cv.setPointerCapture(e.pointerId); } catch { /* ok */ } draw();
    });
    cv.addEventListener('pointermove', (e) => {
      if (drag) {
        const r = cv.getBoundingClientRect(); const nx = snap(WX(e.clientX - r.left)), ny = snap(WY(e.clientY - r.top)); const o = drag.t === 'v' ? P[drag.i] : H[drag.i];
        if (o.x === nx && o.y === ny) return; o.x = nx; o.y = ny; drag.moved = true; draw();
      } else if (pan) { view.ox = pan.ox + e.clientX - pan.x; view.oy = pan.oy + e.clientY - pan.y; draw(); }
    });
    const end = () => { if (drag && !drag.moved) { hist.pop(); dirty = hist.length > 0 || dirty; } drag = null; pan = null; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });

    const finish = (res) => { window.removeEventListener('resize', onResize); ov.remove(); document.body.classList.remove('noscroll'); resolve(res); };
    ov.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
      if (d.m) { mode = d.m; closeBub(); if (mode === 'draw' && P.length >= 3 && !(d.keep)) { push(); P = []; selV = -1; } draw(); }
      else if (d.a === 'zin') zoom(1.3); else if (d.a === 'zout') zoom(1 / 1.3); else if (d.a === 'fit') { fit(); draw(); }
      else if (d.a === 'undo') { if (hist.length) { const s = JSON.parse(hist.pop()); P = s.P; H = s.H; selV = selH = -1; draw(); } }
      else if (d.selpt !== undefined) { selV = +d.selpt; selH = -1; draw(); }
      else if (d.a === 'bbok') applyBub(); else if (d.a === 'bbx') closeBub();
      else if (d.a === 'delv') { if (P.length > 3) { push(); P.splice(selV, 1); selV = -1; draw(); } }
      else if (d.a === 'delh') { push(); H.splice(selH, 1); selH = -1; draw(); }
      else if (d.a === 'addhole') { push(); const bb = bbox(P); H.push({ x: r1((bb.x0 + bb.x1) / 2), y: r1((bb.y0 + bb.y1) / 2) }); selH = H.length - 1; draw(); }
      else if (d.a === 'cancel') finish(null);
      else if (d.a === 'reset') finish({ reset: true });
      else if (d.a === 'ok') {
        if (P.length < 3) { app.toast('Eine Platte braucht mindestens 3 Ecken', 'err'); return; }
        if (prov && !dirty) { app.toast('Bitte erst Maße eintragen (Ecke antippen) oder in Spalte/Zeile festlegen', 'err'); return; }
        finish({ poly: P.map((p) => ({ x: r1(p.x), y: r1(p.y) })), holes: H.map((h) => ({ x: r1(h.x), y: r1(h.y) })), note });
      }
    });
    ov.querySelector('#plbi').addEventListener('keydown', (e) => { if (e.key === 'Enter') applyBub(); if (e.key === 'Escape') closeBub(); });
    ov.addEventListener('change', (e) => {
      const t = e.target, d = t.dataset;
      if (d.note !== undefined) { note = t.value; dirty = true; return; }
      if (d.px !== undefined || d.py !== undefined) { const i = +(d.px ?? d.py), v = num(t.value); if (v == null || !P[i] || i === 0) { draw(); return; } push(); if (d.px !== undefined) P[i].x = P[0].x + v; else P[i].y = P[0].y + v; selV = i; selH = -1; draw(); return; }
      if (d.hxs !== undefined || d.hys !== undefined) { const p = ov.querySelector('#plp'); if (d.hxs !== undefined) p.dataset.hxs = t.value; else p.dataset.hys = t.value; panel(); return; }
      if (d.hx !== undefined || d.hy !== undefined) {
        const v = num(t.value); const h = H[selH]; if (v == null || !h) return; push(); const bb = P.length ? bbox(P) : { x0: 0, x1: 1000, y0: 0, y1: 1000 }, p = ov.querySelector('#plp');
        if (d.hx !== undefined) h.x = p.dataset.hxs === 'R' ? bb.x1 - v : bb.x0 + v; else h.y = p.dataset.hys === 'B' ? bb.y1 - v : bb.y0 + v; draw();
      }
    });
    const onResize = () => { fit(); draw(); }; window.addEventListener('resize', onResize);
    setTimeout(() => { fit(); draw(); }, 30);
  });
}
