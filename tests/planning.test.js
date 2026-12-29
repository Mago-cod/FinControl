import { test, assert } from './harness.js';
import { emptyData, tx, OPTS, TODAY } from './fixtures.js';
import { addTransaction } from '../js/core/transactions.js';
import { addGoal, addContribution } from '../js/core/goals.js';
import { buildBackup, parseBackup, mergeData } from '../js/core/backup.js';
import {
  migrate, normalizeFinance, createDefaultFinance, createDefaultData, defaultKindFor, SCHEMA_VERSION,
} from '../js/core/schema.js';
import {
  addMonthsToDate, kindOf, setCategoryKind, incomeBase, expensesByKind, ruleStatus, monthlyNeeds, reservePlan, monthPlan, savedTotal,
  affordCheck, validateFinanceInput, applyFinance, needsFinanceSetup, findReserveGoal,
} from '../js/core/planning.js';

const O = OPTS; // hoje = 20/05/2026
const withFinance = (d, patch) => ({ ...d, settings: { ...d.settings, finance: { ...d.settings.finance, ...patch } } });
const add = (d, o) => addTransaction(d, tx(o), O).data;

/** Dados no formato da versão 1.2.0 (sem kind nas categorias e sem settings.finance). */
function legacyData() {
  const d = emptyData();
  d.categories = d.categories.map((c) => { const { kind, ...rest } = c; return rest; });
  delete d.settings.finance;
  return d;
}

test('Migração: categorias de despesa ganham classificação padrão; receitas não', () => {
  const d = createDefaultData(O.now);
  const kinds = Object.fromEntries(d.categories.filter((c) => c.type === 'expense').map((c) => [c.id, c.kind]));
  assert.deepEqual(kinds, { cat_food: 'need', cat_housing: 'need', cat_transport: 'need', cat_health: 'need', cat_education: 'need', cat_leisure: 'want', cat_subscriptions: 'want', cat_shopping: 'want', cat_bills: 'need', cat_expense_other: 'want' });
  assert.ok(d.categories.filter((c) => c.type === 'income').every((c) => !('kind' in c)));
  assert.equal(defaultKindFor('cat_minha_categoria'), 'want');
});

test('Migração: dados da 1.2.0 carregam sem perder nada e ganham os campos novos', () => {
  let d = legacyData();
  d = add(d, { description: 'Mercado do mês' }); d = add(d, { type: 'income', categoryId: 'cat_salary', description: 'Salário', amountCents: 500000 });
  const g = addGoal(d, { name: 'Viagem', targetCents: 100000 }, O); d = addContribution(g.data, g.goal.id, { amountCents: 5000, date: '2026-05-10', source: 'balance' }, O).data;
  d.categoryRules = [{ id: 'rul_1', key: 'PADARIA DOCE', type: 'expense', categoryId: 'cat_food', hits: 3 }];
  d.imports = [{ id: 'imp_1', at: '2026-05-01T10:00:00.000Z', fileName: 'x.csv', source: 'csv', bank: 'Nubank', kind: 'statement', count: 2, incomeCents: 0, expenseCents: 10 }];
  d.transactions[0].importId = 'imp_1'; d.transactions[0].importKey = 'abc#1';
  const before = JSON.parse(JSON.stringify(d));
  const m = migrate(JSON.parse(JSON.stringify(d)));
  assert.equal(m.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(m.transactions, before.transactions, 'transações intactas (inclusive campos de importação)');
  assert.deepEqual(m.goals, before.goals); assert.deepEqual(m.categoryRules, before.categoryRules); assert.deepEqual(m.imports, before.imports); assert.deepEqual(m.budgets, before.budgets);
  assert.deepEqual(m.settings.finance, createDefaultFinance());
  assert.equal(m.categories.find((c) => c.id === 'cat_food').kind, 'need'); assert.equal(m.categories.find((c) => c.id === 'cat_leisure').kind, 'want');
  assert.equal(m.settings.openingBalanceCents, before.settings.openingBalanceCents); assert.equal(m.settings.userName, before.settings.userName);
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(m))), m, 'idempotente');
});

test('Migração: classificação escolhida pelo usuário é preservada; valores inválidos voltam ao padrão', () => {
  const d = emptyData(); d.categories = d.categories.map((c) => (c.id === 'cat_leisure' ? { ...c, kind: 'need' } : c.id === 'cat_food' ? { ...c, kind: 'lixo' } : c));
  const m = migrate(d); assert.equal(m.categories.find((c) => c.id === 'cat_leisure').kind, 'need'); assert.equal(m.categories.find((c) => c.id === 'cat_food').kind, 'need');
  const custom = { id: 'cat_custom_1', name: 'Pets', type: 'expense', color: '#112233', system: false, archived: false }; d.categories.push(custom);
  assert.equal(migrate(d).categories.find((c) => c.id === 'cat_custom_1').kind, 'want');
});

test('Finanças: normalização de valores inválidos (nunca lança)', () => {
  assert.deepEqual(normalizeFinance(undefined), createDefaultFinance()); assert.deepEqual(normalizeFinance('texto'), createDefaultFinance());
  const f = normalizeFinance({ monthlyIncomeCents: -5, savedCents: 'abc', rule: { needs: 60, wants: 30, savings: 30 }, reserveMonths: 9, reserveHorizonMonths: 7, setupDismissed: 'sim' });
  assert.deepEqual(f, createDefaultFinance());
  const ok = normalizeFinance({ monthlyIncomeCents: 500000, savedCents: 120000, rule: { needs: 55, wants: 25, savings: 20 }, reserveMonths: 6, reserveHorizonMonths: 24, setupDismissed: true });
  assert.equal(ok.monthlyIncomeCents, 500000); assert.equal(ok.savedCents, 120000); assert.deepEqual(ok.rule, { needs: 55, wants: 25, savings: 20 }); assert.equal(ok.reserveMonths, 6); assert.equal(ok.reserveHorizonMonths, 24); assert.equal(ok.setupDismissed, true);
  assert.equal(normalizeFinance({ monthlyIncomeCents: 0 }).monthlyIncomeCents, null); assert.equal(normalizeFinance({ monthlyIncomeCents: 1.5 }).monthlyIncomeCents, null);
});

test('Backup: renda, guardado, percentuais e classificação sobrevivem ao ciclo exportar → importar', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 450000, savedCents: 90000, rule: { needs: 60, wants: 20, savings: 20 }, reserveMonths: 5, reserveHorizonMonths: 18 });
  d = setCategoryKind(d, 'cat_leisure', 'need').data; d = add(d);
  const p = parseBackup(JSON.stringify(buildBackup(d, O.now)));
  assert.ok(p.ok); assert.equal(p.invalidTotal, 0); assert.deepEqual(p.data.settings.finance, d.settings.finance);
  assert.equal(p.data.categories.find((c) => c.id === 'cat_leisure').kind, 'need'); assert.ok(!('kind' in p.data.categories.find((c) => c.id === 'cat_salary')));
});

test('Backup antigo (1.2.0) e backup malicioso: padrões aplicados, valores perigosos descartados', () => {
  const old = buildBackup(legacyData(), O.now); const p = parseBackup(JSON.stringify(old));
  assert.ok(p.ok); assert.deepEqual(p.data.settings.finance, createDefaultFinance()); assert.equal(p.data.categories.find((c) => c.id === 'cat_bills').kind, 'need');
  const evil = buildBackup(emptyData(), O.now); evil.data.settings.finance = { monthlyIncomeCents: '<script>', savedCents: 1e30, rule: { needs: 1000, wants: -1, savings: 'x' }, reserveMonths: '6; drop', reserveHorizonMonths: null, setupDismissed: {} };
  evil.data.categories[5].kind = '<img src=x>';
  const pe = parseBackup(JSON.stringify(evil)); assert.ok(pe.ok); assert.deepEqual(pe.data.settings.finance, createDefaultFinance()); assert.ok(['need', 'want'].includes(pe.data.categories[5].kind));
});

test('Backup: campos de importação, regras e histórico continuam sendo preservados (compatibilidade com a 1.2.0)', () => {
  let d = add(emptyData()); d.transactions[0] = { ...d.transactions[0], importId: 'imp_9', importKey: 'k#1', externalId: 'ofx:abc:1' };
  d.categoryRules = [{ id: 'rul_9', key: 'LOJA XYZ', type: 'expense', categoryId: 'cat_shopping', hits: 2, createdAt: null, updatedAt: null }];
  d.imports = [{ id: 'imp_9', at: '2026-05-01T10:00:00.000Z', fileName: 'e.ofx', source: 'ofx', bank: 'Inter', kind: 'statement', count: 1, incomeCents: 0, expenseCents: 10000 }];
  const p = parseBackup(JSON.stringify(buildBackup(d, O.now)));
  assert.equal(p.data.transactions[0].importKey, 'k#1'); assert.equal(p.data.transactions[0].externalId, 'ofx:abc:1'); assert.equal(p.data.categoryRules[0].key, 'LOJA XYZ'); assert.equal(p.data.imports[0].bank, 'Inter');
  const m = mergeData(d, p.data); assert.equal(m.data.transactions.length, 1, 'mesclar o mesmo backup não duplica');
});

test('Mesclagem: mantém a classificação e as configurações atuais; traz categorias novas com a classificação do backup', () => {
  const cur = setCategoryKind(withFinance(emptyData(), { monthlyIncomeCents: 100000 }), 'cat_food', 'want').data;
  const inc = emptyData(); inc.categories.push({ id: 'cat_pets', name: 'Pets', type: 'expense', color: '#123456', system: false, archived: false, kind: 'need' });
  const m = mergeData(cur, parseBackup(JSON.stringify(buildBackup(inc, O.now))).data);
  assert.equal(m.data.categories.find((c) => c.id === 'cat_food').kind, 'want'); assert.equal(m.data.categories.find((c) => c.id === 'cat_pets').kind, 'need'); assert.equal(m.data.settings.finance.monthlyIncomeCents, 100000);
});

test('Classificação: kindOf e setCategoryKind', () => {
  const d = emptyData(); assert.equal(kindOf(d, 'cat_housing'), 'need'); assert.equal(kindOf(d, 'cat_leisure'), 'want'); assert.equal(kindOf(d, 'nao-existe'), 'want');
  const r = setCategoryKind(d, 'cat_leisure', 'need'); assert.equal(kindOf(r.data, 'cat_leisure'), 'need'); assert.equal(kindOf(d, 'cat_leisure'), 'want', 'sem mutação');
  assert.throws(() => setCategoryKind(d, 'cat_salary', 'need'), /despesa/); assert.throws(() => setCategoryKind(d, 'cat_food', 'xyz'), /inválida/);
  const noKind = { ...d, categories: d.categories.map((c) => (c.id === 'cat_food' ? { ...c, kind: undefined } : c)) }; assert.equal(kindOf(noKind, 'cat_food'), 'need');
});

test('Datas: somar meses ajusta o dia ao fim do mês', () => {
  assert.equal(addMonthsToDate('2026-01-31', 1), '2026-02-28'); assert.equal(addMonthsToDate('2024-01-31', 1), '2024-02-29'); assert.equal(addMonthsToDate('2026-05-20', 12), '2027-05-20'); assert.equal(addMonthsToDate('2026-12-15', 1), '2027-01-15');
});

test('Entrada do mês: renda informada tem prioridade; senão, receitas do mês; senão, nada', () => {
  let d = emptyData(); assert.deepEqual(incomeBase(d, '2026-05'), { cents: 0, source: 'none' });
  d = add(d, { type: 'income', categoryId: 'cat_salary', description: 'Salário', amountCents: 400000 }); d = add(d, { type: 'income', categoryId: 'cat_freelance', description: 'Freela', amountCents: 50000, status: 'pending', date: '2026-05-28' });
  assert.deepEqual(incomeBase(d, '2026-05'), { cents: 450000, source: 'month' }, 'recebidas + previstas');
  assert.deepEqual(incomeBase(withFinance(d, { monthlyIncomeCents: 500000 }), '2026-05'), { cents: 500000, source: 'settings' });
  assert.equal(incomeBase(d, '2026-04').source, 'none');
});

test('Semáforo 50/30/20: alvos, níveis e pendentes contam como comprometidos', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 500000 });
  d = add(d, { categoryId: 'cat_housing', description: 'Aluguel', amountCents: 150000 }); d = add(d, { categoryId: 'cat_food', description: 'Mercado', amountCents: 80000 });
  d = add(d, { categoryId: 'cat_bills', description: 'Luz', amountCents: 20000, status: 'pending', date: '2026-05-25' });
  d = add(d, { categoryId: 'cat_leisure', description: 'Cinema', amountCents: 60000 }); d = add(d, { categoryId: 'cat_shopping', description: 'Roupas', amountCents: 80000 });
  const s = ruleStatus(d, '2026-05');
  assert.ok(s.ready); assert.equal(s.needs.targetCents, 250000); assert.equal(s.wants.targetCents, 150000); assert.equal(s.savings.targetCents, 100000);
  assert.equal(s.needs.actualCents, 250000); assert.equal(s.needs.paidCents, 230000); assert.equal(s.needs.pendingCents, 20000); assert.equal(s.needs.level, 'ok', 'exatamente no alvo');
  assert.equal(s.wants.actualCents, 140000); assert.equal(s.wants.level, 'ok'); assert.equal(s.savings.actualCents, 500000 - 250000 - 140000); assert.equal(s.savings.level, 'ok');
  d = add(d, { categoryId: 'cat_leisure', description: 'Viagem', amountCents: 30000 }); // desejos 170.000 = 113% do alvo
  assert.equal(ruleStatus(d, '2026-05').wants.level, 'warn');
  d = add(d, { categoryId: 'cat_leisure', description: 'Show', amountCents: 30000 }); // 200.000 = 133%
  const s3 = ruleStatus(d, '2026-05'); assert.equal(s3.wants.level, 'over'); assert.equal(s3.savings.actualCents, 50000); assert.equal(s3.savings.level, 'warn', 'metade do alvo');
  d = add(d, { categoryId: 'cat_shopping', description: 'Eletrônico', amountCents: 100000 }); assert.equal(ruleStatus(d, '2026-05').savings.level, 'over');
});

test('Semáforo: percentuais editados mudam os alvos; sem renda não há semáforo; despesa em outro mês não conta', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 400000, rule: { needs: 60, wants: 20, savings: 20 } });
  assert.equal(ruleStatus(d, '2026-05').needs.targetCents, 240000); assert.equal(ruleStatus(d, '2026-05').wants.targetCents, 80000);
  assert.ok(!ruleStatus(emptyData(), '2026-05').ready);
  d = add(d, { date: '2026-04-10', amountCents: 999999 }); assert.equal(ruleStatus(d, '2026-05').needs.actualCents, 0);
  assert.deepEqual(expensesByKind(emptyData(), '2026-05'), { needs: 0, wants: 0, needsPaid: 0, wantsPaid: 0, needsPending: 0, wantsPending: 0, total: 0 });
});

test('Semáforo: reclassificar uma categoria move o gasto entre necessidade e desejo', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 500000 }); d = add(d, { categoryId: 'cat_leisure', description: 'Cinema', amountCents: 30000 });
  assert.equal(ruleStatus(d, '2026-05').wants.actualCents, 30000); d = setCategoryKind(d, 'cat_leisure', 'need').data;
  assert.equal(ruleStatus(d, '2026-05').needs.actualCents, 30000); assert.equal(ruleStatus(d, '2026-05').wants.actualCents, 0);
});

test('Reserva: necessidades mensais por histórico, mês atual, estimativa pela regra ou nenhuma', () => {
  let d = emptyData(); assert.equal(monthlyNeeds(d, '2026-05').basis, 'none');
  assert.deepEqual(monthlyNeeds(withFinance(d, { monthlyIncomeCents: 500000 }), '2026-05'), { cents: 250000, basis: 'rule', months: 0 });
  d = add(d, { date: '2026-05-05', amountCents: 200000, categoryId: 'cat_housing' }); assert.deepEqual(monthlyNeeds(d, '2026-05'), { cents: 200000, basis: 'month', months: 1 });
  d = add(d, { date: '2026-04-05', amountCents: 300000, categoryId: 'cat_housing' }); d = add(d, { date: '2026-03-05', amountCents: 100000, categoryId: 'cat_food' }); d = add(d, { date: '2026-04-06', amountCents: 999900, categoryId: 'cat_leisure' });
  assert.deepEqual(monthlyNeeds(d, '2026-05'), { cents: 200000, basis: 'history', months: 2 }, 'média de abril e março; desejos não entram');
});

test('Reserva de emergência: alvo, faltante, sugestão mensal e prazo', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 500000, savedCents: 300000, reserveMonths: 6, reserveHorizonMonths: 12 });
  const p = reservePlan(d, { monthKey: '2026-05', today: TODAY });
  assert.ok(p.ready); assert.equal(p.needs.cents, 250000); assert.equal(p.targetCents, 1500000); assert.equal(p.currentCents, 300000); assert.equal(p.remainingCents, 1200000);
  assert.equal(p.deadline, '2027-05-20'); assert.equal(p.monthsLeft, 13); assert.equal(p.monthlyCents, Math.ceil(1200000 / 13)); assert.equal(p.pct, 20); assert.ok(!p.reached); assert.equal(p.goal, null);
  assert.equal(p.fitsSavings, Math.ceil(1200000 / 13) <= 100000, '92.308 cabe nos 20% da renda (100.000)'); assert.equal(p.incomeSharePct, Math.round((p.monthlyCents / 500000) * 1000) / 10);
  const small = reservePlan(withFinance(d, { reserveMonths: 3 }), { monthKey: '2026-05', today: TODAY }); assert.equal(small.targetCents, 750000);
  assert.ok(!reservePlan(emptyData(), { monthKey: '2026-05', today: TODAY }).ready);
});

test('Reserva: meta de emergência soma ao guardado, usa o prazo da meta e sinaliza valor desatualizado', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 500000, savedCents: 100000, reserveMonths: 3 });
  const r = addGoal(d, { name: 'Reserva de emergência', targetCents: 500000, deadline: '2026-11-30', kind: 'emergency' }, O); d = r.data;
  d = addContribution(d, r.goal.id, { amountCents: 50000, date: '2026-05-10', source: 'external' }, O).data;
  const p = reservePlan(d, { monthKey: '2026-05', today: TODAY });
  assert.equal(p.goalCents, 50000); assert.equal(p.currentCents, 150000); assert.equal(p.targetCents, 750000); assert.ok(p.goalOutdated); assert.ok(p.deadlineFromGoal); assert.equal(p.deadline, '2026-11-30'); assert.equal(p.monthsLeft, 7);
  assert.equal(p.monthlyCents, Math.ceil(600000 / 7)); assert.equal(findReserveGoal(d).id, r.goal.id);
  const done = reservePlan(withFinance(d, { savedCents: 800000 }), { monthKey: '2026-05', today: TODAY }); assert.ok(done.reached); assert.equal(done.monthlyCents, 0); assert.equal(done.remainingCents, 0); assert.equal(done.pct, 100);
  const late = reservePlan(withFinance(emptyData(), { monthlyIncomeCents: 500000 }), { monthKey: '2026-05', today: '2028-01-01' }); assert.ok(late.ready);
});

test('Reserva: prazo vencido pede o faltante inteiro', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 500000 }); const r = addGoal(d, { name: 'Reserva', targetCents: 750000, deadline: '2026-01-31', kind: 'emergency' }, O); d = r.data;
  const p = reservePlan(d, { monthKey: '2026-05', today: TODAY }); assert.ok(p.overdue); assert.equal(p.monthsLeft, 1); assert.equal(p.monthlyCents, p.remainingCents);
});

test('Plano do mês: contas, falta pagar × atrasados, meta do mês e sobra', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 500000 });
  d = add(d, { description: 'Aluguel', amountCents: 150000, date: '2026-05-05', categoryId: 'cat_housing' });
  d = add(d, { description: 'Internet', amountCents: 10000, status: 'pending', date: '2026-05-15', categoryId: 'cat_bills' }); // atrasada (antes de 20/05)
  d = add(d, { description: 'Luz', amountCents: 20000, status: 'pending', date: '2026-05-25', categoryId: 'cat_bills' });
  d = add(d, { description: 'Cartão', amountCents: 40000, status: 'pending', date: '2026-05-20', categoryId: 'cat_bills' }); // vence hoje: falta pagar
  d = add(d, { description: 'Antiga', amountCents: 7000, status: 'pending', date: '2026-03-10', categoryId: 'cat_bills' }); // atrasada de outro mês
  const m = monthPlan(d, '2026-05', { today: TODAY });
  assert.equal(m.income, 500000); assert.equal(m.paid, 150000); assert.equal(m.pending, 70000); assert.equal(m.bills, 220000);
  assert.equal(m.toPay, 60000); assert.equal(m.toPayCount, 2); assert.equal(m.overdue, 17000); assert.equal(m.overdueCount, 2);
  const reserve = reservePlan(d, { monthKey: '2026-05', today: TODAY }); assert.ok(reserve.ready); assert.equal(m.planned, reserve.monthlyCents); assert.equal(m.goalMonth, reserve.monthlyCents);
  assert.equal(m.sobra, 500000 - 220000 - m.goalMonth);
});

test('Plano do mês: meta do mês é o maior entre o planejado e o já guardado; reserva atingida não pesa', () => {
  let d = withFinance(emptyData(), { monthlyIncomeCents: 500000, savedCents: 9_000_000 });
  assert.equal(monthPlan(d, '2026-05', { today: TODAY }).planned, 0, 'reserva atingida');
  d = withFinance(emptyData(), { monthlyIncomeCents: 500000 });
  const g = addGoal(d, { name: 'Viagem', targetCents: 120000, deadline: '2026-07-31', kind: 'travel' }, O); d = g.data;
  const m1 = monthPlan(d, '2026-05', { today: TODAY }); const reserve = reservePlan(d, { monthKey: '2026-05', today: TODAY });
  assert.equal(m1.planned, reserve.monthlyCents + 40000, 'viagem: 120.000 em 3 meses');
  d = addContribution(d, g.goal.id, { amountCents: 900000 - 100000, date: '2026-05-10', source: 'balance' }, O).data;
  assert.equal(monthPlan(d, '2026-05', { today: TODAY }).goalMonth, 800000, 'já guardado supera o planejado');
});

test('Guardado total = informado + acumulado nas metas', () => {
  let d = withFinance(emptyData(), { savedCents: 100000 }); const g = addGoal(d, { name: 'Viagem', targetCents: 500000 }, O); d = addContribution(g.data, g.goal.id, { amountCents: 25000, date: '2026-05-10', source: 'balance' }, O).data;
  assert.equal(savedTotal(d), 125000); assert.equal(savedTotal(emptyData()), 0);
});

test('Cabe no bolso?: cálculo e vereditos', () => {
  const base = { incomeCents: 500000, billsCents: 300000, goalCents: 50000 };
  const fits = affordCheck({ ...base, purchaseCents: 50000 }); assert.ok(fits.ok); assert.equal(fits.beforeCents, 150000); assert.equal(fits.afterCents, 100000); assert.equal(fits.verdict, 'fits');
  const tight = affordCheck({ ...base, purchaseCents: 110000 }); assert.equal(tight.afterCents, 40000); assert.equal(tight.verdict, 'tight', 'sobra < 10% da entrada (50.000)');
  assert.equal(affordCheck({ ...base, purchaseCents: 100000 }).afterCents, 50000); assert.equal(affordCheck({ ...base, purchaseCents: 100000 }).verdict, 'fits', 'exatamente 10%');
  const no = affordCheck({ ...base, purchaseCents: 200000 }); assert.equal(no.afterCents, -50000); assert.equal(no.verdict, 'no'); assert.equal(no.shortfallCents, 50000);
  assert.equal(affordCheck({ incomeCents: 0, billsCents: 0, goalCents: 0, purchaseCents: 100 }).verdict, 'unknown');
});

test('Cabe no bolso?: parcelas (arredondadas para cima), saldo e entradas inválidas', () => {
  const base = { incomeCents: 500000, billsCents: 300000, goalCents: 50000 };
  const p = affordCheck({ ...base, purchaseCents: 100001, installments: 3, balanceCents: 400000 });
  assert.equal(p.chargeCents, 33334); assert.equal(p.installments, 3); assert.equal(p.afterCents, 150000 - 33334); assert.equal(p.balanceAfterCents, 400000 - 33334);
  assert.equal(affordCheck({ ...base, purchaseCents: 1000, installments: 999 }).installments, 48); assert.equal(affordCheck({ ...base, purchaseCents: 1000, installments: 0 }).installments, 1);
  assert.equal(affordCheck({ ...base, purchaseCents: 1000 }).balanceAfterCents, null);
  assert.ok(!affordCheck({ ...base, purchaseCents: 0 }).ok); assert.ok(!affordCheck({ ...base, purchaseCents: -5 }).ok); assert.ok(!affordCheck({ ...base, purchaseCents: 1.5 }).ok); assert.ok(!affordCheck({ ...base, incomeCents: -1, purchaseCents: 10 }).ok);
});

test('Formulário de renda e reserva: validação e conversão', () => {
  const ok = validateFinanceInput({ income: '5.000,00', saved: '1.200,50', needs: '50', wants: '30', savings: '20', reserveMonths: '6', horizon: '24' });
  assert.ok(ok.ok); assert.equal(ok.value.monthlyIncomeCents, 500000); assert.equal(ok.value.savedCents, 120050); assert.deepEqual(ok.value.rule, { needs: 50, wants: 30, savings: 20 }); assert.equal(ok.value.reserveMonths, 6); assert.equal(ok.value.reserveHorizonMonths, 24);
  const blank = validateFinanceInput({ income: '', saved: '  ', needs: '50', wants: '30', savings: '20', reserveMonths: '3', horizon: '12' }); assert.ok(blank.ok); assert.equal(blank.value.monthlyIncomeCents, null); assert.equal(blank.value.savedCents, 0);
  const bad = validateFinanceInput({ income: 'abc', saved: '-5', needs: '60', wants: '30', savings: '20', reserveMonths: '9', horizon: '7' });
  assert.ok(!bad.ok); assert.ok(bad.errors.income && bad.errors.saved && bad.errors.savings && bad.errors.reserveMonths && bad.errors.horizon); assert.ok(/somar 100/.test(bad.errors.savings));
  assert.ok(!validateFinanceInput({ income: '', saved: '', needs: '', wants: '30', savings: '70', reserveMonths: '3', horizon: '12' }).ok);
  assert.ok(!validateFinanceInput({ income: '', saved: '', needs: '50.5', wants: '29.5', savings: '20', reserveMonths: '3', horizon: '12' }).ok, 'só inteiros');
  assert.equal(validateFinanceInput({ income: '0', saved: '', needs: '50', wants: '30', savings: '20', reserveMonths: '3', horizon: '12' }).value.monthlyIncomeCents, null);
});

test('Aplicar finanças: não altera o original e convite de configuração', () => {
  const d = emptyData(); assert.ok(needsFinanceSetup(d));
  const v = validateFinanceInput({ income: '3.000,00', saved: '', needs: '50', wants: '30', savings: '20', reserveMonths: '4', horizon: '12' }).value;
  const n = applyFinance(d, v); assert.equal(n.settings.finance.monthlyIncomeCents, 300000); assert.equal(d.settings.finance.monthlyIncomeCents, null); assert.equal(n.settings.finance.reserveMonths, 4); assert.ok(!needsFinanceSetup(n));
  assert.ok(!needsFinanceSetup(withFinance(d, { setupDismissed: true }))); assert.ok(!needsFinanceSetup(withFinance(d, { savedCents: 1 })));
});

test('Compatibilidade: dados antigos continuam calculando saldo e aceitando lançamentos depois da migração', () => {
  const m = migrate(JSON.parse(JSON.stringify(legacyData()))); const r = addTransaction(m, tx(), O); assert.equal(r.data.transactions.length, 1);
  const s = ruleStatus(r.data, '2026-05'); assert.ok(!s.ready); assert.equal(s.needs.actualCents, 10000);
});
