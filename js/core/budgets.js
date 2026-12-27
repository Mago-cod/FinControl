import { uid } from './ids.js';
import { validateBudget } from './validation.js';
import { ValidationError } from './transactions.js';
import { addMonths } from './dates.js';

export function addBudget(data, input, { now = new Date() } = {}) {
  const v = validateBudget(input, { categories: data.categories, budgets: data.budgets });
  if (!v.ok) throw new ValidationError(v.errors);
  const budget = { id: uid('bud'), ...v.value, createdAt: now.toISOString(), updatedAt: now.toISOString() };
  return { data: { ...data, budgets: [...data.budgets, budget] }, budget };
}

export function updateBudget(data, id, input, { now = new Date() } = {}) {
  const existing = data.budgets.find((b) => b.id === id);
  if (!existing) throw new Error('Orçamento não encontrado.');
  const v = validateBudget({ ...existing, ...input }, { categories: data.categories, budgets: data.budgets, editingId: id });
  if (!v.ok) throw new ValidationError(v.errors);
  const budget = { ...existing, ...v.value, updatedAt: now.toISOString() };
  return { data: { ...data, budgets: data.budgets.map((b) => (b.id === id ? budget : b)) }, budget };
}

export function deleteBudget(data, id) {
  return { data: { ...data, budgets: data.budgets.filter((b) => b.id !== id) } };
}

/** Copia os orçamentos do mês anterior sem sobrescrever os existentes. */
export function copyBudgetsFromPreviousMonth(data, month, { now = new Date() } = {}) {
  const prev = addMonths(month, -1);
  const existingCats = new Set(data.budgets.filter((b) => b.month === month).map((b) => b.categoryId));
  const archived = new Set(data.categories.filter((c) => c.archived).map((c) => c.id));
  const toCopy = data.budgets.filter((b) => b.month === prev && !existingCats.has(b.categoryId) && !archived.has(b.categoryId));
  const iso = now.toISOString();
  const created = toCopy.map((b) => ({ id: uid('bud'), categoryId: b.categoryId, month, limitCents: b.limitCents, createdAt: iso, updatedAt: iso }));
  return { data: { ...data, budgets: [...data.budgets, ...created] }, count: created.length };
}
