/**
 * Planejamento (v1.3.0): necessidade × desejo, semáforo 50/30/20, reserva de emergência,
 * plano do mês e simulação "Cabe no bolso?".
 *
 * Funções puras (sem DOM e sem rede): recebem os dados e devolvem números. Nada aqui é
 * recomendação financeira: são referências para organizar o próprio orçamento.
 *
 * DEFINIÇÕES (as telas mostram os mesmos termos)
 * - Entrada do mês: renda mensal informada em Configurações; se não houver, receitas do mês
 *   (recebidas + previstas).
 * - Contas do mês: despesas do mês, pagas + pendentes.
 * - Meta do mês: o maior entre (a) o que já foi guardado em metas no mês e (b) o que seria preciso
 *   guardar por mês (reserva de emergência + outras metas com prazo).
 * - Sobra do mês = Entrada − Contas − Meta.
 * - Atrasados: despesas pendentes com data anterior a hoje (de qualquer mês).
 * - Falta pagar: despesas pendentes do mês com data de hoje em diante.
 * - Guardado = valor informado como "já guardado" + total acumulado nas metas.
 */
import { daysInMonth, monthRange, addMonths, monthDiff, todayISO } from './dates.js';
import { goalAccumulated, goalProgress, goalContributionsInMonth } from './finance.js';
import {
  defaultKindFor, isExpenseKind, RESERVE_MONTH_OPTIONS, RESERVE_HORIZON_OPTIONS,
} from './schema.js';
import { parseMoneyToCents, MAX_CENTS } from './money.js';

const pad = (n) => String(n).padStart(2, '0');

/* ===================== Datas ===================== */

/** Soma meses a uma data AAAA-MM-DD, ajustando o dia ao último dia do mês quando preciso (31/01 + 1 mês = 28/02). */
export function addMonthsToDate(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, daysInMonth(ny, nm)))}`;
}

/* ===================== Necessidade × desejo ===================== */

export function kindOf(data, categoryId) {
  const c = data.categories.find((x) => x.id === categoryId);
  if (!c) return 'want';
  return isExpenseKind(c.kind) ? c.kind : defaultKindFor(c.id);
}

export function setCategoryKind(data, categoryId, kind) {
  if (!isExpenseKind(kind)) throw new Error('Classificação inválida.');
  const cat = data.categories.find((c) => c.id === categoryId);
  if (!cat || cat.type !== 'expense') throw new Error('Só categorias de despesa podem ser classificadas.');
  return { data: { ...data, categories: data.categories.map((c) => (c.id === categoryId ? { ...c, kind } : c)) } };
}

/* ===================== Entrada, despesas por tipo e semáforo ===================== */

/** Base de renda do mês. source: 'settings' | 'month' | 'none'. */
export function incomeBase(data, monthKey) {
  const informed = data.settings.finance.monthlyIncomeCents;
  if (informed && informed > 0) return { cents: informed, source: 'settings' };
  const { start, end } = monthRange(monthKey);
  const month = data.transactions.filter((t) => t.type === 'income' && t.date >= start && t.date <= end).reduce((s, t) => s + t.amountCents, 0);
  if (month > 0) return { cents: month, source: 'month' };
  return { cents: 0, source: 'none' };
}

export function incomeSourceLabel(source) {
  if (source === 'settings') return 'renda mensal informada';
  if (source === 'month') return 'receitas do mês (recebidas + previstas)';
  return 'sem renda informada';
}

/** Despesas do mês por classificação, separando o que já foi pago do que está pendente. */
export function expensesByKind(data, monthKey) {
  const { start, end } = monthRange(monthKey);
  const out = { needs: 0, wants: 0, needsPaid: 0, wantsPaid: 0, needsPending: 0, wantsPending: 0, total: 0 };
  for (const t of data.transactions) {
    if (t.type !== 'expense' || t.date < start || t.date > end) continue;
    const k = kindOf(data, t.categoryId) === 'need' ? 'needs' : 'wants';
    out[k] += t.amountCents;
    out[t.status === 'paid' ? `${k}Paid` : `${k}Pending`] += t.amountCents;
    out.total += t.amountCents;
  }
  return out;
}

function spendLevel(actual, target) {
  if (actual <= target) return 'ok';
  if (target > 0 && actual <= Math.round(target * 1.2)) return 'warn';
  return 'over';
}

function saveLevel(actual, target) {
  if (actual >= target) return 'ok';
  if (actual > 0 && actual * 2 >= target) return 'warn';
  return 'over';
}

export const RULE_LABEL = { needs: 'Necessidades', wants: 'Desejos', savings: 'Guardar e sobra' };

/**
 * Semáforo 50/30/20 do mês (referência, não recomendação).
 * - Necessidades e desejos: gasto do mês (pago + pendente) comparado ao alvo (percentual × renda).
 *   Verde: até o alvo. Amarelo: até 20% acima. Vermelho: mais que isso.
 * - Guardar e sobra: renda − necessidades − desejos. Verde: atingiu o alvo. Amarelo: pelo menos metade. Vermelho: menos.
 */
export function ruleStatus(data, monthKey) {
  const base = incomeBase(data, monthKey);
  const rule = data.settings.finance.rule;
  const ex = expensesByKind(data, monthKey);
  const ready = base.cents > 0;
  const target = (pct) => Math.round((base.cents * pct) / 100);
  const ratio = (a, t) => (t > 0 ? Math.round((a / t) * 1000) / 10 : null);

  const needs = {
    id: 'needs', label: RULE_LABEL.needs, pct: rule.needs, targetCents: target(rule.needs), actualCents: ex.needs, paidCents: ex.needsPaid, pendingCents: ex.needsPending,
  };
  const wants = {
    id: 'wants', label: RULE_LABEL.wants, pct: rule.wants, targetCents: target(rule.wants), actualCents: ex.wants, paidCents: ex.wantsPaid, pendingCents: ex.wantsPending,
  };
  const savingsActual = base.cents - ex.needs - ex.wants;
  const savings = {
    id: 'savings', label: RULE_LABEL.savings, pct: rule.savings, targetCents: target(rule.savings), actualCents: savingsActual, paidCents: 0, pendingCents: 0,
  };
  needs.level = spendLevel(needs.actualCents, needs.targetCents);
  wants.level = spendLevel(wants.actualCents, wants.targetCents);
  savings.level = saveLevel(savings.actualCents, savings.targetCents);
  needs.ratioPct = ratio(needs.actualCents, needs.targetCents);
  wants.ratioPct = ratio(wants.actualCents, wants.targetCents);
  savings.ratioPct = ratio(Math.max(0, savings.actualCents), savings.targetCents);
  return {
    ready, base, rule, month: monthKey, needs, wants, savings, groups: [needs, wants, savings], expenses: ex,
  };
}

/* ===================== Reserva de emergência ===================== */

/**
 * Necessidades mensais usadas como base da reserva.
 * 1) média dos até 3 meses ANTERIORES ao selecionado que tenham despesas de necessidade;
 * 2) senão, as necessidades do próprio mês selecionado;
 * 3) senão, a renda × percentual de necessidades (estimativa pela regra);
 * 4) senão, nada ('none').
 */
export function monthlyNeeds(data, monthKey) {
  const needsOf = (mk) => expensesByKind(data, mk).needs;
  const prev = [1, 2, 3].map((i) => needsOf(addMonths(monthKey, -i))).filter((c) => c > 0);
  if (prev.length) return { cents: Math.round(prev.reduce((a, b) => a + b, 0) / prev.length), basis: 'history', months: prev.length };
  const cur = needsOf(monthKey);
  if (cur > 0) return { cents: cur, basis: 'month', months: 1 };
  const base = incomeBase(data, monthKey);
  if (base.cents > 0) return { cents: Math.round((base.cents * data.settings.finance.rule.needs) / 100), basis: 'rule', months: 0 };
  return { cents: 0, basis: 'none', months: 0 };
}

export function needsBasisLabel(needs) {
  if (needs.basis === 'history') return `média dos últimos ${needs.months} ${needs.months === 1 ? 'mês' : 'meses'} com despesas de necessidade`;
  if (needs.basis === 'month') return 'necessidades do mês selecionado';
  if (needs.basis === 'rule') return 'estimativa pela regra (renda × percentual de necessidades)';
  return 'sem dados';
}

/** Meta de reserva ligada à reserva de emergência (se existir). */
export function findReserveGoal(data) {
  return data.goals.find((g) => g.kind === 'emergency' && g.status !== 'completed') || data.goals.find((g) => g.kind === 'emergency') || null;
}

/**
 * Plano da reserva de emergência: alvo = meses desejados × necessidades mensais.
 * Já guardado = valor informado em Configurações + acumulado na meta de reserva.
 * Sugestão mensal = faltante ÷ meses até o prazo (prazo da meta; ou hoje + prazo padrão).
 */
export function reservePlan(data, { monthKey, today = todayISO() } = {}) {
  const f = data.settings.finance;
  const needs = monthlyNeeds(data, monthKey);
  if (needs.basis === 'none') return { ready: false, needs };
  const goal = findReserveGoal(data);
  const months = f.reserveMonths;
  const targetCents = needs.cents * months;
  const goalCents = goal ? goalAccumulated(goal) : 0;
  const currentCents = f.savedCents + goalCents;
  const remainingCents = Math.max(0, targetCents - currentCents);
  const reached = targetCents > 0 && currentCents >= targetCents;
  const deadline = (goal && goal.deadline) || addMonthsToDate(today, f.reserveHorizonMonths);
  const monthsLeft = Math.max(1, monthDiff(today.slice(0, 7), deadline.slice(0, 7)) + 1);
  const overdue = deadline < today && !reached;
  const monthlyCents = reached ? 0 : Math.ceil(remainingCents / monthsLeft);
  const base = incomeBase(data, monthKey);
  const incomeSharePct = base.cents > 0 ? Math.round((monthlyCents / base.cents) * 1000) / 10 : null;
  const savingsTarget = Math.round((base.cents * f.rule.savings) / 100);
  return {
    ready: true,
    needs,
    months,
    targetCents,
    savedCents: f.savedCents,
    goalCents,
    currentCents,
    remainingCents,
    pct: targetCents > 0 ? Math.min(100, Math.round((currentCents / targetCents) * 1000) / 10) : 0,
    reached,
    deadline,
    monthsLeft,
    overdue,
    monthlyCents,
    incomeSharePct,
    fitsSavings: base.cents > 0 ? monthlyCents <= savingsTarget : null,
    goal,
    goalOutdated: !!goal && goal.targetCents !== targetCents,
    deadlineFromGoal: !!(goal && goal.deadline),
  };
}

/* ===================== Plano do mês ===================== */

/** Entrada − contas − meta = sobra, mais os totais usados nos cartões do Início. */
export function monthPlan(data, monthKey, { today = todayISO() } = {}) {
  const { start, end } = monthRange(monthKey);
  const base = incomeBase(data, monthKey);
  let paid = 0;
  let pending = 0;
  let toPay = 0;
  let toPayCount = 0;
  let overdue = 0;
  let overdueCount = 0;
  for (const t of data.transactions) {
    if (t.type !== 'expense') continue;
    if (t.date >= start && t.date <= end) {
      if (t.status === 'paid') paid += t.amountCents;
      else {
        pending += t.amountCents;
        if (t.date >= today) { toPay += t.amountCents; toPayCount += 1; }
      }
    }
    if (t.status === 'pending' && t.date < today) { overdue += t.amountCents; overdueCount += 1; }
  }
  const bills = paid + pending;
  const contributed = Math.max(0, goalContributionsInMonth(data, monthKey).net);
  const reserve = reservePlan(data, { monthKey, today });
  const reserveMonthly = reserve.ready && !reserve.reached ? reserve.monthlyCents : 0;
  const othersMonthly = data.goals
    .filter((g) => g.kind !== 'emergency' && g.status === 'active')
    .reduce((s, g) => s + (goalProgress(g, today).monthlyNeeded || 0), 0);
  const planned = reserveMonthly + othersMonthly;
  const goalMonth = Math.max(contributed, planned);
  const hasIncome = base.cents > 0;
  return {
    month: monthKey,
    income: base.cents,
    incomeSource: base.source,
    hasIncome,
    bills,
    paid,
    pending,
    toPay,
    toPayCount,
    overdue,
    overdueCount,
    contributed,
    planned,
    goalMonth,
    sobra: base.cents - bills - goalMonth,
  };
}

/** Total guardado: valor informado + acumulado em todas as metas. */
export function savedTotal(data) {
  return data.settings.finance.savedCents + data.goals.reduce((s, g) => s + goalAccumulated(g), 0);
}

/* ===================== Cabe no bolso? ===================== */

export const AFFORD_MAX_INSTALLMENTS = 48;
export const AFFORD_TIGHT_PCT = 10;

/**
 * Simula uma compra: entrada − contas − meta − compra = sobra.
 * Compra parcelada: só a parcela pesa no mês (arredondada para cima). Veredito:
 * 'no' (sobra negativa), 'tight' (sobra menor que 10% da entrada), 'fits', 'unknown' (sem entrada).
 */
export function affordCheck({
  incomeCents, billsCents, goalCents, purchaseCents, installments = 1, balanceCents = null,
}) {
  const ints = [incomeCents, billsCents, goalCents];
  if (ints.some((v) => !Number.isInteger(v) || v < 0 || v > MAX_CENTS)) return { ok: false, error: 'Confira os valores de entrada, contas e meta.' };
  if (!Number.isInteger(purchaseCents) || purchaseCents <= 0 || purchaseCents > MAX_CENTS) return { ok: false, error: 'Informe o valor da compra.' };
  const n = Math.min(AFFORD_MAX_INSTALLMENTS, Math.max(1, Number.isInteger(installments) ? installments : 1));
  const charge = Math.ceil(purchaseCents / n);
  const before = incomeCents - billsCents - goalCents;
  const after = before - charge;
  const tightLimit = Math.round((incomeCents * AFFORD_TIGHT_PCT) / 100);
  let verdict = 'fits';
  if (incomeCents <= 0) verdict = 'unknown';
  else if (after < 0) verdict = 'no';
  else if (after < tightLimit) verdict = 'tight';
  return {
    ok: true,
    incomeCents,
    billsCents,
    goalCents,
    purchaseCents,
    installments: n,
    chargeCents: charge,
    beforeCents: before,
    afterCents: after,
    shortfallCents: after < 0 ? -after : 0,
    tightLimitCents: tightLimit,
    verdict,
    balanceAfterCents: balanceCents === null || balanceCents === undefined ? null : balanceCents - charge,
  };
}

/* ===================== Formulário de renda e reserva ===================== */

function readOptionalMoney(raw, key, label, errors) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const c = parseMoneyToCents(s);
  if (c === null) { errors[key] = `${label} inválido. Use o formato 1.234,56.`; return undefined; }
  if (c < 0) { errors[key] = `${label} não pode ser negativo.`; return undefined; }
  if (c > MAX_CENTS) { errors[key] = `${label} excede o limite permitido.`; return undefined; }
  return c;
}

/** Valida os campos de renda, guardado, percentuais e reserva (todos opcionais). Nunca lança. */
export function validateFinanceInput(input) {
  const errors = {};
  const income = readOptionalMoney(input.income, 'income', 'A renda', errors);
  const saved = readOptionalMoney(input.saved, 'saved', 'O valor guardado', errors);

  const pct = (raw, key, label) => {
    const s = String(raw ?? '').trim();
    const n = Number(s);
    if (!s || !Number.isInteger(n) || n < 0 || n > 100) { errors[key] = `${label}: informe um número inteiro de 0 a 100.`; return null; }
    return n;
  };
  const needs = pct(input.needs, 'needs', 'Necessidades');
  const wants = pct(input.wants, 'wants', 'Desejos');
  const savings = pct(input.savings, 'savings', 'Guardar');
  if (needs !== null && wants !== null && savings !== null && needs + wants + savings !== 100) {
    errors.savings = `Os percentuais devem somar 100% (agora somam ${needs + wants + savings}%).`;
  }
  const months = Number(input.reserveMonths);
  if (!RESERVE_MONTH_OPTIONS.includes(months)) errors.reserveMonths = 'Escolha de 3 a 6 meses.';
  const horizon = Number(input.horizon);
  if (!RESERVE_HORIZON_OPTIONS.includes(horizon)) errors.horizon = 'Escolha um prazo da lista.';
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: {
      monthlyIncomeCents: income && income > 0 ? income : null,
      savedCents: saved || 0,
      rule: { needs, wants, savings },
      reserveMonths: months,
      reserveHorizonMonths: horizon,
    },
  };
}

/** Aplica valores já validados às configurações (não altera o objeto original). */
export function applyFinance(data, value) {
  return { ...data, settings: { ...data.settings, finance: { ...data.settings.finance, ...value, rule: { ...value.rule } } } };
}

/** Convite "informe renda e reserva" ainda deve aparecer no Início? */
export function needsFinanceSetup(data) {
  const f = data.settings.finance;
  return f.monthlyIncomeCents === null && f.savedCents === 0 && !f.setupDismissed;
}
