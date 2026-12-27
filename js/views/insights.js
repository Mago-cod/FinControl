import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { pageHeader, card, callout } from './shared.js';
import { generateInsights, INSIGHT_KINDS } from '../core/insights-engine.js';
import { habitIndicators } from '../core/finance.js';
import { formatCents, formatPercent } from '../core/money.js';
import { formatMonthLabel, todayISO } from '../core/dates.js';

const ICONS = { alert: 'alert', positive: 'checkCircle', fact: 'info', suggestion: 'sparkle' };
const GROUPS = [
  { kind: 'alert', title: 'Alertas', subtitle: 'Pontos que merecem atenção' },
  { kind: 'positive', title: 'Conquistas', subtitle: 'Evoluções positivas' },
  { kind: 'fact', title: 'Fatos', subtitle: 'Números objetivos do período' },
  { kind: 'suggestion', title: 'Sugestões', subtitle: 'Ideias gerais de organização (não são recomendações de investimento)' },
];

function insightCard(i) {
  return h('article', { class: `insight insight-${i.kind}` },
    h('span', { class: 'insight-icon' }, icon(ICONS[i.kind])),
    h('div', {},
      h('h3', { class: 'insight-title' }, i.title),
      h('p', { class: 'insight-text' }, i.text),
      h('div', { class: 'insight-meta' },
        h('span', { class: 'badge badge-neutral badge-plain' }, INSIGHT_KINDS[i.kind]),
        h('span', {}, `Período: ${i.period}`)),
      h('details', { class: 'small', style: { 'margin-top': '6px' } }, h('summary', {}, 'Como calculamos'), h('p', { class: 'muted' }, i.source))));
}

export function renderInsights(ctx) {
  const data = ctx.data;
  const month = ctx.month;
  const today = todayISO();
  const insights = generateInsights(data, month, { today });
  const habits = habitIndicators(data, month, today);

  const habitItems = [
    ['Gasto médio diário', habits.expenseCount ? formatCents(habits.avgDailyExpense) : '—', `Despesas realizadas ÷ ${habits.elapsedDays} dia(s) decorrido(s) do mês.`],
    ['Ticket médio por despesa', habits.expenseCount ? formatCents(habits.avgTicket) : '—', `${habits.expenseCount} despesa(s) realizada(s) no mês.`],
    ['Gastos em fins de semana', formatPercent(habits.weekendShare), 'Parcela das despesas realizadas aos sábados e domingos.'],
    ['Taxa de sobra do mês', formatPercent(habits.savingsRate), '(Receitas − despesas) ÷ receitas, valores realizados.'],
    ['Meses positivos', habits.monthsWithData ? `${habits.positiveMonths} de ${habits.monthsWithData}` : '—', 'Meses com resultado positivo entre os últimos 6 com movimentações.'],
  ];

  return h('div', { class: 'view-enter' },
    pageHeader({ eyebrow: 'Análise por regras', title: 'Insights financeiros', subtitle: `Período analisado: ${formatMonthLabel(month)}` }),
    callout('Estes insights são cálculos determinísticos feitos no seu navegador a partir dos dados registrados — não utilizam inteligência artificial e não constituem recomendação de investimento.', { iconName: 'info' }),
    card({ cls: 'section-gap', title: 'Indicadores de hábitos', subtitle: 'Padrões de consumo do mês selecionado',
      body: h('dl', { class: 'grid grid-3' }, habitItems.map(([k, v, hint]) => h('div', { class: 'stack', style: { gap: '2px' } },
        h('dt', { class: 'stat-label' }, k), h('dd', { class: 'stat-value', style: { margin: '0', 'font-size': '1.5rem' } }, v), h('dd', { class: 'xsmall muted', style: { margin: '0' } }, hint)))) }),
    h('div', { class: 'grid grid-2 section-gap' }, GROUPS.map((g, idx) => {
      const items = insights.filter((i) => i.kind === g.kind);
      if (!items.length) return null;
      return card({ index: idx, title: g.title, subtitle: g.subtitle, body: h('div', { class: 'stack' }, items.map(insightCard)) });
    })));
}
