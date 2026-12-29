/**
 * Modelo de dados versionado do FinControl.
 * Toda mudança estrutural QUE QUEBRE a leitura de dados antigos deve incrementar
 * SCHEMA_VERSION e adicionar uma migração em MIGRATIONS.
 *
 * Mudanças apenas ADITIVAS (novos campos/listas opcionais) não exigem nova versão:
 * migrate() preenche os padrões. Foi assim com `categoryRules` e `imports` (v1.2.0) e com
 * `category.kind` e `settings.finance` (v1.3.0). Vantagem: dados e backups antigos carregam
 * normalmente e é possível voltar a uma versão anterior do app sem perder nada
 * (as versões antigas simplesmente ignoram os campos novos).
 */
import { uid } from './ids.js';
import { MAX_CENTS } from './money.js';

export const SCHEMA_VERSION = 1;
export const APP_ID = 'FinControl';
export const BACKUP_FORMAT = 'fincontrol-backup';

export const TX_TYPES = ['income', 'expense'];
export const TX_STATUS = ['paid', 'pending'];

export const PAYMENT_METHODS = [
  { id: 'pix', label: 'Pix' },
  { id: 'cash', label: 'Dinheiro' },
  { id: 'debit', label: 'Cartão de débito' },
  { id: 'credit', label: 'Cartão de crédito' },
  { id: 'boleto', label: 'Boleto' },
  { id: 'transfer', label: 'Transferência' },
  { id: 'auto', label: 'Débito automático' },
  { id: 'other', label: 'Outro' },
];

export const FREQUENCIES = [
  { id: 'monthly', label: 'Mensal' },
  { id: 'weekly', label: 'Semanal' },
  { id: 'yearly', label: 'Anual' },
];

export const GOAL_STATUS = [
  { id: 'active', label: 'Em andamento' },
  { id: 'paused', label: 'Pausada' },
  { id: 'completed', label: 'Concluída' },
];

export const GOAL_KINDS = [
  { id: 'emergency', label: 'Reserva de emergência' },
  { id: 'travel', label: 'Viagem' },
  { id: 'equipment', label: 'Compra de equipamento' },
  { id: 'education', label: 'Investimento em estudos' },
  { id: 'vehicle', label: 'Compra de veículo' },
  { id: 'custom', label: 'Objetivo personalizado' },
];

export const CATEGORY_COLORS = [
  '#435B4A', '#A8B8A0', '#C98F75', '#D9B8B0', '#C6A66B', '#665548',
  '#7E9A86', '#B5735A', '#8C7B6B', '#B89A5E', '#5E7A68', '#A9827A',
];

/** Opções do lembrete de backup (dias). 0 = desativado. */
export const BACKUP_REMINDER_OPTIONS = [0, 3, 7, 14, 30];

/** Listas guardadas em `data` que precisam existir (mesmo vazias). */
export const DATA_LISTS = ['categories', 'transactions', 'budgets', 'goals', 'recurrences', 'categoryRules', 'imports'];

/** Categorias padrão. Os IDs são estáveis para facilitar mesclagem de backups. */
export const DEFAULT_CATEGORIES = [
  { id: 'cat_salary', name: 'Salário', type: 'income', color: '#435B4A' },
  { id: 'cat_freelance', name: 'Trabalho freelancer', type: 'income', color: '#7E9A86' },
  { id: 'cat_yield', name: 'Rendimentos', type: 'income', color: '#C6A66B' },
  { id: 'cat_refund', name: 'Reembolsos', type: 'income', color: '#A8B8A0' },
  { id: 'cat_income_other', name: 'Outras receitas', type: 'income', color: '#8C7B6B' },
  { id: 'cat_food', name: 'Alimentação', type: 'expense', color: '#C98F75' },
  { id: 'cat_housing', name: 'Moradia', type: 'expense', color: '#665548' },
  { id: 'cat_transport', name: 'Transporte', type: 'expense', color: '#5E7A68' },
  { id: 'cat_health', name: 'Saúde', type: 'expense', color: '#A8B8A0' },
  { id: 'cat_education', name: 'Educação', type: 'expense', color: '#C6A66B' },
  { id: 'cat_leisure', name: 'Lazer', type: 'expense', color: '#D9B8B0' },
  { id: 'cat_subscriptions', name: 'Assinaturas', type: 'expense', color: '#B89A5E' },
  { id: 'cat_shopping', name: 'Compras', type: 'expense', color: '#B5735A' },
  { id: 'cat_bills', name: 'Contas', type: 'expense', color: '#435B4A' },
  { id: 'cat_expense_other', name: 'Outros gastos', type: 'expense', color: '#8C7B6B' },
];

/* ===================== Necessidade × desejo (v1.3.0) ===================== */

export const EXPENSE_KINDS = [
  { id: 'need', label: 'Necessidade' },
  { id: 'want', label: 'Desejo' },
];

/** Classificação inicial das categorias padrão. O usuário pode alterar. Categorias criadas por ele começam como "desejo". */
export const DEFAULT_EXPENSE_KIND = {
  cat_housing: 'need',
  cat_food: 'need',
  cat_transport: 'need',
  cat_health: 'need',
  cat_education: 'need',
  cat_bills: 'need',
  cat_leisure: 'want',
  cat_subscriptions: 'want',
  cat_shopping: 'want',
  cat_expense_other: 'want',
};

export function defaultKindFor(categoryId) {
  return DEFAULT_EXPENSE_KIND[categoryId] || 'want';
}

export const isExpenseKind = (v) => v === 'need' || v === 'want';

/* ===================== Renda, reserva e regra 50/30/20 (v1.3.0) ===================== */

export const RESERVE_MONTH_OPTIONS = [3, 4, 5, 6];
export const RESERVE_HORIZON_OPTIONS = [6, 12, 18, 24, 36];
export const DEFAULT_RULE = { needs: 50, wants: 30, savings: 20 };

export function createDefaultFinance() {
  return {
    monthlyIncomeCents: null, // renda mensal informada (null = não informada)
    savedCents: 0, // quanto já havia guardado antes de usar o app (fora do saldo)
    rule: { ...DEFAULT_RULE }, // percentuais de referência (somam 100)
    reserveMonths: 3, // cobertura desejada da reserva de emergência (3 a 6 meses de necessidades)
    reserveHorizonMonths: 12, // prazo para montar a reserva, se ainda não houver meta com prazo
    setupDismissed: false, // o usuário escolheu "agora não" no convite para informar renda e reserva
  };
}

const validCents = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_CENTS;

/** Garante a forma correta de settings.finance. Valores inválidos voltam ao padrão (nunca lança). */
export function normalizeFinance(raw) {
  const d = createDefaultFinance();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw.rule && typeof raw.rule === 'object' ? raw.rule : {};
  const parts = [r.needs, r.wants, r.savings];
  const ruleOk = parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 100) && parts[0] + parts[1] + parts[2] === 100;
  return {
    monthlyIncomeCents: validCents(raw.monthlyIncomeCents) && raw.monthlyIncomeCents > 0 ? raw.monthlyIncomeCents : null,
    savedCents: validCents(raw.savedCents) ? raw.savedCents : 0,
    rule: ruleOk ? { needs: r.needs, wants: r.wants, savings: r.savings } : d.rule,
    reserveMonths: RESERVE_MONTH_OPTIONS.includes(raw.reserveMonths) ? raw.reserveMonths : d.reserveMonths,
    reserveHorizonMonths: RESERVE_HORIZON_OPTIONS.includes(raw.reserveHorizonMonths) ? raw.reserveHorizonMonths : d.reserveHorizonMonths,
    setupDismissed: raw.setupDismissed === true,
  };
}

export function createDefaultSettings() {
  return {
    userName: '',
    theme: 'auto', // 'light' | 'dark' | 'auto'
    currency: 'BRL',
    openingBalanceCents: 0,
    openingBalanceDate: null,
    alertThresholds: { attention: 70, near: 90 },
    notifications: { budgetAlerts: true, dueReminders: true, dueDaysAhead: 5 },
    backup: { reminderDays: 7 },
    finance: createDefaultFinance(),
    reduceMotion: false,
    compactNumbers: false,
    onboarded: false,
  };
}

export function createDefaultData(now = new Date()) {
  const iso = now.toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { id: uid('db'), createdAt: iso, updatedAt: iso },
    settings: createDefaultSettings(),
    categories: DEFAULT_CATEGORIES.map((c) => ({
      ...c,
      ...(c.type === 'expense' ? { kind: defaultKindFor(c.id) } : {}),
      system: true,
      archived: false,
    })),
    transactions: [],
    budgets: [],
    goals: [],
    recurrences: [],
    categoryRules: [], // regras aprendidas com as correções do usuário (importação)
    imports: [], // histórico de importações (permite desfazer um lote inteiro)
  };
}

/**
 * Migrações: cada função recebe dados da versão N e devolve dados da versão N+1.
 * Ex.: MIGRATIONS[1] = (data) => ({ ...data, schemaVersion: 2, novoCampo: [] })
 */
const MIGRATIONS = {};

/**
 * Leva dados de QUALQUER versão anterior (1.0 a 1.2) à forma atual, sem perder nada:
 * só ACRESCENTA o que falta (classificação das categorias de despesa, configurações de renda e reserva,
 * listas vazias). É idempotente: rodar de novo não altera o resultado.
 */
export function migrate(data) {
  if (!data || typeof data !== 'object') throw new Error('Dados ausentes ou corrompidos.');
  let current = data;
  let version = Number(current.schemaVersion) || 1;
  if (version > SCHEMA_VERSION) {
    throw new Error(`Os dados foram criados por uma versão mais nova do FinControl (esquema ${version}).`);
  }
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new Error(`Migração ausente para o esquema ${version}.`);
    current = step(current);
    version += 1;
  }
  const defaults = createDefaultSettings();
  const backup = { ...defaults.backup, ...(current.settings?.backup || {}) };
  if (!BACKUP_REMINDER_OPTIONS.includes(backup.reminderDays)) backup.reminderDays = defaults.backup.reminderDays;
  current.settings = {
    ...defaults,
    ...(current.settings || {}),
    alertThresholds: { ...defaults.alertThresholds, ...(current.settings?.alertThresholds || {}) },
    notifications: { ...defaults.notifications, ...(current.settings?.notifications || {}) },
    backup,
    finance: normalizeFinance(current.settings?.finance),
  };
  for (const key of DATA_LISTS) {
    if (!Array.isArray(current[key])) current[key] = [];
  }
  // v1.3.0: toda categoria de despesa tem uma classificação (necessidade ou desejo)
  current.categories = current.categories.map((c) => (
    c && c.type === 'expense' && !isExpenseKind(c.kind) ? { ...c, kind: defaultKindFor(c.id) } : c
  ));
  if (!current.meta || typeof current.meta !== 'object') current.meta = { id: uid('db'), createdAt: new Date().toISOString() };
  current.schemaVersion = SCHEMA_VERSION;
  return current;
}

export function paymentLabel(id) {
  return PAYMENT_METHODS.find((p) => p.id === id)?.label ?? 'Outro';
}

export function statusLabel(tx) {
  if (tx.status === 'paid') return tx.type === 'income' ? 'Recebido' : 'Pago';
  return tx.type === 'income' ? 'A receber' : 'Pendente';
}

export function typeLabel(type) {
  return type === 'income' ? 'Receita' : 'Despesa';
}
