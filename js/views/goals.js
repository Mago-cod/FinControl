import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { progressRing } from '../ui/charts.js';
import { pageHeader, button, iconButton, emptyState, card, callout, progressBar } from './shared.js';
import { field, segmented, readForm, showErrors } from './forms.js';
import { formatCents, formatPercent, centsToInput } from '../core/money.js';
import { formatDateBR, todayISO } from '../core/dates.js';
import { goalProgress, balanceOverview } from '../core/finance.js';
import { GOAL_KINDS, GOAL_STATUS } from '../core/schema.js';
import { addGoal, updateGoal, deleteGoal, addContribution, removeContribution } from '../core/goals.js';
import { ValidationError } from '../core/transactions.js';

function openGoalForm(ctx, goal = null) {
  const formId = `goal-form-${Date.now()}`;
  const form = h('form', { class: 'form', id: formId, novalidate: true },
    h('div', { class: 'form-grid' },
      field({ label: 'Nome da meta', name: 'name', required: true, value: goal?.name || '', span: true, attrs: { maxlength: '60', placeholder: 'Ex.: Reserva de emergência' } }),
      field({ label: 'Tipo de objetivo', name: 'kind', options: GOAL_KINDS.map((k) => ({ value: k.id, label: k.label })), value: goal?.kind || 'custom' }),
      field({ label: 'Valor desejado', name: 'target', money: true, required: true, value: goal ? centsToInput(goal.targetCents) : '' }),
      field({ label: 'Prazo (opcional)', name: 'deadline', type: 'date', value: goal?.deadline || '' }),
      field({ label: 'Status', name: 'status', options: GOAL_STATUS.map((s) => ({ value: s.id, label: s.label })), value: goal?.status || 'active' }),
      field({ label: 'Descrição', name: 'description', type: 'textarea', value: goal?.description || '', span: true, attrs: { maxlength: '300' } })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    try {
      const r = goal ? updateGoal(ctx.data, goal.id, v) : addGoal(ctx.data, v);
      if (await ctx.save(r.data, { message: goal ? 'Meta atualizada.' : 'Meta criada. Que tal registrar a primeira contribuição?' })) modal.close();
    } catch (err) {
      if (err instanceof ValidationError) showErrors(form, err.errors);
      else toast(err.message, { type: 'error' });
    }
  });
  const modal = openModal({
    title: goal ? 'Editar meta' : 'Nova meta financeira',
    body: form,
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Salvar meta', variant: 'primary', type: 'submit', form: formId, icon: 'check' }],
  });
}

function openContributionForm(ctx, goal, direction = 'deposit') {
  const formId = `ctb-form-${Date.now()}`;
  const bal = balanceOverview(ctx.data);
  const p = goalProgress(goal);
  const form = h('form', { class: 'form', id: formId, novalidate: true },
    segmented('direction', [{ value: 'deposit', label: 'Guardar' }, { value: 'withdraw', label: 'Resgatar' }], direction, { label: 'Operação' }),
    h('div', { class: 'form-grid' },
      field({ label: 'Valor', name: 'amount', money: true, required: true }),
      field({ label: 'Data', name: 'date', type: 'date', required: true, value: todayISO(), attrs: { max: todayISO() } }),
      field({
        label: 'Origem / destino do dinheiro', name: 'source', span: true,
        options: [{ value: 'balance', label: 'Saldo registrado no FinControl' }, { value: 'external', label: 'Fora do app (dinheiro já guardado em outro lugar)' }],
        value: 'balance',
        hint: '“Saldo registrado” reserva (ou devolve) parte do seu saldo disponível. “Fora do app” não altera o saldo — use para valores que nunca foram lançados como receita.',
      }),
      field({ label: 'Observação', name: 'note', span: true, attrs: { maxlength: '120' } })),
    callout(`Disponível agora: ${formatCents(bal.available)} · Acumulado na meta: ${formatCents(p.accumulated)} (${formatCents(p.reservedFromBalance)} vindos do saldo). Contribuições não são despesas e não entram no resultado mensal.`, { iconName: 'info' }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    try {
      const r = addContribution(ctx.data, goal.id, v);
      if (v.direction === 'deposit' && v.source === 'balance' && r.contribution.amountCents > bal.available) {
        const ok = await confirmDialog({ title: 'Saldo disponível insuficiente', message: `O valor é maior que o saldo disponível (${formatCents(bal.available)}). Seu saldo disponível ficará negativo. Continuar?`, confirmLabel: 'Continuar' });
        if (!ok) return;
      }
      const ok = await ctx.save(r.data, { message: v.direction === 'deposit' ? `Contribuição de ${formatCents(r.contribution.amountCents)} registrada.` : `Resgate de ${formatCents(-r.contribution.amountCents)} registrado.` });
      if (ok) modal.close();
    } catch (err) {
      if (err instanceof ValidationError) showErrors(form, err.errors);
      else toast(err.message, { type: 'error' });
    }
  });
  const modal = openModal({
    title: `Movimentar: ${goal.name}`,
    body: form,
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Confirmar', variant: 'primary', type: 'submit', form: formId, icon: 'check' }],
  });
}

function openHistory(ctx, goalId) {
  const goal = ctx.data.goals.find((g) => g.id === goalId);
  if (!goal) return;
  const sorted = [...goal.contributions].sort((a, b) => b.date.localeCompare(a.date));
  const { close } = openModal({
    title: `Histórico — ${goal.name}`,
    size: 'lg',
    body: sorted.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('caption', { class: 'sr-only' }, 'Contribuições da meta'),
      h('thead', {}, h('tr', {}, ['Data', 'Operação', 'Origem', 'Observação', 'Valor', ''].map((x, i) => h('th', { scope: 'col', class: i === 4 ? 'text-right' : '' }, h('span', { style: i === 4 ? { 'justify-content': 'flex-end' } : null }, x || h('span', { class: 'sr-only' }, 'Ações')))))),
      h('tbody', {}, sorted.map((c) => h('tr', {},
        h('td', { class: 'num' }, formatDateBR(c.date)),
        h('td', {}, c.amountCents >= 0 ? 'Aporte' : 'Resgate'),
        h('td', {}, c.source === 'balance' ? 'Saldo do app' : 'Fora do app'),
        h('td', {}, c.note || '—'),
        h('td', { class: 'text-right' }, h('span', { class: `amount ${c.amountCents >= 0 ? 'amount-income' : 'amount-expense'}` }, formatCents(c.amountCents, { signed: true }))),
        h('td', {}, h('div', { class: 'actions' }, iconButton('trash', `Remover movimentação de ${formatDateBR(c.date)}`, async () => {
          const ok = await confirmDialog({ title: 'Remover movimentação?', message: `A movimentação de ${formatCents(c.amountCents, { signed: true })} em ${formatDateBR(c.date)} será removida e o progresso recalculado.`, confirmLabel: 'Remover', danger: true });
          if (!ok) return;
          try {
            const r = removeContribution(ctx.data, goal.id, c.id);
            if (await ctx.save(r.data, { message: 'Movimentação removida.' })) { close(); openHistory(ctx, goal.id); }
          } catch (e) { toast(e.message, { type: 'error' }); }
        }, { danger: true }))))))))
      : emptyState({ iconName: 'history', title: 'Sem movimentações', text: 'As contribuições e resgates aparecerão aqui.' }),
    actions: [{ label: 'Fechar', variant: 'ghost' }],
  });
}

export function renderGoals(ctx) {
  const data = ctx.data;
  const today = todayISO();
  const bal = balanceOverview(data);
  const header = pageHeader({
    eyebrow: 'Objetivos', title: 'Metas financeiras', subtitle: 'Reserve dinheiro para seus objetivos sem confundir reserva com gasto.',
    actions: [button('Nova meta', { variant: 'primary', iconName: 'plus', onClick: () => openGoalForm(ctx) })],
  });
  if (!data.goals.length) {
    return h('div', { class: 'view-enter' }, header, card({ body: emptyState({
      iconName: 'goals', title: 'Nenhuma meta criada',
      text: 'Reserva de emergência, viagem, equipamento, estudos ou veículo: defina valor, prazo e acompanhe o progresso.',
      action: button('Criar primeira meta', { variant: 'primary', iconName: 'plus', onClick: () => openGoalForm(ctx) }),
    }) }));
  }
  const order = { active: 0, paused: 1, completed: 2 };
  const goals = [...data.goals].sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  const totalAcc = goals.reduce((s, g) => s + goalProgress(g, today).accumulated, 0);

  return h('div', { class: 'view-enter' }, header,
    h('div', { class: 'summary-strip' },
      h('div', {}, h('span', {}, 'Total acumulado'), h('strong', {}, formatCents(totalAcc))),
      h('div', {}, h('span', {}, 'Reservado do saldo'), h('strong', {}, formatCents(bal.reserved))),
      h('div', {}, h('span', {}, 'Saldo disponível'), h('strong', { class: bal.available < 0 ? 'amount-expense' : '' }, formatCents(bal.available))),
      h('div', {}, h('span', {}, 'Metas ativas'), h('strong', {}, String(goals.filter((g) => g.status === 'active').length)))),
    h('div', { class: 'grid grid-2' }, goals.map((g, i) => {
      const p = goalProgress(g, today);
      const kind = GOAL_KINDS.find((k) => k.id === g.kind)?.label || 'Objetivo';
      const statusLabel = GOAL_STATUS.find((s) => s.id === g.status)?.label;
      return card({
        index: i, cls: 'goal-card',
        body: h('div', { class: 'stack' },
          h('div', { class: 'row', style: { 'align-items': 'flex-start', gap: 'var(--sp-4)', 'flex-wrap': 'nowrap' } },
            h('div', { class: 'goal-ring' }, progressRing(p.pct, { color: p.reached ? 'var(--accent)' : 'var(--primary)' }), h('span', { class: 'goal-ring-value' }, formatPercent(p.pct))),
            h('div', { style: { flex: '1', 'min-width': '0' } },
              h('p', { class: 'eyebrow' }, kind),
              h('h2', { class: 'card-title' }, g.name),
              g.description ? h('p', { class: 'small muted' }, g.description) : null,
              h('div', { class: 'row', style: { 'margin-top': '6px' } },
                h('span', { class: `badge ${g.status === 'active' ? 'badge-paid' : 'badge-neutral'}` }, statusLabel),
                p.reached ? h('span', { class: 'badge badge-demo badge-plain' }, icon('checkCircle', { size: 12 }), 'Meta atingida') : null,
                p.overdue ? h('span', { class: 'badge badge-overdue' }, 'Prazo vencido') : null)),
            h('div', { class: 'row', style: { 'flex-wrap': 'nowrap' } },
              iconButton('edit', `Editar meta ${g.name}`, () => openGoalForm(ctx, g)),
              iconButton('trash', `Excluir meta ${g.name}`, async () => {
                const ok = await confirmDialog({
                  title: 'Excluir meta?', danger: true, confirmLabel: 'Excluir meta',
                  message: `A meta “${g.name}” e seu histórico serão removidos. ${p.reservedFromBalance > 0 ? `${formatCents(p.reservedFromBalance)} reservados voltarão ao saldo disponível.` : ''}`,
                });
                if (ok) await ctx.save(deleteGoal(ctx.data, g.id).data, { message: 'Meta excluída.', undoable: true });
              }, { danger: true }))),
          progressBar(p.pct, { level: 'goal', label: `Progresso de ${g.name}: ${formatPercent(p.pct)}` }),
          h('dl', { class: 'goal-stats' },
            h('div', {}, h('dt', {}, 'Acumulado'), h('dd', {}, formatCents(p.accumulated))),
            h('div', {}, h('dt', {}, 'Valor desejado'), h('dd', {}, formatCents(g.targetCents))),
            h('div', {}, h('dt', {}, 'Faltam'), h('dd', {}, formatCents(p.remaining))),
            h('div', {}, h('dt', {}, 'Prazo'), h('dd', {}, g.deadline ? formatDateBR(g.deadline) : 'Sem prazo')),
            h('div', {}, h('dt', {}, 'Por mês até o prazo'), h('dd', {}, p.monthlyNeeded ? `${formatCents(p.monthlyNeeded)} (${p.monthsLeft} ${p.monthsLeft === 1 ? 'mês' : 'meses'})` : p.reached ? 'Concluído' : p.overdue ? 'Prazo vencido' : '—')),
            h('div', {}, h('dt', {}, 'Movimentações'), h('dd', {}, String(g.contributions.length)))),
          h('div', { class: 'row' },
            button('Guardar', { variant: 'primary', size: 'sm', iconName: 'plus', onClick: () => openContributionForm(ctx, g, 'deposit'), attrs: { disabled: g.status === 'completed' } }),
            button('Resgatar', { variant: 'secondary', size: 'sm', iconName: 'undo', onClick: () => openContributionForm(ctx, g, 'withdraw'), attrs: { disabled: p.accumulated <= 0 } }),
            button('Histórico', { variant: 'ghost', size: 'sm', iconName: 'history', onClick: () => openHistory(ctx, g.id) }))),
      });
    })),
    h('div', { class: 'section-gap' }, callout('Regra contábil: contribuições com origem “saldo do app” apenas reservam parte do seu saldo (o saldo total não muda; o disponível diminui). Elas não são despesas e não afetam o resultado mensal, evitando contar o mesmo dinheiro duas vezes.', { iconName: 'shield', title: 'Como funciona.' })));
}
