// Einfache verschiebbare Info-Fenster im Terminal-Stil (Flugzeug, Flughafen, ...).
// Ein Fenster pro "slot": ein neues Objekt im selben Slot ersetzt den Inhalt.
const slots = new Map();
let zTop = 60;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function infoWindow(slot, { title, width = 380, left, top = 44, onClose } = {}) {
  let w = slots.get(slot);
  if (w) {
    w.cleanup();
    w.setTitle(title);
    w.onClose = onClose;
    bringToFront(w.el);
    return w;
  }
  const el = document.createElement('div');
  el.className = 'win term info-win';
  el.style.width = Math.min(width, innerWidth - 16) + 'px';
  el.style.left = (left ?? Math.max(8, innerWidth - Math.min(width, innerWidth - 16) - 12)) + 'px';
  el.style.top = top + 'px';
  el.innerHTML = `<div class="term-title"><span class="t"></span><span class="btns"><button class="icon-btn" data-a="close" title="Schließen">✕</button></span></div><div class="info-body"></div>`;
  document.getElementById('windows').append(el);
  w = {
    el,
    body: el.querySelector('.info-body'),
    timers: [],
    onClose,
    setTitle(t) { el.querySelector('.t').textContent = t; },
    every(ms, fn) { this.timers.push(setInterval(fn, ms)); },
    cleanup() { this.timers.forEach(clearInterval); this.timers = []; },
    close() { this.cleanup(); el.remove(); slots.delete(slot); this.onClose?.(); },
  };
  w.setTitle(title);
  el.querySelector('[data-a=close]').onclick = () => w.close();
  el.addEventListener('pointerdown', () => bringToFront(el));
  drag(el, el.querySelector('.term-title'));
  slots.set(slot, w);
  bringToFront(el);
  return w;
}

export function closeWindow(slot) { slots.get(slot)?.close(); }

function bringToFront(el) {
  document.querySelectorAll('.win.focused').forEach((e) => e.classList.remove('focused'));
  el.classList.add('focused');
  el.style.zIndex = ++zTop;
}

function drag(el, handle) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const sx = e.clientX, sy = e.clientY, ox = el.offsetLeft, oy = el.offsetTop;
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      el.style.left = Math.min(innerWidth - 60, Math.max(-el.offsetWidth + 80, ox + ev.clientX - sx)) + 'px';
      el.style.top = Math.min(innerHeight - 30, Math.max(0, oy + ev.clientY - sy)) + 'px';
    };
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
}
