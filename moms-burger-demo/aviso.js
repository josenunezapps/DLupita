(function () {
const st=document.createElement('style');st.id='aviso-css';st.textContent='.aviso{position:fixed;left:10px;right:10px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:45;max-width:560px;margin:auto;background:#fff1d5;color:#20120d;border-radius:14px;padding:12px 14px;box-shadow:0 8px 28px #000b;font-size:13px;line-height:1.4;display:flex;gap:12px;align-items:center}.aviso p{margin:0}.aviso a{color:#8a2d12;font-weight:800}.aviso button{flex:none;background:#f3b02c;color:#141414;padding:9px 14px;border-radius:10px;font-weight:800;border:0;cursor:pointer}';document.head.append(st);
/* Aviso de cookies y almacenamiento: informa y se recuerda en el dispositivo (no hay cookies de seguimiento) */
const KEY = 'moms-burger.aviso.v1';
let seen = false; try { seen = localStorage.getItem(KEY) === '1'; } catch {}
if (!seen && location.hash !== '#admin') {
  const box = document.createElement('aside');
  box.className = 'aviso'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Aviso de cookies');
  box.innerHTML = '<p><b>Esto es una demo: cargá datos inventados.</b> Esta página no usa cookies de publicidad ni de análisis. Guarda en tu dispositivo solo lo necesario para funcionar: tu carrito y, si te sumás al Club, el enlace de tu tarjeta de sellos. <a href="./privacidad.html">Más información</a></p><button type="button" class="btn small">Entendido</button>';
  box.querySelector('button').onclick = () => { try { localStorage.setItem(KEY, '1'); } catch {} box.remove(); };
  document.body.append(box);
}
})();
