/**
 * FinControl — ponto de entrada do aplicativo (app.html).
 * Responsável por: inicializar armazenamento, montar o layout (menu lateral no computador e
 * barra inferior no celular), rotear entre telas, aplicar tema, atalhos, notificações internas,
 * segurança dos dados (lembrete e backup automático) e PWA.
 */
import { h, $, debounce } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { toast } from './ui/toast.js';
import { openModal, isModalOpen, confirmDialog } from './ui/modal.js';
import { disposeCharts } from './ui/charts.js';
import { createBottomNav } from './ui/bottom-nav.js';
import { ROUTES, parseHash, buildHash, onRouteChange, routeLabel } from './router.js';
import { createStore } from './state.js';
import { LocalStorageAdapter, MemoryStorageAdapter, STORAGE_KEYS, isLocalStorageAvailable } from './storage.js';
import { createDefaultData } from './core/schema.js';
import { createDemoData } from './core/demo.js';
import { currentMonthKey, addMonths, formatMonthLabel, capitalize, isValidMonthKey, formatDateBR, todayISO } from './core/dates.js';
import { formatCents } from './core/money.js';
import { generateRecurringTransactions } from './core/recurrence.js';
import { upcomingDues, budgetsForMonth } from './core/finance.js';
import { queryTransactions } from './core/transactions.js';
import { formatSize } from './core/safety.js';
import { renderOverview } from './views/overview.js';
import { renderTransactions, defaultTxFilters } from './views/transactions.js';
import { renderPlan } from './views/plan.js';
import { renderAfford } from './views/afford.js';
import { renderMore } from './views/more.js';
import { renderReports, defaultReportFilters } from './views/reports.js';
import { renderInsights } from './views/insights.js';
import { renderSettings, SHORTCUTS } from './views/settings.js';
import { renderOnboarding } from './views/onboarding.js';
import { openTransactionForm, openTransactionDetails } from './views/transaction-form.js';
import { createDataSafety } from './services/data-safety.js';
import { createAutoBackup } from './services/auto-backup.js';
import { initPWA, pwaState, onPWAChange, promptInstall, checkForUpdate, applyUpdate } from './services/pwa.js';
import { SITE } from './site-config.js';
import { APP_VERSION, RELEASE_DATE } from './version.js';

/** Telas. Orçamentos e Metas (#/budgets e #/goals) abrem dentro de Planejar (veja normalizeRoute). */
const VIEWS = {
  overview: renderOverview,
  transactions: renderTransactions,
  plan: renderPlan,
  afford: renderAfford,
  more: renderMore,
  reports: renderReports,
  insights: renderInsights,
  settings: renderSettings,
};

/* ===================== Parâmetros de entrada (?demo=1, ?action=new|import|afford) ===================== */
const query = new URLSearchParams(window.location.search);
const startAction = query.get('action');
if (query.has('demo')) {
  try { localStorage.setItem(STORAGE_KEYS.mode, query.get('demo') === '0' ? 'real' : 'demo'); } catch { /* ignore */ }
}
if (query.has('demo') || query.has('action')) {
  window.history.replaceState(null, '', window.location.pathname + window.location.hash);
}

const root = document.getElementById('app');
let isDemo = false;
try {
  isDemo = localStorage.getItem(STORAGE_KEYS.mode) === 'demo';
} catch {
  isDemo = false;
}
let storageOk = true;
try {
  storageOk = isLocalStorageAvailable();
} catch {
  storageOk = false;
}
const adapter = storageOk ? new LocalStorageAdapter(isDemo ? STORAGE_KEYS.demo : STORAGE_KEYS.real) : new MemoryStorageAdapter();
const store = createStore(adapter);
const safety = createDataSafety({ store, isDemo });
const autoBackup = !isDemo && storageOk ? createAutoBackup({
  getData: () => store.get(),
  onWritten: (now) => safety.writeMeta({ lastAuto: now.toISOString() }),
  onError: (e) => toast(`O backup automático falhou: ${e.message}. Verifique em Configurações → Segurança dos dados.`, { type: 'warning', id: 'autobackup', duration: 9000 }),
}) : null;

const ui = { month: currentMonthKey(), tx: defaultTxFilters(), reports: null, reminderDismissed: false, imp: null, plan: { tab: 'summary' }, afford: null };

/** #/budgets e #/goals continuam funcionando: abrem a tela Planejar na aba certa. */
function normalizeRoute(r) {
  if (r.id === 'budgets' || r.id === 'goals') {
    ui.plan.tab = r.id;
    return { ...r, id: 'plan' };
  }
  return r;
}

let route = normalizeRoute(parseHash());
let content;
let shell;
let bottomNav;

/* ===================== Contexto compartilhado com as telas ===================== */
const ctx = {
  store,
  ui,
  isDemo,
  highlight: null,
  safety,
  autoBackup,
  site: SITE,
  version: { APP_VERSION, RELEASE_DATE },
  pwa: { state: pwaState, install: promptInstall, checkForUpdate, applyUpdate },
  get data() { return store.get(); },
  get month() { return ui.month; },
  setMonth(m) {
    if (!isValidMonthKey(m)) return;
    ui.month = m;
    if (ui.reports) ui.reports.year = Number(m.slice(0, 4));
    renderChrome();
    renderView();
  },
  navigate(id, params = {}) { window.location.hash = buildHash(id, params); },
  rerender(opts = {}) { renderView({ ...opts, soft: true }); },
  /** Persiste novos dados com feedback; oferece "Desfazer" quando undoable. */
  async save(next, { message = '', highlight = null, undoable = false } = {}) {
    const prev = store.get();
    try {
      ctx.highlight = highlight;
      await store.commit(next);
    } catch (e) {
      ctx.highlight = null;
      toast(e.message || 'Não foi possível salvar.', { type: 'error', duration: 8000 });
      return false;
    }
    const after = store.get();
    if (message) {
      toast(message, {
        type: 'success',
        action: undoable ? {
          label: 'Desfazer',
          onClick: async () => {
            if (store.get() !== after) { toast('Não é possível desfazer: houve outras alterações depois.', { type: 'warning' }); return; }
            try { await store.commit(prev); toast('Ação desfeita.', { type: 'info' }); } catch (e) { toast(e.message, { type: 'error' }); }
          },
        } : null,
      });
    }
    return true;
  },
  exportBackup() {
    safety.exportBackup();
    ui.reminderDismissed = false;
    toast('Backup exportado. Guarde o arquivo em local seguro (de preferência fora deste computador).', { type: 'success' });
    if (content) renderView({ soft: true });
  },
  setDemo(on) {
    autoBackup?.schedule.flush?.();
    localStorage.setItem(STORAGE_KEYS.mode, on ? 'demo' : 'real');
    window.location.hash = '#/overview';
    window.location.reload();
  },
  async resetAll() {
    await adapter.clear();
    sessionStorage.clear();
    window.location.hash = '#/overview';
    window.location.reload();
  },
  finishOnboarding() {
    mountShell();
    startupNotices();
  },
};

/* ===================== Tema e movimento ===================== */
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyPreferences() {
  const st = store.get().settings;
  const theme = st.theme === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : st.theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.motion = st.reduceMotion ? 'reduced' : 'full';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#1C1916' : '#F7F1E8');
}
darkQuery.addEventListener('change', () => { if (store.get()?.settings.theme === 'auto') applyPreferences(); });

/* ===================== Layout ===================== */
function sidebar() {
  return h('aside', { class: 'sidebar', id: 'sidebar', 'aria-label': 'Navegação principal' },
    h('a', { class: 'brand', href: '#/overview', 'aria-label': 'FinControl — Início' },
      h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'F'),
      h('span', { class: 'brand-text' }, h('span', { class: 'brand-name' }, 'FinControl'), h('span', { class: 'brand-tag' }, 'Finanças com elegância'))),
    h('nav', { class: 'nav', 'aria-label': 'Seções' },
      h('p', { class: 'nav-label' }, 'Menu'),
      ROUTES.map((r) => h('a', { class: 'nav-link', href: `#/${r.id}`, 'data-route': r.id }, icon(r.icon), h('span', {}, r.label), h('span', { class: 'kbd', 'aria-hidden': 'true' }, r.key)))),
    h('div', { class: 'sidebar-footer' },
      h('p', { class: 'privacy-pill' }, icon('shield', { size: 14 }), h('span', {}, storageOk ? 'Dados salvos apenas neste navegador.' : 'Armazenamento indisponível: os dados serão perdidos ao fechar.')),
      h('p', {}, `v${APP_VERSION} · ${isDemo ? 'modo demonstração' : 'offline-first'}`),
      h('p', {}, h('a', { href: 'privacidade.html' }, 'Privacidade'), ' · ', h('a', { href: 'novidades.html' }, 'Novidades'))));
}

function monthPicker() {
  const input = h('input', { type: 'month', value: ui.month, 'aria-label': 'Selecionar mês e ano', onchange: (e) => ctx.setMonth(e.target.value) });
  return h('div', { class: 'month-picker', role: 'group', 'aria-label': 'Mês de referência' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Mês anterior', onclick: () => ctx.setMonth(addMonths(ui.month, -1)) }, icon('chevronLeft')),
    h('span', { class: 'label', id: 'month-label', 'aria-live': 'polite' }, capitalize(formatMonthLabel(ui.month)), input),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Próximo mês', onclick: () => ctx.setMonth(addMonths(ui.month, 1)) }, icon('chevronRight')));
}

function themeButton() {
  const st = store.get().settings;
  const next = { light: 'dark', dark: 'auto', auto: 'light' }[st.theme];
  const names = { light: 'claro', dark: 'escuro', auto: 'automático' };
  return h('button', {
    type: 'button', class: 'icon-btn', title: `Tema ${names[st.theme]} (alternar para ${names[next]})`, 'aria-label': `Tema atual: ${names[st.theme]}. Alternar para ${names[next]}.`,
    onclick: () => ctx.save({ ...store.get(), settings: { ...store.get().settings, theme: next } }),
  }, icon(st.theme === 'dark' ? 'moon' : st.theme === 'light' ? 'sun' : 'auto'));
}

function globalSearch() {
  const results = h('div', { class: 'search-results', id: 'gs-results', hidden: true, role: 'listbox', 'aria-label': 'Resultados da busca' });
  const input = h('input', { class: 'input', type: 'search', id: 'global-search', placeholder: 'Buscar (/)', autocomplete: 'off', 'aria-label': 'Busca global', 'aria-controls': 'gs-results', 'aria-expanded': 'false' });
  const close = () => { results.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const openAll = (q) => { Object.assign(ui.tx, defaultTxFilters(), { search: q, period: 'all' }); if (route.id === 'transactions') renderView(); else ctx.navigate('transactions'); };
  const run = () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { close(); return; }
    const data = store.get();
    const txs = queryTransactions(data.transactions, data.categories, { search: q }).slice(0, 6);
    const goals = data.goals.filter((g) => g.name.toLowerCase().includes(q)).slice(0, 3);
    const cats = data.categories.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 3);
    const item = (label, right, onClick) => h('button', { type: 'button', class: 'search-item', role: 'option', onclick: () => { close(); input.value = ''; onClick(); } }, h('span', {}, label), right ? h('span', { class: 'muted xsmall' }, right) : null);
    const groups = [];
    if (txs.length) groups.push(h('p', { class: 'search-group' }, 'Transações'), ...txs.map((t) => item(t.description, `${formatDateBR(t.date)} · ${formatCents(t.amountCents)}`, () => openTransactionDetails(ctx, t))));
    if (goals.length) groups.push(h('p', { class: 'search-group' }, 'Metas'), ...goals.map((g) => item(g.name, null, () => ctx.navigate('goals'))));
    if (cats.length) groups.push(h('p', { class: 'search-group' }, 'Categorias'), ...cats.map((c) => item(c.name, c.type === 'income' ? 'receita' : 'despesa', () => { Object.assign(ui.tx, defaultTxFilters(), { categoryId: c.id, period: 'all' }); if (route.id === 'transactions') renderView(); else ctx.navigate('transactions'); })));
    groups.push(item(`Ver todas as transações com “${input.value.trim()}”`, 'Enter', () => openAll(q)));
    results.replaceChildren(...groups);
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('input', debounce(run, 180));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); const q = input.value.trim(); close(); input.value = ''; openAll(q); }
    if (e.key === 'Escape') { close(); input.blur(); }
    if (e.key === 'ArrowDown' && !results.hidden) { e.preventDefault(); results.querySelector('.search-item')?.focus(); }
  });
  results.addEventListener('keydown', (e) => {
    const items = [...results.querySelectorAll('.search-item')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? input : items[i - 1]).focus(); }
    if (e.key === 'Escape') { close(); input.focus(); }
  });
  return h('div', { class: 'global-search input-search' }, icon('search'), input, results);
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.global-search')) {
    const r = $('#gs-results');
    if (r) r.hidden = true;
  }
});

function renderChrome() {
  const topbar = $('#topbar');
  if (!topbar) return;
  topbar.replaceChildren(...[
    h('button', { type: 'button', class: 'icon-btn topbar-menu', 'aria-label': 'Abrir menu', 'aria-controls': 'sidebar', 'aria-expanded': String(shell.classList.contains('drawer-open')), onclick: toggleDrawer }, icon('menu')),
    monthPicker(),
    ui.month !== currentMonthKey() ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => ctx.setMonth(currentMonthKey()) }, 'Mês atual') : null,
    h('div', { class: 'topbar-spacer' }),
    globalSearch(),
    h('button', { type: 'button', class: 'icon-btn mobile-search', 'aria-label': 'Buscar transações', onclick: () => { ui.tx.tab = 'list'; ctx.navigate('transactions'); setTimeout(() => $('#tx-search')?.focus(), 60); } }, icon('search')),
    themeButton(),
    h('button', { type: 'button', class: 'btn btn-primary topbar-new', onclick: () => openTransactionForm(ctx), 'aria-label': 'Nova transação' }, icon('plus'), h('span', { class: 'btn-new-label' }, 'Nova transação')),
  ].filter(Boolean));
  document.querySelectorAll('.nav-link').forEach((a) => {
    if (a.dataset.route === route.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  bottomNav?.update(route.id);
}

function toggleDrawer(force) {
  const open = typeof force === 'boolean' ? force : !shell.classList.contains('drawer-open');
  shell.classList.toggle('drawer-open', open);
  $('.topbar-menu')?.setAttribute('aria-expanded', String(open));
  if (open) $('.nav-link[aria-current="page"]')?.focus();
}

function mountShell() {
  applyPreferences();
  content = h('main', { class: 'content', id: 'main', tabindex: '-1' });
  bottomNav = createBottomNav({ onAdd: () => openTransactionForm(ctx) });
  shell = h('div', { class: 'app' },
    sidebar(),
    h('div', { class: 'drawer-backdrop', onclick: () => toggleDrawer(false) }),
    h('div', { class: 'main' },
      isDemo ? h('div', { class: 'demo-banner', role: 'note' }, icon('sparkle', { size: 16 }), h('strong', {}, 'Modo demonstração:'), ' dados fictícios, separados dos seus dados reais.',
        h('button', { type: 'button', class: 'btn btn-sm btn-secondary', onclick: () => ctx.setDemo(false) }, 'Sair da demonstração')) : null,
      h('header', { class: 'topbar', id: 'topbar' }),
      content),
    bottomNav.el);
  root.replaceChildren(h('a', { class: 'skip-link', href: '#main', onclick: (e) => { e.preventDefault(); content.focus(); } }, 'Pular para o conteúdo'), shell);
  renderChrome();
  renderView({ focusTitle: false });
  document.title = `${routeLabel(route.id)} · FinControl`;
}

/* ===================== Renderização das telas ===================== */
function renderView({ soft = false, keepFocus = false, focusTitle = false } = {}) {
  if (!content) return;
  const active = document.activeElement;
  let restore = null;
  if (keepFocus && active && content.contains(active)) {
    restore = { id: active.id, name: active.getAttribute('name'), start: active.selectionStart, end: active.selectionEnd };
  }
  const scrollY = window.scrollY;
  disposeCharts();
  if (!ui.reports) ui.reports = defaultReportFilters(ctx);
  let node;
  try {
    node = VIEWS[route.id](ctx);
  } catch (e) {
    console.error(e);
    node = h('div', { class: 'card' }, h('h1', { class: 'page-title' }, 'Algo deu errado'), h('p', {}, 'Não foi possível exibir esta tela. Seus dados não foram alterados. Tente recarregar a página.'), h('pre', { class: 'small muted' }, String(e.message)));
  }
  content.classList.toggle('no-reveal', soft);
  content.replaceChildren(node);
  ctx.highlight = null;
  if (soft) window.scrollTo(0, scrollY);
  if (restore) {
    const el = (restore.id && content.querySelector(`#${CSS.escape(restore.id)}`)) || (restore.name && content.querySelector(`[name="${CSS.escape(restore.name)}"]`));
    if (el) {
      el.focus();
      try { if (restore.start !== null && restore.start !== undefined) el.setSelectionRange(restore.start, restore.end); } catch { /* campo sem seleção */ }
    }
  } else if (focusTitle) {
    content.querySelector('.page-title')?.focus({ preventScroll: true });
  }
}

onRouteChange((r) => {
  route = normalizeRoute(r);
  applyRouteParams();
  if (!content) return;
  toggleDrawer(false);
  renderChrome();
  window.scrollTo(0, 0);
  renderView({ focusTitle: true });
  document.title = `${routeLabel(route.id)} · FinControl`;
});

function applyRouteParams() {
  if (route.id === 'transactions' && route.params.search) Object.assign(ui.tx, defaultTxFilters(), { search: route.params.search, period: 'all' });
}

/** Abre a aba "Importar" em Transações (atalho I e atalho do app instalado). */
function openImport() {
  ui.tx.tab = 'import';
  if (route.id === 'transactions') renderView({ focusTitle: true }); else ctx.navigate('transactions');
}

/* ===================== Atalhos de teclado ===================== */
function isTyping(el) {
  return el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}
function showShortcuts() {
  openModal({ title: 'Atalhos de teclado', size: 'sm', body: h('dl', { class: 'detail-list' }, SHORTCUTS.flatMap(([k, v]) => [h('dt', {}, h('span', { class: 'kbd-key' }, k)), h('dd', {}, v)])), actions: [{ label: 'Fechar', variant: 'primary' }] });
}
document.addEventListener('keydown', (e) => {
  if (!content || isModalOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (isTyping(e.target)) return;
  const target = ROUTES.find((r) => r.key === e.key);
  if (target) { e.preventDefault(); ctx.navigate(target.id); return; }
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openTransactionForm(ctx); return; }
  if (e.key === 'i' || e.key === 'I') { e.preventDefault(); openImport(); return; }
  if (e.key === 'c' || e.key === 'C') { e.preventDefault(); ctx.navigate('afford'); return; }
  if (e.key === '/') {
    e.preventDefault();
    const gs = $('#global-search');
    if (gs && gs.offsetParent !== null) gs.focus(); else { ctx.navigate('transactions'); setTimeout(() => $('#tx-search')?.focus(), 60); }
    return;
  }
  if (e.key === '?') { e.preventDefault(); showShortcuts(); return; }
  if (e.key === 'ArrowLeft' && e.target === document.body) ctx.setMonth(addMonths(ui.month, -1));
  if (e.key === 'ArrowRight' && e.target === document.body) ctx.setMonth(addMonths(ui.month, 1));
  if (e.key === 'Escape' && shell?.classList.contains('drawer-open')) toggleDrawer(false);
});

/* Impressão: abre as tabelas de dados acessíveis para o PDF */
window.addEventListener('beforeprint', () => document.querySelectorAll('details.data-table:not([open])').forEach((d) => { d.open = true; d.dataset.printOpened = '1'; }));
window.addEventListener('afterprint', () => document.querySelectorAll('details[data-print-opened]').forEach((d) => { d.open = false; delete d.dataset.printOpened; }));

/* ===================== Notificações internas ao iniciar ===================== */
async function startupNotices() {
  const data = store.get();
  const usage = safety.usage();
  if (usage.level !== 'ok') {
    toast(`O armazenamento do navegador está ${usage.level === 'critical' ? 'quase cheio' : 'ficando cheio'} (${formatSize(usage.chars)} de ~${formatSize(usage.limit)}). Exporte um backup.`, { type: 'warning', duration: 10000 });
  }
  if (autoBackup && autoBackup.supported) {
    const st = await autoBackup.status();
    if (st.configured && st.permission !== 'granted') {
      toast(`O backup automático na pasta “${st.folder}” precisa de nova autorização do navegador.`, {
        type: 'warning', duration: 0, id: 'autobackup',
        action: { label: 'Autorizar agora', onClick: async () => {
          const ok = await autoBackup.reauthorize().catch(() => false);
          toast(ok ? 'Backup automático retomado.' : 'Autorização não concedida. Veja em Configurações.', { type: ok ? 'success' : 'warning' });
          if (route.id === 'settings') renderView({ soft: true });
        } },
      });
    }
  }
  if (!isDemo && !safety.persistAsked()) safety.requestPersistence();

  const key = `fincontrol.notices.${todayISO()}`;
  if (sessionStorage.getItem(key)) return;
  sessionStorage.setItem(key, '1');
  const n = data.settings.notifications;
  if (n.dueReminders) {
    const dues = upcomingDues(data, { daysAhead: n.dueDaysAhead });
    if (dues.length) {
      const overdue = dues.filter((d) => d.days < 0).length;
      const upcoming = dues.length - overdue;
      const parts = [overdue ? `${overdue} vencida(s)` : '', upcoming ? `${upcoming} a vencer em até ${n.dueDaysAhead} dia(s)` : ''].filter(Boolean).join(' e ');
      toast(`Contas pendentes: ${parts}.`, { type: overdue ? 'warning' : 'info', duration: 7000, action: { label: 'Ver no Início', onClick: () => ctx.navigate('overview') } });
    }
  }
  if (n.budgetAlerts) {
    const over = budgetsForMonth(data, currentMonthKey()).filter((b) => b.status.level === 'exceeded' || b.status.level === 'reached');
    if (over.length) toast(`${over.length} orçamento(s) atingido(s) ou excedido(s) neste mês: ${over.map((b) => b.category?.name).join(', ')}.`, { type: 'warning', duration: 7000 });
  }
}

/* ===================== Inicialização ===================== */
store.subscribe((_, reason) => {
  applyPreferences();
  if (autoBackup && reason !== 'reload') autoBackup.schedule();
  if (!content) return;
  renderChrome();
  renderView({ soft: true });
  if (reason === 'reload') toast('Dados atualizados a partir de outra aba.', { type: 'info' });
});

window.addEventListener('storage', (e) => {
  if (e.key === adapter.key && content) store.reload().catch(() => {});
});
window.addEventListener('pagehide', () => autoBackup?.schedule.flush?.());

function showRecovery(error) {
  const raw = adapter.readRaw ? adapter.readRaw() : null;
  root.replaceChildren(h('main', { class: 'onboarding', id: 'main' }, h('div', { class: 'card onboarding-card' },
    h('h1', { class: 'page-title' }, 'Não foi possível carregar seus dados'),
    h('p', { class: 'page-subtitle' }, error.message),
    h('p', { class: 'small', style: { margin: 'var(--sp-4) 0' } }, 'Seus dados não foram apagados. Baixe uma cópia do conteúdo bruto antes de qualquer outra ação. Se você usa o backup automático, o arquivo mais recente está na pasta escolhida.'),
    h('div', { class: 'row' },
      raw ? h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => { const blob = new Blob([raw], { type: 'application/json' }); const a = h('a', { href: URL.createObjectURL(blob), download: 'fincontrol-dados-brutos.json' }); a.click(); } }, icon('download'), 'Baixar dados brutos') : null,
      h('button', { type: 'button', class: 'btn btn-danger', onclick: async () => {
        if (await confirmDialog({ title: 'Começar do zero?', message: 'Os dados atuais deste navegador serão substituídos por um caderno vazio.', confirmLabel: 'Começar do zero', danger: true })) {
          await adapter.save(createDefaultData());
          window.location.reload();
        }
      } }, 'Começar do zero')))));
}

function onUpdateAvailable() {
  toast('Nova versão do FinControl disponível.', {
    type: 'info', duration: 0, id: 'pwa-update',
    action: { label: 'Atualizar agora', onClick: () => applyUpdate() },
  });
  if (route.id === 'settings' && content) renderView({ soft: true });
}

/** Dados fictícios do modo demonstração ganham renda e reserva para mostrar o planejamento. */
function withDemoPlanning(data) {
  return {
    ...data,
    settings: { ...data.settings, finance: { ...data.settings.finance, monthlyIncomeCents: 600000, savedCents: 450000, reserveMonths: 6, reserveHorizonMonths: 12 } },
  };
}

async function boot() {
  initPWA({ onUpdate: onUpdateAvailable });
  onPWAChange(() => { if (route.id === 'settings' && content && !isModalOpen()) renderView({ soft: true }); });

  try {
    await store.init();
  } catch (e) {
    console.error(e);
    showRecovery(e);
    return;
  }
  if (isDemo && store.get().transactions.length === 0 && !store.get().settings.onboarded) {
    await store.commit(withDemoPlanning(createDemoData()));
  }
  applyPreferences();
  window.__fincontrolReady = true;

  if (!store.get().settings.onboarded) {
    renderOnboarding(ctx, root);
    return;
  }
  const g = generateRecurringTransactions(store.get());
  if (g.created.length) {
    try {
      await store.commit(g.data);
      toast(`${g.created.length} lançamento(s) previsto(s) gerado(s) pelas recorrências.`, { type: 'info' });
    } catch (e) {
      toast(e.message, { type: 'error' });
    }
  }
  if (startAction === 'import') {
    ui.tx.tab = 'import';
    window.location.hash = '#/transactions';
  } else if (startAction === 'afford') {
    window.location.hash = '#/afford';
  }
  route = normalizeRoute(parseHash());
  applyRouteParams();
  mountShell();
  if (!storageOk) toast('O armazenamento do navegador está indisponível (ex.: modo privado restrito). Os dados serão perdidos ao fechar a aba.', { type: 'warning', duration: 10000 });
  if (startAction === 'new') openTransactionForm(ctx);
  startupNotices();
}

boot();
