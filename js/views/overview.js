import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { barChart, donutChart } from '../ui/charts.js';
import { card, emptyState, button, categoryChip, amountText, statusBadge, progressBar, relativeDays } from './shared.js';
import { formatCents, formatPercent } from '../core/money.js';
import { formatMonthLabel, formatLongDate, formatDateBR, addMonths, monthRange, todayISO } from '../core/dates.js';
import {
  balanceOverview, monthSummary, goalContributionsInMonth, monthlySeries, categoryBreakdown,
  budgetsForMonth, goalProgress, upcomingDues, BUDGET_LEVEL_LABEL,
} from '../core/finance.js';
import { generateInsights, INSIGHT_KINDS } from '../core/insights-engine.js';
import { openTransactionForm, openTransactionDetails, togglePaidFlow } from './transaction-form.js';

function greeting(now = new Date()) {
  const hr = now.getHours();
  if (hr < 12) return 'Bom dia';
  if (hr < 18) return 'Boa tarde';
  return 'Boa noite';
}

function stat({ variant, label, iconName, value, negative = false, meta = [], index, help }) {
  return h('article', { class: `card stat stat--${variant} reveal`, style: { '--i': String(index) }, 'aria-label': `${label}: ${value}` },
    h('div', { class: 'stat-top' }, h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-icon' }, icon(iconName))),
    h('p', { class: `stat-value ${negative ? 'negative' : ''}` }, value),
    h('div', { class: 'stat-meta' }, meta.map((m) => h('span', {}, m))),
    help ? h('p', { class: 'xsmall faint' }, help) : null);
}

/** Faixa de lembrete de backup (some ao exportar ou ao escolher "Lembrar depois"). */
function backupReminderBanner(ctx) {
  if (ctx.isDemo || ctx.ui.reminderDismissed) return null;
  const r = ctx.safety.reminder();
  if (!r.due) return null;
  return h('section', { class: 'reminder reveal', role: 'region', 'aria-label': 'Lembrete de backup' },
    icon('shield', { size: 24 }),
    h('p', { class: 'reminder-text' },
      h('strong', {}, 'Hora de fazer um backup'),
      r.last ? `Seu último backup foi ${relativeDays(r.days)}. ` : 'Você ainda não fez nenhum backup. ',
      'Seus dados ficam apenas neste navegador.'),
    h('div', { class: 'row' },
      button('Exportar backup agora', { variant: 'primary', size: 'sm', iconName: 'download', onClick: () => ctx.exportBackup() }),
      button('Configurar', { variant: 'secondary', size: 'sm', onClick: () => ctx.navigate('settings') }),
      button('Lembrar depois', { variant: 'ghost', size: 'sm', onClick: () => { ctx.ui.reminderDismissed = true; ctx.rerender(); } })));
}

const QUOTES = [
  'Organizar é dar a cada real um propósito.',
  'Pequenos registros diários constroem grandes decisões.',
  'Clareza hoje, tranquilidade amanhã.',
];

export function renderOverview(ctx) {
  const data = ctx.data;
  const month = ctx.month;
  const today = todayISO();
  const name = data.settings.userName;
  const bal = balanceOverview(data);
  const sum = monthSummary(data, month);
  const goalsMonth = goalContributionsInMonth(data, month);
  const monthLabel = formatMonthLabel(month);
  const hasAny = data.transactions.length > 0;

  const hero = h('section', { class: 'hero reveal' },
    h('div', {},
      h('p', { class: 'eyebrow' }, 'Visão geral'),
      h('h1', { class: 'hero-greeting page-title', tabindex: '-1' }, `${greeting()}, `, h('em', {}, name || 'bem-vindo(a)'), '.'),
      h('p', { class: 'hero-date' }, formatLongDate())),
    h('p', { class: 'hero-quote' }, `“${QUOTES[new Date().getDate() % QUOTES.length]}”`));

  const stats = h('div', { class: 'grid grid-stats' },
    stat({
      index: 0, variant: 'balance', label: 'Saldo disponível', iconName: 'wallet',
      value: formatCents(bal.available), negative: bal.available < 0,
      meta: [h('span', {}, 'Saldo total: ', h('strong', {}, formatCents(bal.total))), h('span', {}, 'Reservado em metas: ', h('strong', {}, formatCents(bal.reserved)))],
      help: 'Acumulado até hoje (todos os meses), somente valores realizados.',
    }),
    stat({
      index: 1, variant: 'income', label: 'Receitas do mês', iconName: 'income', value: formatCents(sum.incomeRealized),
      meta: [h('span', {}, 'Previsto a receber: ', h('strong', {}, formatCents(sum.incomePending)))],
      help: `Recebidas em ${monthLabel}.`,
    }),
    stat({
      index: 2, variant: 'expense', label: 'Despesas do mês', iconName: 'expense', value: formatCents(sum.expenseRealized),
      meta: [h('span', {}, 'Pendente a pagar: ', h('strong', {}, formatCents(sum.expensePending)))],
      help: `Pagas em ${monthLabel}.`,
    }),
    stat({
      index: 3, variant: 'result', label: 'Resultado mensal', iconName: 'scale', value: formatCents(sum.resultRealized, { signed: true }), negative: sum.resultRealized < 0,
      meta: [h('span', {}, 'Projetado com previstos: ', h('strong', {}, formatCents(sum.resultProjected, { signed: true })))],
      help: 'Receitas realizadas − despesas realizadas do mês.',
    }),
    stat({
      index: 4, variant: 'committed', label: 'Renda comprometida', iconName: 'percent',
      value: sum.committedPct === null ? (sum.expenseTotal > 0 ? 'Sem receitas' : '—') : formatPercent(sum.committedPct),
      negative: sum.committedPct !== null && sum.committedPct > 100,
      meta: [h('span', {}, formatCents(sum.expenseTotal), ' de ', formatCents(sum.incomeTotal))],
      help: 'Despesas do mês (pagas + pendentes) ÷ receitas do mês (recebidas + previstas).',
    }),
    stat({
      index: 5, variant: 'goals', label: 'Destinado às metas', iconName: 'goals', value: formatCents(goalsMonth.net, { signed: goalsMonth.net < 0 }), negative: goalsMonth.net < 0,
      meta: [h('span', {}, 'Aportes: ', h('strong', {}, formatCents(goalsMonth.deposits)), ' · Resgates: ', h('strong', {}, formatCents(goalsMonth.withdrawals)))],
      help: 'Contribuições líquidas no mês. Reservas não são despesas.',
    }),
  );

  const reminder = backupReminderBanner(ctx);

  if (!hasAny) {
    return h('div', { class: 'stack' }, hero, reminder, stats,
      card({ index: 6, body: emptyState({
        iconName: 'feather', title: 'Seu caderno financeiro está em branco',
        text: 'Registre a primeira receita ou despesa para ver gráficos, orçamentos e insights baseados nos seus dados reais.',
        action: button('Registrar primeira transação', { variant: 'primary', iconName: 'plus', onClick: () => openTransactionForm(ctx) }),
      }) }));
  }

  const series = monthlySeries(data, addMonths(month, -5), month);
  const chartRvD = barChart({
    labels: series.map((m) => formatMonthLabel(m.month, { short: true })),
    series: [
      { name: 'Receitas', color: 'var(--sage)', values: series.map((m) => m.income) },
      { name: 'Despesas', color: 'var(--terracotta)', values: series.map((m) => m.expense) },
    ],
    ariaLabel: 'Receitas e despesas realizadas nos últimos 6 meses',
  });

  const cats = categoryBreakdown(data, { ...monthRange(month), type: 'expense' });
  const catBody = cats.length
    ? donutChart({ items: cats.map((c) => ({ label: c.name, value: c.cents, color: c.color })), centerLabel: 'Despesas', ariaLabel: `Distribuição de despesas por categoria em ${monthLabel}` })
    : emptyState({ iconName: 'reports', title: 'Sem despesas realizadas', text: `Nenhuma despesa paga em ${monthLabel}.` });

  const recent = [...data.transactions].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, 6);
  const recentList = h('div', { class: 'list' }, recent.map((tx) => {
    const cat = data.categories.find((c) => c.id === tx.categoryId);
    return h('div', { class: 'list-item' },
      h('span', { class: `tx-icon ${tx.type}` }, icon(tx.type === 'income' ? 'income' : 'expense')),
      h('button', { type: 'button', class: 'list-item-main', style: { 'text-align': 'left' }, onclick: () => openTransactionDetails(ctx, tx), 'aria-label': `Ver detalhes de ${tx.description}` },
        h('p', { class: 'list-item-title' }, tx.description),
        h('p', { class: 'list-item-sub' }, `${formatDateBR(tx.date)} · `, cat?.name || '—')),
      h('div', { class: 'text-right' }, amountText(tx), h('div', {}, statusBadge(tx, today))));
  }));

  const budgets = budgetsForMonth(data, month).slice(0, 5);
  const budgetsBody = budgets.length
    ? h('div', {}, budgets.map(({ budget, category, status }) => h('div', { class: 'budget-row' },
      h('div', { class: 'budget-row-head' }, categoryChip(category), h('span', { class: `badge badge-${status.level}` }, BUDGET_LEVEL_LABEL[status.level])),
      progressBar(status.pct, { level: status.level, pendingPct: status.projectedPct, label: `${category?.name}: ${formatPercent(status.pct)} utilizado` }),
      h('div', { class: 'budget-row-foot' }, h('span', {}, `${formatCents(status.spent)} de ${formatCents(budget.limitCents)}`), h('span', {}, formatPercent(status.pct))))))
    : emptyState({ iconName: 'budgets', title: 'Nenhum orçamento neste mês', text: 'Defina limites por categoria para acompanhar seus gastos.', action: button('Criar orçamento', { size: 'sm', onClick: () => ctx.navigate('budgets') }) });

  const goals = data.goals.filter((g) => g.status === 'active').slice(0, 4);
  const goalsBody = goals.length
    ? h('div', {}, goals.map((g) => {
      const p = goalProgress(g, today);
      return h('div', { class: 'budget-row' },
        h('div', { class: 'budget-row-head' }, h('strong', {}, g.name), h('span', { class: 'small muted' }, formatPercent(p.pct))),
        progressBar(p.pct, { level: 'goal', label: `${g.name}: ${formatPercent(p.pct)}` }),
        h('div', { class: 'budget-row-foot' }, h('span', {}, `${formatCents(p.accumulated)} de ${formatCents(g.targetCents)}`), h('span', {}, g.deadline ? `Prazo ${formatDateBR(g.deadline)}` : 'Sem prazo')));
    }))
    : emptyState({ iconName: 'goals', title: 'Nenhuma meta ativa', text: 'Crie objetivos e acompanhe o progresso.', action: button('Criar meta', { size: 'sm', onClick: () => ctx.navigate('goals') }) });

  const dues = data.settings.notifications.dueReminders ? upcomingDues(data, { today, daysAhead: data.settings.notifications.dueDaysAhead }) : [];
  const duesCard = dues.length ? card({
    index: 9, title: 'Próximos vencimentos', subtitle: `Despesas pendentes vencidas ou nos próximos ${data.settings.notifications.dueDaysAhead} dias`,
    body: h('div', { class: 'list' }, dues.slice(0, 6).map(({ tx, days }) => h('div', { class: 'list-item' },
      h('span', { class: 'tx-icon expense' }, icon('calendar')),
      h('div', { class: 'list-item-main' }, h('p', { class: 'list-item-title' }, tx.description),
        h('p', { class: 'list-item-sub' }, formatDateBR(tx.date), ' · ', days < 0 ? `vencida há ${-days} dia(s)` : days === 0 ? 'vence hoje' : `em ${days} dia(s)`)),
      h('span', { class: 'amount amount-expense' }, formatCents(tx.amountCents)),
      h('button', { type: 'button', class: 'btn btn-sm btn-secondary', onclick: () => togglePaidFlow(ctx, tx) }, 'Pagar')))),
  }) : null;

  const insights = generateInsights(data, month, { today }).slice(0, 3);
  const insightIcons = { alert: 'alert', positive: 'checkCircle', fact: 'info', suggestion: 'sparkle' };
  const insightsBody = h('div', { class: 'stack' }, insights.map((i) => h('div', { class: `insight insight-${i.kind}` },
    h('span', { class: 'insight-icon' }, icon(insightIcons[i.kind])),
    h('div', {}, h('p', { class: 'insight-title' }, i.title), h('p', { class: 'insight-text' }, i.text),
      h('p', { class: 'insight-meta' }, h('span', { class: 'badge badge-neutral badge-plain' }, INSIGHT_KINDS[i.kind]), i.period)))));

  return h('div', { class: 'stack' },
    hero,
    reminder,
    stats,
    h('div', { class: 'grid grid-main' },
      h('div', { class: 'stack' },
        card({ index: 6, title: 'Receitas e despesas', subtitle: 'Valores realizados nos últimos 6 meses', body: chartRvD }),
        card({ index: 7, title: 'Últimas transações', body: recentList, footer: h('a', { class: 'card-link', href: '#/transactions' }, 'Ver todas', icon('chevronRight', { size: 14 })) }),
        card({ index: 8, title: 'Insights do mês', subtitle: 'Análises por regras a partir dos seus dados', body: insightsBody, footer: h('a', { class: 'card-link', href: '#/insights' }, 'Ver análise completa', icon('chevronRight', { size: 14 })) })),
      h('div', { class: 'stack' },
        duesCard,
        card({ index: 6, title: 'Gastos por categoria', subtitle: monthLabel, body: catBody }),
        card({ index: 7, title: 'Orçamentos', subtitle: monthLabel, body: budgetsBody, footer: budgets.length ? h('a', { class: 'card-link', href: '#/budgets' }, 'Gerenciar', icon('chevronRight', { size: 14 })) : null }),
        card({ index: 8, title: 'Metas', body: goalsBody, footer: goals.length ? h('a', { class: 'card-link', href: '#/goals' }, 'Ver metas', icon('chevronRight', { size: 14 })) : null }))),
  );
}
