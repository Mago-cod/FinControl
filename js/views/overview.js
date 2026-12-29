/**
 * Início (v1.3.0): painel em cartões.
 * Sobra do mês · Falta pagar · Atrasados · Guardado · Vencimentos (com "Marcar como pago") ·
 * Semáforo 50/30/20 · Reserva de emergência · Cabe no bolso? · Últimas transações · Insights.
 * Os gráficos e a comparação mensal continuam em Relatórios.
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { card, emptyState, button, amountText, statusBadge, relativeDays } from './shared.js';
import { ruleCard, reserveCard, openFinanceModal } from './planning-widgets.js';
import { openTransactionForm, openTransactionDetails, togglePaidFlow } from './transaction-form.js';
import { formatCents } from '../core/money.js';
import { formatLongDate, formatDateBR, todayISO } from '../core/dates.js';
import { balanceOverview, monthSummary, upcomingDues } from '../core/finance.js';
import { monthPlan, reservePlan, savedTotal, needsFinanceSetup, incomeSourceLabel } from '../core/planning.js';
import { generateInsights, INSIGHT_KINDS } from '../core/insights-engine.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function greeting(now = new Date()) {
  const hr = now.getHours();
  if (hr < 12) return 'Bom dia';
  if (hr < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Cartão do painel: rótulo, valor grande, linhas de apoio e um atalho opcional. */
function homeCard({ id, variant, label, iconName, value, negative = false, lines = [], action = null, index = 0 }) {
  return h('article', { class: `home-card home-card--${variant} reveal`, 'data-card': id, style: { '--i': String(index) }, 'aria-label': `${label}: ${value}` },
    h('div', { class: 'home-card-top' }, h('span', { class: 'home-card-label' }, label), h('span', { class: 'home-card-icon' }, icon(iconName, { size: 16 }))),
    h('p', { class: `home-card-value ${negative ? 'negative' : ''}` }, value),
    h('div', { class: 'home-card-lines' }, lines.map((l) => h('span', {}, l))),
    action ? h('div', { class: 'home-card-action' }, action) : null);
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

/** Convite para informar renda e reserva (some ao preencher ou ao escolher "Agora não"). */
function setupInvite(ctx) {
  if (ctx.isDemo || !needsFinanceSetup(ctx.data)) return null;
  return h('section', { class: 'setup-invite reveal', role: 'region', 'aria-label': 'Complete seu planejamento' },
    icon('percent', { size: 24 }),
    h('p', { class: 'reminder-text' },
      h('strong', {}, 'Complete seu planejamento'),
      'Informe sua renda mensal e quanto já tem guardado (opcional) para ver a sobra do mês, o semáforo 50/30/20 e a meta de reserva.'),
    h('div', { class: 'row' },
      button('Informar agora', { variant: 'primary', size: 'sm', onClick: () => openFinanceModal(ctx) }),
      button('Agora não', { variant: 'ghost', size: 'sm', onClick: () => ctx.save({ ...ctx.data, settings: { ...ctx.data.settings, finance: { ...ctx.data.settings.finance, setupDismissed: true } } }) })));
}

function goPending(ctx) {
  Object.assign(ctx.ui.tx, { tab: 'list', status: 'pending', type: 'expense', period: 'all', categoryId: 'all', search: '', sortKey: 'date', sortDir: 'asc', page: 1 });
  ctx.navigate('transactions');
}

export function renderOverview(ctx) {
  const data = ctx.data;
  const month = ctx.month;
  const today = todayISO();
  const mp = monthPlan(data, month, { today });
  const reserve = reservePlan(data, { monthKey: month, today });
  const saved = savedTotal(data);
  const bal = balanceOverview(data);
  const sum = monthSummary(data, month);
  const name = data.settings.userName;

  const hero = h('section', { class: 'hero reveal' },
    h('div', {},
      h('p', { class: 'eyebrow' }, 'Início'),
      h('h1', { class: 'hero-greeting page-title', tabindex: '-1' }, `${greeting()}, `, h('em', {}, name || 'bem-vindo(a)'), '.'),
      h('p', { class: 'hero-date' }, formatLongDate())));

  /* ---- cartões ---- */
  const afford = h('a', { class: 'card-link', href: '#/afford' }, 'Cabe no bolso?', icon('chevronRight', { size: 14 }));
  const sobraCard = mp.hasIncome
    ? homeCard({
      id: 'sobra', variant: 'sobra', label: 'Sobra do mês', iconName: 'wallet', value: formatCents(mp.sobra), negative: mp.sobra < 0, index: 0,
      lines: [`Entrada ${formatCents(mp.income)} − contas ${formatCents(mp.bills)} − meta ${formatCents(mp.goalMonth)}`, `Entrada: ${incomeSourceLabel(mp.incomeSource)}`],
      action: afford,
    })
    : homeCard({
      id: 'sobra', variant: 'sobra', label: 'Sobra do mês', iconName: 'wallet', value: '—', index: 0,
      lines: ['Informe sua renda para calcular a sobra.'],
      action: button('Informar renda', { size: 'sm', variant: 'secondary', onClick: () => openFinanceModal(ctx) }),
    });
  const toPayCard = homeCard({
    id: 'falta-pagar', variant: 'pagar', label: 'Falta pagar', iconName: 'calendar', value: formatCents(mp.toPay), index: 1,
    lines: [mp.toPayCount ? plural(mp.toPayCount, 'conta a pagar', 'contas a pagar') : 'Nenhuma conta a pagar', `Já pago no mês: ${formatCents(mp.paid)}`],
  });
  const overdueCard = homeCard({
    id: 'atrasados', variant: mp.overdueCount ? 'atrasado' : 'ok', label: 'Atrasados', iconName: 'alert', value: formatCents(mp.overdue), negative: mp.overdueCount > 0, index: 2,
    lines: [mp.overdueCount ? plural(mp.overdueCount, 'conta atrasada', 'contas atrasadas') : 'Nenhum atraso. Tudo em dia.'],
    action: mp.overdueCount ? button('Ver atrasadas', { size: 'sm', variant: 'secondary', onClick: () => goPending(ctx) }) : null,
  });
  const savedCard = homeCard({
    id: 'guardado', variant: 'guardado', label: 'Guardado', iconName: 'shield', value: formatCents(saved), index: 3,
    lines: reserve.ready
      ? [`Reserva: ${formatCents(reserve.currentCents)} de ${formatCents(reserve.targetCents)} (${String(reserve.pct).replace('.', ',')}%)`, `Guardado = ${formatCents(data.settings.finance.savedCents)} informado + metas`]
      : ['Informe quanto já guardou em Configurações.'],
    action: h('a', { class: 'card-link', href: '#/plan', onclick: () => { ctx.ui.plan.tab = 'summary'; } }, 'Planejar', icon('chevronRight', { size: 14 })),
  });
  const cards = h('div', { class: 'home-grid' }, sobraCard, toPayCard, overdueCard, savedCard);

  /* ---- vencimentos ---- */
  const ahead = Math.max(data.settings.notifications.dueDaysAhead, 7);
  const dues = upcomingDues(data, { today, daysAhead: ahead });
  const duesBody = dues.length
    ? h('div', { class: 'due-list' }, dues.slice(0, 6).map(({ tx, days }) => h('div', { class: `due-row ${days < 0 ? 'is-late' : ''}`, 'data-due': tx.id },
      h('div', { class: 'due-main' },
        h('p', { class: 'list-item-title' }, tx.description),
        h('p', { class: 'list-item-sub' }, `${formatDateBR(tx.date)} · `, days < 0 ? `vencida há ${-days} dia(s)` : days === 0 ? 'vence hoje' : `em ${days} dia(s)`)),
      h('span', { class: 'amount amount-expense' }, formatCents(tx.amountCents)),
      button('Marcar como pago', { size: 'sm', variant: 'secondary', iconName: 'check', onClick: () => togglePaidFlow(ctx, tx), attrs: { 'aria-label': `Marcar como pago: ${tx.description}` } }))))
    : emptyState({ iconName: 'checkCircle', title: 'Nada vencendo', text: `Nenhuma conta vencida ou com vencimento nos próximos ${ahead} dias.` });
  const duesCard = card({
    index: 4, title: 'Vencimentos', subtitle: `Vencidas e as dos próximos ${ahead} dias`, body: duesBody,
    footer: dues.length > 6 ? h('button', { type: 'button', class: 'card-link', onclick: () => goPending(ctx) }, `Ver todas (${dues.length})`, icon('chevronRight', { size: 14 })) : null,
  });

  /* ---- sem nenhuma transação ainda ---- */
  const empty = data.transactions.length === 0
    ? card({
      index: 5, body: emptyState({
        iconName: 'feather', title: 'Seu caderno financeiro está em branco',
        text: 'Registre uma receita ou despesa, ou importe o extrato do seu banco, para ver tudo aqui com os seus dados reais.',
        action: h('div', { class: 'row', style: { 'justify-content': 'center' } },
          button('Registrar transação', { variant: 'primary', iconName: 'plus', onClick: () => openTransactionForm(ctx) }),
          button('Importar extrato', { variant: 'secondary', iconName: 'upload', onClick: () => { ctx.ui.tx.tab = 'import'; ctx.navigate('transactions'); } })),
      }),
    })
    : null;

  /* ---- últimas transações ---- */
  const recent = [...data.transactions].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, 5);
  const recentCard = recent.length ? card({
    index: 8, title: 'Últimas transações',
    body: h('div', { class: 'list' }, recent.map((tx) => {
      const cat = data.categories.find((c) => c.id === tx.categoryId);
      return h('div', { class: 'list-item' },
        h('span', { class: `tx-icon ${tx.type}` }, icon(tx.type === 'income' ? 'income' : 'expense')),
        h('button', { type: 'button', class: 'list-item-main', style: { 'text-align': 'left' }, onclick: () => openTransactionDetails(ctx, tx), 'aria-label': `Ver detalhes de ${tx.description}` },
          h('p', { class: 'list-item-title' }, tx.description),
          h('p', { class: 'list-item-sub' }, `${formatDateBR(tx.date)} · `, cat?.name || '—')),
        h('div', { class: 'text-right' }, amountText(tx), h('div', {}, statusBadge(tx, today))));
    })),
    footer: h('a', { class: 'card-link', href: '#/transactions' }, 'Ver todas', icon('chevronRight', { size: 14 })),
  }) : null;

  /* ---- insights ---- */
  const insights = data.transactions.length ? generateInsights(data, month, { today }).slice(0, 3) : [];
  const insightIcons = { alert: 'alert', positive: 'checkCircle', fact: 'info', suggestion: 'sparkle' };
  const insightsCard = insights.length ? card({
    index: 9, title: 'Insights do mês', subtitle: 'Análises por regras a partir dos seus dados',
    body: h('div', { class: 'stack' }, insights.map((i) => h('div', { class: `insight insight-${i.kind}` },
      h('span', { class: 'insight-icon' }, icon(insightIcons[i.kind])),
      h('div', {}, h('p', { class: 'insight-title' }, i.title), h('p', { class: 'insight-text' }, i.text),
        h('p', { class: 'insight-meta' }, h('span', { class: 'badge badge-neutral badge-plain' }, INSIGHT_KINDS[i.kind]), i.period))))),
    footer: h('a', { class: 'card-link', href: '#/insights' }, 'Ver análise completa', icon('chevronRight', { size: 14 })),
  }) : null;

  /* ---- números do mês ---- */
  const numbers = h('div', { class: 'summary-strip home-numbers', 'aria-label': 'Números do mês' },
    h('div', {}, h('span', {}, 'Saldo disponível'), h('strong', { class: bal.available < 0 ? 'amount-expense' : '' }, formatCents(bal.available))),
    h('div', {}, h('span', {}, 'Receitas do mês'), h('strong', { class: 'amount-income' }, formatCents(sum.incomeRealized))),
    h('div', {}, h('span', {}, 'Despesas do mês'), h('strong', { class: 'amount-expense' }, formatCents(sum.expenseRealized))),
    h('div', {}, h('span', {}, 'Resultado do mês'), h('strong', {}, formatCents(sum.resultRealized, { signed: true }))),
    h('p', { class: 'xsmall faint', style: { 'align-self': 'center' } }, 'Valores realizados. Gráficos e comparação mensal estão em Relatórios.'));

  return h('div', { class: 'stack home' },
    hero,
    backupReminderBanner(ctx),
    setupInvite(ctx),
    cards,
    h('div', { class: 'grid grid-2 home-split' }, duesCard, h('div', { class: 'stack' }, ruleCard(ctx, { compact: true, index: 5 }), reserveCard(ctx, { compact: true, index: 6 }))),
    empty,
    recentCard,
    insightsCard,
    numbers);
}
