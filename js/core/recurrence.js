/**
 * Recorrências: regras que GERAM lançamentos PREVISTOS (status "pending").
 * - Lançamentos previstos nunca alteram o saldo até serem marcados como pagos.
 * - Cada ocorrência tem uma chave única "idDaRegra:AAAA-MM-DD"; a geração
 *   ignora chaves já existentes e datas excluídas pelo usuário (skipped),
 *   evitando duplicidade.
 */
import { uid } from './ids.js';
import { validateRecurrence } from './validation.js';
import { ValidationError } from './transactions.js';
import { addDays, daysInMonth, isValidISODate, todayISO, addMonths, monthRange, currentMonthKey } from './dates.js';

const MAX_OCCURRENCES = 1000;

/** Datas das ocorrências de uma regra entre from e to (inclusive). */
export function occurrencesBetween(rule, from, to) {
  const out = [];
  if (!isValidISODate(rule.startDate)) return out;
  const end = rule.endDate && rule.endDate < to ? rule.endDate : to;
  const [sy, sm, sd] = rule.startDate.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');

  if (rule.frequency === 'weekly') {
    let d = rule.startDate;
    while (d <= end && out.length < MAX_OCCURRENCES) {
      if (d >= from) out.push(d);
      d = addDays(d, 7);
    }
    return out;
  }

  const stepMonths = rule.frequency === 'yearly' ? 12 : 1;
  for (let i = 0; out.length < MAX_OCCURRENCES; i += stepMonths) {
    const mk = addMonths(`${sy}-${pad(sm)}`, i);
    const [y, m] = mk.split('-').map(Number);
    const day = Math.min(sd, daysInMonth(y, m)); // ex.: dia 31 em fevereiro vira 28/29
    const d = `${mk}-${pad(day)}`;
    if (d > end) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/** Horizonte padrão de geração: fim do mês seguinte ao atual. */
export function defaultHorizon(now = new Date()) {
  return monthRange(addMonths(currentMonthKey(now), 1)).end;
}

/**
 * Gera lançamentos previstos que ainda não existem.
 * Função pura: devolve novos dados e a lista do que foi criado.
 */
export function generateRecurringTransactions(data, { until = defaultHorizon(), now = new Date() } = {}) {
  const existingKeys = new Set(data.transactions.filter((t) => t.recurrenceKey).map((t) => t.recurrenceKey));
  const created = [];
  const iso = now.toISOString();
  for (const rule of data.recurrences) {
    if (!rule.active) continue;
    const skipped = new Set(rule.skipped || []);
    for (const date of occurrencesBetween(rule, rule.startDate, until)) {
      const key = `${rule.id}:${date}`;
      if (existingKeys.has(key) || skipped.has(date)) continue;
      existingKeys.add(key);
      created.push({
        id: uid('tx'),
        type: rule.type,
        description: rule.description,
        amountCents: rule.amountCents,
        categoryId: rule.categoryId,
        date,
        status: 'pending',
        paymentMethod: rule.paymentMethod,
        notes: rule.notes || '',
        recurrenceId: rule.id,
        recurrenceKey: key,
        paidAt: null,
        createdAt: iso,
        updatedAt: iso,
      });
    }
  }
  if (!created.length) return { data, created };
  return { data: { ...data, transactions: [...data.transactions, ...created] }, created };
}

export function addRecurrence(data, input, { now = new Date() } = {}) {
  const v = validateRecurrence(input, { categories: data.categories });
  if (!v.ok) throw new ValidationError(v.errors);
  const iso = now.toISOString();
  const rule = { id: uid('rec'), ...v.value, active: true, skipped: [], createdAt: iso, updatedAt: iso };
  return { data: { ...data, recurrences: [...data.recurrences, rule] }, rule };
}

/**
 * Atualiza a regra. Lançamentos previstos FUTUROS ainda não pagos são
 * removidos para serem regenerados com os novos valores; os já pagos
 * permanecem intactos (histórico preservado).
 */
export function updateRecurrence(data, id, input, { now = new Date() } = {}) {
  const existing = data.recurrences.find((r) => r.id === id);
  if (!existing) throw new Error('Recorrência não encontrada.');
  const v = validateRecurrence({ ...existing, ...input }, { categories: data.categories });
  if (!v.ok) throw new ValidationError(v.errors);
  const today = todayISO(now);
  const rule = { ...existing, ...v.value, updatedAt: now.toISOString() };
  const transactions = data.transactions.filter(
    (t) => !(t.recurrenceId === id && t.status === 'pending' && t.date >= today),
  );
  return { data: { ...data, recurrences: data.recurrences.map((r) => (r.id === id ? rule : r)), transactions }, rule };
}

export function setRecurrenceActive(data, id, active, { now = new Date() } = {}) {
  const today = todayISO(now);
  let transactions = data.transactions;
  if (!active) {
    transactions = transactions.filter((t) => !(t.recurrenceId === id && t.status === 'pending' && t.date >= today));
  }
  return {
    data: {
      ...data,
      transactions,
      recurrences: data.recurrences.map((r) => (r.id === id ? { ...r, active, updatedAt: now.toISOString() } : r)),
    },
  };
}

/** Exclui a regra; opcionalmente remove previstos futuros. Pagos nunca são removidos. */
export function deleteRecurrence(data, id, { removeFuturePending = true, now = new Date() } = {}) {
  const today = todayISO(now);
  const transactions = data.transactions
    .filter((t) => !(removeFuturePending && t.recurrenceId === id && t.status === 'pending' && t.date >= today))
    .map((t) => (t.recurrenceId === id ? { ...t, recurrenceId: null, recurrenceKey: null } : t));
  return { data: { ...data, transactions, recurrences: data.recurrences.filter((r) => r.id !== id) } };
}

export function nextOccurrence(rule, today = todayISO()) {
  if (!rule.active) return null;
  const until = addDays(today, 400);
  const list = occurrencesBetween(rule, today, until).filter((d) => !(rule.skipped || []).includes(d));
  return list[0] || null;
}
