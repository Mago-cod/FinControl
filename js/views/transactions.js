import { h, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { pageHeader, button, iconButton, emptyState, categoryChip, amountText, statusBadge, card } from './shared.js';
import { field, categoryOptions } from './forms.js';
import { formatCents } from '../core/money.js';
import { formatDateBR, formatMonthLabel, monthRange, todayISO, daysInMonth, WEEKDAYS_SHORT, addDays } from '../core/dates.js';
import { queryTransactions } from '../core/transactions.js';
import { typeLabel, FREQUENCIES } from '../core/schema.js';
import { nextOccurrence, setRecurrenceActive, deleteRecurrence, generateRecurringTransactions } from '../core/recurrence.js';
import {
  openTransactionForm, openTransactionDetails, deleteTransactionFlow, togglePaidFlow, duplicateTransactionFlow, openRecurrenceForm,
} from './transaction-form.js';
import { renderImportTab } from './import.js';

const PAGE_SIZE = 20;

export function defaultTxFilters() {
  return { tab: 'list', search: '', type: 'all', status: 'all', categoryId: 'all', period: 'month', from: '', to: '', sortKey: 'date', sortDir: 'desc', page: 1 };
}

function currentRange(ctx, f) {
  if (f.period === 'month') return monthRange(ctx.month);
  if (f.period === 'custom') return { start: f.from || null, end: f.to || null };
  return { start: null, end: null };
}

function renderList(ctx) {
  const f = ctx.ui.tx;
  const data = ctx.data;
  const today = todayISO();
  const range = currentRange(ctx, f);
  const results = queryTransactions(data.transactions, data.categories, {
    search: f.search, type: f.type, status: f.status, categoryId: f.categoryId, from: range.start, to: range.end, sortKey: f.sortKey, sortDir: f.sortDir,
  });
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  if (f.page > pages) f.page = pages;
  const pageItems = results.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);
  const update = (patch, { resetPage = true } = {}) => {
    Object.assign(f, patch);
    if (resetPage) f.page = 1;
    ctx.rerender({ keepFocus: true });
  };

  const searchInput = h('input', { class: 'input', type: 'search', id: 'tx-search', value: f.search, placeholder: 'Descrição, observação ou categoria', 'aria-label': 'Pesquisar transações', autocomplete: 'off' });
  searchInput.addEventListener('input', debounce((e) => update({ search: e.target.value }), 250));

  const sel = (label, name, options, value) => {
    const fl = field({ label, name, options, value });
    fl.querySelector('select').addEventListener('change', (e) => update({ [name]: e.target.value }));
    return fl;
  };

  const periodField = sel('Período', 'period', [
    { value: 'month', label: `Mês: ${formatMonthLabel(ctx.month)}` },
    { value: 'all', label: 'Todo o histórico' },
    { value: 'custom', label: 'Intervalo personalizado' },
  ], f.period);

  const customRange = f.period === 'custom' ? [
    (() => { const x = field({ label: 'De', name: 'from', type: 'date', value: f.from }); x.querySelector('input').addEventListener('change', (e) => update({ from: e.target.value })); return x; })(),
    (() => { const x = field({ label: 'Até', name: 'to', type: 'date', value: f.to }); x.querySelector('input').addEventListener('change', (e) => update({ to: e.target.value })); return x; })(),
  ] : [];

  const hasFilters = f.search || f.type !== 'all' || f.status !== 'all' || f.categoryId !== 'all' || f.period !== 'month';
  const toolbar = h('div', { class: 'toolbar', role: 'search' },
    h('div', { class: 'field grow' }, h('label', { class: 'field-label', for: 'tx-search' }, 'Pesquisar'), h('div', { class: 'input-search' }, icon('search'), searchInput)),
    periodField, ...customRange,
    sel('Tipo', 'type', [{ value: 'all', label: 'Todos' }, { value: 'income', label: 'Receitas' }, { value: 'expense', label: 'Despesas' }], f.type),
    sel('Categoria', 'categoryId', categoryOptions(data.categories, null, { includeAll: true, allLabel: 'Todas' }), f.categoryId),
    sel('Status', 'status', [{ value: 'all', label: 'Todos' }, { value: 'paid', label: 'Realizados' }, { value: 'pending', label: 'Previstos' }], f.status),
    hasFilters ? h('div', { class: 'field', style: { flex: '0' } }, h('span', { class: 'field-label', 'aria-hidden': 'true' }, '\u00A0'),
      button('Limpar', { variant: 'ghost', iconName: 'close', onClick: () => { Object.assign(f, defaultTxFilters(), { tab: 'list' }); ctx.rerender(); } })) : null,
  );

  const totals = results.reduce((acc, t) => {
    acc[t.type] += t.amountCents;
    return acc;
  }, { income: 0, expense: 0 });
  const strip = h('div', { class: 'summary-strip', 'aria-live': 'polite' },
    h('div', {}, h('span', {}, 'Transações'), h('strong', {}, String(results.length))),
    h('div', {}, h('span', {}, 'Receitas'), h('strong', { class: 'amount-income' }, formatCents(totals.income))),
    h('div', {}, h('span', {}, 'Despesas'), h('strong', { class: 'amount-expense' }, formatCents(totals.expense))),
    h('div', {}, h('span', {}, 'Saldo do filtro'), h('strong', {}, formatCents(totals.income - totals.expense, { signed: true }))),
    h('p', { class: 'xsmall faint', style: { 'align-self': 'center' } }, 'Inclui realizados e previstos conforme o filtro de status.'));

  if (!results.length) {
    return h('div', {}, toolbar, card({ body: data.transactions.length
      ? emptyState({ iconName: 'search', title: 'Nada encontrado', text: 'Nenhuma transação corresponde aos filtros atuais.' })
      : emptyState({
        iconName: 'feather', title: 'Nenhuma transação ainda', text: 'Registre uma receita ou despesa, ou importe o extrato do seu banco.',
        action: h('div', { class: 'row', style: { 'justify-content': 'center' } },
          button('Nova transação', { variant: 'primary', iconName: 'plus', onClick: () => openTransactionForm(ctx) }),
          button('Importar extrato', { variant: 'secondary', iconName: 'upload', onClick: () => { f.tab = 'import'; ctx.rerender(); } })),
      }) }));
  }

  const sortHeader = (key, label, cls = '') => {
    const active = f.sortKey === key;
    return h('th', { scope: 'col', class: cls, 'aria-sort': active ? (f.sortDir === 'asc' ? 'ascending' : 'descending') : null },
      h('button', { type: 'button', class: 'sort-btn', style: cls === 'text-right' ? { 'justify-content': 'flex-end' } : null, onclick: () => update({ sortKey: key, sortDir: active && f.sortDir === 'desc' ? 'asc' : 'desc' }, { resetPage: false }) },
        label, active ? icon(f.sortDir === 'asc' ? 'arrowUp' : 'arrowDown', { size: 12 }) : null));
  };

  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'table table-responsive' },
    h('caption', { class: 'sr-only' }, 'Lista de transações. Use os botões do cabeçalho para ordenar.'),
    h('thead', {}, h('tr', {},
      sortHeader('date', 'Data'), sortHeader('description', 'Descrição'), sortHeader('category', 'Categoria'), sortHeader('type', 'Tipo'),
      sortHeader('amount', 'Valor', 'text-right'), sortHeader('status', 'Status'), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Ações')))),
    h('tbody', {}, pageItems.map((tx) => {
      const cat = data.categories.find((c) => c.id === tx.categoryId);
      return h('tr', { class: `row-${tx.type} ${ctx.highlight === tx.id ? 'row-flash' : ''}`, 'data-id': tx.id },
        h('td', { 'data-cell': 'date', class: 'num' }, formatDateBR(tx.date)),
        h('td', { 'data-cell': 'desc', class: 'desc' },
          h('span', { class: 'title' }, tx.description),
          h('span', { class: 'sub' }, tx.recurrenceId ? h('span', { title: 'Recorrente' }, icon('repeat', { size: 12, label: 'Recorrente' })) : null, tx.importId ? h('span', { title: 'Importado de extrato' }, icon('upload', { size: 12, label: 'Importado de extrato' })) : null, tx.notes ? h('span', {}, tx.notes.slice(0, 40)) : null)),
        h('td', { 'data-cell': 'category' }, categoryChip(cat)),
        h('td', { 'data-cell': 'type' }, typeLabel(tx.type)),
        h('td', { 'data-cell': 'amount', class: 'text-right' }, amountText(tx)),
        h('td', { 'data-cell': 'status' }, statusBadge(tx, today)),
        h('td', { 'data-cell': 'actions' }, h('div', { class: 'actions' },
          iconButton('eye', `Ver detalhes de ${tx.description}`, () => openTransactionDetails(ctx, tx)),
          iconButton('check', tx.status === 'paid' ? `Marcar ${tx.description} como previsto` : `Marcar ${tx.description} como ${tx.type === 'income' ? 'recebido' : 'pago'}`, () => togglePaidFlow(ctx, tx)),
          iconButton('edit', `Editar ${tx.description}`, () => openTransactionForm(ctx, { tx })),
          iconButton('copy', `Duplicar ${tx.description}`, () => duplicateTransactionFlow(ctx, tx)),
          iconButton('trash', `Excluir ${tx.description}`, () => deleteTransactionFlow(ctx, tx), { danger: true }))));
    }))));

  const pagination = h('nav', { class: 'pagination', 'aria-label': 'Paginação' },
    h('span', {}, `Mostrando ${(f.page - 1) * PAGE_SIZE + 1}–${Math.min(f.page * PAGE_SIZE, results.length)} de ${results.length}`),
    h('div', { class: 'row' },
      button('Anterior', { variant: 'secondary', size: 'sm', iconName: 'chevronLeft', onClick: () => update({ page: f.page - 1 }, { resetPage: false }), attrs: { disabled: f.page <= 1 } }),
      h('span', { 'aria-current': 'page' }, `Página ${f.page} de ${pages}`),
      button('Próxima', { variant: 'secondary', size: 'sm', onClick: () => update({ page: f.page + 1 }, { resetPage: false }), attrs: { disabled: f.page >= pages } })));

  return h('div', {}, toolbar, strip, table, pages > 1 ? pagination : null);
}

function renderCalendar(ctx) {
  const data = ctx.data;
  const month = ctx.month;
  const today = todayISO();
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const startWeekday = new Date(y, m - 1, 1).getDay();
  const total = daysInMonth(y, m);
  const cells = [];
  const byDate = new Map();
  for (const t of data.transactions) {
    if (!byDate.has(t.date)) byDate.set(t.date, []);
    byDate.get(t.date).push(t);
  }
  const gridStart = addDays(first, -startWeekday);
  const weeks = Math.ceil((startWeekday + total) / 7);
  for (let i = 0; i < weeks * 7; i += 1) {
    const d = addDays(gridStart, i);
    const inMonth = d.slice(0, 7) === month;
    const items = byDate.get(d) || [];
    const dayNum = Number(d.slice(8));
    cells.push(h('button', {
      type: 'button', class: `cal-day ${inMonth ? '' : 'out'} ${d === today ? 'today' : ''} ${items.length ? 'has-items' : ''}`,
      'aria-label': `${formatDateBR(d)}: ${items.length} transação(ões)`, onclick: () => openDay(ctx, d),
    },
    h('span', { class: 'cal-num' }, String(dayNum)),
    items.slice(0, 3).map((t) => h('span', { class: `cal-pill ${t.type} ${t.status === 'pending' ? 'pending' : ''}`, 'aria-hidden': 'true' }, `${formatCents(t.amountCents)} ${t.description}`)),
    items.length > 3 ? h('span', { class: 'cal-more', 'aria-hidden': 'true' }, `+${items.length - 3}`) : null));
  }
  return card({
    title: `Calendário financeiro — ${formatMonthLabel(month)}`,
    subtitle: 'Bordas tracejadas indicam lançamentos previstos. Clique em um dia para ver detalhes ou adicionar.',
    body: h('div', { class: 'calendar', role: 'grid', 'aria-label': `Calendário de ${formatMonthLabel(month)}` },
      WEEKDAYS_SHORT.map((w) => h('div', { class: 'cal-head', role: 'columnheader' }, w)), cells),
  });
}

function openDay(ctx, date) {
  const items = ctx.data.transactions.filter((t) => t.date === date);
  const income = items.filter((t) => t.type === 'income').reduce((s, t) => s + t.amountCents, 0);
  const expense = items.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amountCents, 0);
  const { close } = openModal({
    title: formatDateBR(date),
    description: items.length ? `Receitas ${formatCents(income)} · Despesas ${formatCents(expense)}` : 'Nenhuma transação nesta data.',
    size: 'sm',
    body: items.length ? h('div', { class: 'list' }, items.map((tx) => h('div', { class: 'list-item' },
      h('span', { class: `tx-icon ${tx.type}` }, icon(tx.type === 'income' ? 'income' : 'expense')),
      h('button', { type: 'button', class: 'list-item-main', style: { 'text-align': 'left' }, onclick: () => { close(); openTransactionDetails(ctx, tx); } },
        h('p', { class: 'list-item-title' }, tx.description), h('p', { class: 'list-item-sub' }, statusBadge(tx))),
      amountText(tx)))) : emptyState({ iconName: 'calendar', title: 'Dia livre', text: 'Adicione uma transação para esta data.' }),
    actions: [
      { label: 'Fechar', variant: 'ghost' },
      { label: 'Adicionar nesta data', variant: 'primary', icon: 'plus', onClick: (_, c) => { c(); openTransactionForm(ctx, { date }); } },
    ],
  });
}

function renderRecurrences(ctx) {
  const data = ctx.data;
  const today = todayISO();
  if (!data.recurrences.length) {
    return card({ body: emptyState({
      iconName: 'repeat', title: 'Nenhuma recorrência',
      text: 'Cadastre salário, aluguel, assinaturas e outras movimentações repetidas. Elas geram lançamentos previstos, sem alterar o saldo até a confirmação.',
      action: button('Nova recorrência', { variant: 'primary', iconName: 'plus', onClick: () => openRecurrenceForm(ctx) }),
    }) });
  }
  const rows = data.recurrences.map((r) => {
    const cat = data.categories.find((c) => c.id === r.categoryId);
    const next = nextOccurrence(r, today);
    const generated = data.transactions.filter((t) => t.recurrenceId === r.id);
    const paid = generated.filter((t) => t.status === 'paid').length;
    return h('tr', { class: `row-${r.type}` },
      h('td', { class: 'desc' }, h('span', { class: 'title' }, r.description), h('span', { class: 'sub' }, `${generated.length} lançamento(s), ${paid} realizado(s)`)),
      h('td', {}, categoryChip(cat)),
      h('td', {}, FREQUENCIES.find((x) => x.id === r.frequency)?.label),
      h('td', { class: 'text-right' }, h('span', { class: `amount amount-${r.type}` }, formatCents(r.amountCents))),
      h('td', { class: 'num' }, next ? formatDateBR(next) : '—'),
      h('td', {}, h('span', { class: `badge ${r.active ? 'badge-paid' : 'badge-neutral'}` }, r.active ? 'Ativa' : 'Pausada')),
      h('td', {}, h('div', { class: 'actions' },
        iconButton('edit', `Editar ${r.description}`, () => openRecurrenceForm(ctx, r)),
        iconButton(r.active ? 'pause' : 'play', r.active ? `Pausar ${r.description}` : `Retomar ${r.description}`, async () => {
          if (r.active) {
            const ok = await confirmDialog({ title: 'Pausar recorrência?', message: 'Lançamentos previstos futuros desta regra serão removidos. Os já realizados permanecem.', confirmLabel: 'Pausar' });
            if (!ok) return;
            await ctx.save(setRecurrenceActive(ctx.data, r.id, false).data, { message: 'Recorrência pausada.' });
          } else {
            const g = generateRecurringTransactions(setRecurrenceActive(ctx.data, r.id, true).data);
            await ctx.save(g.data, { message: `Recorrência retomada. ${g.created.length} previsto(s) criado(s).` });
          }
        }),
        iconButton('trash', `Excluir ${r.description}`, async () => {
          const chk = h('input', { type: 'checkbox', checked: true, id: 'rm-future' });
          const ok = await confirmDialog({
            title: 'Excluir recorrência?', danger: true, confirmLabel: 'Excluir regra',
            message: `A regra “${r.description}” deixará de gerar lançamentos. Lançamentos já realizados são mantidos no histórico.`,
            details: h('label', { class: 'check', for: 'rm-future' }, chk, 'Remover também os lançamentos previstos a partir de hoje'),
          });
          if (!ok) return;
          await ctx.save(deleteRecurrence(ctx.data, r.id, { removeFuturePending: chk.checked }).data, { message: 'Recorrência excluída.', undoable: true });
        }, { danger: true }))));
  });
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('caption', { class: 'sr-only' }, 'Regras de recorrência'),
    h('thead', {}, h('tr', {}, ['Descrição', 'Categoria', 'Frequência', 'Valor', 'Próxima', 'Status', ''].map((x, i) => h('th', { scope: 'col', class: i === 3 ? 'text-right' : '' }, h('span', { style: i === 3 ? { 'justify-content': 'flex-end' } : null }, x || h('span', { class: 'sr-only' }, 'Ações')))))),
    h('tbody', {}, rows)));
}

export function renderTransactions(ctx) {
  const f = ctx.ui.tx;
  const tabs = [
    { id: 'list', label: 'Lista', iconName: 'list' },
    { id: 'calendar', label: 'Calendário', iconName: 'calendar' },
    { id: 'recurring', label: 'Recorrências', iconName: 'repeat' },
    { id: 'import', label: 'Importar', iconName: 'upload' },
  ];
  const tabBar = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Modo de visualização' }, tabs.map((t) => h('button', {
    type: 'button', role: 'tab', class: 'tab', id: `tab-${t.id}`, 'aria-selected': String(f.tab === t.id), 'aria-controls': 'tx-panel',
    onclick: () => { f.tab = t.id; ctx.rerender(); },
  }, icon(t.iconName, { size: 16 }), t.label)));

  // Em telas estreitas a aba ativa pode ficar fora da área visível: rola até ela
  requestAnimationFrame(() => {
    const active = tabBar.querySelector('[aria-selected="true"]');
    if (active && tabBar.scrollWidth > tabBar.clientWidth) tabBar.scrollLeft = Math.max(0, active.offsetLeft - 16);
  });

  let panel;
  if (f.tab === 'calendar') panel = renderCalendar(ctx);
  else if (f.tab === 'recurring') panel = renderRecurrences(ctx);
  else if (f.tab === 'import') panel = renderImportTab(ctx);
  else panel = renderList(ctx);

  const importBtn = button('Importar extrato', { variant: 'secondary', iconName: 'upload', onClick: () => { f.tab = 'import'; ctx.rerender(); } });
  let actions;
  if (f.tab === 'recurring') actions = [button('Nova recorrência', { variant: 'primary', iconName: 'plus', onClick: () => openRecurrenceForm(ctx) })];
  else if (f.tab === 'import') actions = [button('Nova transação', { variant: 'primary', iconName: 'plus', onClick: () => openTransactionForm(ctx) })];
  else actions = [importBtn, button('Nova recorrência', { variant: 'secondary', iconName: 'repeat', onClick: () => openRecurrenceForm(ctx) }), button('Nova transação', { variant: 'primary', iconName: 'plus', onClick: () => openTransactionForm(ctx) })];

  return h('div', { class: 'view-enter' },
    pageHeader({ eyebrow: 'Movimentações', title: 'Transações', subtitle: 'Registre, importe, pesquise e organize receitas e despesas.', actions }),
    tabBar,
    h('div', { id: 'tx-panel', role: 'tabpanel', 'aria-labelledby': `tab-${f.tab}` }, panel));
}
