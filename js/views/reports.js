import { h, downloadFile } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { barChart, lineChart, donutChart } from '../ui/charts.js';
import { pageHeader, button, card, emptyState, categoryChip } from './shared.js';
import { field, categoryOptions } from './forms.js';
import { formatCents, formatPercent, centsToPlain } from '../core/money.js';
import { formatMonthLabel, formatDateBR, monthRange, MONTH_NAMES, todayISO } from '../core/dates.js';
import {
  monthlySeries, categoryBreakdown, compareMonths, topExpenses, goalsEvolution, budgetsForMonth, yearsWithData, BUDGET_LEVEL_LABEL, isRealized, dataStartMonth,
} from '../core/finance.js';
import { queryTransactions } from '../core/transactions.js';
import { toCSV } from '../core/csv.js';
import { typeLabel, statusLabel, paymentLabel } from '../core/schema.js';

const GOAL_COLORS = ['var(--forest)', 'var(--terracotta)', 'var(--gold)', 'var(--sage)', 'var(--brown)', 'var(--rose)'];

export function defaultReportFilters(ctx) {
  return { year: Number(ctx.month.slice(0, 4)), month: 'all', categoryId: 'all', type: 'all' };
}

function periodOf(f) {
  if (f.month === 'all') return { from: `${f.year}-01-01`, to: `${f.year}-12-31`, label: `Ano de ${f.year}` };
  const mk = `${f.year}-${String(f.month).padStart(2, '0')}`;
  const r = monthRange(mk);
  return { from: r.start, to: r.end, label: formatMonthLabel(mk), monthKey: mk };
}

export function renderReports(ctx) {
  const data = ctx.data;
  const f = ctx.ui.reports;
  const period = periodOf(f);
  const catFilter = f.categoryId === 'all' ? null : f.categoryId;
  const update = (patch) => { Object.assign(f, patch); ctx.rerender({ keepFocus: true }); };

  const sel = (label, name, options, value) => {
    const x = field({ label, name, options, value });
    x.querySelector('select').addEventListener('change', (e) => update({ [name]: name === 'year' ? Number(e.target.value) : e.target.value }));
    return x;
  };
  const toolbar = h('div', { class: 'toolbar no-print' },
    sel('Ano', 'year', yearsWithData(data).map((y) => ({ value: y, label: String(y) })), f.year),
    sel('Mês', 'month', [{ value: 'all', label: 'Ano inteiro' }, ...MONTH_NAMES.map((m, i) => ({ value: String(i + 1), label: m[0].toUpperCase() + m.slice(1) }))], f.month),
    sel('Categoria', 'categoryId', categoryOptions(data.categories, null, { includeAll: true, allLabel: 'Todas' }), f.categoryId),
    sel('Tipo', 'type', [{ value: 'all', label: 'Receitas e despesas' }, { value: 'income', label: 'Somente receitas' }, { value: 'expense', label: 'Somente despesas' }], f.type));

  const periodTx = () => queryTransactions(data.transactions, data.categories, { from: period.from, to: period.to, categoryId: f.categoryId, type: f.type, sortKey: 'date', sortDir: 'asc' });
  const exportTx = () => {
    const rows = periodTx().map((t) => [formatDateBR(t.date), t.description, data.categories.find((c) => c.id === t.categoryId)?.name || '', typeLabel(t.type), centsToPlain(t.type === 'income' ? t.amountCents : -t.amountCents), statusLabel(t), paymentLabel(t.paymentMethod), t.notes || '']);
    downloadFile(`fincontrol-transacoes-${period.from}_a_${period.to}.csv`, toCSV(['Data', 'Descrição', 'Categoria', 'Tipo', 'Valor (R$)', 'Status', 'Forma de pagamento', 'Observações'], rows), 'text/csv');
  };
  const series = monthlySeries(data, `${f.year}-01`, `${f.year}-12`, { categoryId: catFilter, type: f.type });
  const exportMonthly = () => {
    downloadFile(`fincontrol-resumo-mensal-${f.year}.csv`, toCSV(['Mês', 'Receitas (R$)', 'Despesas (R$)', 'Resultado (R$)', 'Saldo ao fim do mês (R$)'],
      series.map((m) => [formatMonthLabel(m.month), centsToPlain(m.income), centsToPlain(m.expense), centsToPlain(m.result), centsToPlain(m.balanceEnd)])), 'text/csv');
  };
  const cats = categoryBreakdown(data, { from: period.from, to: period.to, type: f.type === 'income' ? 'income' : 'expense', categoryId: catFilter });
  const exportCats = () => {
    downloadFile(`fincontrol-categorias-${period.from}_a_${period.to}.csv`, toCSV(['Categoria', 'Valor (R$)', 'Percentual'], cats.map((c) => [c.name, centsToPlain(c.cents), formatPercent(c.pct)])), 'text/csv');
  };

  const header = pageHeader({
    eyebrow: 'Análises', title: 'Relatórios', subtitle: `${period.label} — valores realizados (pagos/recebidos).`,
    actions: [
      button('CSV: transações', { variant: 'secondary', iconName: 'download', onClick: exportTx }),
      button('CSV: resumo mensal', { variant: 'secondary', iconName: 'download', onClick: exportMonthly }),
      button('CSV: categorias', { variant: 'secondary', iconName: 'download', onClick: exportCats }),
      button('Imprimir / PDF', { variant: 'gold', iconName: 'print', onClick: () => window.print() }),
    ],
  });

  const hasData = data.transactions.some((t) => isRealized(t) && t.date >= `${f.year}-01-01` && t.date <= `${f.year}-12-31`);
  if (!hasData) {
    return h('div', { class: 'view-enter' }, header, toolbar, card({ body: emptyState({ iconName: 'reports', title: `Sem movimentações realizadas em ${f.year}`, text: 'Os relatórios são gerados exclusivamente com transações registradas e marcadas como realizadas.' }) }));
  }

  const labels = series.map((m) => formatMonthLabel(m.month, { short: true }));
  const showInc = f.type !== 'expense';
  const showExp = f.type !== 'income';
  const rvd = barChart({
    labels,
    series: [showInc && { name: 'Receitas', color: 'var(--sage)', values: series.map((m) => m.income) }, showExp && { name: 'Despesas', color: 'var(--terracotta)', values: series.map((m) => m.expense) }].filter(Boolean),
    ariaLabel: `Receitas versus despesas por mês em ${f.year}`,
  });
  const balanceSeries = monthlySeries(data, `${f.year}-01`, `${f.year}-12`);
  const lastMonth = todayISO().slice(0, 7);
  const startMonth = dataStartMonth(data) || lastMonth;
  const isKnown = (mk) => mk >= startMonth && mk <= lastMonth;
  const visibleBalance = balanceSeries.filter((m) => isKnown(m.month));
  const balanceChart = visibleBalance.length ? lineChart({
    labels: visibleBalance.map((m) => formatMonthLabel(m.month, { short: true })),
    series: [{ name: 'Saldo ao fim do mês', color: 'var(--forest)', values: visibleBalance.map((m) => m.balanceEnd) }],
    ariaLabel: `Evolução do saldo em ${f.year}`,
  }) : emptyState({ title: 'Sem histórico de saldo', text: 'Não há registros de saldo neste ano.' });

  const catChart = cats.length
    ? donutChart({ items: cats.map((c) => ({ label: c.name, value: c.cents, color: c.color })), centerLabel: f.type === 'income' ? 'Receitas' : 'Despesas', ariaLabel: `${f.type === 'income' ? 'Receitas' : 'Gastos'} por categoria — ${period.label}` })
    : emptyState({ title: 'Sem valores no período', text: 'Nenhuma movimentação para os filtros selecionados.' });

  const cmpMonth = period.monthKey || (f.year === Number(lastMonth.slice(0, 4)) ? lastMonth : `${f.year}-12`);
  const cmp = compareMonths(data, cmpMonth);
  const delta = (v) => (v === null ? '—' : formatPercent(v, { signed: true }));
  const cmpTable = h('div', {},
    h('p', { class: 'small muted', style: { 'margin-bottom': '8px' } }, `${formatMonthLabel(cmp.month)} comparado a ${formatMonthLabel(cmp.previousMonth)}`),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table table-simple' },
      h('caption', { class: 'sr-only' }, 'Comparação mensal'),
      h('thead', {}, h('tr', {}, ['Indicador', formatMonthLabel(cmp.previousMonth, { short: true }), formatMonthLabel(cmp.month, { short: true }), 'Variação'].map((x, i) => h('th', { scope: 'col', class: i ? 'text-right' : '' }, h('span', { style: i ? { 'justify-content': 'flex-end' } : null }, x))))),
      h('tbody', {},
        h('tr', {}, h('th', { scope: 'row' }, h('span', {}, 'Receitas')), h('td', { class: 'text-right num' }, formatCents(cmp.previous.incomeRealized)), h('td', { class: 'text-right num' }, formatCents(cmp.current.incomeRealized)), h('td', { class: 'text-right num' }, delta(cmp.incomeDeltaPct))),
        h('tr', {}, h('th', { scope: 'row' }, h('span', {}, 'Despesas')), h('td', { class: 'text-right num' }, formatCents(cmp.previous.expenseRealized)), h('td', { class: 'text-right num' }, formatCents(cmp.current.expenseRealized)), h('td', { class: 'text-right num' }, delta(cmp.expenseDeltaPct))),
        h('tr', {}, h('th', { scope: 'row' }, h('span', {}, 'Resultado')), h('td', { class: 'text-right num' }, formatCents(cmp.previous.resultRealized)), h('td', { class: 'text-right num' }, formatCents(cmp.current.resultRealized)), h('td', { class: 'text-right num' }, formatCents(cmp.resultDiff, { signed: true }))),
        cmp.categories.map((c) => h('tr', {}, h('td', {}, categoryChip({ name: c.name, color: c.color })), h('td', { class: 'text-right num' }, formatCents(c.previous)), h('td', { class: 'text-right num' }, formatCents(c.current)), h('td', { class: 'text-right num' }, delta(c.deltaPct))))))));

  const top = topExpenses(data, { from: period.from, to: period.to, categoryId: catFilter, limit: 10 });
  const topList = top.length ? h('ol', { class: 'list', role: 'list' }, top.map((t, i) => h('li', { class: 'list-item' },
    h('span', { class: 'serif', style: { width: '22px', color: 'var(--accent)', 'font-size': '1.1rem' } }, String(i + 1)),
    h('div', { class: 'list-item-main' }, h('p', { class: 'list-item-title' }, t.description), h('p', { class: 'list-item-sub' }, `${formatDateBR(t.date)} · ${data.categories.find((c) => c.id === t.categoryId)?.name || ''}`)),
    h('span', { class: 'amount amount-expense' }, formatCents(t.amountCents)))))
    : emptyState({ title: 'Sem despesas no período' });

  const months = series.map((m) => m.month).filter(isKnown);
  const evo = goalsEvolution(data, months).filter((x) => x.values.some((v) => v > 0));
  const goalsChart = evo.length && months.length ? lineChart({
    labels: months.map((m) => formatMonthLabel(m, { short: true })),
    series: evo.map((x, i) => ({ name: x.goal.name, color: GOAL_COLORS[i % GOAL_COLORS.length], values: x.values, area: false })),
    ariaLabel: `Evolução do valor acumulado nas metas em ${f.year}`,
  }) : emptyState({ iconName: 'goals', title: 'Sem contribuições em metas', text: 'Registre contribuições para acompanhar a evolução.' });

  const budgetMonths = period.monthKey ? [period.monthKey] : series.map((m) => m.month);
  const budgetRows = budgetMonths.flatMap((mk) => budgetsForMonth(data, mk).filter((b) => !catFilter || b.budget.categoryId === catFilter).map((b) => ({ mk, ...b })));
  const budgetTable = budgetRows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table-simple' },
    h('caption', { class: 'sr-only' }, 'Acompanhamento de orçamento'),
    h('thead', {}, h('tr', {}, ['Mês', 'Categoria', 'Planejado', 'Utilizado', 'Consumo', 'Situação'].map((x, i) => h('th', { scope: 'col', class: i >= 2 && i <= 4 ? 'text-right' : '' }, h('span', { style: i >= 2 && i <= 4 ? { 'justify-content': 'flex-end' } : null }, x))))),
    h('tbody', {}, budgetRows.map((r) => h('tr', {},
      h('td', {}, formatMonthLabel(r.mk, { short: true })),
      h('td', {}, categoryChip(r.category)),
      h('td', { class: 'text-right num' }, formatCents(r.budget.limitCents)),
      h('td', { class: 'text-right num' }, formatCents(r.status.spent)),
      h('td', { class: 'text-right num' }, formatPercent(r.status.pct)),
      h('td', {}, h('span', { class: `badge badge-${r.status.level}` }, BUDGET_LEVEL_LABEL[r.status.level])))))))
    : emptyState({ iconName: 'budgets', title: 'Sem orçamentos no período' });

  const totals = series.reduce((a, m) => ({ income: a.income + m.income, expense: a.expense + m.expense }), { income: 0, expense: 0 });
  const annual = h('div', { class: 'table-wrap' }, h('table', { class: 'table table-simple' },
    h('caption', { class: 'sr-only' }, `Resumo anual ${f.year}`),
    h('thead', {}, h('tr', {}, ['Mês', 'Receitas', 'Despesas', 'Resultado', 'Saldo ao fim'].map((x, i) => h('th', { scope: 'col', class: i ? 'text-right' : '' }, h('span', { style: i ? { 'justify-content': 'flex-end' } : null }, x))))),
    h('tbody', {}, series.map((m) => h('tr', {},
      h('th', { scope: 'row' }, h('span', {}, formatMonthLabel(m.month))),
      h('td', { class: 'text-right num' }, formatCents(m.income)),
      h('td', { class: 'text-right num' }, formatCents(m.expense)),
      h('td', { class: `text-right num ${m.result < 0 ? 'amount-expense' : ''}` }, formatCents(m.result, { signed: true })),
      h('td', { class: 'text-right num' }, isKnown(m.month) ? formatCents(m.balanceEnd) : '—'))),
    h('tr', {}, h('th', { scope: 'row' }, h('span', {}, h('strong', {}, 'Total'))),
      h('td', { class: 'text-right num' }, h('strong', {}, formatCents(totals.income))),
      h('td', { class: 'text-right num' }, h('strong', {}, formatCents(totals.expense))),
      h('td', { class: 'text-right num' }, h('strong', {}, formatCents(totals.income - totals.expense, { signed: true }))),
      h('td', {})))));

  return h('div', { class: 'view-enter' }, header, toolbar,
    h('p', { class: 'print-only small' }, `FinControl — relatório gerado em ${formatDateBR(todayISO())}. Filtros: ${period.label}; categoria: ${catFilter ? data.categories.find((c) => c.id === catFilter)?.name : 'todas'}.`),
    h('div', { class: 'grid grid-main' },
      card({ index: 0, title: 'Receitas versus despesas', subtitle: `Por mês — ${f.year}${catFilter ? ' · filtrado por categoria' : ''}`, body: rvd }),
      card({ index: 1, title: f.type === 'income' ? 'Receitas por categoria' : 'Gastos por categoria', subtitle: period.label, body: catChart })),
    h('div', { class: 'grid grid-2 section-gap' },
      card({ index: 2, title: 'Evolução do saldo', subtitle: `Saldo total ao fim de cada mês (inclui saldo inicial)${startMonth > `${f.year}-01` && startMonth.startsWith(String(f.year)) ? ` · a partir de ${formatMonthLabel(startMonth, { short: true })}` : ''}`, body: balanceChart }),
      card({ index: 3, title: 'Comparação mensal', body: cmpTable })),
    h('div', { class: 'grid grid-2 section-gap' },
      card({ index: 4, title: 'Maiores despesas', subtitle: period.label, body: topList }),
      card({ index: 5, title: 'Evolução das metas', subtitle: 'Valor acumulado ao fim de cada mês', body: goalsChart })),
    card({ index: 6, cls: 'section-gap', title: 'Acompanhamento de orçamento', subtitle: period.label, body: budgetTable }),
    card({ index: 7, cls: 'section-gap', title: `Resumo anual ${f.year}`, subtitle: catFilter || f.type !== 'all' ? 'Receitas, despesas e resultado respeitam os filtros; o saldo considera todas as movimentações.' : 'Valores realizados', body: annual }),
    h('p', { class: 'small muted section-gap' }, icon('info', { size: 14 }), ' Relatórios usam somente transações realizadas. Lançamentos previstos aparecem na Visão Geral e em Transações.'));
}
