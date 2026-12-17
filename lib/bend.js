import { esc, num } from './util.js?v=mxrda7ux';
import { post } from './api.js?v=mxrda7ux';
import { modal } from '../ui.js?v=mxrda7ux';
import { bendLens, colorSides, colorHex, dist, angleAt, legs, angles, letter, setLen, setAng, abwicklung, norm, r1, placeLabels } from './bendgeo.js?v=mxrda7ux';
export * from './bendgeo.js?v=mxrda7ux';

const PRESETS = { L: [[0, -60], [0, 0], [40, 0]], U: [[0, -40], [0, 0], [100, 0], [100, -40]], Z: [[0, 0], [40, 0], [40, -30], [80, -30]], Hut: [[0, 0], [20, 0], [20, -30], [60, -30], [60, 0], [80, 0]], 'Abkantung 45°': [[0, 0], [80, 0], [110, -30]] };

// ---------- Editor ----------
export function openBendEditor(app, pos0, { title = 'Kantteil' } = {}) {
  return new Promise((resolve) => {
    const opt = app.config.bend || { materials: [], colors: [], lengths: [] };
    const st = JSON.parse(JSON.stringify(pos0 || { bez: '', material: opt.materials[0]?.name || '', color: opt.colors[0] || 'roh', side: 'o', length: opt.lengths[0] || 1000, qty: 1, pts: [] }));
    st.lengths = bendLens(st); st.seq ||= 'after';
    let moved = false, P = st.pts.map((p) => ({ ...p })), mode = P.length ? 'edit' : 'draw', sel = -1, drag = -1, hist = [], view = { s: 2, ox: 0, oy: 0 }, bubCb = null, bubStep = 1;
    const ov = document.createElement('div'); ov.className = 'bendov'; ov.dataset.step = (pos0 && pos0.pts && pos0.pts.length) ? 'draw' : 'setup';
    ov.innerHTML = `<div class="bendhead"><b id="bt"></b><span class="sp"></span><span id="bhb"></span></div>
      <div class="bendbody"><div class="bendcv"><div class="bendsum" id="bsum" data-a="setup"></div><div class="bendtools">
        <button class="b" data-m="draw">✏️ Zeichnen</button><button class="b" data-m="edit">✋ Bearbeiten</button>
        <span class="bsep"></span>${Object.keys(PRESETS).map((k) => `<button class="b sm" data-p="${esc(k)}">${esc(k)}</button>`).join('')}
        <span class="sp"></span><button class="b" data-a="undo">↶</button><button class="b" data-a="del">Punkt ✕</button><button class="b" data-a="clear">Neu</button></div>
        <svg class="bendcanvas"></svg><div class="bendhint" id="bh"></div>
        <div class="bendbub" id="bb" style="display:none"><div class="bubt" id="bbt"></div><div class="row"><button class="b" data-s="-10">−10</button><button class="b" data-s="-1">−1</button><input id="bbi" inputmode="decimal"><button class="b" data-s="1">+1</button><button class="b" data-s="10">+10</button><button class="b pri" data-a="bbok">OK</button><button class="b" data-a="bbx">✕</button></div></div></div>
      <div class="bendpanel" id="bp"></div></div>`;
    document.body.appendChild(ov); document.body.classList.add('noscroll');
    const cv = ov.querySelector('.bendcanvas'); const NS = 'http://www.w3.org/2000/svg';
    const matOf = () => opt.materials.find((m) => m.name === st.material) || opt.materials[0] || { thickness: 1, deduct90: 1.8 };
    const push = () => { hist.push(JSON.stringify(P)); if (hist.length > 60) hist.shift(); };
    const fit = () => {
      const W = cv.clientWidth || 600, H = cv.clientHeight || 400, m = 80;
      if (!P.length) { view = { s: 2, ox: W / 2, oy: H / 2 }; return; }
      const a = Math.min(...P.map((p) => p.x)), b = Math.max(...P.map((p) => p.x)), c = Math.min(...P.map((p) => p.y)), d = Math.max(...P.map((p) => p.y));
      const s = Math.min((W - 2 * m) / Math.max(b - a, 60), (H - 2 * m) / Math.max(d - c, 60), 8);
      view = { s, ox: (W - (b - a) * s) / 2 - a * s, oy: (H - (d - c) * s) / 2 - c * s };
    };
    const SX = (x) => x * view.s + view.ox, SY = (y) => y * view.s + view.oy, WX = (x) => (x - view.ox) / view.s, WY = (y) => (y - view.oy) / view.s;
    const el = (n, a, p = cv) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.appendChild(e); return e; };
    const snap = (x, y, prev) => { // Raster 5 mm, Richtung 15°
      if (prev) { const dx = x - prev.x, dy = y - prev.y; const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12); const l = Math.round(Math.hypot(dx, dy) / 5) * 5; return { x: prev.x + l * Math.cos(ang), y: prev.y + l * Math.sin(ang) }; }
      return { x: Math.round(x / 5) * 5, y: Math.round(y / 5) * 5 };
    };
    const lensTxt = () => st.lengths.filter((l) => l.len > 0 && l.qty > 0).map((l) => `${l.qty}× ${l.len}`).join(' · ') || 'keine Länge';
    const abwNow = () => (Number(st.abwManual) > 0 ? Number(st.abwManual) : (P.length > 1 ? abwicklung(P, matOf().deduct90).ab : 0));
    function head() {
      const isDraw = ov.dataset.step === 'draw';
      ov.querySelector('#bt').textContent = isDraw ? title + ' – zeichnen' : title + ' – Schritt 1: Daten wählen';
      ov.querySelector('#bhb').innerHTML = isDraw
        ? '<button class="b" data-a="setup">← Daten</button> <button class="b pri" data-a="ok">✓ Übernehmen</button>'
        : '<button class="b" data-a="cancel">Abbrechen</button> <button class="b pri" data-a="next">Weiter → Zeichnen</button>';
      const m = matOf();
      const ab = P.length > 1 ? abwicklung(P, m.deduct90) : null;
      ov.querySelector('#bsum').innerHTML = `<span><b>${esc(st.bez || 'Kantteil')}</b> · ${esc(st.material)} · RAL ${esc(st.color)} · ${esc(lensTxt())}</span><span class="sp"></span>${ab ? `<span><b>Abwicklung ${ab.ab} mm</b></span>` : ''}<span class="bsumedit">ändern</span>`;
    }
    function setStep(n) { ov.dataset.step = n; closeBub(); head(); if (n === 'draw') setTimeout(() => { fit(); draw(); }, 20); else draw(); }
    function draw() {
      head();
      cv.innerHTML = '';
      ov.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
      ov.querySelector('#bh').textContent = mode === 'draw' ? 'Tippen setzt einen Punkt. Vorhandene Punkte lassen sich auch hier mit dem Finger verschieben. Danach „Bearbeiten“ wählen.' : 'Punkt antippen und mit dem Finger verschieben · blaue Länge oder orange Winkel antippen und Wert eingeben.';
      if (!P.length) { el('text', { x: 24, y: 40, fill: '#889', 'font-size': 18 }).textContent = 'Leere Fläche – tippen Sie, um den ersten Punkt zu setzen.'; panel(); return; }
      const hx = colorHex(st.color); const sides = colorSides(P, st.side);
      for (const sg of sides) for (let i = 0; i < P.length - 1; i++) {
        const dx = SX(P[i + 1].x) - SX(P[i].x), dy = SY(P[i + 1].y) - SY(P[i].y), l = Math.hypot(dx, dy) || 1, nx = -dy / l * 9 * sg, ny = dx / l * 9 * sg;
        el('line', { x1: SX(P[i].x) + nx, y1: SY(P[i].y) + ny, x2: SX(P[i + 1].x) + nx, y2: SY(P[i + 1].y) + ny, stroke: '#e5191c', 'stroke-width': 2, 'stroke-dasharray': '0.1 6', 'stroke-linecap': 'round' });
      }
      for (let i = 0; i < P.length - 1; i++) el('line', { x1: SX(P[i].x), y1: SY(P[i].y), x2: SX(P[i + 1].x), y2: SY(P[i + 1].y), stroke: '#6b7487', 'stroke-width': 6, 'stroke-linecap': 'round' });
      // Kästchen bestimmen (Anker + bevorzugte Position) und Überlagerungen auflösen
      const items = [], meta = [];
      for (let i = 0; i < P.length - 1; i++) {
        const mx = (SX(P[i].x) + SX(P[i + 1].x)) / 2, my = (SY(P[i].y) + SY(P[i + 1].y)) / 2, dx = SX(P[i + 1].x) - SX(P[i].x), dy = SY(P[i + 1].y) - SY(P[i].y), l = Math.hypot(dx, dy) || 1;
        items.push({ ax: mx, ay: my, w: 76, h: 38, px: mx + dy / l * 34, py: my - dx / l * 34 }); meta.push({ t: 'seg', i, mx, my, dx, dy, l });
      }
      for (let i = 1; i < P.length - 1; i++) {
        const p = P[i], a1 = Math.atan2(P[i - 1].y - p.y, P[i - 1].x - p.x), a2 = Math.atan2(P[i + 1].y - p.y, P[i + 1].x - p.x), dd = ((a2 - a1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, mid = a1 + dd / 2;
        items.push({ ax: SX(p.x), ay: SY(p.y), w: 62, h: 34, px: SX(p.x) + 58 * Math.cos(mid), py: SY(p.y) + 58 * Math.sin(mid) }); meta.push({ t: 'ang', i, p, a1, a2, dd });
      }
      const spots = placeLabels(items, P.map((p) => [SX(p.x), SY(p.y)]), P.slice(0, -1).map((p, i) => [SX(p.x), SY(p.y), SX(P[i + 1].x), SY(P[i + 1].y)]), { w: cv.clientWidth || 720, h: cv.clientHeight || 470 });
      meta.forEach((m, k) => { const it = items[k], sp = spots[k]; if (Math.hypot(sp.x - it.ax, sp.y - it.ay) > 46) el('line', { x1: it.ax, y1: it.ay, x2: sp.x, y2: sp.y, stroke: m.t === 'seg' ? '#1a73e8' : '#e8710a', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }); });
      meta.forEach((m, k) => {
        const sp = spots[k];
        if (m.t === 'seg') {
          const g = el('g', { 'data-seg': m.i, style: 'cursor:pointer' });
          el('rect', { x: sp.x - 38, y: sp.y - 19, width: 76, height: 38, rx: 9, fill: '#fff', stroke: '#1a73e8', 'stroke-width': 2 }, g);
          el('text', { x: sp.x, y: sp.y + 6, 'text-anchor': 'middle', 'font-size': 18, 'font-weight': 800, fill: '#1a73e8' }, g).textContent = r1(dist(P[m.i], P[m.i + 1]));
          el('text', { x: m.mx - m.dy / m.l * 14, y: m.my + m.dx / m.l * 14 + 4, 'text-anchor': 'middle', 'font-size': 13, fill: '#889', 'pointer-events': 'none' }).textContent = letter(m.i);
        } else {
          const r = 30, p = m.p; const g = el('g', { 'data-ang': m.i, style: 'cursor:pointer' });
          el('path', { d: `M${SX(p.x) + r * Math.cos(m.a1)},${SY(p.y) + r * Math.sin(m.a1)} A${r},${r} 0 0 ${m.dd > 0 ? 1 : 0} ${SX(p.x) + r * Math.cos(m.a2)},${SY(p.y) + r * Math.sin(m.a2)}`, fill: 'none', stroke: '#e8710a', 'stroke-width': 3 }, g);
          el('rect', { x: sp.x - 31, y: sp.y - 17, width: 62, height: 34, rx: 9, fill: '#fff3e0', stroke: '#e8710a', 'stroke-width': 2 }, g);
          el('text', { x: sp.x, y: sp.y + 6, 'text-anchor': 'middle', 'font-size': 17, 'font-weight': 800, fill: '#b45309' }, g).textContent = r1(angleAt(P, m.i)) + '°';
        }
      });
      P.forEach((p, i) => { el('circle', { cx: SX(p.x), cy: SY(p.y), r: i === drag ? 14 : i === sel ? 11 : 9, fill: i === sel ? '#1a73e8' : '#fff', stroke: '#1d2330', 'stroke-width': 3 }); el('circle', { cx: SX(p.x), cy: SY(p.y), r: 26, fill: 'transparent', 'data-pt': i, style: 'cursor:grab' }); });
      panel();
    }
    function panel() {
      const m = matOf(), ab = abwicklung(P, m.deduct90);
      ov.querySelector('#bp').innerHTML = `<label class="f">Bezeichnung<input data-f="bez" value="${esc(st.bez)}" placeholder="z. B. Attikaabdeckung"></label>
        <label class="f">Material<div class="row" style="flex-wrap:nowrap"><select data-f="material" style="flex:1">${opt.materials.map((x) => `<option ${x.name === st.material ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="b" data-a="newmat">＋</button></div></label>
        <div class="f">Farbe (RAL)<div class="row" style="gap:6px">${opt.colors.map((c) => `<span class="chip ${String(c) === String(st.color) ? 'on' : ''}" data-col="${esc(c)}"><i style="background:${colorHex(c)}"></i>${esc(c)}</span>`).join('')}<button class="b sm" data-a="newcol">＋</button></div></div>
        <label class="f">Farbseite<select data-f="side"><option value="o" ${st.side === 'o' ? 'selected' : ''}>Außenseite</option><option value="i" ${st.side === 'i' ? 'selected' : ''}>Innenseite</option><option value="b" ${st.side === 'b' ? 'selected' : ''}>beidseitig</option></select></label>
        <div class="f">Längen dieser Kantung<div id="lenlist">${st.lengths.map((l, i) => `<div class="row" style="flex-wrap:nowrap;gap:6px;margin-bottom:6px"><input data-lf="len" data-i="${i}" inputmode="decimal" value="${l.len || ''}" placeholder="Länge mm" style="flex:1;font-size:18px"><span>×</span><input data-lf="qty" data-i="${i}" inputmode="numeric" value="${l.qty || ''}" placeholder="Stk" style="width:70px;text-align:center;font-size:18px"><button class="b sm" data-a="dellen" data-i="${i}" ${st.lengths.length < 2 ? 'disabled' : ''}>✕</button></div>`).join('')}</div>
          <div class="row" style="gap:6px"><button class="b" data-a="addlen">＋ weitere Länge</button>${opt.lengths.map((l) => `<span class="chip" data-len="${l}">${l}</span>`).join('')}<button class="b sm" data-a="newlen">＋</button></div></div>
        <div class="f">Reihenfolge<div class="row" style="gap:6px"><span class="chip ${st.seq !== 'before' ? 'on' : ''}" data-seq="after">Erst kanten, dann ablängen</span><span class="chip ${st.seq === 'before' ? 'on' : ''}" data-seq="before">Erst auf Länge, dann kanten</span></div></div>`;
    }
    const num2 = (v) => num(v);
    const okLens = () => st.lengths.some((l) => l.len > 0 && l.qty > 0);
    function openBub(title, val, cb) { const b = ov.querySelector('#bb'); b.style.display = 'block'; ov.querySelector('#bbt').textContent = title; const i = ov.querySelector('#bbi'); i.value = val; bubCb = cb; setTimeout(() => { i.focus(); i.select(); }, 20); }
    const closeBub = () => { ov.querySelector('#bb').style.display = 'none'; bubCb = null; };
    const applyBub = () => { const f = bubCb; const v = num2(ov.querySelector('#bbi').value); closeBub(); if (f && v != null) f(v); };
    const doLen = (i, v) => { if (v > 0) { push(); setLen(P, i, v); fit(); draw(); } };
    const doAng = (i, v) => { if (v > 0 && v < 180) { push(); setAng(P, i, v); fit(); draw(); } };

    cv.addEventListener('pointerdown', (e) => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const an = e.target.closest('[data-ang]'), sg = e.target.closest('[data-seg]'), pt = e.target.closest('[data-pt]');
      if (an) { const i = +an.dataset.ang; openBub(`Winkel an Ecke ${letter(i - 1)}/${letter(i)} (Grad)`, r1(angleAt(P, i)), (v) => doAng(i, v)); return; }
      if (sg) { const i = +sg.dataset.seg; openBub(`Länge Schenkel ${letter(i)} (mm)`, r1(dist(P[i], P[i + 1])), (v) => doLen(i, v)); return; }
      closeBub();
      if (pt) { sel = +pt.dataset.pt; drag = sel; moved = false; push(); try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ } draw(); return; }
      if (mode === 'draw') { push(); P.push(snap(WX(x), WY(y), P[P.length - 1])); sel = P.length - 1; draw(); } else { sel = -1; draw(); }
    });
    cv.addEventListener('pointermove', (e) => {
      if (drag < 0) return; const r = cv.getBoundingClientRect(); const nx = Math.round(WX(e.clientX - r.left) / 5) * 5, ny = Math.round(WY(e.clientY - r.top) / 5) * 5;
      if (P[drag].x === nx && P[drag].y === ny) return; P[drag] = { x: nx, y: ny }; moved = true; draw();
    });
    const endDrag = () => { if (drag >= 0) { drag = -1; if (!moved) hist.pop(); else if (mode === 'edit') fit(); draw(); } };
    cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);

    const addOption = async (type) => {
      let v = {};
      const html = type === 'material' ? `<label class="f">Bezeichnung<input id="o1" placeholder="Aluminium 3,0 mm"></label><label class="f" style="margin-top:8px">Materialstärke (mm)<input id="o2" inputmode="decimal"></label>`
        : type === 'color' ? '<label class="f">RAL-Nummer oder Name<input id="o1" placeholder="z. B. 9010"></label>' : '<label class="f">Länge (mm)<input id="o1" inputmode="decimal" placeholder="z. B. 2500"></label>';
      const ok = await modal({ title: type === 'material' ? 'Neues Material' : type === 'color' ? 'Neue Farbe' : 'Neue Länge', html, buttons: [{ label: 'Abbrechen', value: false }, { label: 'Hinzufügen', value: true, cls: 'pri' }], onClose: (d) => { v = { a: d.querySelector('#o1').value, b: d.querySelector('#o2')?.value }; } });
      if (!ok) return;
      try {
        const res = await post('/api/bend-options', { type, value: type === 'material' ? { name: v.a, thickness: num(v.b) } : type === 'length' ? num(v.a) : v.a });
        app.config.bend = res; Object.assign(opt, res);
        if (type === 'material') st.material = String(v.a).trim(); if (type === 'color') st.color = String(v.a).trim(); if (type === 'length') { const e = st.lengths.find((l) => !(l.len > 0)); if (e) e.len = num(v.a); else st.lengths.push({ len: num(v.a), qty: 1 }); }
        draw();
      } catch (e) { app.toast(e.message, 'err'); }
    };
    ov.addEventListener('click', async (e) => {
      const t = e.target.closest('button,[data-col],[data-len],[data-seq],[data-a=setup]'); if (!t) return; const d = t.dataset;
      if (d.m) { mode = d.m; closeBub(); if (mode === 'edit') fit(); draw(); }
      else if (d.p) { push(); P = PRESETS[d.p].map(([x, y]) => ({ x, y })); mode = 'edit'; sel = -1; fit(); draw(); }
      else if (d.col) { st.color = d.col; draw(); }
      else if (d.len) { const e = st.lengths.find((l) => !(l.len > 0)); if (e) e.len = Number(d.len); else st.lengths.push({ len: Number(d.len), qty: 1 }); draw(); }
      else if (d.seq) { st.seq = d.seq; draw(); }
      else if (d.a === 'addlen') { st.lengths.push({ len: 0, qty: 1 }); draw(); }
      else if (d.a === 'dellen') { st.lengths.splice(+d.i, 1); draw(); }
      else if (d.s) { const i = ov.querySelector('#bbi'); i.value = r1((num2(i.value) || 0) + Number(d.s)); }
      else if (d.a === 'undo') { if (hist.length) { P = JSON.parse(hist.pop()); sel = -1; fit(); draw(); } }
      else if (d.a === 'del') { if (sel >= 0) { push(); P.splice(sel, 1); sel = -1; fit(); draw(); } }
      else if (d.a === 'clear') { push(); P = []; sel = -1; draw(); }
      else if (d.a === 'bbok') applyBub(); else if (d.a === 'bbx') closeBub();
      else if (d.a === 'newmat') addOption('material'); else if (d.a === 'newcol') addOption('color'); else if (d.a === 'newlen') addOption('length');
      else if (d.a === 'setup') setStep('setup');
      else if (d.a === 'next') { if (!okLens()) { app.toast('Bitte mindestens eine Länge mit Stückzahl eintragen', 'err'); return; } setStep('draw'); }
      else if (d.a === 'cancel') { finish(null); }
      else if (d.a === 'ok') {
        if (P.length < 2) { app.toast('Bitte mindestens eine Linie zeichnen', 'err'); return; }
        if (!okLens()) { app.toast('Bitte mindestens eine Länge mit Stückzahl eintragen', 'err'); return; }
        const lengths = st.lengths.filter((l) => l.len > 0 && l.qty > 0).map((l) => ({ len: l.len, qty: Math.floor(l.qty) }));
        finish({ ...st, lengths, qty: lengths.reduce((a, l) => a + l.qty, 0), length: Math.max(...lengths.map((l) => l.len)), pts: norm(P), abw: abwNow(), abwManual: Number(st.abwManual) > 0 ? Number(st.abwManual) : null });
      }
    });
    ov.querySelector('#bbi').addEventListener('keydown', (e) => { if (e.key === 'Enter') applyBub(); if (e.key === 'Escape') closeBub(); });
    ov.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.lf) { const l = st.lengths[+t.dataset.i]; if (l) { const v = num2(t.value); l[t.dataset.lf] = v > 0 ? (t.dataset.lf === 'qty' ? Math.floor(v) : v) : 0; } return; }
      if (t.dataset.f === 'abwManual') { const v = num2(t.value); st.abwManual = v > 0 ? v : null; draw(); return; }
      if (t.dataset.f) { st[t.dataset.f] = t.dataset.f === 'qty' ? Math.max(1, Math.floor(num2(t.value) || 1)) : t.value; draw(); }
      else if (t.dataset.leg != null) doLen(+t.dataset.leg, num2(t.value)); else if (t.dataset.ang != null) doAng(+t.dataset.ang, num2(t.value));
    });
    ov.addEventListener('input', (e) => { if (e.target.dataset.f === 'bez') st.bez = e.target.value; });
    function finish(res) { window.removeEventListener('resize', onResize); ov.remove(); document.body.classList.remove('noscroll'); resolve(res); }
    const onResize = () => { fit(); draw(); }; window.addEventListener('resize', onResize);
    setTimeout(() => { fit(); draw(); }, 30);
  });
}
