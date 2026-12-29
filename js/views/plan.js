import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { pageHeader, button, card, callout } from './shared.js';
import { ruleCard, reserveCard, openFinanceModal } from './planning-widgets.js';
import { renderBudgets } from './budgets.js';
import { renderGoals } from './goals.js';
import { monthPlan, incomeSourceLabel } from '../core/planning.js';
import { formatCents } from '../core/money.js';

const TABS = [
  { id: 'summary', label: 'Resumo', icon: 'percent' },
  { id: 'budgets', label: 'Orçamentos', icon: 'budgets' },
  { id: 'goals', label: 'Metas', icon: 'goals' },
];

/** Dentro de Planejar, as telas de Orçamentos e Metas viram seções: o título da página é "Planejar" (um só h1). */
function demoteHeadings(node) {
  node.querySelectorAll('h1').forEach((one) => {
    const two = document.createElement('h2');
    two.className = one.className;
    two.textContent = one.textContent;
    one.replaceWith(two);
  });
  return node;
}

function monthStrip(ctx) {
  const mp = monthPlan(ctx.data, ctx.month);
  if (!mp.hasIncome) {
    return callout(h('span', {}, 'Informe sua renda mensal (ou registre receitas no mês) para ver a sobra. ',
      button('Informar renda e reserva', { size: 'sm', variant: 'primary', onClick: () => openFinanceModal(ctx) })), { iconName: 'info', title: 'Plano do mês.' });
  }
  return h('div', { class: 'summary-strip plan-strip', 'aria-label': 'Plano do mês' },
    h('div', {}, h('span', {}, 'Entrada'), h('strong', {}, formatCents(mp.income))),
    h('div', {}, h('span', {}, 'Contas do mês'), h('strong', {}, `− ${formatCents(mp.bills)}`)),
    h('div', {}, h('span', {}, 'Meta do mês'), h('strong', {}, `− ${formatCents(mp.goalMonth)}`)),
    h('div', {}, h('span', {}, 'Sobra'), h('strong', { class: mp.sobra < 0 ? 'amount-expense' : 'amount-income' }, formatCents(mp.sobra))),
    h('p', { class: 'xsmall faint plan-strip-note' }, `Entrada: ${incomeSourceLabel(mp.incomeSource)}.`));
}

export function renderPlan(ctx) {
  const st = ctx.ui.plan;
  if (!TABS.some((t) => t.id === st.tab)) st.tab = 'summary';
  const tabBar = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Seções de Planejar' }, TABS.map((t) => h('button', {
    type: 'button', role: 'tab', class: 'tab', id: `plan-tab-${t.id}`, 'aria-selected': String(st.tab === t.id), 'aria-controls': 'plan-panel',
    onclick: () => { st.tab = t.id; ctx.rerender(); },
  }, icon(t.icon, { size: 16 }), t.label)));

  let panel;
  if (st.tab === 'budgets') panel = demoteHeadings(renderBudgets(ctx));
  else if (st.tab === 'goals') panel = demoteHeadings(renderGoals(ctx));
  else {
    panel = h('div', { class: 'stack view-enter' },
      monthStrip(ctx),
      h('div', { class: 'grid grid-2' }, ruleCard(ctx, { index: 0 }), reserveCard(ctx, { index: 1 })),
      button('Cabe no bolso? Simule uma compra', { variant: 'gold', iconName: 'scale', onClick: () => ctx.navigate('afford') }));
  }
  return h('div', { class: 'view-enter' },
    pageHeader({
      eyebrow: 'Planejamento', title: 'Planejar', subtitle: 'Orçamentos, metas, reserva de emergência e a regra 50/30/20.',
      actions: [button('Renda e reserva', { iconName: 'edit', onClick: () => openFinanceModal(ctx) })],
    }),
    tabBar,
    h('div', { id: 'plan-panel', role: 'tabpanel', 'aria-labelledby': `plan-tab-${st.tab}` }, panel));
}
