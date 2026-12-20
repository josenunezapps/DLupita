/* Aviso de cookies y almacenamiento: informa y se recuerda en el dispositivo (no hay cookies de seguimiento) */
const KEY = 'lc-burger.aviso.v1';
let seen = false; try { seen = localStorage.getItem(KEY) === '1'; } catch {}
if (!seen) {
  const box = document.createElement('aside');
  box.className = 'aviso'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Aviso de cookies');
  box.innerHTML = '<p><b>Sin cookies de seguimiento.</b> Esta página no usa cookies de publicidad ni de análisis. Guarda en tu dispositivo solo lo necesario para funcionar: tu carrito, el color elegido y, si hacés un pedido, tu nombre y teléfono para no escribirlos de nuevo. <a href="./privacidad.html">Más información</a></p><button type="button" class="btn small">Entendido</button>';
  box.querySelector('button').onclick = () => { try { localStorage.setItem(KEY, '1'); } catch {} box.remove(); };
  document.body.append(box);
}
