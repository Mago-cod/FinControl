/**
 * Exportação e importação de backups JSON.
 * A importação valida estrutura e cada registro antes de qualquer alteração.
 */
import { APP_ID, BACKUP_FORMAT, SCHEMA_VERSION, migrate, TX_TYPES, TX_STATUS } from './schema.js';
import { isValidISODate, isValidMonthKey } from './dates.js';
import { MAX_CENTS } from './money.js';
import { sanitizeText } from './validation.js';
import { txFingerprint } from './transactions.js';

export const MAX_BACKUP_BYTES = 10 * 1024 * 1024; // 10 MB

export function buildBackup(data, now = new Date()) {
  return {
    app: APP_ID,
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    data,
  };
}

export function backupFileName(now = new Date(), demo = false) {
  const p = (n) => String(n).padStart(2, '0');
  return `fincontrol-${demo ? 'demo-' : ''}backup-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;
const isCents = (v, allowNegative = false) => Number.isInteger(v) && Math.abs(v) <= MAX_CENTS && (allowNegative || v >= 0);

function cleanList(list, check, report, key) {
  report[key] = { valid: 0, invalid: 0 };
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const cleaned = item && typeof item === 'object' ? check(item) : null;
    if (!cleaned || seen.has(cleaned.id)) {
      report[key].invalid += 1;
      continue;
    }
    seen.add(cleaned.id);
    out.push(cleaned);
    report[key].valid += 1;
  }
  return out;
}

/** Lê e valida o texto de um arquivo de backup. Nunca lança exceção. */
export function parseBackup(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'O arquivo está vazio.' };
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, error: 'O arquivo é grande demais para um backup do FinControl.' };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'O arquivo não é um JSON válido.' };
  }
  if (!raw || typeof raw !== 'object' || raw.format !== BACKUP_FORMAT || !raw.data || typeof raw.data !== 'object') {
    return { ok: false, error: 'Este arquivo não é um backup do FinControl.' };
  }
  if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, error: 'Versão de backup não suportada por esta versão do aplicativo.' };
  }

  let d;
  try {
    d = migrate(JSON.parse(JSON.stringify(raw.data)));
  } catch (e) {
    return { ok: false, error: e.message };
  }

  const report = {};
  const categories = cleanList(d.categories, (c) => {
    if (!isId(c.id) || !TX_TYPES.includes(c.type)) return null;
    const name = sanitizeText(c.name, 40);
    if (!name) return null;
    return { id: c.id, name, type: c.type, color: /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : '#8C7B6B', system: !!c.system, archived: !!c.archived };
  }, report, 'categories');
  const catIds = new Map(categories.map((c) => [c.id, c.type]));

  const transactions = cleanList(d.transactions, (t) => {
    if (!isId(t.id) || !TX_TYPES.includes(t.type) || !isCents(t.amountCents) || t.amountCents === 0) return null;
    if (!isValidISODate(t.date) || catIds.get(t.categoryId) !== t.type) return null;
    const description = sanitizeText(t.description, 80);
    if (!description) return null;
    return {
      id: t.id, type: t.type, description, amountCents: t.amountCents, categoryId: t.categoryId, date: t.date,
      status: TX_STATUS.includes(t.status) ? t.status : 'paid',
      paymentMethod: typeof t.paymentMethod === 'string' ? t.paymentMethod.slice(0, 20) : 'other',
      notes: sanitizeText(t.notes, 500),
      recurrenceId: isId(t.recurrenceId) ? t.recurrenceId : null,
      recurrenceKey: typeof t.recurrenceKey === 'string' ? t.recurrenceKey.slice(0, 120) : null,
      paidAt: typeof t.paidAt === 'string' ? t.paidAt : null,
      createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
      updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : new Date().toISOString(),
    };
  }, report, 'transactions');

  const budgets = cleanList(d.budgets, (b) => {
    if (!isId(b.id) || catIds.get(b.categoryId) !== 'expense' || !isValidMonthKey(b.month) || !isCents(b.limitCents) || b.limitCents === 0) return null;
    return { id: b.id, categoryId: b.categoryId, month: b.month, limitCents: b.limitCents, createdAt: b.createdAt || null, updatedAt: b.updatedAt || null };
  }, report, 'budgets');

  const goals = cleanList(d.goals, (g) => {
    if (!isId(g.id) || !isCents(g.targetCents) || g.targetCents === 0) return null;
    const name = sanitizeText(g.name, 60);
    if (!name) return null;
    if (g.deadline && !isValidISODate(g.deadline)) return null;
    const contributions = Array.isArray(g.contributions)
      ? g.contributions.filter((c) => c && isId(c.id) && isCents(c.amountCents, true) && c.amountCents !== 0 && isValidISODate(c.date)).map((c) => ({
          id: c.id, amountCents: c.amountCents, date: c.date, source: c.source === 'external' ? 'external' : 'balance', note: sanitizeText(c.note, 120), createdAt: c.createdAt || null,
        }))
      : [];
    return {
      id: g.id, name, description: sanitizeText(g.description, 300), targetCents: g.targetCents, deadline: g.deadline || null,
      kind: typeof g.kind === 'string' ? g.kind : 'custom',
      status: ['active', 'paused', 'completed'].includes(g.status) ? g.status : 'active',
      contributions, createdAt: g.createdAt || null, updatedAt: g.updatedAt || null,
    };
  }, report, 'goals');

  const recurrences = cleanList(d.recurrences, (r) => {
    if (!isId(r.id) || !TX_TYPES.includes(r.type) || !isCents(r.amountCents) || r.amountCents === 0) return null;
    if (catIds.get(r.categoryId) !== r.type || !['monthly', 'weekly', 'yearly'].includes(r.frequency) || !isValidISODate(r.startDate)) return null;
    if (r.endDate && !isValidISODate(r.endDate)) return null;
    const description = sanitizeText(r.description, 80);
    if (!description) return null;
    return {
      id: r.id, type: r.type, description, amountCents: r.amountCents, categoryId: r.categoryId, frequency: r.frequency,
      startDate: r.startDate, endDate: r.endDate || null, paymentMethod: typeof r.paymentMethod === 'string' ? r.paymentMethod.slice(0, 20) : 'other',
      notes: sanitizeText(r.notes, 500), active: r.active !== false,
      skipped: Array.isArray(r.skipped) ? r.skipped.filter(isValidISODate) : [], createdAt: r.createdAt || null, updatedAt: r.updatedAt || null,
    };
  }, report, 'recurrences');

  const s = d.settings;
  const settings = {
    ...s,
    userName: sanitizeText(s.userName, 40),
    theme: ['light', 'dark', 'auto'].includes(s.theme) ? s.theme : 'auto',
    currency: 'BRL',
    openingBalanceCents: isCents(s.openingBalanceCents, true) ? s.openingBalanceCents : 0,
    openingBalanceDate: isValidISODate(s.openingBalanceDate) ? s.openingBalanceDate : null,
    onboarded: true,
  };

  const data = { schemaVersion: SCHEMA_VERSION, meta: { ...(d.meta || {}) }, settings, categories, transactions, budgets, goals, recurrences };
  const invalidTotal = Object.values(report).reduce((sum, r) => sum + r.invalid, 0);
  return { ok: true, data, report, invalidTotal, exportedAt: raw.exportedAt || null };
}

/**
 * Mescla um backup aos dados atuais sem duplicar registros.
 * - Mesmo ID: mantém o registro atual.
 * - Categoria com mesmo nome e tipo: reutiliza a categoria atual.
 * - Transação com mesma "impressão digital" (tipo, valor, data, descrição, categoria): ignorada.
 * - Orçamento da mesma categoria e mês: mantém o atual.
 * - Metas existentes recebem apenas contribuições com IDs novos.
 */
export function mergeData(current, incoming) {
  const stats = { added: { categories: 0, transactions: 0, budgets: 0, goals: 0, recurrences: 0, contributions: 0 }, skipped: 0 };
  const catMap = new Map();
  const categories = [...current.categories];
  for (const c of incoming.categories) {
    const byId = categories.find((x) => x.id === c.id);
    if (byId) { catMap.set(c.id, byId.id); continue; }
    const byName = categories.find((x) => x.type === c.type && x.name.toLowerCase() === c.name.toLowerCase());
    if (byName) { catMap.set(c.id, byName.id); continue; }
    categories.push(c);
    catMap.set(c.id, c.id);
    stats.added.categories += 1;
  }
  const mapCat = (id) => catMap.get(id) || id;

  const txIds = new Set(current.transactions.map((t) => t.id));
  const txFps = new Set(current.transactions.map(txFingerprint));
  const recKeys = new Set(current.transactions.filter((t) => t.recurrenceKey).map((t) => t.recurrenceKey));
  const transactions = [...current.transactions];
  for (const t0 of incoming.transactions) {
    const t = { ...t0, categoryId: mapCat(t0.categoryId) };
    const fp = txFingerprint(t);
    if (txIds.has(t.id) || txFps.has(fp) || (t.recurrenceKey && recKeys.has(t.recurrenceKey))) { stats.skipped += 1; continue; }
    txIds.add(t.id); txFps.add(fp);
    if (t.recurrenceKey) recKeys.add(t.recurrenceKey);
    transactions.push(t);
    stats.added.transactions += 1;
  }

  const budgets = [...current.budgets];
  for (const b0 of incoming.budgets) {
    const b = { ...b0, categoryId: mapCat(b0.categoryId) };
    if (budgets.some((x) => x.id === b.id || (x.categoryId === b.categoryId && x.month === b.month))) { stats.skipped += 1; continue; }
    budgets.push(b);
    stats.added.budgets += 1;
  }

  const goals = current.goals.map((g) => ({ ...g, contributions: [...g.contributions] }));
  for (const g of incoming.goals) {
    const existing = goals.find((x) => x.id === g.id);
    if (!existing) { goals.push(g); stats.added.goals += 1; continue; }
    for (const c of g.contributions) {
      if (existing.contributions.some((x) => x.id === c.id)) { stats.skipped += 1; continue; }
      existing.contributions.push(c);
      stats.added.contributions += 1;
    }
  }

  const recurrences = [...current.recurrences];
  for (const r0 of incoming.recurrences) {
    if (recurrences.some((x) => x.id === r0.id)) { stats.skipped += 1; continue; }
    recurrences.push({ ...r0, categoryId: mapCat(r0.categoryId) });
    stats.added.recurrences += 1;
  }

  return { data: { ...current, categories, transactions, budgets, goals, recurrences }, stats };
}
