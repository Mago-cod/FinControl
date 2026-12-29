import { test, assert } from './harness.js';
import {
  decodeBytes, parseAmountDetailed, parseDateLoose, detectDateOrder, detectDelimiter, parseCSVRows, parseOFX, parseCSV, parseText, parseStatement, isBalanceLine, hashString,
} from '../js/core/import-parsers.js';

const NOW = new Date(2026, 11, 29, 10, 0, 0); // 29/12/2026
const latin1 = (str) => new Uint8Array([...str].map((c) => c.charCodeAt(0)));

const OFX_V1 = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252

<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261228120000<LANGUAGE>POR<FI><ORG>NU PAGAMENTOS S.A.<FID>260</FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS>
<STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>0260<BRANCHID>0001<ACCTID>12345678-9<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261201<DTEND>20261228
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261205120000[-3:BRT]<TRNAMT>-45.90<FITID>abc-001<MEMO>Compra no débito - Supermercado Pão de Açúcar
</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261206<TRNAMT>3500.00<FITID>abc-002<NAME>Salário<MEMO>Pagamento ACME &amp; Cia
</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261207<TRNAMT>12.50<FITID>abc-003<MEMO>PIX ENVIADO JOAO DA SILVA
</STMTTRN>
<STMTTRN><TRNTYPE>OTHER<DTPOSTED>20261208<TRNAMT>0.00<FITID>abc-004<MEMO>Zero
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

const OFX_XML = `<?xml version="1.0" encoding="UTF-8"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>077</BANKID><ACCTID>999</ACCTID></BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261210</DTPOSTED><TRNAMT>-100,00</TRNAMT><FITID>X1</FITID><MEMO>Pix enviado - Fulano</MEMO></STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261211</DTPOSTED><TRNAMT>250.00</TRNAMT><FITID>X2</FITID><NAME>Rendimento</NAME></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('Importação: valores em vários formatos', () => {
  const c = (x) => parseAmountDetailed(x)?.cents ?? null;
  assert.equal(c('R$ 1.234,56'), 123456); assert.equal(c('-R$ 45,90'), -4590); assert.equal(c('(10,00)'), -1000); assert.equal(c('10,00-'), -1000);
  assert.equal(c('1,234.56'), 123456); assert.equal(c('45.90'), 4590); assert.equal(c('1.234'), 123400); assert.equal(c('+25,5'), 2550);
  assert.equal(c('abc'), null); assert.equal(c(''), null); assert.equal(c('12,3456'), null); assert.equal(c(null), null);
  const d = parseAmountDetailed('150,00 D'); assert.equal(d.cents, -15000); assert.equal(d.dc, 'D');
  assert.equal(parseAmountDetailed('1.500,00 C').cents, 150000);
});

test('Importação: datas em vários formatos', () => {
  const iso = (x, o) => parseDateLoose(x, o)?.iso ?? null;
  assert.equal(iso('31/12/2026'), '2026-12-31'); assert.equal(iso('31-12-26'), '2026-12-31'); assert.equal(iso('2026-12-31T10:00:00-03:00'), '2026-12-31');
  assert.equal(iso('20261231120000[-3:BRT]'), '2026-12-31'); assert.equal(iso('31 dez 2026'), '2026-12-31'); assert.equal(iso('5 de janeiro de 2027'), '2027-01-05');
  assert.equal(iso('31/02/2026'), null); assert.equal(iso('texto'), null); assert.equal(iso('31/12'), null);
  const inferred = parseDateLoose('31/12', { defaultYear: 2026 }); assert.equal(inferred.iso, '2026-12-31'); assert.ok(inferred.inferredYear);
  assert.equal(iso('12/31/2026', { order: 'mdy' }), '2026-12-31');
  assert.equal(detectDateOrder(['12/31/2026', '01/02/2026']), 'mdy'); assert.equal(detectDateOrder(['31/12/2026', '01/02/2026']), 'dmy');
});

test('Importação: decodifica Windows-1252 (acentos de extratos antigos)', () => {
  assert.equal(decodeBytes(latin1('Pão de Açúcar')), 'Pão de Açúcar');
  assert.equal(decodeBytes(new TextEncoder().encode('\uFEFFSalário')), 'Salário');
});

test('Importação OFX (v1/SGML): bancos, sinais, FITID, entidades e linhas inválidas', () => {
  const r = parseOFX(OFX_V1);
  assert.equal(r.meta.bank, 'Nubank'); assert.equal(r.rows.length, 3); assert.equal(r.meta.ignored, 1, 'valor zero é ignorado');
  assert.equal(r.rows[0].raw, -4590); assert.equal(r.rows[0].date, '2026-12-05'); assert.equal(r.rows[0].explicit, true);
  assert.equal(r.rows[0].description, 'Compra no débito - Supermercado Pão de Açúcar');
  assert.equal(r.rows[1].raw, 350000); assert.equal(r.rows[1].description, 'Salário - Pagamento ACME & Cia');
  assert.equal(r.rows[2].raw, -1250, 'DEBIT com valor positivo é corrigido para saída'); assert.ok(r.meta.warnings.some((w) => /sinal/.test(w)));
  assert.ok(r.rows[0].externalId.startsWith('ofx:') && r.rows[0].externalId.endsWith(':abc-001'));
  assert.ok(!r.rows[0].externalId.includes('12345678'), 'o número da conta não é guardado');
  assert.equal(parseOFX(OFX_V1).rows[0].externalId, r.rows[0].externalId, 'identificador estável');
});

test('Importação OFX (v2/XML) e cartão', () => {
  const r = parseOFX(OFX_XML);
  assert.equal(r.meta.bank, 'Inter'); assert.deepEqual(r.rows.map((x) => x.raw), [-10000, 25000]);
  const card = parseOFX('<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-30.00<FITID>1<MEMO>Loja</STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>');
  assert.equal(card.meta.kind, 'invoice'); assert.equal(card.rows.length, 1);
});

test('Importação CSV: separador, aspas, quebras de linha e BOM', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3\n4;5;6'), ';'); assert.equal(detectDelimiter('a,b,c\n1,2,3'), ','); assert.equal(detectDelimiter('a\tb\n1\t2\n3\t4'), '\t');
  assert.equal(detectDelimiter('só texto sem colunas\noutra linha'), null);
  assert.equal(detectDelimiter('Extrato\nConta;123\nPeríodo;01/12\nSaldo;1,00\nData;Hist;Valor\n1;a;1,5\n2;b;2,5\n3;c;3,5'), ';', 'preâmbulo curto não atrapalha');
  const rows = parseCSVRows('a;"b;c";"d ""x"""\r\n"linha\nquebrada";2;3\r\n', ';');
  assert.deepEqual(rows, [['a', 'b;c', 'd "x"'], ['linha\nquebrada', '2', '3']]);
});

test('Importação CSV: fatura Nubank (date,category,title,amount; compras positivas)', () => {
  const csv = 'date,category,title,amount\n2026-12-03,restaurante,Ifood *Restaurante X,45.90\n2026-12-04,transporte,Uber *Trip,23.50\n2026-12-10,,Pagamento recebido,-1500.00\n';
  const r = parseStatement(csv, { fileName: 'Nubank_2026-12-10.csv', now: NOW });
  assert.ok(r.ok); assert.equal(r.meta.bank, 'Nubank'); assert.equal(r.meta.kind, 'invoice'); assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows.map((x) => x.raw), [4590, 2350, -150000]); assert.equal(r.rows[0].bankCategory, 'restaurante'); assert.ok(r.rows.every((x) => !x.explicit));
});

test('Importação CSV: extrato Nubank (Data,Valor,Identificador,Descrição; saídas negativas)', () => {
  const csv = 'Data,Valor,Identificador,Descrição\n01/12/2026,-45.90,11111111-aaaa,Compra no débito - Padaria Doce Pão\n02/12/2026,5000.00,22222222-bbbb,Transferência recebida pelo Pix - EMPRESA LTDA\n';
  const r = parseStatement(csv, { fileName: 'NU_extrato.csv', now: NOW });
  assert.ok(r.ok); assert.equal(r.meta.bank, 'Nubank'); assert.equal(r.meta.kind, 'statement'); assert.deepEqual(r.rows.map((x) => x.raw), [-4590, 500000]);
  assert.ok(r.rows[0].externalId.startsWith('csv:11111111-aaaa|4590|2026-12-01'));
});

test('Importação CSV: extrato com preâmbulo, ponto e vírgula, Windows-1252 e linhas de saldo', () => {
  const csv = 'Extrato Conta Corrente\nConta;12345678\nPeríodo;01/12/2026 a 28/12/2026\nSaldo disponível;1.000,00\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n05/12/2026;Pix enviado;PIX ENVIADO - Maria Souza;-120,00;880,00\n06/12/2026;Compra no débito;COMPRA NO DEBITO FARMACIA PAGUE MENOS;"-1.234,56";-354,56\n07/12/2026;Saldo do dia;;;\n08/12/2026;Pix recebido;PIX RECEBIDO - Ana;300,00;-54,56\n';
  const text = decodeBytes(latin1(csv));
  const r = parseStatement(text, { fileName: 'extrato.csv', now: NOW });
  assert.ok(r.ok); assert.equal(r.meta.bank, 'Inter'); assert.equal(r.rows.length, 3); assert.deepEqual(r.rows.map((x) => x.raw), [-12000, -123456, 30000]);
  assert.equal(r.rows[0].description, 'PIX ENVIADO - Maria Souza', 'histórico repetido na descrição não duplica o texto');
  assert.ok(r.meta.ignored >= 1);
});

test('Importação CSV: coluna D/C (Caixa), débito/crédito separados e Mercado Pago', () => {
  const caixa = 'Data;Documento;Histórico;Tipo;Valor (R$)\n15/12/2026;123456;TRANSFERENCIA DOC RECEBIDA;C;R$ 3.500,00\n16/12/2026;789012;PAGAMENTO CONCESSIONARIA;D;R$ 150,00\n';
  const a = parseStatement(caixa, { fileName: 'caixa.csv', now: NOW }); assert.deepEqual(a.rows.map((x) => x.raw), [350000, -15000]); assert.ok(a.rows.every((x) => x.explicit));
  const dc = 'Data;Descrição;Débito;Crédito;Saldo\n10/12/2026;Tarifa mensal;29,90;;970,10\n11/12/2026;Depósito;;500,00;1.470,10\n';
  const b = parseStatement(dc, { fileName: 'x.csv', now: NOW }); assert.deepEqual(b.rows.map((x) => x.raw), [-2990, 50000]); assert.ok(b.meta.allExplicit);
  const mp = 'RELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE\n2026-12-01T10:30:00.000-03:00;Pix enviado Fulano;123;-50,00;950,00\n2026-12-02T09:00:00.000-03:00;Recebimento;124;200,00;1.150,00\n';
  const c = parseStatement(mp, { now: NOW }); assert.equal(c.meta.bank, 'Mercado Pago'); assert.deepEqual(c.rows.map((x) => x.raw), [-5000, 20000]); assert.equal(c.rows[0].date, '2026-12-01');
});

test('Importação CSV sem cabeçalho: colunas deduzidas pelo conteúdo (com aviso)', () => {
  const r = parseStatement('01/12/2026;Padaria;-12,50\n02/12/2026;Uber;-23,00\n03/12/2026;Salário;2.000,00\n', { fileName: 'a.csv', now: NOW });
  assert.ok(r.ok); assert.equal(r.rows.length, 3); assert.ok(r.meta.warnings.some((w) => /cabeçalho/.test(w)));
});

test('Importação de texto colado: uma linha por lançamento, sem ano, blocos de app e linhas de saldo', () => {
  const a = parseStatement('Compras do cartão\n28/12 SUPERMERCADO BOM PRECO 45,90\n27/12 UBER *TRIP 23,50\nLimite disponível R$ 1.000,00\n', { now: NOW });
  assert.ok(a.ok); assert.equal(a.rows.length, 2); assert.equal(a.rows[0].date, '2026-12-28'); assert.equal(a.rows[0].description, 'SUPERMERCADO BOM PRECO'); assert.ok(a.meta.warnings.some((w) => /não tinham ano/.test(w)));
  const b = parseStatement('28 DEZ\nPadaria Doce Pão\nR$ 12,50\nUber\nR$ 23,50\n27 DEZ\nFarmácia\nR$ 80,00\n', { now: NOW });
  assert.deepEqual(b.rows.map((x) => [x.date, x.description, x.raw]), [['2026-12-28', 'Padaria Doce Pão', 1250], ['2026-12-28', 'Uber', 2350], ['2026-12-27', 'Farmácia', 8000]]);
  const c = parseStatement('29/12/2026 PIX RECEBIDO FULANO +1.500,00 saldo 2.000,00\n', { now: NOW }); assert.equal(c.rows[0].raw, 150000);
});

test('Importação: ano inferido no futuro vira ano anterior (fatura de dezembro lida em janeiro)', () => {
  const r = parseStatement('28/12 Padaria 10,00\n', { now: new Date(2027, 0, 5) });
  assert.equal(r.rows[0].date, '2026-12-28');
});

test('Importação: tipo do documento detectado pelos sinais (e escolhido pelo usuário)', () => {
  const mostlyPositive = 'Data;Descrição;Valor\n01/12/2026;Loja A;10,00\n02/12/2026;Loja B;20,00\n03/12/2026;Estorno;-5,00\n';
  assert.equal(parseStatement(mostlyPositive, { fileName: 'a.csv', now: NOW }).meta.kind, 'invoice');
  const mostlyNegative = 'Data;Descrição;Valor\n01/12/2026;Loja A;-10,00\n02/12/2026;Loja B;-20,00\n03/12/2026;Salário;500,00\n';
  assert.equal(parseStatement(mostlyNegative, { fileName: 'a.csv', now: NOW }).meta.kind, 'statement');
  const forced = parseStatement(mostlyNegative, { fileName: 'a.csv', kind: 'invoice', now: NOW }); assert.equal(forced.meta.kind, 'invoice'); assert.equal(forced.meta.kindAuto, false);
  const allPos = parseStatement('Data;Descrição;Valor\n01/12/2026;A;10,00\n02/12/2026;B;20,00\n', { fileName: 'a.csv', now: NOW });
  assert.equal(allPos.meta.kind, 'invoice'); assert.ok(allPos.meta.warnings.some((w) => /positivos/.test(w)));
});

test('Importação: entradas inválidas nunca lançam exceção e dão mensagem clara', () => {
  assert.ok(!parseStatement('').ok); assert.ok(!parseStatement('   \n ').ok); assert.ok(!parseStatement(null).ok);
  assert.ok(/PDF/.test(parseStatement('%PDF-1.4 binário').error)); assert.ok(/binário/.test(parseStatement('abc\u0000\u0001def').error));
  const none = parseStatement('Olá, isto não é um extrato.\nSem datas nem valores.'); assert.ok(!none.ok); assert.ok(/lançamentos/.test(none.error));
  assert.ok(!parseStatement('x'.repeat(6_100_000)).ok);
  assert.ok(parseStatement('<OFX><STMTTRN><TRNAMT>abc<DTPOSTED>xx</STMTTRN></OFX>').error);
});

test('Importação: limite de linhas e utilitários', () => {
  const big = `Data;Descrição;Valor\n${Array.from({ length: 5100 }, (_, i) => `01/12/2026;Item ${i};-1,00`).join('\n')}`;
  const r = parseStatement(big, { fileName: 'g.csv', now: NOW }); assert.equal(r.rows.length, 5000); assert.ok(r.meta.warnings.some((w) => /5000/.test(w)));
  assert.ok(isBalanceLine('SALDO DO DIA')); assert.ok(isBalanceLine('Saldo anterior')); assert.ok(!isBalanceLine('Salário'));
  assert.equal(hashString('abc').length, 16); assert.ok(hashString('abc') !== hashString('abd'));
});
