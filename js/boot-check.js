/* Script clássico (não-módulo): avisa quando o app é aberto via file://,
   onde navegadores bloqueiam ES Modules. */
(function () {
  setTimeout(function () {
    if (window.__fincontrolReady) return;
    var box = document.getElementById('boot-msg');
    if (!box) return;
    if (window.location.protocol === 'file:') {
      box.textContent = 'O FinControl usa módulos JavaScript e precisa ser aberto por um servidor local (ex.: extensão Live Server do VS Code ou "npx serve"). Veja o README.';
    } else {
      box.textContent = 'O carregamento está demorando. Verifique se o JavaScript está habilitado e recarregue a página.';
    }
  }, 2500);
})();
