/**
 * "Cabe no bolso?": simula uma compra com a conta aberta.
 * entrada − contas − meta − compra = sobra. Os números do mês vêm do app e podem ser trocados;
 * o que você digita aqui é só uma simulação e NÃO é salvo.
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { pageHeader, button, card, callout } from './shared.js';
import { field } from './forms.js';
import { formatCents, parseMoneyToCents, centsToInput, MAX_CENTS } from '../core/money.js';
import { formatMonthLabel, capitalize } from '../core/dates.js';
import { monthPlan, affordCheck, incomeSourceLabel, AFFORD_MAX_INSTALLMENTS, AFFORD_TIGHT_PCT } from '../core/planning.js';
import { balanceOverview } from '../core/finance.js';

const INSTALLMENTS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24];

function fresh() {
  return { name: '', purchase: '', inst: '1', income: '', bills: '', goal: '' };
}

/** Campo em branco = usar o valor do app. Devolve { cents, custom } ou { error }. */
function readOverride(text, appCents, label) {
  const s = String(text ?? '').trim();
  if (!s) return { cents: appCents, custom: false };
  const c = parseMoneyToCents(s);
  if (c === null || c < 0 || c > MAX_CENTS) return { error: `${label}: valor inválido. Use o formato 1.234,56.` };
  return { cents: c, custom: true };
}

export function renderAfford(ctx) {
  if (!ctx.ui.afford) ctx.ui.afford = fresh();
  const st = ctx.ui.afford;
  const plan = monthPlan(ctx.data, ctx.month);
  const balance = balanceOverview(ctx.data).available;
  const month = capitalize(formatMonthLabel(ctx.month));

  const calc = h('div', { class: 'stack', 'aria-live': 'polite', id: 'afford-calc' });

  const row = (op, label, cents, note, { strong = false, neg = false } = {}) => h('div', { class: `calc-row ${strong ? 'calc-strong' : ''}` },
    h('span', { class: 'calc-op', 'aria-hidden': 'true' }, op),
    h('span', { class: 'calc-label' }, label, note ? h('span', { class: 'xsmall muted calc-note' }, note) : null),
    h('span', { class: `calc-val amount ${neg ? 'amount-expense' : ''}` }, formatCents(cents)));

  function draw() {
    const inc = readOverride(st.income, plan.income, 'Entrada');
    const bil = readOverride(st.bills, plan.bills, 'Contas');
    const goa = readOverride(st.goal, plan.goalMonth, 'Meta');
    const errors = [inc, bil, goa].filter((x) => x.error).map((x) => x.error);
    const purchaseText = st.purchase.trim();
    const purchase = purchaseText ? parseMoneyToCents(purchaseText) : null;
    if (errors.length) { calc.replaceChildren(callout(errors.join(' '), { type: 'danger', iconName: 'alert' })); return; }
    if (purchaseText && (purchase === null || purchase <= 0)) { calc.replaceChildren(callout('Valor da compra inválido. Use o formato 1.234,56.', { type: 'danger', iconName: 'alert' })); return; }
    if (!purchaseText) {
      calc.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon('scale', { size: 26 })), h('p', { class: 'empty-title' }, 'Digite o valor da compra'), h('p', {}, 'O cálculo aparece aqui, linha por linha.')));
      return;
    }
    const n = Number(st.inst) || 1;
    const r = affordCheck({ incomeCents: inc.cents, billsCents: bil.cents, goalCents: goa.cents, purchaseCents: purchase, installments: n, balanceCents: balance });
    if (!r.ok) { calc.replaceChildren(callout(r.error, { type: 'danger', iconName: 'alert' })); return; }

    const incNote = inc.custom ? 'valor digitado' : incomeSourceLabel(plan.incomeSource);
    const bilNote = bil.custom ? 'valor digitado' : `pagas ${formatCents(plan.paid)} + a pagar ${formatCents(plan.pending)}`;
    const goaNote = goa.custom ? 'valor digitado' : 'reserva e metas do mês';
    const what = st.name.trim() ? `Compra: ${st.name.trim()}` : 'Compra';
    const chargeNote = r.installments > 1 ? `parcela 1 de ${r.installments} (${formatCents(r.purchaseCents)} no total)` : 'à vista, neste mês';

    const V = {
      fits: ['checkCircle', 'Cabe no seu mês', `Depois da compra ainda sobram ${formatCents(r.afterCents)}.`],
      tight: ['alert', 'Cabe, mas aperta', `Sobram ${formatCents(r.afterCents)}, menos de ${AFFORD_TIGHT_PCT}% da entrada (${formatCents(r.tightLimitCents)}).`],
      no: ['alert', 'Não cabe neste mês', `Faltam ${formatCents(r.shortfallCents)} para fechar as contas e a meta com essa compra.`],
      unknown: ['info', 'Informe a entrada do mês', 'Sem entrada não dá para avaliar. Preencha o campo “Entrada” ou informe sua renda em Configurações.'],
    }[r.verdict];

    const extra = [];
    if (r.installments > 1) {
      extra.push(h('p', { class: 'small' }, `Em ${r.installments} parcelas, só a parcela de ${formatCents(r.chargeCents)} pesa no mês (arredondada para cima). Se entrada, contas e meta forem parecidos nos próximos ${r.installments - 1} meses, a sobra seria a mesma: ${formatCents(r.afterCents)}.`));
    }
    if (r.balanceAfterCents !== null) {
      extra.push(h('p', { class: 'small muted' }, `Saldo disponível hoje: ${formatCents(balance)}. ${r.installments > 1 ? 'Depois da 1ª parcela' : 'Pagando agora'}: ${formatCents(r.balanceAfterCents)}.`));
    }

    calc.replaceChildren(
      h('div', { class: 'calc' },
        row('', 'Entrada do mês', r.incomeCents, incNote),
        row('−', 'Contas do mês', r.billsCents, bilNote),
        row('−', 'Meta do mês', r.goalCents, goaNote),
        row('=', 'Sobra antes da compra', r.beforeCents, '', { strong: true, neg: r.beforeCents < 0 }),
        row('−', what, r.chargeCents, chargeNote),
        row('=', 'Sobra depois da compra', r.afterCents, '', { strong: true, neg: r.afterCents < 0 })),
      h('div', { class: `verdict verdict-${r.verdict}`, role: 'status' }, icon(V[0], { size: 22 }), h('div', {}, h('strong', {}, V[1]), h('p', { class: 'small' }, V[2]))),
      ...extra);
  }

  const bind = (control, key) => { control.addEventListener('input', (e) => { st[key] = e.target.value; draw(); }); return control; };
  const nameF = field({ label: 'O que você quer comprar? (opcional)', name: 'name', value: st.name, attrs: { maxlength: '60', autocomplete: 'off', placeholder: 'Ex.: Notebook' } });
  bind(nameF.querySelector('input'), 'name');
  const purchaseF = field({ label: 'Valor da compra', name: 'purchase', money: true, value: st.purchase, attrs: { autofocus: false } });
  bind(purchaseF.querySelector('input'), 'purchase');
  const instF = field({ label: 'Parcelas', name: 'inst', options: INSTALLMENTS.map((n) => ({ value: String(n), label: n === 1 ? 'À vista (1x)' : `${n}x` })), value: st.inst, hint: `Até ${AFFORD_MAX_INSTALLMENTS}x. Parcelas em centavos são arredondadas para cima.` });
  instF.querySelector('select').addEventListener('change', (e) => { st.inst = e.target.value; draw(); });

  const override = (label, name, key, appCents, hint) => {
    const f = field({ label, name, money: true, value: st[key], hint: `${hint}: ${formatCents(appCents)}. Deixe em branco para usar este valor.` });
    f.querySelector('input').setAttribute('placeholder', centsToInput(appCents));
    bind(f.querySelector('input'), key);
    return f;
  };
  const incF = override('Entrada', 'income', 'income', plan.income, `Do app (${incomeSourceLabel(plan.incomeSource)})`);
  const bilF = override('Contas do mês', 'bills', 'bills', plan.bills, 'Do app (despesas pagas + pendentes)');
  const goaF = override('Meta do mês', 'goal', 'goal', plan.goalMonth, 'Do app (reserva e metas)');

  const reset = () => { Object.assign(st, { income: '', bills: '', goal: '' }); ctx.rerender(); };
  const clear = () => { ctx.ui.afford = fresh(); ctx.rerender(); };

  const buy = card({
    index: 0, cls: 'afford-buy', title: 'Sua compra', subtitle: `Números de ${month}`,
    body: h('form', { class: 'form', onsubmit: (e) => e.preventDefault(), novalidate: true }, nameF, h('div', { class: 'form-grid' }, purchaseF, instF)),
  });
  const nums = card({
    index: 1, cls: 'afford-nums', title: 'Números do mês', subtitle: 'Vêm do app. Edite para simular outro cenário.',
    body: h('form', { class: 'form', onsubmit: (e) => e.preventDefault(), novalidate: true },
      incF, bilF, goaF,
      h('div', { class: 'row' }, button('Usar valores do app', { size: 'sm', variant: 'ghost', onClick: reset }), button('Limpar simulação', { size: 'sm', variant: 'ghost', iconName: 'undo', onClick: clear }))),
  });
  const result = card({
    index: 2, cls: 'afford-calc', title: 'O cálculo', subtitle: 'entrada − contas − meta − compra = sobra',
    body: h('div', { class: 'stack' }, calc,
      h('p', { class: 'xsmall muted' }, `Simulação simples com os números do mês, não é recomendação financeira. O que você digita aqui não é salvo. “Aperta” significa sobrar menos de ${AFFORD_TIGHT_PCT}% da entrada.`)),
  });
  draw();
  return h('div', { class: 'view-enter' },
    pageHeader({ eyebrow: 'Simulador', title: 'Cabe no bolso?', subtitle: 'Veja o efeito de uma compra antes de fazê-la, com a conta aberta.' }),
    h('div', { class: 'afford-grid' }, buy, result, nums));
}
