/**
 * Motor de insights baseado em REGRAS DETERMINÍSTICAS (não é inteligência artificial).
 * Cada insight informa: tipo (fato, alerta, sugestão, conquista), período
 * analisado e a origem do cálculo. Regras só disparam com dados suficientes.
 */
import { formatCents, formatPercent } from './money.js';
import { addMonths, formatMonthLabel, todayISO, formatDateBR, monthRange } from './dates.js';
import { monthSummary, compareMonths, budgetsForMonth, goalProgress, upcomingDues, categoryBreakdown, BUDGET_LEVEL_LABEL } from './finance.js';

export const INSIGHT_KINDS = {
  alert: 'Alerta',
  fact: 'Fato',
  positive: 'Conquista',
  suggestion: 'Sugestão',
};

const MIN_CATEGORY_BASE = 5000; // R$ 50,00 – evita variações percentuais sobre valores irrisórios
const CHANGE_THRESHOLD = 15; // %

export function generateInsights(data, monthKey, { today = todayISO() } = {}) {
  const insights = [];
  const period = formatMonthLabel(monthKey);
  const prevKey = addMonths(monthKey, -1);
  const prevPeriod = formatMonthLabel(prevKey);
  const s = monthSummary(data, monthKey);
  const push = (i) => insights.push({ period, ...i });

  if (s.count === 0) {
    return [{
      id: 'no-data', kind: 'fact', period,
      title: 'Ainda não há dados suficientes',
      text: `Não há transações registradas em ${period}. Os insights aparecem conforme você registra receitas e despesas.`,
      source: 'Contagem de transações do mês selecionado.',
    }];
  }

  // 1. Proporção despesas/receitas (realizado)
  if (s.incomeRealized > 0 && s.expenseRealized > 0) {
    const ratio = (s.expenseRealized / s.incomeRealized) * 100;
    push({
      id: 'expense-ratio',
      kind: ratio >= 80 ? 'alert' : 'fact',
      title: 'Despesas em relação às receitas',
      text: `Suas despesas representam ${formatPercent(ratio)} das receitas do mês.`,
      source: `Despesas realizadas (${formatCents(s.expenseRealized)}) ÷ receitas realizadas (${formatCents(s.incomeRealized)}).`,
    });
  } else if (s.incomeRealized === 0 && s.expenseRealized > 0) {
    push({
      id: 'no-income',
      kind: 'alert',
      title: 'Despesas sem receitas registradas',
      text: `Há ${formatCents(s.expenseRealized)} em despesas realizadas e nenhuma receita realizada no mês.`,
      source: 'Soma das transações realizadas do mês, por tipo.',
    });
  }

  // 2. Resultado vs mês anterior (só compara se o mês anterior tem dados realizados)
  const cmp = compareMonths(data, monthKey);
  const prevRealized = cmp.previous.incomeRealized + cmp.previous.expenseRealized;
  if (prevRealized > 0) {
    const diff = cmp.resultDiff;
    if (diff !== 0) {
      push({
        id: 'result-trend',
        kind: diff > 0 ? 'positive' : 'alert',
        title: diff > 0 ? 'Resultado melhor que o mês anterior' : 'Resultado pior que o mês anterior',
        text: `Seu resultado financeiro ${diff > 0 ? 'melhorou' : 'piorou'} ${formatCents(Math.abs(diff))} em comparação a ${prevPeriod}.`,
        source: `Resultado realizado: ${formatCents(cmp.current.resultRealized)} (${period}) vs ${formatCents(cmp.previous.resultRealized)} (${prevPeriod}).`,
      });
    }

    // 3. Variação por categoria
    const changes = cmp.categories
      .filter((c) => c.previous >= MIN_CATEGORY_BASE && c.deltaPct !== null && Math.abs(c.deltaPct) >= CHANGE_THRESHOLD)
      .sort((a, b) => Math.abs(b.current - b.previous) - Math.abs(a.current - a.previous))
      .slice(0, 3);
    for (const c of changes) {
      const up = c.deltaPct > 0;
      push({
        id: `cat-change-${c.categoryId}`,
        kind: up ? 'alert' : 'positive',
        title: `${c.name}: ${up ? 'aumento' : 'redução'} de gastos`,
        text: `Seus gastos com ${c.name.toLowerCase()} ${up ? 'aumentaram' : 'diminuíram'} ${formatPercent(Math.abs(c.deltaPct))} em relação ao mês anterior.`,
        source: `${formatCents(c.current)} em ${period} vs ${formatCents(c.previous)} em ${prevPeriod} (despesas realizadas).`,
      });
    }
  } else {
    push({
      id: 'no-previous',
      kind: 'fact',
      title: 'Sem comparação com o mês anterior',
      text: `Não há transações realizadas em ${prevPeriod}, por isso não comparamos a evolução mensal.`,
      source: 'Soma das transações realizadas do mês anterior.',
    });
  }

  // 4. Orçamentos
  for (const { budget, category, status } of budgetsForMonth(data, monthKey)) {
    if (status.level === 'ok') continue;
    push({
      id: `budget-${budget.id}`,
      kind: 'alert',
      title: `${category?.name ?? 'Orçamento'}: ${BUDGET_LEVEL_LABEL[status.level].toLowerCase()}`,
      text: `Você utilizou ${formatPercent(status.pct)} do orçamento de ${(category?.name ?? '').toLowerCase()}.`,
      source: `Despesas realizadas da categoria (${formatCents(status.spent)}) ÷ limite (${formatCents(budget.limitCents)}).`,
    });
  }

  // 5. Maior categoria
  const cats = categoryBreakdown(data, { ...monthRange(monthKey), type: 'expense' });
  if (cats.length >= 2 && cats[0].pct >= 40) {
    push({
      id: 'top-category',
      kind: 'fact',
      title: 'Categoria predominante',
      text: `${cats[0].name} concentra ${formatPercent(cats[0].pct)} das despesas do mês.`,
      source: `${formatCents(cats[0].cents)} de despesas realizadas em ${cats[0].name}, sobre o total do mês.`,
    });
  }

  // 6. Assinaturas
  const subs = cats.find((c) => c.categoryId === 'cat_subscriptions');
  if (subs && subs.cents > 0) {
    push({
      id: 'subscriptions',
      kind: 'fact',
      title: 'Gastos com assinaturas',
      text: `Assinaturas somaram ${formatCents(subs.cents)} no mês (${formatPercent(subs.pct)} das despesas).`,
      source: 'Despesas realizadas na categoria Assinaturas.',
    });
  }

  // 7. Taxa de economia + sugestão genérica (não é recomendação de investimento)
  if (s.incomeRealized > 0) {
    const rate = ((s.incomeRealized - s.expenseRealized) / s.incomeRealized) * 100;
    if (rate >= 20) {
      push({
        id: 'savings-good', kind: 'positive', title: 'Boa margem no mês',
        text: `Sobrou ${formatPercent(rate)} das receitas realizadas após as despesas.`,
        source: '(Receitas realizadas − despesas realizadas) ÷ receitas realizadas.',
      });
    } else if (rate < 10) {
      push({
        id: 'savings-low', kind: 'suggestion', title: 'Margem apertada',
        text: 'A sobra do mês está abaixo de 10% das receitas. Revisar as maiores categorias de gasto pode ajudar a recuperar margem.',
        source: `Sobra calculada: ${formatPercent(rate)} das receitas realizadas.`,
      });
    }
  }

  // 8. Contas vencidas
  const overdue = upcomingDues(data, { today, daysAhead: -1 });
  if (overdue.length) {
    const total = overdue.reduce((sum, d) => sum + d.tx.amountCents, 0);
    push({
      id: 'overdue', kind: 'alert', period: `até ${formatDateBR(today)}`,
      title: 'Contas pendentes com data vencida',
      text: `${overdue.length} despesa(s) pendente(s) com data anterior a hoje, somando ${formatCents(total)}. Marque como paga ou ajuste a data.`,
      source: 'Despesas com status pendente e data anterior à data atual.',
    });
  }

  // 9. Metas
  for (const g of data.goals.filter((x) => x.status === 'active')) {
    const p = goalProgress(g, today);
    if (p.reached) {
      push({ id: `goal-reached-${g.id}`, kind: 'positive', period: 'situação atual', title: `Meta atingida: ${g.name}`, text: `Você alcançou ${formatCents(p.accumulated)} de ${formatCents(g.targetCents)}. Considere marcar a meta como concluída.`, source: 'Soma das contribuições da meta ÷ valor desejado.' });
    } else if (p.pct >= 80) {
      push({ id: `goal-near-${g.id}`, kind: 'positive', period: 'situação atual', title: `Perto da meta: ${g.name}`, text: `Você está próximo de atingir sua meta: ${formatPercent(p.pct)} concluído, faltam ${formatCents(p.remaining)}.`, source: 'Soma das contribuições da meta ÷ valor desejado.' });
    } else if (p.overdue) {
      push({ id: `goal-overdue-${g.id}`, kind: 'alert', period: 'situação atual', title: `Prazo vencido: ${g.name}`, text: `O prazo terminou em ${formatDateBR(g.deadline)} e faltam ${formatCents(p.remaining)}. Avalie ajustar o prazo ou o valor.`, source: 'Comparação entre prazo da meta e data atual.' });
    } else if (p.monthlyNeeded) {
      push({ id: `goal-pace-${g.id}`, kind: 'suggestion', period: 'situação atual', title: `Ritmo para ${g.name}`, text: `Para cumprir o prazo, seriam necessários cerca de ${formatCents(p.monthlyNeeded)} por mês ${p.monthsLeft === 1 ? 'até o fim deste mês' : `nos próximos ${p.monthsLeft} meses`}.`, source: `Valor restante (${formatCents(p.remaining)}) ÷ meses até o prazo.` });
    }
  }

  const order = { alert: 0, positive: 1, fact: 2, suggestion: 3 };
  return insights.sort((a, b) => order[a.kind] - order[b.kind]);
}
