/**
 * Modelo de dados versionado do FinControl.
 * Toda mudança estrutural QUE QUEBRE a leitura de dados antigos deve incrementar
 * SCHEMA_VERSION e adicionar uma migração em MIGRATIONS.
 *
 * Mudanças apenas ADITIVAS (novos campos/listas opcionais) não exigem nova versão:
 * migrate() preenche os padrões. Foi assim com `categoryRules` e `imports` (v1.2.0),
 * o que mantém a compatibilidade nos dois sentidos (versões antigas ignoram esses campos).
 */
import { uid } from './ids.js';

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
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, system: true, archived: false })),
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
  // Garante que campos novos de configuração existam (compatibilidade progressiva)
  const defaults = createDefaultSettings();
  const backup = { ...defaults.backup, ...(current.settings?.backup || {}) };
  if (!BACKUP_REMINDER_OPTIONS.includes(backup.reminderDays)) backup.reminderDays = defaults.backup.reminderDays;
  current.settings = {
    ...defaults,
    ...(current.settings || {}),
    alertThresholds: { ...defaults.alertThresholds, ...(current.settings?.alertThresholds || {}) },
    notifications: { ...defaults.notifications, ...(current.settings?.notifications || {}) },
    backup,
  };
  for (const key of DATA_LISTS) {
    if (!Array.isArray(current[key])) current[key] = [];
  }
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
