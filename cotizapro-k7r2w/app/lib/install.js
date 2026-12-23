// Instalar como app: registra el service worker y muestra el botón cuando el navegador lo permite.
import { h } from './dom.js';

let prompt = null;
const buttons = new Set();
const paint = () => { for (const b of buttons) b.hidden = !prompt; };

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; paint(); });
  window.addEventListener('appinstalled', () => { prompt = null; paint(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

export function installButton() {
  const b = h('button', { type: 'button', class: 'btn btn-secondary btn-sm install-btn' }, 'Instalar app');
  b.hidden = !prompt;
  b.addEventListener('click', async () => {
    const p = prompt;
    if (!p) return;
    prompt = null;
    paint();
    p.prompt();
  });
  for (const old of buttons) if (!old.isConnected) buttons.delete(old);
  buttons.add(b);
  return b;
}
