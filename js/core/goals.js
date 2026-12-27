import { uid } from './ids.js';
import { validateGoal, validateContribution } from './validation.js';
import { ValidationError } from './transactions.js';
import { todayISO } from './dates.js';

export function addGoal(data, input, { now = new Date() } = {}) {
  const v = validateGoal(input);
  if (!v.ok) throw new ValidationError(v.errors);
  const iso = now.toISOString();
  const goal = { id: uid('goal'), ...v.value, contributions: [], createdAt: iso, updatedAt: iso };
  return { data: { ...data, goals: [...data.goals, goal] }, goal };
}

export function updateGoal(data, id, input, { now = new Date() } = {}) {
  const existing = data.goals.find((g) => g.id === id);
  if (!existing) throw new Error('Meta não encontrada.');
  const v = validateGoal({ ...existing, ...input });
  if (!v.ok) throw new ValidationError(v.errors);
  const goal = { ...existing, ...v.value, updatedAt: now.toISOString() };
  return { data: { ...data, goals: data.goals.map((g) => (g.id === id ? goal : g)) }, goal };
}

export function deleteGoal(data, id) {
  return { data: { ...data, goals: data.goals.filter((g) => g.id !== id) } };
}

export function addContribution(data, goalId, input, { now = new Date(), today = todayISO(now) } = {}) {
  const goal = data.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error('Meta não encontrada.');
  const v = validateContribution(input, { goal, today });
  if (!v.ok) throw new ValidationError(v.errors);
  const contribution = { id: uid('ctb'), ...v.value, createdAt: now.toISOString() };
  const updated = { ...goal, contributions: [...goal.contributions, contribution], updatedAt: now.toISOString() };
  return { data: { ...data, goals: data.goals.map((g) => (g.id === goalId ? updated : g)) }, contribution };
}

/**
 * Remove uma contribuição. Não permite que o saldo da meta fique negativo
 * (ex.: remover um depósito que já foi resgatado).
 */
export function removeContribution(data, goalId, contributionId) {
  const goal = data.goals.find((g) => g.id === goalId);
  if (!goal) throw new Error('Meta não encontrada.');
  const remaining = goal.contributions.filter((c) => c.id !== contributionId);
  const total = remaining.reduce((s, c) => s + c.amountCents, 0);
  const fromBalance = remaining.filter((c) => c.source === 'balance').reduce((s, c) => s + c.amountCents, 0);
  if (total < 0 || fromBalance < 0) {
    throw new Error('Não é possível remover: há resgates que dependem desta contribuição. Remova o resgate primeiro.');
  }
  const updated = { ...goal, contributions: remaining };
  return { data: { ...data, goals: data.goals.map((g) => (g.id === goalId ? updated : g)) } };
}
