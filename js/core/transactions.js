/**
 * Operações puras sobre transações. Recebem o objeto de dados e devolvem
 * um NOVO objeto (sem mutação), o que facilita testes e desfazer alterações.
 */
import { uid } from './ids.js';
import { validateTransaction } from './validation.js';
import { todayISO } from './dates.js';

export class ValidationError extends Error {
  constructor(errors) {
    super(Object.values(errors)[0] || 'Dados inválidos.');
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

export function txFingerprint(tx) {
  return [tx.type, tx.amountCents, tx.date, (tx.description || '').trim().toLowerCase(), tx.categoryId].join('|');
}

/** Encontra possível duplicata (mesmo tipo, valor, data, descrição e categoria). */
export function findDuplicate(data, candidate, ignoreId = null) {
  const fp = txFingerprint(candidate);
  return data.transactions.find((t) => t.id !== ignoreId && txFingerprint(t) === fp) || null;
}

/**
 * Valida e monta UMA transação (sem alterar os dados). Usada por addTransaction e
 * pela importação de extratos, que cria centenas de lançamentos de uma só vez.
 * Campos opcionais de importação: importId, importKey, externalId.
 */
export function buildTransaction(data, input, { now = new Date(), today = todayISO(now) } = {}) {
  const v = validateTransaction(input, { categories: data.categories, today });
  if (!v.ok) throw new ValidationError(v.errors);
  const iso = now.toISOString();
  return {
    id: uid('tx'),
    ...v.value,
    recurrenceId: input.recurrenceId ?? null,
    recurrenceKey: input.recurrenceKey ?? null,
    ...(input.importId ? { importId: input.importId } : {}),
    ...(input.importKey ? { importKey: input.importKey } : {}),
    ...(input.externalId ? { externalId: input.externalId } : {}),
    paidAt: v.value.status === 'paid' ? (input.paidAt || iso) : null,
    createdAt: iso,
    updatedAt: iso,
  };
}

export function addTransaction(data, input, opts = {}) {
  const tx = buildTransaction(data, input, opts);
  return { data: { ...data, transactions: [...data.transactions, tx] }, tx };
}

export function updateTransaction(data, id, input, { now = new Date(), today = todayISO(now) } = {}) {
  const existing = data.transactions.find((t) => t.id === id);
  if (!existing) throw new Error('Transação não encontrada.');
  const v = validateTransaction({ ...existing, ...input }, { categories: data.categories, today });
  if (!v.ok) throw new ValidationError(v.errors);
  const iso = now.toISOString();
  let paidAt = existing.paidAt;
  if (v.value.status === 'paid' && existing.status !== 'paid') paidAt = iso;
  if (v.value.status === 'pending') paidAt = null;
  const tx = { ...existing, ...v.value, paidAt, updatedAt: iso };
  return {
    data: { ...data, transactions: data.transactions.map((t) => (t.id === id ? tx : t)) },
    tx,
  };
}

/**
 * Exclui uma transação. Se ela foi gerada por recorrência, registra a data
 * como "ignorada" para que a recorrência não a gere novamente.
 */
export function deleteTransaction(data, id) {
  const tx = data.transactions.find((t) => t.id === id);
  if (!tx) throw new Error('Transação não encontrada.');
  let recurrences = data.recurrences;
  if (tx.recurrenceId && tx.recurrenceKey) {
    const occurrence = tx.recurrenceKey.split(':')[1];
    recurrences = recurrences.map((r) =>
      r.id === tx.recurrenceId ? { ...r, skipped: Array.from(new Set([...(r.skipped || []), occurrence])) } : r,
    );
  }
  return { data: { ...data, transactions: data.transactions.filter((t) => t.id !== id), recurrences }, removed: tx };
}

/** Prepara os dados de uma cópia (a cópia ainda passa pelo formulário). */
export function duplicateDraft(tx, today = todayISO()) {
  return {
    type: tx.type,
    description: tx.description,
    amountCents: tx.amountCents,
    categoryId: tx.categoryId,
    date: today,
    status: 'paid',
    paymentMethod: tx.paymentMethod,
    notes: tx.notes,
  };
}

/** Marca como pago/recebido. Datas futuras exigem mover a data para hoje. */
export function markAsPaid(data, id, { now = new Date(), moveToToday = false } = {}) {
  const today = todayISO(now);
  const tx = data.transactions.find((t) => t.id === id);
  if (!tx) throw new Error('Transação não encontrada.');
  const date = tx.date > today ? (moveToToday ? today : null) : tx.date;
  if (!date) throw new Error('Esta transação tem data futura. Confirme a mudança da data para hoje.');
  return updateTransaction(data, id, { status: 'paid', date }, { now, today });
}

export function markAsPending(data, id, opts = {}) {
  return updateTransaction(data, id, { status: 'pending' }, opts);
}

/** Filtro e ordenação usados pela tabela de transações e pela busca. */
export function queryTransactions(transactions, categories, q = {}) {
  const term = (q.search || '').trim().toLowerCase();
  const catName = new Map(categories.map((c) => [c.id, c.name.toLowerCase()]));
  let list = transactions.filter((t) => {
    if (q.type && q.type !== 'all' && t.type !== q.type) return false;
    if (q.status && q.status !== 'all' && t.status !== q.status) return false;
    if (q.categoryId && q.categoryId !== 'all' && t.categoryId !== q.categoryId) return false;
    if (q.from && t.date < q.from) return false;
    if (q.to && t.date > q.to) return false;
    if (term) {
      const hay = `${t.description} ${t.notes || ''} ${catName.get(t.categoryId) || ''}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });
  const key = q.sortKey || 'date';
  const dir = q.sortDir === 'asc' ? 1 : -1;
  const getters = {
    date: (t) => t.date,
    description: (t) => t.description.toLowerCase(),
    category: (t) => catName.get(t.categoryId) || '',
    type: (t) => t.type,
    amount: (t) => (t.type === 'expense' ? -t.amountCents : t.amountCents),
    status: (t) => t.status,
  };
  const get = getters[key] || getters.date;
  list = [...list].sort((a, b) => {
    const va = get(a);
    const vb = get(b);
    if (va < vb) return -1 * dir;
    if (va > vb) return 1 * dir;
    return (a.createdAt < b.createdAt ? -1 : 1) * dir;
  });
  return list;
}
