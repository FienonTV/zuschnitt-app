export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (n, d = 1) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d });
export const num = (v) => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
export const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString('de-DE') : '–');
export const fmtDateTime = (ts) => (ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–');
export const fmtDur = (ms) => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
export const fmtClock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, '0')).join(':'); };
export const isoDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const STATUS_DE = {
  draft: 'Entwurf', submitted: 'Eingereicht', released: 'Freigegeben', in_production: 'In Produktion',
  coating: 'Beschichtung', done: 'Abgeschlossen', archived: 'Archiviert',
};

// Maßeingabe mit Rechenausdruck, z. B. "b/2", "h-80", "(b-200)/3", "150,5+20". vars: { b, h } (Breite/Höhe). Kein eval.
export function calc(str, vars = {}) {
  if (str == null) return null; const src = String(str).trim().toLowerCase().replace(/,/g, '.').replace(/×|x(?=\s*\d)/g, '*').replace(/\s+/g, ''); if (!src) return null;
  const alias = { b: 'b', breite: 'b', h: 'h', 'höhe': 'h', hoehe: 'h' }; let i = 0; let bad = false;
  const peek = () => src[i];
  const number = () => { const m = /^\d*\.?\d+/.exec(src.slice(i)); if (!m) { bad = true; return 0; } i += m[0].length; return parseFloat(m[0]); };
  const factor = () => {
    const c = peek(); if (c === '-') { i++; return -factor(); } if (c === '+') { i++; return factor(); }
    if (c === '(') { i++; const v = expr(); if (peek() === ')') i++; else bad = true; return v; }
    if (/[a-zäöü]/.test(c || '')) { const m = /^[a-zäöü]+/.exec(src.slice(i))[0]; i += m.length; const k = alias[m]; if (!k || !Number.isFinite(vars[k])) { bad = true; return 0; } return vars[k]; }
    return number();
  };
  const term = () => { let v = factor(); for (;;) { const c = peek(); if (c === '*') { i++; v *= factor(); } else if (c === '/') { i++; const d = factor(); if (d === 0) bad = true; v = d === 0 ? 0 : v / d; } else if (c === '(' || /[a-zäöü]/.test(c || '') || /\d/.test(c || '')) { v *= factor(); /* 2b, 2(b) */ } else return v; } };
  const expr = () => { let v = term(); for (;;) { const c = peek(); if (c === '+') { i++; v += term(); } else if (c === '-') { i++; v -= term(); } else return v; } };
  const v = expr(); if (bad || i < src.length || !Number.isFinite(v)) return null; return v;
}
