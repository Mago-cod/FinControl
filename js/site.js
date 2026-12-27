/* Script das páginas públicas: aplica o tema do sistema e, se o visitante
   já usa o FinControl neste navegador, ajusta o botão principal.
   Apenas LÊ o armazenamento local; nunca envia dados. */
(function () {
  var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  function apply() { document.documentElement.dataset.theme = dark && dark.matches ? 'dark' : 'light'; }
  apply();
  if (dark && dark.addEventListener) dark.addEventListener('change', apply);
  var hasData = false;
  try { hasData = !!localStorage.getItem('fincontrol.data.v1'); } catch (e) { hasData = false; }
  if (hasData) {
    document.querySelectorAll('[data-primary-cta]').forEach(function (a) { a.textContent = 'Abrir meu caderno'; });
  }
  var y = document.getElementById('year');
  if (y) y.textContent = String(new Date().getFullYear());
})();
