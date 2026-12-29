/* FinControl — service worker.
 * Estratégia: pré-carrega todos os arquivos do app (funciona offline).
 * Uma nova versão é baixada em segundo plano, mas só é ativada quando o
 * usuário clica em "Atualizar" (mensagem SKIP_WAITING) — nada muda de
 * repente enquanto você usa o app.
 * Não altere ASSETS manualmente: rode  node scripts/build-sw.mjs
 * Os dados financeiros NÃO passam por aqui; ficam no LocalStorage. */
const VERSION = '1.3.0';
const CACHE = `fincontrol-${VERSION}`;
const ASSETS = [
  './',
  'index.html',
  'app.html',
  'privacidade.html',
  'termos.html',
  'novidades.html',
  '404.html',
  'manifest.webmanifest',
  'css/animations.css',
  'css/components.css',
  'css/fonts.css',
  'css/import.css',
  'css/layout.css',
  'css/planning.css',
  'css/print.css',
  'css/reset.css',
  'css/responsive.css',
  'css/site.css',
  'css/variables.css',
  'js/app.js',
  'js/boot-check.js',
  'js/core/backup.js',
  'js/core/budgets.js',
  'js/core/categories.js',
  'js/core/csv.js',
  'js/core/dates.js',
  'js/core/demo.js',
  'js/core/finance.js',
  'js/core/goals.js',
  'js/core/ids.js',
  'js/core/import-engine.js',
  'js/core/import-parsers.js',
  'js/core/insights-engine.js',
  'js/core/money.js',
  'js/core/planning.js',
  'js/core/recurrence.js',
  'js/core/safety.js',
  'js/core/schema.js',
  'js/core/transactions.js',
  'js/core/validation.js',
  'js/router.js',
  'js/services/assistant.js',
  'js/services/auto-backup.js',
  'js/services/data-safety.js',
  'js/services/pwa.js',
  'js/site-config.js',
  'js/site.js',
  'js/state.js',
  'js/storage.js',
  'js/ui/bottom-nav.js',
  'js/ui/charts.js',
  'js/ui/dom.js',
  'js/ui/icons.js',
  'js/ui/modal.js',
  'js/ui/toast.js',
  'js/version.js',
  'js/views/afford.js',
  'js/views/budgets.js',
  'js/views/forms.js',
  'js/views/goals.js',
  'js/views/import.js',
  'js/views/insights.js',
  'js/views/more.js',
  'js/views/onboarding.js',
  'js/views/overview.js',
  'js/views/plan.js',
  'js/views/planning-widgets.js',
  'js/views/reports.js',
  'js/views/settings.js',
  'js/views/shared.js',
  'js/views/transaction-form.js',
  'js/views/transactions.js',
  'assets/fonts/dmsans-bold.woff2',
  'assets/fonts/dmsans-medium.woff2',
  'assets/fonts/dmsans-regular.woff2',
  'assets/fonts/playfairdisplay-bold.woff2',
  'assets/fonts/playfairdisplay-italic.woff2',
  'assets/fonts/playfairdisplay-regular.woff2',
  'assets/icons/apple-touch-icon.png',
  'assets/icons/favicon-32.png',
  'assets/icons/favicon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png',
  'assets/images/og-image.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' ignora o cache HTTP para garantir os arquivos da nova versão.
    await cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('fincontrol-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      return await fetch(req);
    } catch (e) {
      if (req.mode === 'navigate') {
        return (await cache.match('404.html')) || (await cache.match('app.html')) || Response.error();
      }
      throw e;
    }
  })());
});
