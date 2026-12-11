// Modo claro / oscuro. Orden: ?tema=claro|oscuro, lo elegido antes y, si no, el del celular.
(function () {
  var root = document.documentElement, KEY = 'ambar_tema';
  var q = new URLSearchParams(location.search).get('tema');
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  var mq = window.matchMedia('(prefers-color-scheme: light)');
  var chosen = q === 'claro' ? 'light' : q === 'oscuro' ? 'dark' : saved;
  function apply(t) {
    root.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = t === 'light' ? '#f6f1ea' : '#0b0b0b';
    var b = document.getElementById('tema-btn');
    if (b) {
      b.textContent = t === 'light' ? '☾' : '☀';
      b.setAttribute('aria-label', t === 'light' ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro');
    }
  }
  function save(t) { try { localStorage.setItem(KEY, t); } catch (e) {} }
  if (q === 'claro' || q === 'oscuro') save(chosen);
  var theme = chosen === 'light' || chosen === 'dark' ? chosen : (mq.matches ? 'light' : 'dark');
  apply(theme);
  if (mq.addEventListener) mq.addEventListener('change', function (e) { if (!chosen) apply(theme = e.matches ? 'light' : 'dark'); });
  document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('button');
    b.id = 'tema-btn'; b.type = 'button';
    b.addEventListener('click', function () { theme = theme === 'light' ? 'dark' : 'light'; chosen = theme; save(theme); apply(theme); });
    var menu = document.querySelector('.header .menu-button'), back = document.querySelector('.topin .back');
    if (menu) menu.parentNode.insertBefore(b, menu);
    else if (back) back.parentNode.insertBefore(b, back);
    else return;
    apply(theme);
  });
})();
