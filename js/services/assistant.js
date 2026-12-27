/**
 * Ponto de extensão para um futuro assistente de IA (Fase 3).
 *
 * Nesta versão NÃO existe assistente: o provedor padrão informa
 * indisponibilidade. A integração futura deve acontecer por meio de um
 * backend ou função serverless que guarde as chaves de API no servidor.
 * NUNCA coloque chaves secretas no frontend.
 *
 * buildFinancialContext gera um resumo AGREGADO e sem descrições livres,
 * minimizando o envio de dados pessoais a serviços externos.
 */
import { monthSummary, categoryBreakdown, budgetsForMonth, balanceOverview } from '../core/finance.js';
import { monthRange } from '../core/dates.js';

export function buildFinancialContext(data, monthKey) {
  const s = monthSummary(data, monthKey);
  return {
    month: monthKey,
    currency: 'BRL',
    amountsInCents: true,
    balance: balanceOverview(data),
    summary: {
      incomeRealized: s.incomeRealized,
      expenseRealized: s.expenseRealized,
      incomePending: s.incomePending,
      expensePending: s.expensePending,
      committedPct: s.committedPct,
    },
    expenseByCategory: categoryBreakdown(data, { ...monthRange(monthKey), type: 'expense' }).map((c) => ({ category: c.name, cents: c.cents })),
    budgets: budgetsForMonth(data, monthKey).map((b) => ({ category: b.category?.name, limit: b.budget.limitCents, spent: b.status.spent })),
    goalsCount: data.goals.length,
  };
}

/** Contrato que um provedor futuro deve implementar. */
export class AssistantProvider {
  // eslint-disable-next-line class-methods-use-this, no-unused-vars
  async ask(question, context) {
    throw new Error('Not implemented');
  }

  // eslint-disable-next-line class-methods-use-this
  get available() {
    return false;
  }
}

export class UnavailableAssistantProvider extends AssistantProvider {
  // eslint-disable-next-line class-methods-use-this
  async ask() {
    return { ok: false, message: 'O assistente ainda não está disponível nesta versão.' };
  }
}

/*
 * Exemplo de provedor futuro (Fase 3) — chama SEU backend, nunca a API de IA diretamente:
 *
 * export class ServerlessAssistantProvider extends AssistantProvider {
 *   constructor(endpoint, getSessionToken) { super(); this.endpoint = endpoint; this.getSessionToken = getSessionToken; }
 *   get available() { return true; }
 *   async ask(question, context) {
 *     const res = await fetch(this.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await this.getSessionToken()}` }, body: JSON.stringify({ question, context }) });
 *     return res.json();
 *   }
 * }
 */
export const assistant = new UnavailableAssistantProvider();
