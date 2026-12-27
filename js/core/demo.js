/**
 * Gera dados FICTÍCIOS para o modo demonstração.
 * Esses dados ficam em um espaço de armazenamento separado dos dados reais
 * e a interface exibe uma faixa permanente identificando o modo.
 */
import { createDefaultData } from './schema.js';
import { addMonths, currentMonthKey, todayISO, daysInMonth } from './dates.js';
import { addTransaction } from './transactions.js';
import { addBudget } from './budgets.js';
import { addGoal, addContribution } from './goals.js';
import { addRecurrence, generateRecurringTransactions } from './recurrence.js';

export function createDemoData(now = new Date()) {
  let data = createDefaultData(now);
  data.settings = { ...data.settings, userName: 'Visitante', openingBalanceCents: 250000, onboarded: true };
  const today = todayISO(now);
  const cur = currentMonthKey(now);
  const p = (n) => String(n).padStart(2, '0');
  const dateIn = (mk, day) => {
    const [y, m] = mk.split('-').map(Number);
    return `${mk}-${p(Math.min(day, daysInMonth(y, m)))}`;
  };
  data.settings.openingBalanceDate = dateIn(addMonths(cur, -4), 1);
  const add = (input) => {
    if (input.date > today) return;
    data = addTransaction(data, { status: 'paid', paymentMethod: 'pix', notes: '', ...input }, { now, today }).data;
  };

  for (let i = 4; i >= 0; i -= 1) {
    const mk = addMonths(cur, -i);
    const f = 1 + ((i * 7) % 10) / 100; // pequena variação determinística
    add({ type: 'income', description: 'Salário (exemplo)', amountCents: 520000, categoryId: 'cat_salary', date: dateIn(mk, 5), paymentMethod: 'transfer' });
    if (i % 2 === 0) add({ type: 'income', description: 'Projeto freelancer (exemplo)', amountCents: Math.round(90000 * f), categoryId: 'cat_freelance', date: dateIn(mk, 18) });
    add({ type: 'expense', description: 'Aluguel (exemplo)', amountCents: 160000, categoryId: 'cat_housing', date: dateIn(mk, 8), paymentMethod: 'boleto' });
    add({ type: 'expense', description: 'Mercado (exemplo)', amountCents: Math.round(68000 * f), categoryId: 'cat_food', date: dateIn(mk, 3), paymentMethod: 'debit' });
    add({ type: 'expense', description: 'Restaurante (exemplo)', amountCents: Math.round(21000 * f), categoryId: 'cat_food', date: dateIn(mk, 14), paymentMethod: 'credit' });
    add({ type: 'expense', description: 'Transporte (exemplo)', amountCents: Math.round(32000 * f), categoryId: 'cat_transport', date: dateIn(mk, 10) });
    add({ type: 'expense', description: 'Energia e internet (exemplo)', amountCents: Math.round(29000 * f), categoryId: 'cat_bills', date: dateIn(mk, 12), paymentMethod: 'auto' });
    add({ type: 'expense', description: 'Cinema e passeio (exemplo)', amountCents: Math.round(15000 * (2 - f)), categoryId: 'cat_leisure', date: dateIn(mk, 20), paymentMethod: 'credit' });
    add({ type: 'expense', description: 'Curso online (exemplo)', amountCents: 9900, categoryId: 'cat_education', date: dateIn(mk, 2), paymentMethod: 'credit' });
  }

  data = addRecurrence(data, { type: 'expense', description: 'Streaming (exemplo)', amountCents: 3990, categoryId: 'cat_subscriptions', frequency: 'monthly', startDate: dateIn(addMonths(cur, -2), 15), paymentMethod: 'credit' }, { now }).data;
  data = generateRecurringTransactions(data, { now }).data;
  data = {
    ...data,
    transactions: data.transactions.map((t) => (t.recurrenceId && t.date < today ? { ...t, status: 'paid', paidAt: now.toISOString() } : t)),
  };

  for (const [categoryId, limitCents] of [['cat_food', 90000], ['cat_leisure', 20000], ['cat_transport', 30000], ['cat_shopping', 25000]]) {
    data = addBudget(data, { categoryId, month: cur, limitCents }, { now }).data;
  }

  let r = addGoal(data, { name: 'Reserva de emergência (exemplo)', description: 'Seis meses de custos fixos.', targetCents: 1500000, deadline: dateIn(addMonths(cur, 10), 28), kind: 'emergency' }, { now });
  data = r.data;
  for (let i = 3; i >= 0; i -= 1) {
    const d = dateIn(addMonths(cur, -i), 6);
    if (d <= today) data = addContribution(data, r.goal.id, { amountCents: 60000, date: d, source: 'balance', direction: 'deposit' }, { now, today }).data;
  }
  r = addGoal(data, { name: 'Viagem de férias (exemplo)', targetCents: 400000, deadline: dateIn(addMonths(cur, 6), 15), kind: 'travel' }, { now });
  data = r.data;
  data = addContribution(data, r.goal.id, { amountCents: 120000, date: dateIn(addMonths(cur, -1), 1), source: 'external', direction: 'deposit', note: 'Valor que já estava guardado' }, { now, today }).data;
  return data;
}
