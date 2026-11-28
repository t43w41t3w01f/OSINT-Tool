// Systemprotokoll unten links.
const lines = () => document.getElementById('log-lines');
const MAX = 200;

export function log(msg, level = 'info') {
  const el = lines();
  const ts = new Date().toISOString().slice(11, 19);
  const div = document.createElement('div');
  div.className = level;
  div.innerHTML = `<span class="ts">[${ts}]</span> `;
  div.append(document.createTextNode(msg));
  if (el) {
    el.append(div);
    while (el.childElementCount > MAX) el.firstElementChild.remove();
    el.scrollTop = el.scrollHeight;
  }
  (level === 'err' ? console.error : level === 'warn' ? console.warn : console.log)('[OSINT]', msg);
}
