/**
 * Componentes de planejamento usados no Início, em Planejar e em Configurações:
 * semáforo 50/30/20, reserva de emergência e formulário de renda e reserva.
 * Todo texto vem de textContent (nenhum innerHTML).
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { button, card, emptyState, progressBar } from './shared.js';
import { field, segmented, readForm, showErrors } from './forms.js';
import { formatCents, centsToInput } from '../core/money.js';
import { formatDateBR, formatMonthLabel, capitalize } from '../core/dates.js';
import {
  ruleStatus, reservePlan, needsBasisLabel, incomeSourceLabel, validateFinanceInput, applyFinance,
} from '../core/planning.js';
import { RESERVE_MONTH_OPTIONS, RESERVE_HORIZON_OPTIONS } from '../core/schema.js';
import { addGoal, updateGoal } from '../core/goals.js';
import { ValidationError } from '../core/transactions.js';

const SPEND_TEXT = { ok: ['Dentro', 'checkCircle'], warn: ['Atenção', 'alert'], over: ['Acima', 'alert'] };
const SAVE_TEXT = { ok: ['Na referência', 'checkCircle'], warn: ['Abaixo', 'alert'], over: ['Bem abaixo', 'alert'] };
const BAR_LEVEL = { ok: 'ok', warn: 'attention', over: 'exceeded' };

/** Selo do semáforo: cor + ícone + TEXTO (nunca só a cor). */
export function lightBadge(group) {
  const [text, iconName] = (group.id === 'savings' ? SAVE_TEXT : SPEND_TEXT)[group.level];
  return h('span', { class: `light light-${group.level}` }, icon(iconName, { size: 14 }), text);
}

function saveFinancePatch(ctx, patch, message) {
  return ctx.save({ ...ctx.data, settings: { ...ctx.data.settings, finance: { ...ctx.data.settings.finance, ...patch } } }, { message });
}

/* ===================== Semáforo 50/30/20 ===================== */

export function ruleCard(ctx, { compact = false, index = 0 } = {}) {
  const st = ruleStatus(ctx.data, ctx.month);
  const title = 'Semáforo 50/30/20';
  if (!st.ready) {
    return card({
      index, title, subtitle: 'Referência para dividir a renda do mês.',
      body: emptyState({
        iconName: 'percent', title: 'Falta a renda do mês',
        text: 'Informe sua renda mensal (ou registre receitas neste mês) para comparar seus gastos com a referência.',
        action: button('Informar renda e reserva', { variant: 'primary', size: 'sm', onClick: () => openFinanceModal(ctx) }),
      }),
    });
  }
  const rows = st.groups.map((g) => {
    const isSave = g.id === 'savings';
    const pct = isSave ? (g.targetCents > 0 ? g.ratioPct ?? 0 : 100) : (g.ratioPct ?? (g.actualCents > 0 ? 100 : 0));
    let foot;
    if (isSave) {
      foot = g.actualCents >= 0
        ? `Sobra projetada ${formatCents(g.actualCents)} · referência ${formatCents(g.targetCents)}`
        : `As despesas passam da renda em ${formatCents(-g.actualCents)} · referência ${formatCents(g.targetCents)}`;
    } else {
      foot = `${formatCents(g.actualCents)} de ${formatCents(g.targetCents)}${g.pendingCents > 0 ? ` · inclui ${formatCents(g.pendingCents)} a pagar` : ''}`;
    }
    return h('div', { class: 'rule-row', 'data-level': g.level, 'data-group': g.id },
      h('div', { class: 'rule-head' }, h('span', { class: 'rule-name' }, `${g.label} · ${g.pct}%`), lightBadge(g)),
      progressBar(pct, { level: BAR_LEVEL[g.level], label: `${g.label}: ${Math.round(pct)}% da referência` }),
      h('p', { class: 'rule-foot' }, foot));
  });
  const footer = compact
    ? h('a', { class: 'card-link', href: '#/plan', onclick: () => { ctx.ui.plan.tab = 'summary'; } }, 'Ver detalhes', icon('chevronRight', { size: 14 }))
    : h('div', { class: 'row' },
      button('Editar renda e percentuais', { size: 'sm', iconName: 'edit', onClick: () => openFinanceModal(ctx) }),
      button('Classificar categorias', { size: 'sm', variant: 'ghost', onClick: () => ctx.navigate('settings') }));
  return card({
    index, title, subtitle: `${capitalize(formatMonthLabel(ctx.month))} · base: ${incomeSourceLabel(st.base.source)} (${formatCents(st.base.cents)})`,
    body: h('div', { class: 'stack' },
      h('div', { class: 'rule-list' }, rows),
      h('p', { class: 'xsmall muted' }, 'Referência de organização (necessidades, desejos e guardar), não é recomendação financeira. Gastos pendentes do mês contam como comprometidos. Ajuste os percentuais à sua realidade.')),
    footer,
  });
}

/* ===================== Reserva de emergência ===================== */

async function createReserveGoal(ctx, plan) {
  try {
    const r = addGoal(ctx.data, {
      name: 'Reserva de emergência',
      description: `${plan.months} meses de necessidades (${formatCents(plan.needs.cents)} por mês).`,
      targetCents: plan.targetCents,
      deadline: plan.deadline,
      kind: 'emergency',
      status: 'active',
    });
    await ctx.save(r.data, { message: 'Meta de reserva criada. Registre os aportes na aba Metas.' });
  } catch (e) {
    toast(e instanceof ValidationError ? e.message : 'Não foi possível criar a meta.', { type: 'error' });
  }
}

async function updateReserveGoal(ctx, plan) {
  try {
    const r = updateGoal(ctx.data, plan.goal.id, {
      targetCents: plan.targetCents,
      description: `${plan.months} meses de necessidades (${formatCents(plan.needs.cents)} por mês).`,
    });
    await ctx.save(r.data, { message: 'Valor da meta de reserva atualizado.' });
  } catch (e) {
    toast(e instanceof ValidationError ? e.message : 'Não foi possível atualizar a meta.', { type: 'error' });
  }
}

export function reserveCard(ctx, { compact = false, index = 0 } = {}) {
  const plan = reservePlan(ctx.data, { monthKey: ctx.month });
  const title = 'Reserva de emergência';
  if (!plan.ready) {
    return card({
      index, title, subtitle: '3 a 6 meses de necessidades.',
      body: emptyState({
        iconName: 'shield', title: 'Falta uma base de cálculo',
        text: 'Informe sua renda mensal ou registre despesas de necessidade (moradia, alimentação, saúde...) para calcular a reserva.',
        action: button('Informar renda e reserva', { variant: 'primary', size: 'sm', onClick: () => openFinanceModal(ctx) }),
      }),
    });
  }
  const bar = progressBar(plan.pct, { level: 'goal', label: `Reserva: ${plan.pct}% da meta` });
  const summary = h('p', { class: 'reserve-line' },
    h('strong', {}, formatCents(plan.currentCents)), ` de ${formatCents(plan.targetCents)} (${String(plan.pct).replace('.', ',')}%)`);
  const next = plan.reached
    ? h('p', { class: 'reserve-ok' }, icon('checkCircle', { size: 16 }), 'Meta de reserva atingida. Mantenha e reavalie se as despesas mudarem.')
    : h('p', { class: 'small' },
      'Sugestão: guardar ', h('strong', {}, formatCents(plan.monthlyCents)), ' por mês até ', h('strong', {}, formatDateBR(plan.deadline)),
      ` (${plan.monthsLeft} ${plan.monthsLeft === 1 ? 'mês' : 'meses'})${plan.overdue ? ' — o prazo já passou' : ''}.`);
  if (compact) {
    return card({
      index, title, subtitle: `${plan.months} meses de necessidades`,
      body: h('div', { class: 'stack' }, summary, bar, next),
      footer: h('a', { class: 'card-link', href: '#/plan', onclick: () => { ctx.ui.plan.tab = 'summary'; } }, 'Ver reserva', icon('chevronRight', { size: 14 })),
    });
  }

  const f = ctx.data.settings.finance;
  const months = segmented('reserveMonths', RESERVE_MONTH_OPTIONS.map((m) => ({ value: String(m), label: `${m} meses` })), String(f.reserveMonths), {
    label: 'Cobertura desejada',
    onChange: (e) => saveFinancePatch(ctx, { reserveMonths: Number(e.target.value) }, 'Cobertura da reserva atualizada.'),
  });
  const stats = [
    ['Necessidades por mês', formatCents(plan.needs.cents), needsBasisLabel(plan.needs)],
    [`Meta (${plan.months} meses)`, formatCents(plan.targetCents), ''],
    ['Já guardado (informado)', formatCents(plan.savedCents), 'Valor de Configurações'],
    ['Aportes na meta', formatCents(plan.goalCents), plan.goal ? 'Soma dos aportes da meta de reserva' : 'Crie a meta para registrar aportes'],
    ['Faltam', formatCents(plan.remainingCents), ''],
    ['Prazo', formatDateBR(plan.deadline), plan.deadlineFromGoal ? 'Prazo da meta' : `Hoje + ${f.reserveHorizonMonths} meses (ajuste em Renda e reserva)`],
  ];
  let fit = null;
  if (!plan.reached && plan.fitsSavings !== null) {
    fit = h('p', { class: `small ${plan.fitsSavings ? '' : 'imp-warn'}` },
      `Isso equivale a ${String(plan.incomeSharePct).replace('.', ',')}% da sua renda. `,
      plan.fitsSavings ? `Cabe na faixa de guardar da referência (${f.rule.savings}%).` : `É mais que a faixa de guardar da referência (${f.rule.savings}%): considere um prazo maior ou menos meses de cobertura.`);
  }
  const buttons = [];
  if (!plan.goal) buttons.push(button('Criar meta de reserva', { variant: 'primary', size: 'sm', iconName: 'plus', onClick: () => createReserveGoal(ctx, plan) }));
  else {
    if (plan.goalOutdated) buttons.push(button(`Atualizar meta para ${formatCents(plan.targetCents)}`, { variant: 'primary', size: 'sm', iconName: 'refresh', onClick: () => updateReserveGoal(ctx, plan) }));
    buttons.push(button('Registrar aportes (Metas)', { variant: 'secondary', size: 'sm', onClick: () => { ctx.ui.plan.tab = 'goals'; ctx.rerender(); } }));
  }
  buttons.push(button('Renda e reserva', { variant: 'ghost', size: 'sm', iconName: 'edit', onClick: () => openFinanceModal(ctx) }));

  return card({
    index, title, subtitle: '3 a 6 meses de necessidades (despesas essenciais)',
    body: h('div', { class: 'stack' },
      months, summary, bar, next, fit,
      h('dl', { class: 'reserve-stats' }, stats.map(([k, v, hint]) => h('div', {}, h('dt', {}, k), h('dd', {}, v), hint ? h('dd', { class: 'xsmall muted' }, hint) : null))),
      plan.goalOutdated ? h('p', { class: 'xsmall muted' }, `A meta “${plan.goal.name}” está em ${formatCents(plan.goal.targetCents)}; a referência atual é ${formatCents(plan.targetCents)}.`) : null,
      h('div', { class: 'row' }, buttons),
      h('details', { class: 'calc-how' },
        h('summary', {}, 'Como calculamos'),
        h('ul', { class: 'small muted' },
          h('li', {}, `Necessidades por mês: ${needsBasisLabel(plan.needs)}. Só entram as categorias classificadas como “necessidade”.`),
          h('li', {}, `Meta = ${plan.months} meses × ${formatCents(plan.needs.cents)} = ${formatCents(plan.targetCents)}.`),
          h('li', {}, `Já guardado = valor informado (${formatCents(plan.savedCents)}) + aportes na meta de reserva (${formatCents(plan.goalCents)}).`),
          h('li', {}, `Sugestão mensal = faltam ${formatCents(plan.remainingCents)} ÷ ${plan.monthsLeft} ${plan.monthsLeft === 1 ? 'mês' : 'meses'} até o prazo, arredondado para cima.`),
          h('li', {}, 'É uma referência de organização, não uma recomendação financeira ou de investimento.')))),
  });
}

/* ===================== Formulário de renda, guardado e reserva ===================== */

/**
 * Formulário único usado no modal, em Configurações e no convite do Início.
 * Tudo é opcional. Os valores só são gravados neste aparelho.
 */
export function buildFinanceForm(ctx, { onDone = null, submitLabel = 'Salvar' } = {}) {
  const f = ctx.data.settings.finance;
  const sum = h('p', { class: 'rule-sum', 'aria-live': 'polite' });
  const form = h('form', { class: 'form', novalidate: true },
    h('div', { class: 'form-grid' },
      field({ label: 'Renda mensal', name: 'income', money: true, value: f.monthlyIncomeCents ? centsToInput(f.monthlyIncomeCents) : '', hint: 'Quanto entra por mês, líquido. Em branco: usamos as receitas registradas no mês.' }),
      field({ label: 'Quanto você já tem guardado', name: 'saved', money: true, value: f.savedCents ? centsToInput(f.savedCents) : '', hint: 'Reserva e investimentos fora do saldo da conta. Aportes novos registre em Metas.' }),
      field({ label: 'Cobertura da reserva', name: 'reserveMonths', options: RESERVE_MONTH_OPTIONS.map((m) => ({ value: String(m), label: `${m} meses de necessidades` })), value: String(f.reserveMonths) }),
      field({ label: 'Prazo para montar a reserva', name: 'horizon', options: RESERVE_HORIZON_OPTIONS.map((m) => ({ value: String(m), label: `${m} meses` })), value: String(f.reserveHorizonMonths), hint: 'Vale quando ainda não existe meta de reserva com prazo.' })),
    h('fieldset', { class: 'rule-fields' },
      h('legend', { class: 'field-label' }, 'Percentuais de referência (regra 50/30/20)'),
      h('div', { class: 'form-grid-3' },
        field({ label: 'Necessidades %', name: 'needs', type: 'number', value: String(f.rule.needs), attrs: { min: '0', max: '100', step: '1', inputmode: 'numeric' } }),
        field({ label: 'Desejos %', name: 'wants', type: 'number', value: String(f.rule.wants), attrs: { min: '0', max: '100', step: '1', inputmode: 'numeric' } }),
        field({ label: 'Guardar %', name: 'savings', type: 'number', value: String(f.rule.savings), attrs: { min: '0', max: '100', step: '1', inputmode: 'numeric' } })),
      sum),
    h('div', { class: 'row' },
      button(submitLabel, { variant: 'primary', type: 'submit', iconName: 'check' }),
      button('Restaurar 50/30/20', { variant: 'ghost', size: 'sm', onClick: () => {
        form.elements.needs.value = '50'; form.elements.wants.value = '30'; form.elements.savings.value = '20'; updateSum();
      } })));

  function updateSum() {
    const n = ['needs', 'wants', 'savings'].map((k) => Number(form.elements[k].value) || 0);
    const total = n[0] + n[1] + n[2];
    sum.textContent = `Soma: ${total}%${total === 100 ? '' : ' (precisa ser 100%)'}`;
    sum.classList.toggle('imp-warn', total !== 100);
  }
  for (const k of ['needs', 'wants', 'savings']) form.elements[k].addEventListener('input', updateSum);
  updateSum();

  let saving = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    const v = readForm(form);
    const res = validateFinanceInput({ income: v.income, saved: v.saved, needs: v.needs, wants: v.wants, savings: v.savings, reserveMonths: v.reserveMonths, horizon: v.horizon });
    showErrors(form, res.errors);
    if (!res.ok) return;
    saving = true;
    const ok = await ctx.save(applyFinance(ctx.data, res.value), { message: 'Renda e reserva atualizadas.' });
    saving = false;
    if (ok && onDone) onDone();
  });
  return form;
}

export function openFinanceModal(ctx) {
  let modal;
  const form = buildFinanceForm(ctx, { onDone: () => modal.close(), submitLabel: 'Salvar' });
  modal = openModal({
    title: 'Renda, guardado e reserva',
    description: 'Tudo opcional. Fica só neste aparelho e alimenta o semáforo 50/30/20, a reserva e o “Cabe no bolso?”.',
    body: form,
  });
  return modal;
}
