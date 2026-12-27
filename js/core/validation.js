/**
 * Validação e normalização de entradas.
 * Todas as funções devolvem { ok, errors, value } e nunca lançam exceções
 * por dados do usuário.
 */
import { parseMoneyToCents, MAX_CENTS } from './money.js';
import { isValidISODate, isValidMonthKey, todayISO } from './dates.js';
import { TX_TYPES, TX_STATUS, PAYMENT_METHODS, FREQUENCIES, GOAL_STATUS, GOAL_KINDS } from './schema.js';

export const LIMITS = { description: 80, notes: 500, name: 60, goalDescription: 300 };

/** Remove caracteres de controle e espaços excedentes; limita o tamanho. */
export function sanitizeText(value, max = 200) {
  if (value === null || value === undefined) return '';
  return String(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);
}

/** O valor digitado (texto) tem prioridade sobre o valor já salvo em centavos. */
function pick(input, textKey, centsKey) {
  return input[textKey] !== undefined ? input[textKey] : input[centsKey];
}

function readCents(raw) {
  if (Number.isInteger(raw)) return raw;
  return parseMoneyToCents(raw);
}

function result(errors, value) {
  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validateAmount(raw, { allowZero = false, label = 'Valor' } = {}) {
  const cents = readCents(raw);
  if (raw === '' || raw === null || raw === undefined) return { error: `${label} é obrigatório.` };
  if (cents === null) return { error: `${label} inválido. Use o formato 1.234,56.` };
  if (cents < 0) return { error: `${label} não pode ser negativo.` };
  if (!allowZero && cents === 0) return { error: `${label} deve ser maior que zero.` };
  if (cents > MAX_CENTS) return { error: `${label} excede o limite permitido.` };
  return { cents };
}

export function validateTransaction(input, { categories = [], today = todayISO() } = {}) {
  const errors = {};
  const type = input.type;
  if (!TX_TYPES.includes(type)) errors.type = 'Selecione receita ou despesa.';

  const description = sanitizeText(input.description, LIMITS.description);
  if (!description) errors.description = 'Informe uma descrição.';

  const amount = validateAmount(pick(input, 'amount', 'amountCents'));
  if (amount.error) errors.amount = amount.error;

  const category = categories.find((c) => c.id === input.categoryId);
  if (!category) errors.categoryId = 'Selecione uma categoria.';
  else if (TX_TYPES.includes(type) && category.type !== type) errors.categoryId = 'A categoria não corresponde ao tipo.';

  const date = input.date;
  if (!isValidISODate(date)) errors.date = 'Informe uma data válida.';

  const status = TX_STATUS.includes(input.status) ? input.status : 'paid';
  if (isValidISODate(date) && status === 'paid' && date > today) {
    errors.status = 'Lançamentos com data futura devem ficar como previstos (pendentes).';
  }

  const paymentMethod = PAYMENT_METHODS.some((p) => p.id === input.paymentMethod) ? input.paymentMethod : 'other';
  const notes = sanitizeText(input.notes, LIMITS.notes);

  return result(errors, {
    type,
    description,
    amountCents: amount.cents ?? 0,
    categoryId: input.categoryId,
    date,
    status,
    paymentMethod,
    notes,
  });
}

export function validateBudget(input, { categories = [], budgets = [], editingId = null } = {}) {
  const errors = {};
  const category = categories.find((c) => c.id === input.categoryId);
  if (!category || category.type !== 'expense') errors.categoryId = 'Selecione uma categoria de despesa.';
  if (!isValidMonthKey(input.month)) errors.month = 'Mês inválido.';
  const amount = validateAmount(pick(input, 'limit', 'limitCents'), { label: 'Limite' });
  if (amount.error) errors.limit = amount.error;
  const dup = budgets.find((b) => b.categoryId === input.categoryId && b.month === input.month && b.id !== editingId);
  if (dup) errors.categoryId = 'Já existe um orçamento para esta categoria neste mês.';
  return result(errors, { categoryId: input.categoryId, month: input.month, limitCents: amount.cents ?? 0 });
}

export function validateGoal(input) {
  const errors = {};
  const name = sanitizeText(input.name, LIMITS.name);
  if (!name) errors.name = 'Dê um nome para a meta.';
  const description = sanitizeText(input.description, LIMITS.goalDescription);
  const amount = validateAmount(pick(input, 'target', 'targetCents'), { label: 'Valor desejado' });
  if (amount.error) errors.target = amount.error;
  let deadline = input.deadline || null;
  if (deadline && !isValidISODate(deadline)) errors.deadline = 'Prazo inválido.';
  if (!deadline) deadline = null;
  const kind = GOAL_KINDS.some((k) => k.id === input.kind) ? input.kind : 'custom';
  const status = GOAL_STATUS.some((s) => s.id === input.status) ? input.status : 'active';
  return result(errors, { name, description, targetCents: amount.cents ?? 0, deadline, kind, status });
}

/**
 * Contribuições de metas:
 * - direction "deposit": guarda dinheiro na meta.
 * - direction "withdraw": resgata dinheiro da meta.
 * - source "balance": o dinheiro sai/volta do saldo registrado no app.
 * - source "external": dinheiro que já estava fora do app (não altera o saldo).
 */
export function validateContribution(input, { goal, today = todayISO() } = {}) {
  const errors = {};
  const direction = input.direction === 'withdraw' ? 'withdraw' : 'deposit';
  const source = input.source === 'external' ? 'external' : 'balance';
  const amount = validateAmount(pick(input, 'amount', 'amountCents'));
  if (amount.error) errors.amount = amount.error;
  if (!isValidISODate(input.date)) errors.date = 'Informe uma data válida.';
  else if (input.date > today) errors.date = 'A data não pode estar no futuro.';
  const note = sanitizeText(input.note, 120);

  if (goal && !amount.error && direction === 'withdraw') {
    const total = goal.contributions.reduce((s, c) => s + c.amountCents, 0);
    const fromBalance = goal.contributions.filter((c) => c.source === 'balance').reduce((s, c) => s + c.amountCents, 0);
    if (amount.cents > total) errors.amount = 'O resgate não pode ser maior que o valor acumulado.';
    else if (source === 'balance' && amount.cents > fromBalance) {
      errors.amount = 'Só é possível devolver ao saldo o que saiu do saldo. Use a origem “fora do app” para o restante.';
    }
  }
  const signed = (amount.cents ?? 0) * (direction === 'withdraw' ? -1 : 1);
  return result(errors, { amountCents: signed, date: input.date, source, note });
}

export function validateRecurrence(input, { categories = [] } = {}) {
  const errors = {};
  const type = input.type;
  if (!TX_TYPES.includes(type)) errors.type = 'Selecione receita ou despesa.';
  const description = sanitizeText(input.description, LIMITS.description);
  if (!description) errors.description = 'Informe uma descrição.';
  const amount = validateAmount(pick(input, 'amount', 'amountCents'));
  if (amount.error) errors.amount = amount.error;
  const category = categories.find((c) => c.id === input.categoryId);
  if (!category || category.type !== type) errors.categoryId = 'Selecione uma categoria compatível.';
  const frequency = FREQUENCIES.some((f) => f.id === input.frequency) ? input.frequency : null;
  if (!frequency) errors.frequency = 'Selecione a frequência.';
  if (!isValidISODate(input.startDate)) errors.startDate = 'Informe a data da primeira ocorrência.';
  let endDate = input.endDate || null;
  if (endDate && !isValidISODate(endDate)) errors.endDate = 'Data final inválida.';
  if (endDate && isValidISODate(input.startDate) && endDate < input.startDate) errors.endDate = 'A data final deve ser posterior ao início.';
  if (!endDate) endDate = null;
  const paymentMethod = PAYMENT_METHODS.some((p) => p.id === input.paymentMethod) ? input.paymentMethod : 'other';
  return result(errors, {
    type, description, amountCents: amount.cents ?? 0, categoryId: input.categoryId,
    frequency, startDate: input.startDate, endDate, paymentMethod,
    notes: sanitizeText(input.notes, LIMITS.notes),
  });
}

export function validateCategory(input, { categories = [], editingId = null } = {}) {
  const errors = {};
  const name = sanitizeText(input.name, 40);
  if (!name) errors.name = 'Informe o nome da categoria.';
  if (!TX_TYPES.includes(input.type)) errors.type = 'Tipo inválido.';
  const dup = categories.find((c) => c.id !== editingId && c.type === input.type && c.name.toLowerCase() === name.toLowerCase());
  if (dup) errors.name = 'Já existe uma categoria com este nome.';
  const color = /^#[0-9a-fA-F]{6}$/.test(input.color || '') ? input.color : '#8C7B6B';
  return result(errors, { name, type: input.type, color });
}
