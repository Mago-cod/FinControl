/**
 * Regras de cálculo financeiro do FinControl.
 *
 * DEFINIÇÕES
 * - Realizado: transação com status "paid" (paga/recebida).
 * - Previsto: transação com status "pending" (ainda não aconteceu).
 * - Saldo total: saldo inicial + receitas realizadas − despesas realizadas.
 * - Reservado em metas: soma líquida das contribuições com origem "balance".
 * - Saldo disponível: saldo total − reservado em metas.
 * - Resultado mensal: receitas realizadas do mês − despesas realizadas do mês.
 * - Resultado projetado: inclui também os previstos do mês.
 * - Renda comprometida: despesas do mês (realizadas + previstas) ÷ receitas
 *   do mês (realizadas + previstas).
 * - Contribuições para metas NÃO são despesas: são reservas do próprio saldo.
 */
import { monthKeyOf, monthRange, addMonths, todayISO, diffDays, monthDiff, currentMonthKey, monthsBetween } from './dates.js';
import { percent, sumCents } from './money.js';

export const isRealized = (t) => t.status === 'paid';
export const signedAmount = (t) => (t.type === 'income' ? t.amountCents : -t.amountCents);

export function inMonth(transactions, monthKey) {
  return transactions.filter((t) => monthKeyOf(t.date) === monthKey);
}

export function totalBalance(data, { upTo = null } = {}) {
  let total = data.settings.openingBalanceCents || 0;
  for (const t of data.transactions) {
    if (!isRealized(t)) continue;
    if (upTo && t.date > upTo) continue;
    total += signedAmount(t);
  }
  return total;
}

export function goalAccumulated(goal, { upTo = null } = {}) {
  return sumCents(goal.contributions.filter((c) => !upTo || c.date <= upTo), (c) => c.amountCents);
}

export function goalReservedFromBalance(goal, { upTo = null } = {}) {
  return sumCents(
    goal.contributions.filter((c) => c.source === 'balance' && (!upTo || c.date <= upTo)),
    (c) => c.amountCents,
  );
}

export function reservedInGoals(data, opts = {}) {
  return sumCents(data.goals, (g) => goalReservedFromBalance(g, opts));
}

export function balanceOverview(data) {
  const total = totalBalance(data);
  const reserved = reservedInGoals(data);
  return { total, reserved, available: total - reserved };
}

export function monthSummary(data, monthKey) {
  const list = inMonth(data.transactions, monthKey);
  const s = { incomeRealized: 0, incomePending: 0, expenseRealized: 0, expensePending: 0, count: list.length };
  for (const t of list) {
    const key = `${t.type}${isRealized(t) ? 'Realized' : 'Pending'}`;
    s[key] += t.amountCents;
  }
  s.resultRealized = s.incomeRealized - s.expenseRealized;
  s.incomeTotal = s.incomeRealized + s.incomePending;
  s.expenseTotal = s.expenseRealized + s.expensePending;
  s.resultProjected = s.incomeTotal - s.expenseTotal;
  s.committedPct = percent(s.expenseTotal, s.incomeTotal);
  return s;
}

export function goalContributionsInMonth(data, monthKey) {
  let deposits = 0;
  let withdrawals = 0;
  for (const g of data.goals) {
    for (const c of g.contributions) {
      if (monthKeyOf(c.date) !== monthKey) continue;
      if (c.amountCents >= 0) deposits += c.amountCents;
      else withdrawals += -c.amountCents;
    }
  }
  return { deposits, withdrawals, net: deposits - withdrawals };
}

/** Distribuição por categoria. Aceita { from, to } ou { start, end }. */
export function categoryBreakdown(data, { from: f, to: t2, start, end, type = 'expense', includePending = false, categoryId = null }) {
  const from = f ?? start;
  const to = t2 ?? end;
  const totals = new Map();
  for (const t of data.transactions) {
    if (t.type !== type) continue;
    if (!includePending && !isRealized(t)) continue;
    if (from && t.date < from) continue;
    if (to && t.date > to) continue;
    if (categoryId && t.categoryId !== categoryId) continue;
    totals.set(t.categoryId, (totals.get(t.categoryId) || 0) + t.amountCents);
  }
  const total = sumCents([...totals.values()]);
  return [...totals.entries()]
    .map(([id, cents]) => {
      const cat = data.categories.find((c) => c.id === id);
      return { categoryId: id, name: cat?.name ?? 'Sem categoria', color: cat?.color ?? '#8C7B6B', cents, pct: percent(cents, total) };
    })
    .sort((a, b) => b.cents - a.cents);
}

/** Série mensal (realizado) com saldo ao final de cada mês. */
export function monthlySeries(data, fromMonth, toMonth, { categoryId = null, type = 'all' } = {}) {
  return monthsBetween(fromMonth, toMonth).map((month) => {
    const { start, end } = monthRange(month);
    let income = 0;
    let expense = 0;
    for (const t of data.transactions) {
      if (!isRealized(t) || t.date < start || t.date > end) continue;
      if (categoryId && t.categoryId !== categoryId) continue;
      if (type !== 'all' && t.type !== type) continue;
      if (t.type === 'income') income += t.amountCents;
      else expense += t.amountCents;
    }
    return { month, income, expense, result: income - expense, balanceEnd: totalBalance(data, { upTo: end }) };
  });
}

export function compareMonths(data, monthKey) {
  const prevKey = addMonths(monthKey, -1);
  const cur = monthSummary(data, monthKey);
  const prev = monthSummary(data, prevKey);
  const delta = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null);
  const curCats = categoryBreakdown(data, { ...monthRange(monthKey), type: 'expense' });
  const prevCats = categoryBreakdown(data, { ...monthRange(prevKey), type: 'expense' });
  const ids = new Set([...curCats, ...prevCats].map((c) => c.categoryId));
  const categories = [...ids].map((id) => {
    const a = curCats.find((c) => c.categoryId === id);
    const b = prevCats.find((c) => c.categoryId === id);
    const info = a || b;
    return { categoryId: id, name: info.name, color: info.color, current: a?.cents ?? 0, previous: b?.cents ?? 0, deltaPct: delta(a?.cents ?? 0, b?.cents ?? 0) };
  }).sort((x, y) => y.current - x.current);
  return {
    month: monthKey,
    previousMonth: prevKey,
    current: cur,
    previous: prev,
    incomeDeltaPct: delta(cur.incomeRealized, prev.incomeRealized),
    expenseDeltaPct: delta(cur.expenseRealized, prev.expenseRealized),
    resultDiff: cur.resultRealized - prev.resultRealized,
    categories,
  };
}

/**
 * Estado de um orçamento.
 * "Utilizado" = despesas realizadas da categoria no mês.
 * "Previsto" = despesas pendentes (exibidas separadamente).
 * Níveis: ok < atenção (70%) < próximo (90%) < atingido (100%) < excedido (>100%).
 */
export function budgetStatus(data, budget) {
  const { start, end } = monthRange(budget.month);
  let spent = 0;
  let pending = 0;
  for (const t of data.transactions) {
    if (t.type !== 'expense' || t.categoryId !== budget.categoryId || t.date < start || t.date > end) continue;
    if (isRealized(t)) spent += t.amountCents;
    else pending += t.amountCents;
  }
  const pct = budget.limitCents > 0 ? Math.round((spent / budget.limitCents) * 1000) / 10 : 0;
  const level = budgetLevel(spent, budget.limitCents, data.settings.alertThresholds);
  return { spent, pending, remaining: budget.limitCents - spent, pct, level, projectedPct: budget.limitCents > 0 ? Math.round(((spent + pending) / budget.limitCents) * 1000) / 10 : 0 };
}

export function budgetLevel(spent, limit, thresholds = { attention: 70, near: 90 }) {
  if (limit <= 0) return 'ok';
  if (spent > limit) return 'exceeded';
  if (spent === limit) return 'reached';
  const pct = (spent / limit) * 100;
  if (pct >= thresholds.near) return 'near';
  if (pct >= thresholds.attention) return 'attention';
  return 'ok';
}

export const BUDGET_LEVEL_LABEL = {
  ok: 'Dentro do planejado',
  attention: 'Atenção',
  near: 'Próximo do limite',
  reached: 'Orçamento atingido',
  exceeded: 'Orçamento excedido',
};

export function budgetsForMonth(data, monthKey) {
  return data.budgets
    .filter((b) => b.month === monthKey)
    .map((b) => {
      const cat = data.categories.find((c) => c.id === b.categoryId);
      return { budget: b, category: cat, status: budgetStatus(data, b) };
    })
    .sort((a, b) => b.status.pct - a.status.pct);
}

/** Progresso de meta com estimativa de contribuição mensal necessária. */
export function goalProgress(goal, today = todayISO()) {
  const accumulated = goalAccumulated(goal);
  const remaining = Math.max(0, goal.targetCents - accumulated);
  const pct = goal.targetCents > 0 ? Math.min(100, Math.round((accumulated / goal.targetCents) * 1000) / 10) : 0;
  const reached = accumulated >= goal.targetCents;
  let monthsLeft = null;
  let monthlyNeeded = null;
  let overdue = false;
  let daysLeft = null;
  if (goal.deadline) {
    daysLeft = diffDays(today, goal.deadline);
    overdue = daysLeft < 0 && !reached;
    if (!reached && daysLeft >= 0) {
      // Meses restantes incluindo o mês atual (mínimo 1)
      monthsLeft = Math.max(1, monthDiff(currentMonthKeyFromISO(today), monthKeyOf(goal.deadline)) + 1);
      monthlyNeeded = Math.ceil(remaining / monthsLeft);
    }
  }
  return { accumulated, remaining, pct, reached, monthsLeft, monthlyNeeded, overdue, daysLeft, reservedFromBalance: goalReservedFromBalance(goal) };
}

function currentMonthKeyFromISO(iso) {
  return iso ? iso.slice(0, 7) : currentMonthKey();
}

/** Contas pendentes vencidas ou a vencer nos próximos N dias. */
export function upcomingDues(data, { today = todayISO(), daysAhead = 5, type = 'expense' } = {}) {
  return data.transactions
    .filter((t) => t.status === 'pending' && (!type || t.type === type))
    .map((t) => ({ tx: t, days: diffDays(today, t.date) }))
    .filter((x) => x.days <= daysAhead)
    .sort((a, b) => a.days - b.days);
}

export function topExpenses(data, { from, to, categoryId = null, limit = 10 } = {}) {
  return data.transactions
    .filter((t) => t.type === 'expense' && isRealized(t) && (!from || t.date >= from) && (!to || t.date <= to) && (!categoryId || t.categoryId === categoryId))
    .sort((a, b) => b.amountCents - a.amountCents)
    .slice(0, limit);
}

/** Acumulado de cada meta ao fim de cada mês do intervalo. */
export function goalsEvolution(data, months) {
  return data.goals.map((g) => ({
    goal: g,
    values: months.map((m) => goalAccumulated(g, { upTo: monthRange(m).end })),
  }));
}

/** Indicadores de hábitos (somente dados realizados). */
export function habitIndicators(data, monthKey, today = todayISO()) {
  const { start, end } = monthRange(monthKey);
  const expenses = data.transactions.filter((t) => t.type === 'expense' && isRealized(t) && t.date >= start && t.date <= end);
  const lastDay = monthKeyOf(today) === monthKey ? today : end;
  const elapsedDays = Math.max(1, diffDays(start, lastDay < start ? start : lastDay) + 1);
  const totalExpense = sumCents(expenses, (t) => t.amountCents);
  let weekend = 0;
  for (const t of expenses) {
    const d = new Date(`${t.date}T12:00:00`).getDay();
    if (d === 0 || d === 6) weekend += t.amountCents;
  }
  const last6 = monthlySeries(data, addMonths(monthKey, -5), monthKey).filter((m) => m.income > 0 || m.expense > 0);
  const positiveMonths = last6.filter((m) => m.result > 0).length;
  const summary = monthSummary(data, monthKey);
  return {
    expenseCount: expenses.length,
    avgDailyExpense: Math.round(totalExpense / elapsedDays),
    elapsedDays,
    avgTicket: expenses.length ? Math.round(totalExpense / expenses.length) : 0,
    weekendShare: percent(weekend, totalExpense),
    savingsRate: summary.incomeRealized > 0 ? Math.round(((summary.incomeRealized - summary.expenseRealized) / summary.incomeRealized) * 1000) / 10 : null,
    monthsWithData: last6.length,
    positiveMonths,
  };
}

/** Anos que possuem algum dado (para seletores de ano). */
export function yearsWithData(data, today = todayISO()) {
  const years = new Set([Number(today.slice(0, 4))]);
  for (const t of data.transactions) years.add(Number(t.date.slice(0, 4)));
  for (const g of data.goals) for (const c of g.contributions) years.add(Number(c.date.slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

/**
 * Primeiro mês com informação real (saldo inicial, transação realizada ou contribuição).
 * Antes dele, o saldo é desconhecido e não deve ser exibido.
 */
export function dataStartMonth(data) {
  const months = [];
  if (data.settings.openingBalanceDate) months.push(data.settings.openingBalanceDate.slice(0, 7));
  for (const t of data.transactions) if (isRealized(t)) months.push(t.date.slice(0, 7));
  for (const g of data.goals) for (const c of g.contributions) months.push(c.date.slice(0, 7));
  if (!months.length) return null;
  return months.sort()[0];
}
