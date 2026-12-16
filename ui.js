import { esc } from './lib/util.js?v=mxqdd45d';

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'err' ? 6000 : 2800);
}

// Dialog. buttons: [{label, value, cls}]. Gibt den Wert des gedrückten Buttons zurück (null = abgebrochen).
export function modal({ title = '', html = '', buttons = [{ label: 'OK', value: true, cls: 'pri' }], dismiss = true, wide = false, onOpen, onClose }) {
  return new Promise((resolve) => {
    const ov = document.createElement('div'); ov.className = 'overlay noprint';
    ov.innerHTML = `<div class="dialog${wide ? ' wide' : ''}" role="dialog"><h3>${esc(title)}</h3><div class="dbody">${html}</div>
      <div class="dbtns">${buttons.map((b, i) => `<button class="${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const close = (v) => { onClose?.(ov); ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape' && dismiss) close(null); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (b) return close(buttons[+b.dataset.i].value);
      if (e.target === ov && dismiss) close(null);
    });
    document.body.appendChild(ov);
    onOpen?.(ov, close);
    ov.querySelector('input,textarea,select')?.focus();
  });
}
export const confirmBox = async (text, yes = 'OK', no = 'Abbrechen', danger = false) =>
  (await modal({ title: 'Bitte bestätigen', html: `<p>${esc(text).replace(/\n/g, '<br>')}</p>`, buttons: [{ label: no, value: false }, { label: yes, value: true, cls: danger ? 'danger' : 'pri' }] })) === true;
export async function promptBox(title, label, value = '', multiline = false) {
  let out = null;
  const r = await modal({
    title, html: `<label class="f">${esc(label)}${multiline ? `<textarea id="pb" rows="3">${esc(value)}</textarea>` : `<input id="pb" value="${esc(value)}">`}</label>`,
    buttons: [{ label: 'Abbrechen', value: false }, { label: 'OK', value: true, cls: 'pri' }], onClose: (el) => { out = el.querySelector('#pb').value; },
  });
  return r ? out : null;
}
export const alertBox = (title, text) => modal({ title, html: `<p>${esc(text).replace(/\n/g, '<br>')}</p>` });
export const dl = (filename, blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
