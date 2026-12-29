/**
 * Leitura de extratos e faturas bancárias (OFX, CSV e texto colado).
 *
 * TUDO ACONTECE NO APARELHO: este módulo só recebe texto e devolve lançamentos;
 * não faz nenhuma requisição de rede. São funções puras (sem DOM), testáveis no Node.
 *
 * Cada linha lida vira:
 *   { line, date: 'AAAA-MM-DD', raw: centavos COM SINAL como veio no arquivo,
 *     explicit: true quando o próprio arquivo diz se é entrada/saída (OFX, colunas
 *     Débito/Crédito, indicador D/C), description, externalId, bankCategory }
 * Para linhas `explicit`, raw < 0 significa despesa. Para as demais, quem decide é o
 * "tipo do documento" (extrato: negativo = saída; fatura: positivo = compra).
 *
 * Os leitores nunca lançam exceção por causa do conteúdo do arquivo.
 */
import { MAX_CENTS } from './money.js';
import { isValidISODate, addDays, todayISO } from './dates.js';

export const IMPORT_LIMITS = { maxChars: 6_000_000, maxRows: 5000 };

/* ===================== Utilidades ===================== */

/** Decodifica bytes: UTF-8 e, se houver caracteres inválidos, Windows-1252 (comum em extratos). */
export function decodeBytes(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^\uFEFF/, '');
}

export function stripAccents(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Normaliza cabeçalhos: sem acento, minúsculas, só letras/números separados por espaço. */
export function normHeader(s) {
  return stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Hash de 64 bits (dois FNV-1a de 32 bits) em hexadecimal. Não é criptografia: serve para chaves compactas. */
export function hashString(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

const MINUS = /^[-\u2212\u2013\u2014]/;

function splitDecimal(s) {
  const lc = s.lastIndexOf(',');
  const ld = s.lastIndexOf('.');
  let int = s;
  let dec = '';
  if (lc > -1 && ld > -1) {
    const di = Math.max(lc, ld);
    int = s.slice(0, di).replace(/[.,]/g, '');
    dec = s.slice(di + 1);
  } else if (lc > -1) {
    const tail = s.slice(lc + 1);
    if (/^\d{1,2}$/.test(tail) && s.indexOf(',') === lc) { int = s.slice(0, lc); dec = tail; }
    else if (/^\d{1,3}(,\d{3})+$/.test(s)) int = s.replace(/,/g, '');
    else return null;
  } else if (ld > -1) {
    const tail = s.slice(ld + 1);
    if (/^\d{1,2}$/.test(tail) && s.indexOf('.') === ld) { int = s.slice(0, ld); dec = tail; }
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) int = s.replace(/\./g, '');
    else return null;
  }
  if (!/^\d*$/.test(int) || !/^\d{0,2}$/.test(dec)) return null;
  return { int: int === '' ? '0' : int, dec: dec.padEnd(2, '0') };
}

/**
 * Lê um valor monetário em vários formatos: "R$ 1.234,56", "-45.90", "(10,00)", "10,00-",
 * "1,234.56", "150,00 D". Retorna { cents (com sinal), dc: 'D'|'C'|null } ou null se inválido.
 */
export function parseAmountDetailed(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).replace(/\u00A0/g, ' ').trim();
  if (!s) return null;
  let neg = false;
  let dc = null;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim(); }
  const m = /^(.*\d.*?)\s*([DdCc])$/.exec(s);
  if (m) { dc = m[2].toUpperCase(); s = m[1]; }
  s = s.replace(/brl|r\$|\$/gi, '').replace(/\s+/g, '');
  if (MINUS.test(s)) { neg = true; s = s.replace(/^[-\u2212\u2013\u2014]+/, ''); }
  s = s.replace(/^\+/, '');
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const parts = splitDecimal(s);
  if (!parts) return null;
  const abs = Number(parts.int) * 100 + Number(parts.dec);
  if (!Number.isSafeInteger(abs) || abs > MAX_CENTS) return null;
  if (dc) return { cents: dc === 'D' ? -abs : abs, dc };
  return { cents: neg ? -abs : abs, dc: null };
}

export function parseAmountLoose(raw) {
  const r = parseAmountDetailed(raw);
  return r ? r.cents : null;
}

const MONTH_LOOKUP = {
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
  feb: 2, apr: 4, may: 5, aug: 8, sep: 9, oct: 10, dec: 12,
};

function mkDate(y, m, d, inferred = false) {
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidISODate(iso) ? { iso, inferredYear: inferred } : null;
}

/**
 * Lê datas em vários formatos: 31/12/2026, 31-12-26, 2026-12-31(T10:00), 20261231, "31 dez 2026",
 * "31 de dezembro" e "31/12" (sem ano — usa defaultYear). order: 'dmy' (padrão BR) ou 'mdy'.
 */
export function parseDateLoose(raw, { order = 'dmy', defaultYear = null } = {}) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s);
  if (m) return mkDate(+m[1], +m[2], +m[3]);
  m = /^(\d{4})(\d{2})(\d{2})(?:\d{0,6}(?:\.\d+)?(?:\[[^\]]*\])?)?$/.exec(s);
  if (m) return mkDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const [d, mo] = order === 'mdy' ? [+m[2], +m[1]] : [+m[1], +m[2]];
    return mkDate(y, mo, d);
  }
  m = /^(\d{1,2})\s*(?:de\s+)?([A-Za-zÀ-ÿ]{3,12})\.?(?:\s*(?:de\s+)?(\d{4}))?(?!\d)/.exec(s);
  if (m) {
    const mo = MONTH_LOOKUP[stripAccents(m[2]).toLowerCase().slice(0, 3)];
    if (mo) {
      if (m[3]) return mkDate(+m[3], mo, +m[1]);
      return defaultYear ? mkDate(defaultYear, mo, +m[1], true) : null;
    }
  }
  m = /^(\d{1,2})[/.-](\d{1,2})(?![\d/.-])/.exec(s);
  if (m && defaultYear) {
    const [d, mo] = order === 'mdy' ? [+m[2], +m[1]] : [+m[1], +m[2]];
    return mkDate(defaultYear, mo, d, true);
  }
  return null;
}

/** Descobre se as datas são DD/MM (padrão) ou MM/DD olhando valores que só fazem sentido de um jeito. */
export function detectDateOrder(samples) {
  let dayFirst = false;
  let monthFirst = false;
  for (const s of samples) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(String(s ?? '').trim());
    if (!m) continue;
    if (+m[1] > 12) dayFirst = true;
    if (+m[2] > 12) monthFirst = true;
  }
  return monthFirst && !dayFirst ? 'mdy' : 'dmy';
}

/** Linhas de saldo/total (não são lançamentos). */
export function isBalanceLine(desc) {
  const n = stripAccents(desc).toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').trim();
  return /^(SALDO|TOTAL|SUBTOTAL|S A L D O)( |$)/.test(n) || /^= ?SALDO/.test(n) || /\bSALDO (DO )?(DIA|ANTERIOR|FINAL|INICIAL|PARCIAL|DISPONIVEL)\b/.test(n);
}

function cleanDesc(s) {
  // eslint-disable-next-line no-control-regex
  return String(s ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

function joinUnique(parts) {
  const out = [];
  for (const p of parts.map(cleanDesc).filter(Boolean)) {
    const np = normHeader(p);
    if (out.some((o) => { const no = normHeader(o); return no === np || no.includes(np) || np.includes(no); })) {
      // mantém a versão mais completa
      const i = out.findIndex((o) => { const no = normHeader(o); return no === np || no.includes(np) || np.includes(no); });
      if (normHeader(p).length > normHeader(out[i]).length) out[i] = p;
    } else out.push(p);
  }
  return out.join(' - ');
}

/* ===================== Bancos ===================== */

const BANK_CODES = {
  '260': 'Nubank', '077': 'Inter', '323': 'Mercado Pago', '380': 'PicPay', '033': 'Santander', '104': 'Caixa',
  '001': 'Banco do Brasil', '341': 'Itaú', '237': 'Bradesco', '336': 'C6 Bank', '756': 'Sicoob', '748': 'Sicredi',
  '422': 'Safra', '212': 'Original', '290': 'PagBank', '208': 'BTG Pactual', '655': 'Neon', '403': 'Cora',
};
const BANK_NAMES = [
  [/nubank|nu pagamentos/i, 'Nubank'], [/inter\b|banco inter/i, 'Inter'], [/mercado ?pago/i, 'Mercado Pago'], [/picpay/i, 'PicPay'],
  [/santander/i, 'Santander'], [/caixa/i, 'Caixa'], [/itau|ita[uú]/i, 'Itaú'], [/bradesco/i, 'Bradesco'], [/banco do brasil|bb\b/i, 'Banco do Brasil'],
  [/c6 ?bank/i, 'C6 Bank'], [/sicoob/i, 'Sicoob'], [/sicredi/i, 'Sicredi'],
];

function bankFromText(...texts) {
  const joined = texts.filter(Boolean).join(' ');
  for (const [re, name] of BANK_NAMES) if (re.test(joined)) return name;
  return '';
}

/* ===================== OFX ===================== */

const OFX_DEBIT_TYPES = new Set(['DEBIT', 'PAYMENT', 'FEE', 'SRVCHG', 'ATM', 'POS', 'CHECK', 'CASH', 'REPEATPMT']);

function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/** Lê OFX (v1 SGML ou v2 XML). */
export function parseOFX(text) {
  const start = text.search(/<OFX/i);
  const body = start >= 0 ? text.slice(start) : text;
  const tag = (block, name) => {
    const m = new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block);
    return m ? decodeEntities(m[1].trim()) : '';
  };
  const bankId = tag(body, 'BANKID');
  const acctId = tag(body, 'ACCTID');
  const org = tag(body, 'ORG');
  const isCard = /<CCSTMTRS>|<CREDITCARDMSGSRSV1>/i.test(body);
  const bank = BANK_CODES[String(Number(bankId) || '').padStart(3, '0')] || bankFromText(org, tag(body, 'FID')) || org;
  const acctHash = hashString(`${bankId}|${acctId}`).slice(0, 8);
  const warnings = [];
  const rows = [];
  let ignored = 0;
  let fixedSigns = 0;

  const blocks = body.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>|<\/CCSTMTRS>|<\/STMTRS>/i)[0]);
  blocks.forEach((block, i) => {
    const date = parseDateLoose(tag(block, 'DTPOSTED') || tag(block, 'DTUSER'));
    const amt = parseAmountDetailed(tag(block, 'TRNAMT'));
    if (!date || !amt || amt.cents === 0) { ignored += 1; return; }
    let raw = amt.cents;
    const type = tag(block, 'TRNTYPE').toUpperCase();
    if (OFX_DEBIT_TYPES.has(type) && raw > 0) { raw = -raw; fixedSigns += 1; }
    const name = cleanDesc(tag(block, 'NAME'));
    const memo = cleanDesc(tag(block, 'MEMO'));
    const description = joinUnique([name, memo]);
    if (isBalanceLine(description)) { ignored += 1; return; }
    const fitid = tag(block, 'FITID');
    rows.push({
      line: i + 1, date: date.iso, raw, explicit: true, description,
      externalId: fitid ? `ofx:${acctHash}:${fitid.slice(0, 64)}` : null, bankCategory: '',
    });
  });
  if (fixedSigns) warnings.push(`${fixedSigns} lançamento(s) estavam com sinal contrário ao tipo (débito); o sinal foi corrigido.`);
  if (!blocks.length) warnings.push('Nenhum lançamento (<STMTTRN>) encontrado neste arquivo OFX.');
  return { rows, meta: { format: 'ofx', bank, kind: isCard ? 'invoice' : 'statement', allExplicit: true, ignored, warnings } };
}

/* ===================== CSV ===================== */

function countOutsideQuotes(line, d) {
  let n = 0;
  let inQ = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === d && !inQ) n += 1;
  }
  return n;
}

/**
 * Escolhe o separador (; tab , |). Vence o que aparece em mais linhas com a MESMA quantidade de colunas
 * (preâmbulos com poucas colunas não atrapalham); empate: mais colunas, depois a ordem ; tab , |.
 * Retorna null se não parecer uma tabela.
 */
export function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 80);
  if (!lines.length) return null;
  let best = null;
  for (const [order, d] of [';', '\t', ',', '|'].entries()) {
    const freq = new Map();
    for (const l of lines) { const c = countOutsideQuotes(l, d); if (c > 0) freq.set(c, (freq.get(c) || 0) + 1); }
    if (!freq.size) continue;
    const [cols, f] = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    if (lines.length > 1 && f < 2) continue;
    if (!best || f > best.f || (f === best.f && cols > best.cols) || (f === best.f && cols === best.cols && order < best.order)) best = { d, f, cols, order };
  }
  return best ? best.d : null;
}

/** Leitor de CSV: aspas, "" escapado, quebras de linha dentro de aspas, CRLF. */
export function parseCSVRows(text, delim) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQ = false;
  const pushRow = () => {
    row.push(cell);
    cell = '';
    if (row.some((x) => x.trim() !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i += 1; } else inQ = false; } else cell += c;
    } else if (c === '"' && cell === '') inQ = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i += 1; pushRow(); }
    else cell += c;
  }
  if (cell !== '' || row.length) pushRow();
  return rows;
}

const ROLE_WORDS = {
  date: ['data', 'data lancamento', 'data do lancamento', 'data mov', 'data movimento', 'data movimentacao', 'data da compra', 'data compra', 'data transacao', 'data da transacao', 'data operacao', 'date', 'release date', 'data de lancamento', 'dt lancamento', 'dia', 'data efetiva', 'data contabil', 'data de movimentacao'],
  description: ['descricao', 'historico', 'lancamento', 'titulo', 'title', 'estabelecimento', 'detalhes', 'detalhe', 'descricao da transacao', 'transaction type', 'memo', 'nome', 'beneficiario', 'favorecido', 'complemento', 'description', 'tipo de transacao', 'descricao do lancamento'],
  amount: ['valor', 'valor r', 'valor rs', 'amount', 'transaction net amount', 'settlement net amount', 'valor da transacao', 'value', 'montante', 'quantia', 'valor liquido', 'valor da compra', 'valor em r'],
  debit: ['debito', 'debitos', 'saida', 'saidas', 'valor debito', 'debit', 'valor de debito', 'valor saida', 'valor r debito'],
  credit: ['credito', 'creditos', 'entrada', 'entradas', 'valor credito', 'credit', 'valor de credito', 'valor entrada', 'valor r credito'],
  dc: ['d c', 'deb cred', 'debito credito', 'tipo', 'tipo lancamento', 'natureza', 'dc', 'tipo de lancamento', 'tipo da transacao', 'c d', 'deb cred'],
  balance: ['saldo', 'saldo r', 'saldo rs', 'partial balance', 'saldo apos', 'balance', 'saldo parcial', 'saldo em r'],
  id: ['identificador', 'id', 'reference id', 'id da transacao', 'codigo da transacao', 'transaction id'],
  category: ['categoria', 'category'],
};
const ROLE_LOOKUP = new Map();
for (const [role, words] of Object.entries(ROLE_WORDS)) for (const w of words) if (!ROLE_LOOKUP.has(w)) ROLE_LOOKUP.set(w, role);

function roleOf(cell) {
  const n = normHeader(cell);
  if (!n) return null;
  if (ROLE_LOOKUP.has(n)) return ROLE_LOOKUP.get(n);
  if (/^saldo/.test(n) || /\bsaldo\b/.test(n)) return 'balance';
  if (/^data( |$)/.test(n) || /(^| )date$/.test(n)) return 'date';
  if (/^valor/.test(n) || /(^| )amount($| )/.test(n)) return 'amount';
  return null;
}

function findHeader(rows) {
  const limit = Math.min(rows.length, 25);
  for (let i = 0; i < limit; i += 1) {
    const roles = rows[i].map(roleOf);
    const has = (r) => roles.includes(r);
    if (has('date') && (has('amount') || has('debit') || has('credit'))) {
      const map = {};
      roles.forEach((r, idx) => { if (r) (map[r] ||= []).push(idx); });
      return { index: i, map, names: rows[i].map((c) => normHeader(c)) };
    }
  }
  return null;
}

const DC_VALUES = new Set(['D', 'C', 'DEB', 'CRED', 'DEBITO', 'CREDITO', 'SAIDA', 'ENTRADA', 'DB', 'CR']);
function dcOf(v) {
  const n = stripAccents(String(v ?? '')).toUpperCase().replace(/[^A-Z]/g, '');
  if (!DC_VALUES.has(n)) return null;
  return ['D', 'DEB', 'DEBITO', 'SAIDA', 'DB'].includes(n) ? 'D' : 'C';
}

/** Sem cabeçalho: deduz colunas pelo conteúdo. */
function guessColumns(rows) {
  const sample = rows.slice(0, 40);
  const width = Math.max(...sample.map((r) => r.length));
  const stats = [];
  for (let c = 0; c < width; c += 1) {
    const cells = sample.map((r) => (r[c] ?? '').trim()).filter(Boolean);
    if (!cells.length) { stats.push(null); continue; }
    stats.push({
      date: cells.filter((x) => parseDateLoose(x, { defaultYear: 2000 })).length / cells.length,
      amount: cells.filter((x) => parseAmountDetailed(x)).length / cells.length,
      text: cells.reduce((s, x) => s + x.length, 0) / cells.length,
    });
  }
  const dateCol = stats.findIndex((s) => s && s.date >= 0.7);
  if (dateCol < 0) return null;
  const amountCol = stats.findIndex((s, i) => s && i !== dateCol && s.amount >= 0.7 && s.date < 0.5);
  if (amountCol < 0) return null;
  let descCol = -1;
  let best = 0;
  stats.forEach((s, i) => { if (s && i !== dateCol && i !== amountCol && s.amount < 0.5 && s.text > best) { best = s.text; descCol = i; } });
  return { date: [dateCol], amount: [amountCol], description: descCol >= 0 ? [descCol] : [] };
}

/** Lê CSV de extrato ou fatura. */
export function parseCSV(text, { delimiter = null, defaultYear = null, fileName = '' } = {}) {
  const delim = delimiter || detectDelimiter(text);
  const warnings = [];
  if (!delim) return { rows: [], meta: { format: 'csv', bank: '', kind: 'statement', allExplicit: false, ignored: 0, warnings: ['Não foi possível identificar as colunas do CSV.'] } };
  const table = parseCSVRows(text, delim);
  let header = findHeader(table);
  let dataRows;
  let map;
  let names = [];
  if (header) {
    dataRows = table.slice(header.index + 1);
    map = header.map;
    names = header.names;
  } else {
    map = guessColumns(table);
    if (!map) return { rows: [], meta: { format: 'csv', bank: '', kind: 'statement', allExplicit: false, ignored: table.length, warnings: ['Não encontrei colunas de data e valor neste CSV.'] } };
    dataRows = table;
    warnings.push('O arquivo não tem cabeçalho reconhecível: as colunas foram deduzidas pelo conteúdo. Confira as linhas antes de importar.');
  }
  const col = (r, idx) => (idx === undefined ? '' : String(r[idx] ?? '').trim());
  const order = detectDateOrder(dataRows.map((r) => col(r, map.date[0])));

  // Coluna D/C só vale se os valores forem mesmo D/C
  let dcIdx;
  if (map.dc) {
    const vals = dataRows.slice(0, 60).map((r) => col(r, map.dc[0])).filter(Boolean);
    if (vals.length && vals.every((v) => dcOf(v))) [dcIdx] = map.dc;
  }
  const hasDebCred = !!(map.debit && map.credit) || !!(map.debit && !map.amount) || !!(map.credit && !map.amount);
  const amountIdx = map.amount ? map.amount[0] : undefined;

  const rows = [];
  let ignored = 0;
  dataRows.forEach((r, i) => {
    let date = null;
    for (const di of map.date) { date = parseDateLoose(col(r, di), { order, defaultYear }); if (date) break; }
    if (!date) { ignored += 1; return; }
    const description = joinUnique((map.description || []).slice(0, 3).map((di) => col(r, di)));
    if (isBalanceLine(description)) { ignored += 1; return; }
    let raw = null;
    let explicit = false;
    if (hasDebCred && amountIdx === undefined) {
      const d = map.debit ? parseAmountLoose(col(r, map.debit[0])) : null;
      const c = map.credit ? parseAmountLoose(col(r, map.credit[0])) : null;
      if (d || c) { raw = Math.abs(c || 0) - Math.abs(d || 0); explicit = true; }
    } else if (amountIdx !== undefined) {
      const det = parseAmountDetailed(col(r, amountIdx));
      if (det && det.cents !== 0) {
        const dcv = dcIdx !== undefined ? dcOf(col(r, dcIdx)) : det.dc;
        if (dcv) { raw = dcv === 'D' ? -Math.abs(det.cents) : Math.abs(det.cents); explicit = true; } else raw = det.cents;
      }
    }
    if (raw === null || raw === 0) { ignored += 1; return; }
    const idv = map.id ? col(r, map.id[0]) : '';
    rows.push({
      line: i + 1, date: date.iso, raw, explicit, description,
      externalId: idv ? `csv:${idv.slice(0, 60)}|${Math.abs(raw)}|${date.iso}` : null,
      bankCategory: map.category ? col(r, map.category[0]) : '', yearInferred: date.inferredYear,
    });
  });

  // Banco e tipo (fatura x extrato) pelas colunas e pelo nome do arquivo
  const sig = names.join(' ');
  let bank = bankFromText(fileName);
  let kindHint = null;
  if (/\bdate\b/.test(sig) && /\bcategory\b/.test(sig) && /\btitle\b/.test(sig)) { bank ||= 'Nubank'; kindHint = 'invoice'; }
  else if (/\bdata\b/.test(sig) && /\bvalor\b/.test(sig) && /\bidentificador\b/.test(sig) && /\bdescricao\b/.test(sig)) { bank ||= 'Nubank'; kindHint = 'statement'; }
  else if (/release date/.test(sig) && /transaction type/.test(sig)) { bank ||= 'Mercado Pago'; kindHint = 'statement'; }
  else if (/data lancamento/.test(sig) && /historico/.test(sig) && /saldo/.test(sig)) { bank ||= 'Inter'; kindHint = 'statement'; }
  if (!kindHint && (/\bestabelecimento\b/.test(sig) || /\bparcelas?\b/.test(sig) || /fatura|invoice/i.test(fileName))) kindHint = 'invoice';
  return { rows, meta: { format: 'csv', bank, kind: kindHint, kindIsHint: !!kindHint, allExplicit: rows.length > 0 && rows.every((x) => x.explicit), ignored, warnings, delimiter: delim } };
}

/* ===================== Texto colado ===================== */

const DATE_TOKEN = /(\d{4}-\d{2}-\d{2})|(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})|(\d{1,2}\s+(?:de\s+)?(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s+(?:de\s+)?\d{4})?)|(\d{1,2}\/\d{1,2})(?![\d/])/i;
const MONEY_TOKEN = /(?:[-\u2212\u2013+]\s*)?(?:R\$\s*)?(?:[-\u2212\u2013+]\s*)?\d+(?:\.\d{3})*,\d{2}(?!\d)-?|(?:[-\u2212\u2013+]\s*)?R\$\s*\d+\.\d{2}(?!\d)/gi;
const SKIP_LINE = /saldo|total da fatura|limite|vencimento|pagamento m[ií]nimo|valor total|fechamento/i;

/** Lê texto colado (cópia de app/internet banking/PDF): uma linha por lançamento, ou data/descrição/valor em linhas separadas. */
export function parseText(text, { defaultYear = null } = {}) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\t/g, '  ').trim());
  const order = detectDateOrder(lines.map((l) => (DATE_TOKEN.exec(l) || [''])[0]));
  const rows = [];
  const warnings = [];
  let ignored = 0;
  let currentDate = null;
  let pendingText = '';
  let twoValues = 0;

  const pushRow = (lineNo, date, desc, money) => {
    const det = parseAmountDetailed(money);
    if (!date || !det || det.cents === 0) { ignored += 1; return; }
    const description = cleanDesc(desc);
    if (isBalanceLine(description)) { ignored += 1; return; }
    rows.push({ line: lineNo, date: date.iso, raw: det.cents, explicit: false, description, externalId: null, bankCategory: '', yearInferred: date.inferredYear });
  };

  lines.forEach((line, idx) => {
    if (!line) { pendingText = ''; return; }
    if (SKIP_LINE.test(line) && !DATE_TOKEN.test(line)) { ignored += 1; pendingText = ''; return; }
    const dm = DATE_TOKEN.exec(line);
    const date = dm ? parseDateLoose(dm[0], { order, defaultYear }) : null;
    let rest = dm && date ? line.replace(dm[0], ' ') : line;
    const monies = [...rest.matchAll(MONEY_TOKEN)].map((m) => m[0]);
    if (monies.length > 1) twoValues += 1;
    const money = monies[0] || null;
    if (money) for (const m of monies) rest = rest.replace(m, ' ');
    rest = rest.replace(/^[\s\-–—|;:,.•*]+|[\s\-–—|;:,.•*]+$/g, '').replace(/\s+/g, ' ');

    if (date && !money && !rest) { currentDate = date; pendingText = ''; return; }
    if (date && money) { currentDate = date; pushRow(idx + 1, date, rest || pendingText, money); pendingText = ''; return; }
    if (!date && money) {
      if (SKIP_LINE.test(line)) { ignored += 1; return; }
      if (currentDate) { pushRow(idx + 1, currentDate, rest || pendingText, money); pendingText = ''; } else ignored += 1;
      return;
    }
    if (date && !money) { currentDate = date; pendingText = rest; return; }
    pendingText = rest; // linha só de texto: pode ser a descrição da próxima linha de valor
  });
  if (twoValues) warnings.push(`${twoValues} linha(s) tinham dois valores; usei o primeiro (confira se o segundo não era o saldo).`);
  return { rows, meta: { format: 'text', bank: '', kind: null, allExplicit: false, ignored, warnings } };
}

/* ===================== Entrada principal ===================== */

export function detectFormat(text, fileName = '') {
  const ext = (/\.([a-z0-9]+)$/i.exec(fileName) || [])[1]?.toLowerCase() || '';
  if (/<OFX|OFXHEADER|<STMTTRN>/i.test(text.slice(0, 20000)) || ext === 'ofx' || ext === 'qfx') return 'ofx';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  return detectDelimiter(text) && findHeader(parseCSVRows(text, detectDelimiter(text))) ? 'csv' : 'text';
}

function fail(error) {
  return { ok: false, error, rows: [], meta: { warnings: [] } };
}

/**
 * Lê qualquer entrada (conteúdo de arquivo ou texto colado).
 * kind: 'auto' | 'statement' | 'invoice' — só afeta linhas sem indicação explícita de entrada/saída.
 */
export function parseStatement(input, { fileName = '', kind = 'auto', now = new Date() } = {}) {
  const text = typeof input === 'string' ? input : '';
  if (!text.trim()) return fail('Não há nada para ler: o arquivo ou o texto está vazio.');
  if (text.length > IMPORT_LIMITS.maxChars) return fail('Arquivo grande demais para importar de uma vez. Exporte um período menor (por exemplo, um mês por vez).');
  // eslint-disable-next-line no-control-regex
  if (/^%PDF/.test(text) || /\u0000/.test(text.slice(0, 4000))) {
    return fail('Este arquivo parece ser PDF ou planilha (binário). Exporte em OFX ou CSV — ou abra o PDF, copie o texto e cole na caixa de texto.');
  }
  const defaultYear = now.getFullYear();
  const format = detectFormat(text, fileName);
  let res;
  if (format === 'ofx') res = parseOFX(text);
  else if (format === 'csv') {
    res = parseCSV(text, { defaultYear, fileName });
    if (!res.rows.length) { const t = parseText(text, { defaultYear }); if (t.rows.length) res = t; }
  } else res = parseText(text, { defaultYear });

  const { rows, meta } = res;
  if (!rows.length) {
    return { ok: false, error: 'Não encontrei lançamentos neste conteúdo. Verifique se é um extrato ou fatura em OFX, CSV ou texto com data, descrição e valor.', rows: [], meta };
  }

  // Datas sem ano: se ficariam no futuro, pertencem ao ano anterior (ex.: fatura de dezembro lida em janeiro)
  const today = todayISO(now);
  const limit = addDays(today, 7);
  let inferred = 0;
  for (const r of rows) {
    if (r.yearInferred) {
      inferred += 1;
      if (r.date > limit) { r.date = `${Number(r.date.slice(0, 4)) - 1}${r.date.slice(4)}`; if (!isValidISODate(r.date)) r.date = `${r.date.slice(0, 8)}28`; }
    }
  }
  if (inferred) meta.warnings.push(`${inferred} data(s) não tinham ano; usei o ano atual (ou o anterior, se a data cairia no futuro). Confira.`);

  let list = rows;
  if (list.length > IMPORT_LIMITS.maxRows) {
    list = list.slice(0, IMPORT_LIMITS.maxRows);
    meta.warnings.push(`O arquivo tem mais de ${IMPORT_LIMITS.maxRows} lançamentos; apenas os primeiros ${IMPORT_LIMITS.maxRows} foram lidos. Importe o restante em outro arquivo.`);
  }
  list.forEach((r, i) => { r.id = `r${i + 1}`; });

  // Tipo do documento (só importa para linhas sem indicação explícita)
  let docKind = kind === 'statement' || kind === 'invoice' ? kind : null;
  let kindAuto = false;
  if (!docKind) {
    kindAuto = true;
    if (meta.kind) docKind = meta.kind;
    else {
      const pos = list.filter((r) => !r.explicit && r.raw > 0).length;
      const neg = list.filter((r) => !r.explicit && r.raw < 0).length;
      if (!pos && !neg) docKind = 'statement';
      else if (!neg) {
        docKind = 'invoice';
        meta.warnings.push('Todos os valores estão positivos: tratei como fatura de cartão (positivo = compra). Se for um extrato de conta, troque o tipo do documento ou use "Inverter entradas e saídas".');
      } else docKind = pos / (pos + neg) >= 0.6 ? 'invoice' : 'statement';
    }
  }
  const dates = list.map((r) => r.date).sort();
  return {
    ok: true,
    format: meta.format,
    rows: list,
    meta: { ...meta, kind: docKind, kindAuto, allExplicit: list.every((r) => r.explicit), period: { from: dates[0], to: dates[dates.length - 1] } },
  };
}
