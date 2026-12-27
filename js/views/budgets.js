import { h } from '../ui/dom.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { pageHeader, button, iconButton, emptyState, categoryChip, progressBar, card, callout } from './shared.js';
import { field, readForm, showErrors } from './forms.js';
import { formatCents, formatPercent, centsToInput } from '../core/money.js';
import { formatMonthLabel, monthRange, addMonths } from '../core/dates.js';
import { budgetsForMonth, categoryBreakdown, BUDGET_LEVEL_LABEL } from '../core/finance.js';
import { addBudget, updateBudget, deleteBudget, copyBudgetsFromPreviousMonth } from '../core/budgets.js';
import { ValidationError } from '../core/transactions.js';

function openBudgetForm(ctx, budget = null) {
  const data = ctx.data;
  const month = budget?.month || ctx.month;
  const used = new Set(data.budgets.filter((b) => b.month === month && b.id !== budget?.id).map((b) => b.categoryId));
  const options = data.categories.filter((c) => c.type === 'expense' && (!c.archived || c.id === budget?.categoryId) && !used.has(c.id)).map((c) => ({ value: c.id, label: c.name }));
  if (!options.length) {
    toast('Todas as categorias de despesa já possuem orçamento neste mês.', { type: 'info' });
    return;
  }
  const formId = `budget-form-${Date.now()}`;
  const form = h('form', { class: 'form', id: formId, novalidate: true },
    h('div', { class: 'form-grid' },
      field({ label: 'Categoria', name: 'categoryId', options, value: budget?.categoryId, required: true }),
      field({ label: 'Limite mensal', name: 'limit', money: true, required: true, value: budget ? centsToInput(budget.limitCents) : '' }),
    ),
    h('p', { class: 'small muted' }, `Mês de referência: ${formatMonthLabel(month)}.`));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    try {
      const r = budget ? updateBudget(ctx.data, budget.id, { categoryId: v.categoryId, limit: v.limit }) : addBudget(ctx.data, { categoryId: v.categoryId, limit: v.limit, month });
      if (await ctx.save(r.data, { message: budget ? 'Orçamento atualizado.' : 'Orçamento criado.' })) modal.close();
    } catch (err) {
      if (err instanceof ValidationError) showErrors(form, err.errors);
      else toast(err.message, { type: 'error' });
    }
  });
  const modal = openModal({
    title: budget ? 'Editar orçamento' : 'Novo orçamento',
    description: 'Defina quanto pretende gastar nesta categoria no mês.',
    size: 'sm',
    body: form,
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Salvar', variant: 'primary', type: 'submit', form: formId, icon: 'check' }],
  });
}

export function renderBudgets(ctx) {
  const data = ctx.data;
  const month = ctx.month;
  const list = budgetsForMonth(data, month);
  const prevCount = data.budgets.filter((b) => b.month === addMonths(month, -1)).length;
  const thresholds = data.settings.alertThresholds;

  const totals = list.reduce((acc, x) => {
    acc.limit += x.budget.limitCents;
    acc.spent += x.status.spent;
    acc.pending += x.status.pending;
    return acc;
  }, { limit: 0, spent: 0, pending: 0 });

  const copyBtn = prevCount ? button('Copiar do mês anterior', {
    variant: 'secondary', iconName: 'copy',
    onClick: async () => {
      const r = copyBudgetsFromPreviousMonth(ctx.data, month);
      if (!r.count) { toast('Nenhum orçamento novo para copiar.', { type: 'info' }); return; }
      await ctx.save(r.data, { message: `${r.count} orçamento(s) copiado(s) de ${formatMonthLabel(addMonths(month, -1))}.` });
    },
  }) : null;

  const header = pageHeader({
    eyebrow: 'Planejamento', title: 'Orçamentos', subtitle: `Limites de gasto por categoria — ${formatMonthLabel(month)}`,
    actions: [copyBtn, button('Novo orçamento', { variant: 'primary', iconName: 'plus', onClick: () => openBudgetForm(ctx) })].filter(Boolean),
  });

  if (!list.length) {
    return h('div', { class: 'view-enter' }, header, card({ body: emptyState({
      iconName: 'budgets', title: 'Nenhum orçamento para este mês',
      text: prevCount ? 'Você pode copiar os limites do mês anterior ou criar novos.' : 'Defina limites por categoria e acompanhe alertas de consumo.',
      action: h('div', { class: 'row', style: { 'justify-content': 'center' } }, copyBtn, button('Criar orçamento', { variant: 'primary', iconName: 'plus', onClick: () => openBudgetForm(ctx) })),
    }) }));
  }

  const summary = h('div', { class: 'summary-strip' },
    h('div', {}, h('span', {}, 'Planejado'), h('strong', {}, formatCents(totals.limit))),
    h('div', {}, h('span', {}, 'Utilizado'), h('strong', {}, formatCents(totals.spent))),
    h('div', {}, h('span', {}, 'Restante'), h('strong', { class: totals.limit - totals.spent < 0 ? 'amount-expense' : '' }, formatCents(totals.limit - totals.spent))),
    h('div', {}, h('span', {}, 'Pendentes previstos'), h('strong', {}, formatCents(totals.pending))),
    h('div', {}, h('span', {}, 'Consumo geral'), h('strong', {}, formatPercent(totals.limit ? (totals.spent / totals.limit) * 100 : null))));

  const cards = h('div', { class: 'grid grid-3' }, list.map(({ budget, category, status }, i) => card({
    index: i,
    title: category?.name || 'Categoria removida',
    subtitle: BUDGET_LEVEL_LABEL[status.level],
    actions: h('div', { class: 'row' },
      iconButton('edit', `Editar orçamento de ${category?.name}`, () => openBudgetForm(ctx, budget)),
      iconButton('trash', `Excluir orçamento de ${category?.name}`, async () => {
        if (await confirmDialog({ title: 'Excluir orçamento?', message: `O limite de ${formatCents(budget.limitCents)} para ${category?.name} será removido. As transações não são afetadas.`, confirmLabel: 'Excluir', danger: true })) {
          await ctx.save(deleteBudget(ctx.data, budget.id).data, { message: 'Orçamento excluído.', undoable: true });
        }
      }, { danger: true })),
    body: h('div', { class: 'stack' },
      h('div', { class: 'row between' }, categoryChip(category), h('span', { class: `badge badge-${status.level}` }, formatPercent(status.pct))),
      progressBar(status.pct, { level: status.level, pendingPct: status.projectedPct, label: `${category?.name}: ${formatPercent(status.pct)} do orçamento utilizado` }),
      h('dl', { class: 'goal-stats' },
        h('div', {}, h('dt', {}, 'Planejado'), h('dd', {}, formatCents(budget.limitCents))),
        h('div', {}, h('dt', {}, 'Utilizado'), h('dd', {}, formatCents(status.spent))),
        h('div', {}, h('dt', {}, status.remaining < 0 ? 'Excedido em' : 'Restante'), h('dd', { class: status.remaining < 0 ? 'amount-expense' : '' }, formatCents(Math.abs(status.remaining)))),
        h('div', {}, h('dt', {}, 'Pendente previsto'), h('dd', {}, formatCents(status.pending)))),
      status.level === 'exceeded' ? callout(`Orçamento excedido em ${formatCents(-status.remaining)}.`, { type: 'danger', iconName: 'alert' })
        : status.pending > 0 && status.projectedPct > 100 ? callout(`Com os pendentes previstos, o consumo chegará a ${formatPercent(status.projectedPct)}.`, { type: 'warning', iconName: 'alert' }) : null),
  })));

  const budgeted = new Set(list.map((x) => x.budget.categoryId));
  const unbudgeted = categoryBreakdown(data, { ...monthRange(month), type: 'expense' }).filter((c) => !budgeted.has(c.categoryId));

  return h('div', { class: 'view-enter' }, header, summary, cards,
    unbudgeted.length ? card({
      cls: 'section-gap', title: 'Gastos sem orçamento', subtitle: 'Categorias com despesas realizadas neste mês e sem limite definido',
      body: h('div', { class: 'list' }, unbudgeted.map((c) => h('div', { class: 'list-item' },
        h('div', { class: 'list-item-main' }, categoryChip({ name: c.name, color: c.color })),
        h('span', { class: 'amount' }, formatCents(c.cents))))),
    }) : null,
    h('p', { class: 'small muted section-gap' }, `Níveis de alerta: atenção a partir de ${thresholds.attention}%, próximo do limite a partir de ${thresholds.near}%, atingido em 100% e excedido acima de 100%. Ajuste em Configurações. O consumo considera despesas realizadas; pendentes aparecem hachurados na barra.`));
}
