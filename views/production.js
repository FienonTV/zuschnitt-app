import { esc, fmtClock, fmtDate, isoDay, STATUS_DE } from '../lib/util.js?v=mxrdb2af';
import { get, post } from '../lib/api.js?v=mxrdb2af';
import { colorizer, barHTML, cutSeq } from '../lib/planview.js?v=mxrdb2af';
import { labelsForTick, previewHTML, planContext, varsFor, toZPL, bendLabelFor } from '../lib/label.js?v=mxrdb2af';
import { bendSVG, colorHex, maßText, bendLens, bendLenAt, lensText, seqText } from '../lib/bend.js?v=mxrdb2af';
import { sheetHTML } from '../lib/sheetplan.js?v=mxrdb2af';
import { printZpl, checkPrinter, getCfg } from '../lib/printer.js?v=mxrdb2af';
import { modal, confirmBox, promptBox } from '../ui.js?v=mxrdb2af';

export async function mount(el, args, app) {
  const id = Number(args[0]); const me = app.user;
  if (!(me.isProduction || me.isOffice)) { app.go('#/order/' + id); return; }
  let bendTpl = null, o, cfg = {}, listView = false, labels = [], queue = [], busy = false, onlyOpen = false, check = null, timer = null, wantPrint = null, tplSel = null;
  const col = colorizer();
  const SUP = 'suppressPrintErr:' + id;
  let suppress = sessionStorage.getItem(SUP) === '1';
  const tplOf = () => labels.find((l) => l.id === (o.labelTemplateId || +tplSel)) || labels[0];

  const load = async () => {
    o = await get('/api/orders/' + id); o.plan ||= []; o.ticks ||= {};
    if (!['released', 'in_production', 'coating'].includes(o.status)) { app.toast(`Auftrag ist „${STATUS_DE[o.status]}“`); app.go('#/order/' + id); return false; }
    return true;
  };
  const loadQueue = async () => { queue = await get('/api/print-queue?orderId=' + id); };
  const keepScroll = (fn) => { const y = window.scrollY; fn(); window.scrollTo(0, y); };

  // ---------- Vorbereitung ----------
  const runCheck = async () => { check = null; drawPre(); check = await checkPrinter(); drawPre(); };
  function drawPre() {
    const cfg = getCfg();
    el.innerHTML = `<div class="row mid" style="margin-bottom:6px"><button class="ghost" data-act="back">← Produktion</button></div>
      <div class="card"><div class="row mid"><h1 style="font-size:24px">${esc(o.number)}</h1><span class="tag released">Freigegeben</span>${o.coating ? '<span class="tag">🎨 danach Beschichtung</span>' : ''}</div>
        <dl class="kv" style="margin:8px 0"><dt>Besteller</dt><dd>${esc(o.orderer)}</dd><dt>Wunschtermin</dt><dd>${o.dueDate ? fmtDate(Date.parse(o.dueDate)) : '–'}</dd>
        <dt>Bemerkung</dt><dd>${esc(o.note) || '–'}</dd><dt>Umfang</dt><dd>${o.totalBars - bendPieces()} Rohstücke · ${o.plan.length} Material(ien)${bends().length ? ` · ${bendPieces()} Kantteile in ${bends().length} Positionen` : ''}</dd></dl></div>
      <div class="card"><h2>🏷 Etikettendruck</h2>
        <div id="chk">${check ? check.steps.map((s) => `<div class="${s.ok ? 'okbox' : 'err'}" style="margin:4px 0">${s.ok ? '✓' : '✗'} ${esc(s.text)}</div>`).join('') : '<div class="info">Prüfe WLAN und Drucker …</div>'}</div>
        <div class="toolbar"><button data-act="recheck">Erneut prüfen</button><button data-act="settings">Druckereinstellungen</button></div>
        ${cfg.sim ? '<div class="hint">Simulation: Etiketten erscheinen im Büro unter „Drucker-Simulator“.</div>' : ''}
        <label class="f" style="max-width:360px;margin-top:10px">Etikettenvorlage<select id="tplsel">${labels.map((l) => `<option value="${l.id}" ${l.id === +tplSel ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
        <p style="margin:14px 0 4px"><b>Sollen für diesen Auftrag Etiketten gedruckt werden?</b></p>
        <div class="row"><button class="big pri" data-act="start" data-print="1" ${labels.length ? '' : 'disabled'}>Ja – Etiketten drucken &amp; Produktion starten</button>
        <button class="big" data-act="start" data-print="0">Nein – ohne Etiketten starten</button></div></div>`;
  }

  // ---------- Kantteile ----------
  const bends = () => o.data?.bends || [];
  const bendPieces = () => bends().reduce((a, b) => a + (Number(b.qty) || 0), 0);
  const bendDone = (bi) => new Set(o.ticks[`b.${bi}`] || []);
  const bendComplete = (bi) => bendDone(bi).size >= (Number(bends()[bi].qty) || 0);
  const currentBend = () => { const L = bends(); for (let bi = 0; bi < L.length; bi++) if (!bendComplete(bi)) return { bi }; return null; };
  const rowInfo = (bi) => { const d = bendDone(bi); let off = 0; return bendLens(bends()[bi]).map((l, k) => { const idxs = Array.from({ length: l.qty }, (_, j) => off + j); off += l.qty; return { k, len: l.len, qty: l.qty, idxs, done: idxs.filter((i) => d.has(i)).length }; }); };
  const stripInfo = (bi) => { const g = (o.data?.sheetPlan || []).flatMap((m) => m.groups.map((x) => ({ ...x, sheetL: m.sheetL }))).find((x) => x.key === `a${bi}`); return g || null; };
  function bendSteps(bi) {
    const b = bends()[bi]; const g = b.seq === 'before' ? null : stripInfo(bi);
    return b.seq === 'before'
      ? '<div class="bsteps before"><span><b>①</b> Streifen auf <u>Länge</u> schneiden</span><span><b>②</b> dann kanten</span></div>'
      : `<div class="bsteps after"><span><b>①</b> Streifen <u>kanten</u>${g ? ` <small>(${g.stripCount} Streifen, Breite ${g.abw})</small>` : ''}</span><span><b>②</b> dann auf die Längen <u>ablängen</u></span></div>`;
  }
  function bendRows(bi, locked, big) {
    return `<table class="brows${big ? ' big' : ''}"><thead><tr><th>Länge</th><th>fertig</th><th></th></tr></thead><tbody>${rowInfo(bi).map((r) => {
      const full = r.done >= r.qty;
      return `<tr class="${full ? 'full' : ''}"><td class="bl">${r.len} mm</td><td class="bd"><b>${r.done}</b> / ${r.qty}${full ? ' ✓' : ''}</td><td class="ba">${locked ? '' : `<button class="ok plus" data-act="brow" data-bi="${bi}" data-k="${r.k}" ${full ? 'disabled' : ''}>＋ 1${o.printLabels && bendTpl ? ' 🏷' : ''}</button><button data-act="browall" data-bi="${bi}" data-k="${r.k}" ${full ? 'disabled' : ''}>alle</button><button data-act="browundo" data-bi="${bi}" data-k="${r.k}" ${r.done ? '' : 'disabled'}>− 1</button>`}</td></tr>`; }).join('')}</tbody></table>`;
  }
  const bendInfo = (b) => `${esc(b.material)} · RAL ${esc(b.color)} · <b>${esc(lensText(b))}</b> mm<div class="seqtag ${b.seq === 'before' ? 'before' : 'after'}">${esc(seqText(b))}</div>`;
  let bchain = Promise.resolve();
  function bendTick(bi, idx, on) {
    const key = `b.${bi}`; const b = bends()[bi];
    const t = new Set(o.ticks[key] || []); const had = t.has(idx); on ? t.add(idx) : t.delete(idx);
    if (on && !had) o.tickedCount++; if (!on && had) o.tickedCount--;
    o.ticks[key] = [...t].sort((x, y) => x - y);
    draw(); pending++;
    bchain = bchain.then(() => post(`/api/orders/${id}/ticks`, { key, idx, on })).catch(async (e) => { app.toast(e.message, 'err'); try { await load(); } catch { /* ignore */ } })
      .finally(() => { pending--; if (!pending) draw(); });
    if (on && o.printLabels && bendTpl) printForLabels(bendLabelFor(o, bendTpl.template, bi, idx, me.name), bendTpl).then((ok) => { if (!ok) bendTick(bi, idx, false); }).catch(() => {});
  }
  function bendCard(bi, locked) {
    const b = bends()[bi]; const done = bendComplete(bi);
    if (onlyOpen && done) return '';
    return `<div class="pcard${done ? ' done' : ''}"><div class="top"><span class="nr">K${bi + 1}</span><span class="big">${esc(b.bez || 'Kantung')}</span><span class="sp"></span><span class="prog${done ? ' full' : ''}" style="font-size:17px">${bendDone(bi).size}/${b.qty}</span></div>
      <div class="row" style="gap:14px;align-items:center"><div class="thumbbox" style="background:#f6f7fa;border-radius:8px">${bendSVG(b.pts, { w: 220, h: 130, color: b.color, side: b.side, dims: true })}</div><div style="flex:1;min-width:200px">${esc(b.material)} · RAL ${esc(b.color)}<div class="hint">${esc(maßText(b.pts))}</div>${bendSteps(bi)}</div></div>
      ${bendRows(bi, locked, false)}</div>`;
  }

  // ---------- Arbeitsansicht ----------
  const mySegs = () => o.segments.filter((s) => s.userId === me.id);
  const myOpen = () => mySegs().find((s) => !s.endedAt);
  const myMs = () => mySegs().reduce((a, s) => a + ((s.endedAt ?? Date.now()) - s.startedAt), 0);
  const others = () => [...new Set(o.segments.filter((s) => !s.endedAt && s.userId !== me.id).map((s) => s.userName))];

  function patternCard(mi, pi, p, locked) {
    const key = `${mi}.${pi}`; const ticked = new Set(o.ticks[key] || []); const done = ticked.size >= p.count;
    if (onlyOpen && done) return '';
    let grid = '';
    for (let i = 0; i < p.count; i++) grid += `<button class="tb${ticked.has(i) ? ' on' : ''}${i % 10 === 9 ? ' gap' : ''}" data-act="box" data-key="${key}" data-i="${i}" ${locked ? 'disabled' : ''}>${ticked.has(i) ? '✓' : i + 1}</button>`;
    return `<div class="pcard${done ? ' done' : ''}"><div class="top"><span class="nr">${mi + 1}.${pi + 1}</span><span class="big">${p.remId ? `♻ Reststück R${p.remId}` : 'Rohstück'} ${p.stockLen}</span>
      <span class="hint">${p.parts.length} Teile · Rest ${Math.round(p.waste)}</span><span class="sp"></span><span class="prog${done ? ' full' : ''}" style="font-size:17px">${ticked.size}/${p.count}</span></div>
      <div style="margin:6px 0 2px;font-size:15px">${cutSeq(p.parts)}</div>${barHTML(p, col)}
      ${locked ? '' : `<div class="tickrow"><button class="ok plus" data-act="next" data-key="${key}" ${done ? 'disabled' : ''}>＋ 1 Rohstück fertig${o.printLabels ? ' 🏷' : ''}</button><button data-act="undo" data-key="${key}" ${ticked.size ? '' : 'disabled'}>− 1 zurück</button></div>`}
      ${p.remId && !locked && !done ? `<div class="hint" style="margin-top:6px">Dieses Stück kommt aus dem Restlager. <button class="ghost danger" data-act="remmiss" data-key="${key}">Reststück nicht auffindbar</button></div>` : ''}
      <div class="bxgrid">${grid}</div></div>`;
  }

  function headerHTML(locked) {
    const open = myOpen(); const pct = o.totalBars ? (o.tickedCount / o.totalBars) * 100 : 0; const tpl = tplOf();
    return `<div class="pstick"><div class="row mid">
        <div><div class="row mid"><b style="font-size:20px">${esc(o.number)}</b><span class="tag ${o.status}">${STATUS_DE[o.status]}</span></div><div class="hint">${esc(o.orderer)}</div></div>
        <div style="min-width:160px;flex:1"><div class="bar1" style="height:12px"><i style="width:${pct}%"></i></div><b>${o.tickedCount}/${o.totalBars}</b> ${bends().length ? 'Stück' : 'Rohstücke'}</div>
        <div><div class="clock${open ? ' run' : ''}" id="clock">${fmtClock(myMs())}</div><div class="hint">Meine Zeit · ${esc(me.name)}</div></div>
        <button class="big ${open ? '' : 'pri'}" data-act="time">${open ? '⏸ Pause' : '▶ Zeit starten'}</button>
        <span class="sp"></span>
        <div style="text-align:right"><button data-act="printcfg">🏷 Etiketten: <b>${o.printLabels ? 'an' : 'aus'}</b></button>
        ${o.printLabels ? `<button data-act="queue" class="${queue.length ? 'danger' : ''}">Warteschlange (${queue.length})</button>` : ''}</div>
        <button class="big" data-act="leave" title="Feierabend: Zeit stoppen, Auftrag bleibt für morgen offen">⏹ Für heute beenden</button>
        <button class="big ok" data-act="finish" ${(!locked && o.tickedCount < o.totalBars) ? 'disabled title="Erst möglich, wenn alles fertig ist"' : ''}>✓ Auftrag abschließen</button></div>
        ${others().length ? `<div class="hint" style="margin-top:4px">Außerdem aktiv: ${others().map(esc).join(', ')}</div>` : ''}
        ${o.printLabels && tpl && o.plan.length ? `<div class="hint">Vorlage: ${esc(tpl.name)} · ${tpl.template.scope === 'bar' ? '1 Etikett je Rohstück' : '1 Etikett je Teil'}</div>` : ''}${o.printLabels && bendTpl && bends().length ? `<div class="hint">Kantteile: ${esc(bendTpl.name)}</div>` : ''}</div>`;
  }

  // ---------- Ablauf-Modus (Modus 2): ein Teil nach dem anderen ----------
  const partsDone = (key, idx) => new Set(o.partTicks?.[`${key}.${idx}`] || []);
  function currentBar() {
    for (let mi = 0; mi < o.plan.length; mi++) for (let pi = 0; pi < o.plan[mi].patterns.length; pi++) {
      const p = o.plan[mi].patterns[pi]; const key = `${mi}.${pi}`; const t = new Set(o.ticks[key] || []);
      for (let idx = 0; idx < p.count; idx++) if (!t.has(idx)) return { mi, pi, idx, key, p, nr: `${mi + 1}.${pi + 1}`, material: o.plan[mi].material };
    }
    return null;
  }
  function drawGuided() {
    const cur = currentBar(); const open = myOpen();
    keepScroll(() => {
      let body;
      const cb = !cur && currentBend();
      if (cb) {
        const b = bends()[cb.bi]; const posNo = cb.bi + 1;
        body = `<div class="card"><div class="gcap"><b class="l">Kantung ${posNo} von ${bends().length}</b><span>${bendDone(cb.bi).size}/${b.qty} Stück fertig · gesamt ${o.tickedCount}/${o.totalBars}</span><span style="font-size:20px"><b>${esc(b.bez || 'Kantung')}</b></span></div>
          <div class="curpart" style="background:#eef3fb;color:#1d2330"><div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap;justify-content:center">${bendSVG(b.pts, { w: 420, h: 240, color: b.color, side: b.side, dims: true, big: true })}
          <div style="text-align:left"><div style="font-size:18px">${esc(b.material)}</div><div style="font-size:18px"><span style="display:inline-block;width:16px;height:16px;border-radius:50%;background:${colorHex(b.color)};border:1px solid #0004;vertical-align:-2px"></span> RAL ${esc(b.color)} (${b.side === 'i' ? 'Innenseite' : b.side === 'b' ? 'beidseitig' : 'Außenseite'})</div>${bendSteps(cb.bi)}</div></div></div>
          ${bendRows(cb.bi, false, true)}
          <div class="toolbar"><button data-act="gundo">↩ Letztes Stück zurücknehmen</button><span class="sp"></span><button class="ghost" data-act="listview">Listenansicht</button></div></div>`;
      } else if (!cur) body = '<div class="okbox" style="font-size:20px;margin:16px 0">✓ Alles ist fertig. Oben „Auftrag abschließen“ drücken.</div>';
      else {
        const { p, key, idx } = cur; const done = partsDone(key, idx);
        const nextPos = p.parts.findIndex((_, i) => !done.has(i));
        const tot = p.stockLen;
        const segs = p.parts.map((x, i) => `<div class="seg${done.has(i) ? ' fin' : ' todo'}${i === nextPos ? ' cur' : ''}" style="width:${(x.len / tot) * 100}%;background:${col(x.len, x.label)}">${(x.len / tot) * 100 > 4 ? x.len : ''}${(x.len / tot) * 100 > 9 && x.label ? '<small>' + esc(x.label) + '</small>' : ''}</div>`);
        const rest = p.waste + p.kerfLoss; if (rest > 0) segs.push(`<div class="seg waste" style="width:${(rest / tot) * 100}%">${rest / tot > 0.06 ? 'Rest ' + Math.round(p.waste) : ''}</div>`);
        const part = p.parts[nextPos]; const lastOne = done.size + 1 >= p.parts.length;
        body = `<div class="card"><div class="gcap"><b class="l">Rohstück ${o.tickedCount + 1} von ${o.totalBars}</b>
          <span>${esc(cur.material)}</span><span>Plan ${cur.nr}</span>
          <span style="font-size:20px"><b>${p.remId ? '♻ Reststück R' + p.remId + ' · ' : 'Rohlänge '}${p.stockLen} mm</b></span></div>
          <div class="gbar">${`<div class="bar">${segs.join('')}</div>`}</div>
          ${p.remId ? `<div class="hint" style="margin-top:6px">Dieses Stück kommt aus dem Restlager. <button class="ghost danger" data-act="remmiss" data-key="${key}">Reststück nicht auffindbar</button></div>` : ''}
          <div class="nextlist">${p.parts.map((x, i) => `<span class="${done.has(i) ? 'd' : ''}">${i + 1}. ${x.len}${x.label ? ' ' + esc(x.label) : ''}</span>`).join('')}</div>
          <div class="curpart" style="background:${col(part.len, part.label)}"><span class="cpn">Teil ${nextPos + 1} von ${p.parts.length}</span><b>${part.len} mm</b>${part.label ? `<span class="cpl">${esc(part.label)}</span>` : ''}</div>
          <button class="cpbtn" data-act="gpart" data-key="${key}" data-i="${idx}" data-pos="${nextPos}">✓ Teil fertigstellen${o.printLabels ? ' <small>(Etikett wird gedruckt)</small>' : ''}</button>
          <div class="toolbar"><button data-act="gundo" ${done.size || o.tickedCount ? '' : 'disabled'}>↩ Letztes Teil zurücknehmen</button><span class="sp"></span><button class="ghost" data-act="listview">Listenansicht</button></div></div>`;
      }
      el.innerHTML = `<div class="guide">${headerHTML(false)}${o.note ? `<div class="info"><b>Bemerkung:</b> ${esc(o.note)}</div>` : ''}${body}<div style="height:60px"></div></div>`;
    });
    startClock();
  }
  async function printLabs(labs) { return printForLabels(labs); }
  // Sofort umschalten (optimistisch); Drucken und Speichern laufen im Hintergrund, Speichern der Reihe nach.
  let chain = Promise.resolve(), pending = 0;
  function partTick(key, idx, pos, on) {
    const [mi, pi] = key.split('.').map(Number); const p = o.plan[mi].patterns[pi]; const tpl = tplOf();
    const wasDone = partsDone(key, idx).size;
    let labs = [];
    if (on && o.printLabels && tpl) {
      if (tpl.template.scope === 'bar') { if (wasDone + 1 >= p.parts.length) labs = labelsForTick(o, tpl.template, key, idx, me.name); }
      else { const vars = varsFor(planContext(o, mi, pi), idx, pos, me.name); labs = [{ zpl: toZPL(tpl.template, vars), vars, label: `Teil ${vars['teil.nr']} (${vars['teil.laenge']})` }]; }
    }
    // lokaler Zustand
    const k = `${key}.${idx}`; const set = new Set(o.partTicks?.[k] || []); on ? set.add(pos) : set.delete(pos);
    (o.partTicks ||= {})[k] = [...set].sort((x, y) => x - y);
    const t = new Set(o.ticks[key] || []);
    if (on && set.size >= p.parts.length && !t.has(idx)) { t.add(idx); o.tickedCount++; }
    if (!on && t.delete(idx)) o.tickedCount--;
    o.ticks[key] = [...t];
    draw();
    pending++;
    chain = chain.then(() => post(`/api/orders/${id}/parts`, { key, idx, pos, on })).catch(async (e) => {
      app.toast(e.message, 'err'); try { await load(); } catch { /* ignore */ }
    }).finally(() => { pending--; if (!pending) draw(); });
    if (labs.length) printForLabels(labs).then((ok) => { if (!ok) partTick(key, idx, pos, false); }).catch(() => {});
  }
  function lastPart() { // zuletzt abgehaktes Teil (für „zurücknehmen“)
    const cur = currentBar(); const prevBars = [];
    if (cur) { const d = partsDone(cur.key, cur.idx); if (d.size) return { key: cur.key, idx: cur.idx, pos: Math.max(...d) }; }
    for (let mi = o.plan.length - 1; mi >= 0; mi--) for (let pi = o.plan[mi].patterns.length - 1; pi >= 0; pi--) {
      const key = `${mi}.${pi}`; const t = o.ticks[key] || []; if (t.length) { const idx = Math.max(...t); return { key, idx, pos: o.plan[mi].patterns[pi].parts.length - 1 }; }
    }
    return prevBars[0] || null;
  }
  const draw = () => { o.plan ||= []; o.ticks ||= {}; return drawNow(); };
  const drawNow = () => (o.status === 'in_production' && cfg.prodMode === '2' && !listView ? drawGuided() : drawWork());

  function drawWork() {
    const locked = o.status !== 'in_production';
    keepScroll(() => {
      el.innerHTML = `${headerHTML(locked)}
        ${o.note ? `<div class="info"><b>Bemerkung:</b> ${esc(o.note)}</div>` : ''}
        ${locked ? '<div class="warnbox">🎨 <b>Beschichtung:</b> Alle Rohstücke sind geschnitten. Bitte Zeit für die Beschichtung erfassen und danach „Beschichtung abgeschlossen“ drücken.</div>' : ''}
        ${cfg.prodMode === '2' && !locked ? '<div class="toolbar"><button class="pri" data-act="guideview">▶ Zurück zum Ablauf</button></div>' : ''}
        <label class="chk" style="margin:6px 0"><input type="checkbox" id="onlyopen" ${onlyOpen ? 'checked' : ''}>Nur offene Pläne anzeigen</label>
        ${o.plan.map((m, mi) => `<h2 style="margin:16px 0 4px">${esc(m.material)} <span class="hint">· ${m.stockUsed} Rohstücke</span></h2>${m.patterns.map((p, pi) => patternCard(mi, pi, p, locked)).join('')}`).join('')}
        ${bends().length ? `<h2 style="margin:16px 0 4px">Kantteile <span class="hint">· ${bendPieces()} Stück</span></h2>${o.data?.sheetPlan?.length ? `<details style="margin-bottom:8px"><summary style="font-weight:700;padding:8px 0">📐 Tafelzuschnitt / Streifenliste anzeigen</summary>${sheetHTML(o.data.sheetPlan, esc)}</details>` : ''}${bends().map((_, bi) => bendCard(bi, locked)).join('')}` : ''}
        <div style="height:60px"></div>`;
    });
    startClock();
  }
  function startClock() {
    clearInterval(timer);
    timer = setInterval(() => { const c = el.querySelector('#clock'); if (c) c.textContent = fmtClock(myMs()); }, 1000);
  }

  // ---------- Druck beim Abhaken ----------
  async function queueLabels(labs, tpl) {
    for (const l of labs) await post('/api/print-queue', { orderId: id, label: l.label, zpl: l.zpl, preview: { template: tpl.template, vars: l.vars } });
    await loadQueue();
  }
  const printForTick = (key, idx) => { const tpl = tplOf(); return tpl ? printForLabels(labelsForTick(o, tpl.template, key, idx, me.name)) : true; };
  async function printForLabels(labs, tplArg) {
    const tpl = tplArg || tplOf(); if (!tpl || !labs.length) return true;
    const zpl = labs.map((l) => l.zpl).join('\n'); const items = labs.map((l) => ({ zpl: l.zpl, template: tpl.template, vars: l.vars }));
    for (;;) {
      try { await printZpl(zpl, items); return true; } catch (err) {
        if (suppress) { await queueLabels(labs, tpl); app.toast('Drucker nicht erreichbar – Etikett liegt in der Warteschlange', 'err'); return true; }
        let sup = false;
        const c = await modal({
          title: 'Drucker nicht erreichbar', dismiss: false,
          html: `<div class="err">${esc(err.message)}</div><p>Das Etikett (${labs.length} Stück) wurde <b>nicht</b> gedruckt.</p>
            <label class="chk"><input type="checkbox" id="sup">Meldung für diesen Auftrag nicht mehr anzeigen</label><div class="hint">Etiketten, die nicht gedruckt werden konnten, kommen dann automatisch in die Warteschlange und können später gedruckt werden.</div>`,
          buttons: [{ label: 'Abbrechen (nicht abhaken)', value: 'cancel' }, { label: 'Haken setzen – Etikett später drucken', value: 'skip' }, { label: 'Erneut versuchen', value: 'retry', cls: 'pri' }],
          onClose: (d) => { sup = d.querySelector('#sup').checked; },
        });
        if (c === 'retry') continue;
        if (c === 'skip') { if (sup) { suppress = true; sessionStorage.setItem(SUP, '1'); } await queueLabels(labs, tpl); return true; }
        return false;
      }
    }
  }
  async function tick(key, idx, on) {
    if (busy) return; busy = true;
    try {
      if (on && o.printLabels && !(await printForTick(key, idx))) return;
      const r = await post(`/api/orders/${id}/ticks`, { key, idx, on });
      o.ticks = r.ticks; o.tickedCount = r.tickedCount;
    } catch (e) { app.toast(e.message, 'err'); } finally { busy = false; }
    draw();
  }
  const count = (key) => (o.ticks[key] || []).length;
  const firstOpen = (key) => { const t = new Set(o.ticks[key] || []); const [mi, pi] = key.split('.').map(Number); const n = o.plan[mi].patterns[pi].count; for (let i = 0; i < n; i++) if (!t.has(i)) return i; return -1; };

  async function showQueue() {
    await loadQueue();
    const list = (q) => q.length ? q.map((x) => `<div class="simitem" data-q="${x.id}"><div class="row mid"><b>${esc(x.label)}</b><span class="sp"></span><button class="ghost danger" data-qdel="${x.id}">verwerfen</button></div>${x.preview ? previewHTML(x.preview.template, x.preview.vars, 3) : ''}</div>`).join('') : '<p class="hint">Keine wartenden Etiketten.</p>';
    await modal({
      title: `Wartende Etiketten (${queue.length})`, wide: true, buttons: [{ label: 'Schließen', value: true }],
      html: `<div id="qmsg"></div><div class="toolbar"><button class="pri" id="qall" ${queue.length ? '' : 'disabled'}>Alle jetzt drucken</button></div><div class="simlist" id="qlist">${list(queue)}</div>`,
      onOpen: (d) => {
        const refresh = () => { d.querySelector('#qlist').innerHTML = list(queue); d.querySelector('#qall').disabled = !queue.length; d.querySelector('h3').textContent = `Wartende Etiketten (${queue.length})`; };
        d.querySelector('#qall').onclick = async () => {
          const msg = d.querySelector('#qmsg'); msg.innerHTML = '';
          for (const x of [...queue]) {
            try { await printZpl(x.zpl, [{ zpl: x.zpl, ...(x.preview || {}) }]); await post(`/api/print-queue/${x.id}/printed`); queue = queue.filter((y) => y.id !== x.id); refresh(); }
            catch (e) { msg.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
          }
          app.toast('Alle Etiketten gedruckt', 'ok');
        };
        d.addEventListener('click', async (e) => { const b = e.target.closest('[data-qdel]'); if (b) { await fetchDel(b.dataset.qdel); queue = queue.filter((y) => y.id !== +b.dataset.qdel); refresh(); } });
      },
    });
    draw();
  }
  const fetchDel = (qid) => import('../lib/api.js?v=mxrdb2af').then((m) => m.del('/api/print-queue/' + qid));

  async function printConfig() {
    let on = o.printLabels, sel = o.labelTemplateId || labels[0]?.id;
    const r = await modal({
      title: 'Etikettendruck für diesen Auftrag',
      html: `<label class="chk"><input type="checkbox" id="pon" ${on ? 'checked' : ''}>Etiketten beim Abhaken drucken</label>
        <label class="f" style="margin-top:10px">Vorlage<select id="psel">${labels.map((l) => `<option value="${l.id}" ${l.id === sel ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>`,
      buttons: [{ label: 'Abbrechen', value: false }, { label: 'Speichern', value: true, cls: 'pri' }], onClose: (d) => { on = d.querySelector('#pon').checked; sel = +d.querySelector('#psel').value; },
    });
    if (!r) return;
    o = await post(`/api/orders/${id}/action`, { action: 'set_print', printLabels: on, templateId: sel }); draw();
  }

  // ---------- Klicks ----------
  el.addEventListener('change', (e) => {
    if (e.target.id === 'tplsel') tplSel = e.target.value;
    if (e.target.id === 'onlyopen') { onlyOpen = e.target.checked; drawWork(); }
  });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b || b.disabled) return;
    const key = b.dataset.key;
    try {
      switch (b.dataset.act) {
        case 'back': app.go('#/prod'); break;
        case 'settings': app.go('#/settings'); break;
        case 'recheck': runCheck(); break;
        case 'start': {
          const pr = b.dataset.print === '1';
          if (pr && check && !check.ok && !getCfg().sim) {
            if (!(await confirmBox('Der Drucker ist aktuell nicht bereit. Trotzdem mit Etiketten starten?\nNicht gedruckte Etiketten landen in der Warteschlange.', 'Trotzdem starten'))) return;
          }
          const tplId = +(el.querySelector('#tplsel')?.value || labels[0]?.id) || null;
          o = await post(`/api/orders/${id}/action`, { action: 'start', printLabels: pr, templateId: tplId });
          o = await post(`/api/orders/${id}/time`, { action: 'start' });
          app.toast('Produktion gestartet', 'ok'); await loadQueue(); draw(); break;
        }
        case 'time': o = await post(`/api/orders/${id}/time`, { action: myOpen() ? 'stop' : 'start' }); draw(); break;
        case 'box': { const i = +b.dataset.i; const on = !(o.ticks[key] || []).includes(i); await tick(key, i, on); break; }
        case 'next': { const i = firstOpen(key); if (i >= 0) await tick(key, i, true); break; }
        case 'undo': { const t = o.ticks[key] || []; if (t.length) await tick(key, Math.max(...t), false); break; }
        case 'gpart': partTick(key, +b.dataset.i, +b.dataset.pos, true); break;
        case 'brow': case 'browall': case 'browundo': {
          const bi = +b.dataset.bi, r = rowInfo(bi)[+b.dataset.k]; if (!r) break; const d = bendDone(bi);
          if (b.dataset.act === 'browundo') { const last = [...r.idxs].reverse().find((i) => d.has(i)); if (last != null) bendTick(bi, last, false); }
          else { const todo = r.idxs.filter((i) => !d.has(i)); (b.dataset.act === 'brow' ? todo.slice(0, 1) : todo).forEach((i) => bendTick(bi, i, true)); }
          break;
        }
        case 'gundo': { if (!currentBar()) { for (let bi = bends().length - 1; bi >= 0; bi--) { const d = bendDone(bi); if (d.size) { bendTick(bi, Math.max(...d), false); return; } } } const lp = lastPart(); if (lp) partTick(lp.key, lp.idx, lp.pos, false); break; }
        case 'listview': listView = true; drawWork(); break;
        case 'guideview': listView = false; draw(); break;
        case 'remmiss': {
          if (!(await confirmBox('Reststück nicht auffindbar?\nDas Stück wird aus dem Restlager gelöscht und der Auftrag zur Neuplanung ans Büro zurückgegeben. Bereits abgehakte Rohstücke dieses Auftrags werden dabei zurückgesetzt.', 'Meldung senden', 'Abbrechen', true))) break;
          await post(`/api/orders/${id}/remnant-missing`, { key }); app.toast('Auftrag ans Büro zurückgegeben', 'ok'); app.go('#/prod'); break;
        }
        case 'queue': await showQueue(); break;
        case 'printcfg': await printConfig(); break;
        case 'leave': {
          const name = await promptBox('Für heute beenden', 'Dein Name (für die Statistik)', me.name, false);
          if (name === null) return; if (!name.trim()) { app.toast('Bitte den Namen eintragen', 'err'); return; }
          await post(`/api/orders/${id}/action`, { action: 'leave', name: name.trim() });
          app.toast('Für heute beendet – der Auftrag bleibt offen, Zeit gestoppt', 'ok'); app.go('#/prod'); break;
        }
        case 'finish': {
          if (o.status !== 'coating' && o.tickedCount < o.totalBars) { app.toast('Der Auftrag kann erst abgeschlossen werden, wenn alles fertig ist', 'err'); return; }
          const name = await promptBox(o.status === 'coating' ? 'Beschichtung & Auftrag abschließen' : 'Auftrag abschließen', 'Dein Name (für die Statistik). Danach ist der Auftrag dauerhaft beendet.', me.name, false);
          if (name === null) return; if (!name.trim()) { app.toast('Bitte den Namen eintragen', 'err'); return; }
          const act = o.status === 'coating' ? 'finish_coating' : 'finish_production';
          o = await post(`/api/orders/${id}/action`, { action: act, name: name.trim() });
          if (o.status === 'coating') { app.toast('Weiter mit Beschichtung', 'ok'); draw(); } else { app.toast('Auftrag abgeschlossen', 'ok'); app.go('#/prod'); }
          break;
        }
      }
    } catch (err) { app.toast(err.message, 'err'); }
  });

  // ---------- Start ----------
  labels = await get('/api/labels'); bendTpl = labels.find((l) => l.template.scope === 'bend') || null; labels = labels.filter((l) => l.template.scope !== 'bend');
  cfg = await get('/api/config').catch(() => ({}));
  if (!(await load())) return;
  tplSel = o.labelTemplateId || labels[0]?.id;
  await loadQueue();
  if (o.status === 'released') { drawPre(); runCheck(); } else draw();
  return {
    destroy: () => clearInterval(timer),
    onEvent: async (m) => {
      if (m.type === 'queue') { await loadQueue().catch(() => {}); return; }
      if (m.type === 'order' && (m.id === id || m.id == null) && !busy && !pending && !document.querySelector('.overlay')) {
        try { const prev = o.status; if (!(await load())) return; if (prev === 'released' && o.status === 'released') return; draw(); } catch { /* ignore */ }
      }
    },
  };
}
