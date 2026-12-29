import { test, assert } from './harness.js';
import { emptyData, OPTS } from './fixtures.js';
import { parseStatement } from '../js/core/import-parsers.js';
import {
  merchantKey, learnKey, descTokens, prettyDescription, suggestCategory, isInvoicePayment, guessPaymentMethod, buildReview, applyImport, undoImport,
  learnFromReview, propagateCategory, flipRowType, carryEdits, summarizeReview,
} from '../js/core/import-engine.js';
import { addTransaction, updateTransaction } from '../js/core/transactions.js';
import { buildBackup, parseBackup, mergeData } from '../js/core/backup.js';
import { totalBalance } from '../js/core/finance.js';

const NOW = new Date(2026, 11, 29, 10, 0, 0);
const TODAY = '2026-12-29';
const O = { now: NOW, today: TODAY };
const stmt = (csv, kind = 'auto') => parseStatement(csv, { fileName: 'x.csv', kind, now: NOW });
const review = (data, parsed, o = {}) => buildReview(data, parsed.rows, { kind: parsed.meta.kind, today: TODAY, ...o });
const FILE = 'Data;Descrição;Valor\n01/12/2026;COMPRA NO DEBITO PADARIA DOCE PAO;-12,50\n02/12/2026;UBER *TRIP;-23,00\n03/12/2026;PIX RECEBIDO FULANO DE TAL;100,00\n04/12/2026;NETFLIX.COM;-55,90\n';

test('Comerciante: chave estável sem ruído de "compra no débito", códigos e números', () => {
  assert.equal(merchantKey('COMPRA NO DEBITO PAO DE ACUCAR SAO PAULO BR'), 'PAO ACUCAR');
  assert.equal(merchantKey('PIX ENVIADO JOAO DA SILVA'), 'JOAO SILVA');
  assert.equal(merchantKey('IFOOD *RESTAURANTE 123456'), 'IFOOD RESTAURANTE');
  assert.equal(merchantKey('Uber *Trip 8821'), 'UBER TRIP');
  assert.equal(learnKey('PIX'), '', 'chaves genéricas não viram regra'); assert.equal(learnKey('SAQUE'), '');
  assert.deepEqual(descTokens('Compra no débito - Padaria Doce Pão'), ['PADARIA', 'DOCE', 'PAO']);
});

test('Descrição: títulos em MAIÚSCULAS ficam legíveis; textos mistos não mudam', () => {
  assert.equal(prettyDescription('COMPRA NO DEBITO PAO DE ACUCAR'), 'Compra no Debito Pao de Acucar');
  assert.equal(prettyDescription('Compra no débito'), 'Compra no débito'); assert.equal(prettyDescription(''), '');
});

test('Categorias sugeridas: dicionário embutido, termo mais específico vence e tipo respeitado', () => {
  const cats = emptyData().categories; const s = (d, t = 'expense', o = {}) => suggestCategory(d, t, { categories: cats, ...o });
  assert.equal(s('IFOOD *PIZZARIA X').categoryId, 'cat_food'); assert.equal(s('UBER *TRIP').categoryId, 'cat_transport'); assert.equal(s('UBER EATS BR').categoryId, 'cat_food');
  assert.equal(s('MERCADO LIVRE *PRODUTO').categoryId, 'cat_shopping', '"Mercado Livre" não é supermercado'); assert.equal(s('MERCADO PAGO').categoryId, 'cat_expense_other');
  assert.equal(s('Netflix.Com').categoryId, 'cat_subscriptions'); assert.equal(s('DROGARIA SAO PAULO').categoryId, 'cat_health'); assert.equal(s('ENEL DISTRIBUICAO').categoryId, 'cat_bills');
  assert.equal(s('SALARIO ACME LTDA', 'income').categoryId, 'cat_salary'); assert.equal(s('ESTORNO COMPRA', 'income').categoryId, 'cat_refund');
  assert.equal(s('NETFLIX', 'income').source, 'none', 'dicionário de despesa não vale para receita');
  const none = s('XYZ QWERTY'); assert.equal(none.source, 'none'); assert.equal(none.categoryId, 'cat_expense_other');
  assert.equal(s('Qualquer coisa', 'expense', { bankCategory: 'restaurante' }).categoryId, 'cat_food'); assert.equal(s('Qualquer coisa', 'expense', { bankCategory: 'restaurante' }).source, 'bank');
});

test('Categorias sugeridas: categoria arquivada ou apagada nunca é sugerida', () => {
  const cats = emptyData().categories.map((c) => (c.id === 'cat_food' ? { ...c, archived: true } : c));
  assert.ok(suggestCategory('IFOOD', 'expense', { categories: cats }).categoryId !== 'cat_food');
  const rules = [{ id: 'r1', key: 'PADARIA DOCE', type: 'expense', categoryId: 'cat_deleted', hits: 3 }];
  assert.ok(suggestCategory('Padaria Doce Pão', 'expense', { categories: emptyData().categories, rules }).source !== 'learned');
});

test('Categorias que APRENDEM: regra aprendida vence o dicionário e o mais específico vence', () => {
  const cats = emptyData().categories;
  const rules = [
    { id: 'a', key: 'IFOOD', type: 'expense', categoryId: 'cat_leisure', hits: 1, updatedAt: '2026-01-01' },
    { id: 'b', key: 'IFOOD RESTAURANTE', type: 'expense', categoryId: 'cat_housing', hits: 1, updatedAt: '2026-01-01' },
  ];
  const r1 = suggestCategory('IFOOD *RESTAURANTE 99', 'expense', { categories: cats, rules }); assert.equal(r1.categoryId, 'cat_housing'); assert.equal(r1.source, 'learned'); assert.equal(r1.ruleId, 'b');
  assert.equal(suggestCategory('IFOOD *LANCHES', 'expense', { categories: cats, rules }).categoryId, 'cat_leisure');
  assert.equal(suggestCategory('IFOOD', 'income', { categories: cats, rules }).source, 'none', 'regra de despesa não vale para receita');
});

test('Revisão: tipo pelo documento (extrato x fatura), explícito do banco e inversão', () => {
  const p = stmt(FILE); assert.equal(p.meta.kind, 'statement');
  const rows = review(emptyData(), p);
  assert.deepEqual(rows.map((r) => r.type), ['expense', 'expense', 'income', 'expense']); assert.deepEqual(rows.map((r) => r.amountCents), [1250, 2300, 10000, 5590]);
  assert.deepEqual(rows.map((r) => r.categoryId), ['cat_food', 'cat_transport', 'cat_income_other', 'cat_subscriptions']);
  assert.ok(rows.every((r) => r.status === 'new' && r.selected));
  assert.equal(rows[0].description, 'Compra no Debito Padaria Doce Pao');
  const inv = review(emptyData(), p, { kind: 'invoice' }); assert.deepEqual(inv.map((r) => r.type), ['income', 'income', 'expense', 'income'], 'fatura: positivo = compra');
  const flipped = review(emptyData(), p, { invert: true }); assert.deepEqual(flipped.map((r) => r.type), ['income', 'income', 'expense', 'income']);
  assert.equal(review(emptyData(), stmt(FILE.replace(/;-/g, ';+')), {}).length, 4);
});

test('Revisão: pagamento de fatura de cartão é ignorado por padrão (evita contar em dobro)', () => {
  const inv = stmt('date,category,title,amount\n2026-12-03,restaurante,Ifood,45.90\n2026-12-10,,Pagamento recebido,-1500.00\n');
  const rows = review(emptyData(), inv);
  assert.equal(rows[1].status, 'skip'); assert.equal(rows[1].selected, false); assert.ok(/fatura/i.test(rows[1].reason)); assert.equal(rows[0].status, 'new');
  const acc = stmt('Data;Descrição;Valor\n05/12/2026;PAGAMENTO DE FATURA CARTAO NUBANK;-1500,00\n06/12/2026;Padaria;-10,00\n');
  assert.equal(review(emptyData(), acc)[0].status, 'skip');
  assert.ok(isInvoicePayment('Pagamento de fatura', 'statement')); assert.ok(!isInvoicePayment('Pagamento recebido de Maria', 'statement')); assert.ok(isInvoicePayment('Pagamento recebido', 'invoice'));
});

test('Forma de pagamento deduzida da descrição', () => {
  assert.equal(guessPaymentMethod('PIX ENVIADO FULANO'), 'pix'); assert.equal(guessPaymentMethod('Pagamento de boleto'), 'boleto'); assert.equal(guessPaymentMethod('COMPRA NO DEBITO X'), 'debit');
  assert.equal(guessPaymentMethod('Loja', 'invoice'), 'credit'); assert.equal(guessPaymentMethod('TED recebida'), 'transfer'); assert.equal(guessPaymentMethod('Qualquer'), 'other');
});

test('Proteção contra lançamentos em dobro: importar o MESMO arquivo duas vezes não duplica', () => {
  const p = stmt(FILE); const r1 = review(emptyData(), p); const a1 = applyImport(emptyData(), r1, { fileName: 'x.csv', source: 'csv', kind: 'statement' }, O);
  assert.equal(a1.created.length, 4);
  const r2 = review(a1.data, p); assert.ok(r2.every((r) => r.status === 'duplicate' && !r.selected), 'tudo marcado como já importado');
  const a2 = applyImport(a1.data, r2, {}, O); assert.equal(a2.created.length, 0); assert.equal(a2.data.transactions.length, 4);
});

test('Proteção: dois lançamentos IGUAIS no mesmo dia são ambos importados — e só uma vez cada', () => {
  const two = stmt('Data;Descrição;Valor\n01/12/2026;CAFE CENTRAL;-5,00\n01/12/2026;CAFE CENTRAL;-5,00\n');
  const a = applyImport(emptyData(), review(emptyData(), two), {}, O); assert.equal(a.created.length, 2);
  const again = review(a.data, two); assert.ok(again.every((r) => r.status === 'duplicate'));
  const three = stmt('Data;Descrição;Valor\n01/12/2026;CAFE CENTRAL;-5,00\n01/12/2026;CAFE CENTRAL;-5,00\n01/12/2026;CAFE CENTRAL;-5,00\n');
  const r3 = review(a.data, three); assert.deepEqual(r3.map((r) => r.status), ['duplicate', 'duplicate', 'new'], 'o terceiro café é novo');
});

test('Proteção: arquivos com períodos que se sobrepõem só importam o que é novo', () => {
  const jan = stmt('Data;Descrição;Valor\n10/12/2026;A;-1,00\n15/12/2026;B;-2,00\n20/12/2026;C;-3,00\n');
  const a = applyImport(emptyData(), review(emptyData(), jan), {}, O);
  const overlap = stmt('Data;Descrição;Valor\n15/12/2026;B;-2,00\n20/12/2026;C;-3,00\n25/12/2026;D;-4,00\n');
  const r = review(a.data, overlap); assert.deepEqual(r.map((x) => x.status), ['duplicate', 'duplicate', 'new']);
});

test('Proteção: identificador do banco (FITID) identifica o lançamento mesmo com descrição diferente', () => {
  const ofx = (memo) => `<OFX><STMTRS><BANKACCTFROM><BANKID>260<ACCTID>1</BANKACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261205<TRNAMT>-45.90<FITID>ZZ-1<MEMO>${memo}</STMTTRN></BANKTRANLIST></STMTRS></OFX>`;
  const a = applyImport(emptyData(), review(emptyData(), parseStatement(ofx('Mercado X'), { now: NOW })), {}, O);
  const r = review(a.data, parseStatement(ofx('MERCADO X - descrição alterada pelo banco'), { now: NOW }));
  assert.equal(r[0].status, 'duplicate'); assert.ok(/identificador/i.test(r[0].reason));
});

test('Proteção: lançamento digitado à mão com mesmo valor e data próxima vira "possível duplicado" (desmarcado)', () => {
  let d = emptyData(); d = addTransaction(d, { type: 'expense', description: 'Mercado', amountCents: 4590, categoryId: 'cat_food', date: '2026-12-02', status: 'paid', paymentMethod: 'pix' }, O).data;
  const p = stmt('Data;Descrição;Valor\n03/12/2026;SUPERMERCADO BOM PRECO;-45,90\n03/12/2026;OUTRA COISA;-99,00\n20/12/2026;SUPERMERCADO BOM PRECO;-45,90\n');
  const r = review(d, p); assert.equal(r[0].status, 'maybe'); assert.equal(r[0].selected, false); assert.equal(r[0].match.description, 'Mercado'); assert.ok(/1 dia/.test(r[0].reason));
  assert.equal(r[1].status, 'new'); assert.equal(r[2].status, 'new', 'fora da janela de 3 dias não é suspeito');
  const two = stmt('Data;Descrição;Valor\n03/12/2026;A;-45,90\n03/12/2026;B;-45,90\n'); const rr = review(d, two);
  assert.deepEqual(rr.map((x) => x.status), ['maybe', 'new'], 'um lançamento existente só explica UMA linha do arquivo');
});

test('Aplicar: cria lançamentos corretos, data futura vira prevista, não altera os dados originais', () => {
  const base = emptyData(); const snapshot = JSON.stringify(base);
  const p = stmt('Data;Descrição;Valor\n01/12/2026;COMPRA NO DEBITO PADARIA;-12,50\n05/01/2027;PARCELA FUTURA;-100,00\n02/12/2026;SALARIO ACME;3.000,00\n');
  const rows = review(base, p); rows[0].description = 'Pão da manhã'; rows[0].userDesc = true;
  const a = applyImport(base, rows, { fileName: 'extrato-dezembro.csv', source: 'csv', bank: 'Inter', kind: 'statement' }, O);
  assert.equal(JSON.stringify(base), snapshot, 'dados originais intactos'); assert.equal(a.created.length, 3);
  const [t1, t2, t3] = a.data.transactions;
  assert.equal(t1.description, 'Pão da manhã'); assert.equal(t1.amountCents, 1250); assert.equal(t1.type, 'expense'); assert.equal(t1.status, 'paid'); assert.ok(/^Original: COMPRA NO DEBITO PADARIA/.test(t1.notes));
  assert.equal(t2.status, 'pending'); assert.equal(t2.paidAt, null); assert.equal(t3.type, 'income'); assert.equal(t3.categoryId, 'cat_salary');
  assert.ok(a.created.every((t) => t.importId === a.batch.id && t.importKey));
  assert.equal(totalBalance(a.data), 300000 - 1250, 'só realizados entram no saldo; o previsto não');
  assert.equal(a.batch.count, 3); assert.equal(a.batch.incomeCents, 300000); assert.equal(a.batch.expenseCents, 11250); assert.equal(a.data.imports.length, 1);
});

test('Aplicar: só as linhas marcadas são importadas; linha inválida é pulada e reportada', () => {
  const rows = review(emptyData(), stmt(FILE)); rows[1].selected = false; rows[2].categoryId = 'cat_nao_existe';
  const a = applyImport(emptyData(), rows, {}, O); assert.equal(a.created.length, 2); assert.equal(a.skipped.length, 1); assert.ok(a.skipped[0].reason);
  const none = review(emptyData(), stmt(FILE)).map((r) => ({ ...r, selected: false })); const b = applyImport(emptyData(), none, {}, O);
  assert.equal(b.batch, null); assert.equal(b.created.length, 0);
});

test('Aprender: corrigir a categoria cria a regra; a próxima importação já sugere; reforço e troca', () => {
  const base = emptyData(); const rows = review(base, stmt(FILE));
  rows[0].categoryId = 'cat_leisure'; rows[0].userCat = true;
  const a = applyImport(base, rows, {}, O); assert.equal(a.rules.learned, 1); const rule = a.data.categoryRules[0];
  assert.equal(rule.key, 'PADARIA DOCE'); assert.equal(rule.categoryId, 'cat_leisure'); assert.equal(rule.type, 'expense');
  assert.equal(a.data.categoryRules.length, 1, 'sugestões aceitas do dicionário não viram regra');
  const next = review(a.data, stmt('Data;Descrição;Valor\n10/12/2026;COMPRA NO DEBITO PADARIA DOCE PAO 22;-9,00\n'));
  assert.equal(next[0].categoryId, 'cat_leisure'); assert.equal(next[0].suggestion.source, 'learned');
  const keep = applyImport(a.data, next, {}, O); assert.equal(keep.data.categoryRules[0].hits, 2, 'manter a sugestão reforça a regra');
  const again = review(keep.data, stmt('Data;Descrição;Valor\n11/12/2026;PADARIA DOCE PAO;-3,00\n')); again[0].categoryId = 'cat_food'; again[0].userCat = true;
  const changed = applyImport(keep.data, again, {}, O); assert.equal(changed.rules.updated, 1); assert.equal(changed.data.categoryRules[0].categoryId, 'cat_food'); assert.equal(changed.data.categoryRules[0].hits, 1);
});

test('Aprender: não aprende com chaves genéricas nem com linhas puladas; limite de regras', () => {
  const rows = review(emptyData(), stmt('Data;Descrição;Valor\n01/12/2026;PIX;-10,00\n02/12/2026;LOJA ABC;-20,00\n')); rows.forEach((r) => { r.categoryId = 'cat_leisure'; r.userCat = true; });
  const a = applyImport(emptyData(), rows, {}, O); assert.deepEqual(a.data.categoryRules.map((r) => r.key), ['LOJA ABC']);
  let rules = []; for (let i = 0; i < 520; i += 1) rules = learnFromReview(rules, [{ originalDescription: `LOJA${String.fromCharCode(65 + (i % 26))}${i} XYZ`, type: 'expense', categoryId: 'cat_food', userCat: true }], new Date(2026, 0, 1, 0, 0, i % 60)).rules;
  assert.ok(rules.length <= 500);
});

test('Aprender: corrigir uma linha aplica às linhas parecidas ainda não corrigidas', () => {
  const rows = review(emptyData(), stmt('Data;Descrição;Valor\n01/12/2026;LOJA ABC 1;-10,00\n02/12/2026;LOJA ABC 2;-20,00\n03/12/2026;OUTRO LUGAR;-5,00\n'));
  rows[0].categoryId = 'cat_leisure'; rows[0].userCat = true; assert.equal(propagateCategory(rows, rows[0]), 1);
  assert.equal(rows[1].categoryId, 'cat_leisure'); assert.ok(rows[1].userCat); assert.ok(rows[2].categoryId !== 'cat_leisure');
});

test('Revisão: trocar entrada/saída de uma linha, preservar edições ao recalcular, resumo', () => {
  const data = emptyData(); const p = stmt(FILE); let rows = review(data, p);
  rows[0].description = 'Meu pão'; rows[0].userDesc = true; rows[1].categoryId = 'cat_leisure'; rows[1].userCat = true;
  const f = flipRowType(rows[1], data); assert.equal(f.type, 'income'); assert.equal(f.userCat, false); assert.equal(data.categories.find((c) => c.id === f.categoryId).type, 'income');
  const redo = carryEdits(review(data, p, { kind: 'statement' }), rows); assert.equal(redo[0].description, 'Meu pão'); assert.equal(redo[1].categoryId, 'cat_leisure');
  const inverted = carryEdits(review(data, p, { invert: true }), rows); assert.equal(inverted[1].userCat, false, 'categoria corrigida não vale se o tipo mudou');
  rows[3].selected = false; const s = summarizeReview(rows);
  assert.equal(s.total, 4); assert.equal(s.selected, 3); assert.equal(s.expense, 1250 + 2300); assert.equal(s.income, 10000); assert.equal(s.impact, 10000 - 3550);
});

test('Desfazer: remove somente o lote, informa lançamentos editados e preserva regras aprendidas', () => {
  let d = emptyData(); d = addTransaction(d, { type: 'expense', description: 'Manual', amountCents: 100, categoryId: 'cat_food', date: '2026-12-01', status: 'paid', paymentMethod: 'pix' }, O).data;
  const rows = review(d, stmt(FILE)); rows[0].categoryId = 'cat_leisure'; rows[0].userCat = true;
  const a = applyImport(d, rows, { fileName: 'x' }, O); assert.equal(a.data.transactions.length, 5);
  const edited = a.created[1]; const later = new Date(2026, 11, 30);
  const d2 = updateTransaction(a.data, edited.id, { description: 'Mudei' }, { now: later, today: '2026-12-30' }).data;
  const u = undoImport(d2, a.batch.id);
  assert.equal(u.removed, 4); assert.equal(u.edited, 1); assert.equal(u.data.transactions.length, 1); assert.equal(u.data.transactions[0].description, 'Manual');
  assert.equal(u.data.imports.length, 0); assert.equal(u.data.categoryRules.length, 1, 'regras aprendidas permanecem');
  assert.equal(undoImport(d2, 'inexistente').removed, 0);
});

test('Backup: campos de importação, regras e histórico sobrevivem; mesclar não duplica importados', () => {
  const rows = review(emptyData(), stmt(FILE)); rows[0].categoryId = 'cat_leisure'; rows[0].userCat = true;
  const a = applyImport(emptyData(), rows, { fileName: 'x.csv', source: 'csv', bank: 'Inter' }, O);
  const parsed = parseBackup(JSON.stringify(buildBackup(a.data, NOW))); assert.ok(parsed.ok); assert.equal(parsed.invalidTotal, 0);
  assert.equal(parsed.data.transactions.length, 4); assert.ok(parsed.data.transactions.every((t) => t.importId && t.importKey));
  assert.equal(parsed.data.categoryRules.length, 1); assert.equal(parsed.data.imports.length, 1); assert.equal(parsed.data.imports[0].bank, 'Inter');
  const merged = mergeData(a.data, parsed.data); assert.equal(merged.data.transactions.length, 4); assert.equal(merged.data.categoryRules.length, 1);
  const cleanSlate = mergeData(emptyData(), parsed.data); assert.equal(cleanSlate.data.transactions.length, 4); assert.equal(cleanSlate.data.categoryRules.length, 1);
  const old = buildBackup(emptyData()); delete old.data.categoryRules; delete old.data.imports; const p2 = parseBackup(JSON.stringify(old));
  assert.ok(p2.ok); assert.deepEqual(p2.data.categoryRules, []); assert.deepEqual(p2.data.imports, []);
  const bad = buildBackup(a.data); bad.data.categoryRules.push({ id: 'z', key: 'X', type: 'expense', categoryId: 'nao-existe' }); bad.data.imports.push({ id: '', at: 1 });
  const p3 = parseBackup(JSON.stringify(bad)); assert.equal(p3.data.categoryRules.length, 1); assert.equal(p3.report.categoryRules.invalid, 1); assert.equal(p3.report.imports.invalid, 1);
});

test('Ponta a ponta (núcleo): OFX → revisão → importação → saldo → importar de novo → desfazer', () => {
  const ofx = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>260<ACCTID>7</BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201<TRNAMT>5000.00<FITID>1<MEMO>Salario ACME</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261203<TRNAMT>-250.35<FITID>2<MEMO>Compra no debito Carrefour Express</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261204<TRNAMT>-1500.00<FITID>3<MEMO>Pagamento de fatura cartao</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const parsed = parseStatement(ofx, { fileName: 'extrato.ofx', now: NOW }); assert.equal(parsed.meta.bank, 'Nubank');
  const rows = review(emptyData(), parsed); assert.deepEqual(rows.map((r) => r.status), ['new', 'new', 'skip']);
  const a = applyImport(emptyData(), rows, { fileName: 'extrato.ofx', source: 'ofx', bank: 'Nubank', kind: 'statement' }, O);
  assert.equal(a.created.length, 2); assert.equal(totalBalance(a.data), 500000 - 25035);
  assert.deepEqual(review(a.data, parsed).map((r) => r.status), ['duplicate', 'duplicate', 'skip']);
  assert.equal(totalBalance(undoImport(a.data, a.batch.id).data), 0);
});

test('Compatibilidade: dados da versão 1.1.0 (sem regras nem histórico) carregam e aceitam importação', async () => {
  const { migrate } = await import('../js/core/schema.js');
  const legacy = emptyData(); delete legacy.categoryRules; delete legacy.imports;
  const data = migrate(JSON.parse(JSON.stringify(legacy)));
  assert.deepEqual(data.categoryRules, []); assert.deepEqual(data.imports, []); assert.equal(data.schemaVersion, 1);
  const a = applyImport(data, review(data, stmt(FILE)), {}, O); assert.equal(a.created.length, 4);
});
