/**
 * Motor da importação de extratos: revisão, categorias sugeridas (que aprendem),
 * proteção contra lançamentos em dobro e desfazer por lote.
 * Funções puras (sem DOM e sem rede): recebem dados e devolvem NOVOS dados.
 *
 * Fluxo:  parseStatement() → buildReview() → (usuário revisa) → applyImport()
 *                                                        └→ undoImport() desfaz o lote
 */
import { uid } from './ids.js';
import { todayISO, diffDays } from './dates.js';
import { buildTransaction } from './transactions.js';
import { stripAccents, hashString } from './import-parsers.js';

export const MAX_RULES = 500;
export const MAX_BATCHES = 200;
const FUZZY_DAYS = 3;

/* ===================== Texto e comerciantes ===================== */

/** MAIÚSCULAS, sem acento, só letras/números separados por espaço. */
export function normalizeDesc(s) {
  return stripAccents(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const STOP = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'LTDA', 'ME', 'EPP', 'SA', 'S', 'A', 'EIRELI', 'COM', 'BR', 'BRA', 'CNPJ', 'CPF', 'EM', 'NO', 'NA', 'PARA', 'POR', 'COMPRAS']);
const NOISE = [
  /\bTRANSFERENCIA (PIX )?(ENVIADA|RECEBIDA|ENVIADO|RECEBIDO)\b/g,
  /\bTRANSFERENCIA\b/g,
  /\bPIX (ENVIADO|RECEBIDO|ENVIADA|RECEBIDA|QR CODE|QRCODE|AGENDADO|COBRANCA)\b/g,
  /\bPIX\b/g,
  /\bCOMPRA (NO |COM |DE )?(CARTAO )?(DE )?(DEBITO|CREDITO)\b/g,
  /\bCOMPRA\b/g,
  /\bPAGAMENTO (DE |DA |DO )?(BOLETO|FATURA|CONTA|TITULO)\b/g,
  /\bPAGAMENTO\b/g,
  /\b(PGTO|PAGTO|PAG)\b/g,
  /\bDEBITO AUTOMATICO\b|\bDEB AUT\b/g,
  /\b(TED|DOC)\b/g,
  /\b(DEBITO|CREDITO|DEB|CRED)\b/g,
  /\b(ENVIADO|ENVIADA|RECEBIDO|RECEBIDA)\b/g,
  /\bPARC(ELA)?\b/g,
];
const GENERIC_KEYS = new Set(['PIX', 'TED', 'DOC', 'BOLETO', 'SAQUE', 'TARIFA', 'DEPOSITO', 'CARTAO', 'CONTA', 'FATURA', 'TITULO', 'DINHEIRO']);

/** Palavras que identificam o comerciante (sem ruído do tipo "compra no débito", códigos e números). */
export function descTokens(desc) {
  let n = normalizeDesc(desc);
  for (const re of NOISE) n = n.replace(re, ' ');
  return n.split(' ').filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+$/.test(t));
}

/** Chave estável do comerciante (usada para aprender): 2 palavras; 3 em transferências (nomes de pessoas). */
export function merchantKey(desc) {
  const tokens = descTokens(desc);
  if (!tokens.length) return '';
  const transfer = /\b(PIX|TRANSFERENCIA|TED|DOC)\b/.test(normalizeDesc(desc));
  return tokens.slice(0, transfer ? 3 : 2).join(' ');
}

/** Chave para APRENDER: descarta chaves genéricas demais (ex.: "PIX", "SAQUE"). */
export function learnKey(desc) {
  const key = merchantKey(desc);
  if (!key || key.length < 3) return '';
  if (key.split(' ').every((t) => GENERIC_KEYS.has(t) || t.length < 3)) return '';
  return key;
}

const SMALL_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'a', 'o', 'com', 'por', 'para']);
/** "COMPRA NO DEBITO PAO DE ACUCAR" → "Compra No Debito Pao de Acucar" (só quando tudo está em maiúsculas). */
export function prettyDescription(s) {
  const text = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!text || /[a-zà-ÿ]/.test(text) || !/[A-ZÀ-Ý]/.test(text)) return text;
  return text.toLowerCase().split(' ').map((w, i) => {
    if (i > 0 && SMALL_WORDS.has(w)) return w;
    if (w.length <= 2) return w.toUpperCase();
    return w.replace(/(^|[-/*.])([a-zà-ÿ])/g, (_, p, c) => p + c.toUpperCase());
  }).join(' ');
}

/** Pagamento de fatura do cartão (contar de novo duplicaria os gastos que já estão na fatura). */
export function isInvoicePayment(desc, kind = 'statement') {
  const n = normalizeDesc(desc);
  if (/\b(PAGAMENTO|PGTO|PAGTO|PAG)( DA| DE| DO)? FATURA\b|\bFATURA( DO)? CARTAO\b|\bFATURA PAGA\b|\bPAGAMENTO FATURA\b/.test(n)) return true;
  if (kind === 'invoice' && /\b(PAGAMENTO (RECEBIDO|EFETUADO|ON ?LINE|EM CONTA)|PAGAMENTO OBRIGADO|CREDITO DE PAGAMENTO)\b/.test(n)) return true;
  return false;
}

export function guessPaymentMethod(desc, kind = 'statement') {
  const n = normalizeDesc(desc);
  if (/\bPIX\b/.test(n)) return 'pix';
  if (/\b(BOLETO|TITULO)\b/.test(n)) return 'boleto';
  if (/\b(DEBITO AUTOMATICO|DEB AUT)\b/.test(n)) return 'auto';
  if (/\b(TED|DOC|TRANSFERENCIA)\b/.test(n)) return 'transfer';
  if (/\b(SAQUE|DINHEIRO)\b/.test(n)) return 'cash';
  if (kind === 'invoice' || /\bCREDITO\b|\bPARC\b/.test(n)) return 'credit';
  if (/\bDEBITO\b/.test(n)) return 'debit';
  return 'other';
}

/* ===================== Categorias sugeridas ===================== */

// Palavra inteira por padrão; termina com * = prefixo (ex.: FARMAC* → FARMACIA). Termos maiores vencem os menores.
const DICT = {
  expense: {
    cat_food: ['IFOOD', 'RAPPI', 'AIQFOME', 'UBER EATS', 'MERCADO*', 'SUPERMERCADO*', 'MERCADINHO*', 'HIPERMERCADO*', 'ATACADAO', 'ATACADISTA*', 'ASSAI', 'CARREFOUR', 'PAO DE ACUCAR', 'BOMPRECO', 'GBARBOSA', 'PADARIA*', 'PANIFICADORA*', 'RESTAURANTE*', 'LANCHONETE*', 'PIZZARIA*', 'HAMBURGUERIA*', 'BURGER*', 'MC DONALDS', 'MCDONALDS', 'BURGER KING', 'SUBWAY', 'HABIBS', 'OUTBACK', 'CAFE*', 'CAFETERIA*', 'SORVETERIA*', 'ACOUGUE*', 'HORTIFRUTI*', 'SACOLAO*', 'CHURRASC*', 'PASTELARIA*', 'DOCERIA*', 'COCO BAMBU', 'GIRAFFAS', 'KFC', 'DOMINOS', 'SPOLETO', 'SUSHI*', 'ESPETINHO*', 'LANCHES', 'PADOCA'],
    cat_transport: ['UBER', '99 POP', '99POP', '99 TAXI', '99TAXI', '99 APP', 'CABIFY', 'POSTO*', 'COMBUSTIVEL*', 'SHELL', 'IPIRANGA', 'PETROBRAS', 'ESTACIONAMENTO*', 'SEM PARAR', 'CONECTCAR', 'VELOE', 'PEDAGIO*', 'METRO', 'CPTM', 'BILHETE UNICO', 'OFICINA*', 'AUTOPECAS', 'BORRACHARIA*', 'LAVA JATO', 'DETRAN', 'IPVA', 'LICENCIAMENTO', 'MOBILIDADE', 'CARTAO VEM'],
    cat_health: ['FARMACIA*', 'DROGARIA*', 'DROGA RAIA', 'DROGASIL', 'PAGUE MENOS', 'PACHECO', 'DROGAL', 'ULTRAFARMA', 'HOSPITAL*', 'CLINICA*', 'LABORATORIO*', 'UNIMED', 'HAPVIDA', 'AMIL', 'SULAMERICA', 'ODONTO*', 'DENTISTA*', 'PSICOLOG*', 'CONSULTA MEDICA', 'ACADEMIA*', 'SMART FIT', 'SMARTFIT', 'BLUEFIT', 'FISIOTERAP*', 'OPTICA*', 'OTICA*'],
    cat_education: ['ESCOLA*', 'COLEGIO*', 'FACULDADE*', 'UNIVERSIDADE*', 'UDEMY', 'ALURA', 'COURSERA', 'CURSO*', 'LIVRARIA*', 'SARAIVA', 'ESTACIO', 'UNINASSAU', 'KUMON'],
    cat_leisure: ['CINEMA*', 'CINEMARK', 'INGRESSO*', 'SYMPLA', 'EVENTIM', 'TEATRO*', 'BAR', 'BOTECO*', 'PARQUE*', 'STEAM', 'PLAYSTATION', 'XBOX', 'NINTENDO', 'HOTEL*', 'POUSADA*', 'AIRBNB', 'BOOKING', 'DECOLAR', 'CVC', 'LATAM', 'GOL LINHAS', 'AZUL LINHAS', 'VIAGEM*', 'SHOW*', 'BALADA*', 'CLUBE*', 'BARZINHO*'],
    cat_subscriptions: ['NETFLIX', 'SPOTIFY', 'DISNEY', 'DISNEY PLUS', 'HBO MAX', 'HBOMAX', 'PRIME VIDEO', 'AMAZON PRIME', 'AMAZONPRIME', 'YOUTUBE', 'GOOGLE ONE', 'GOOGLE STORAGE', 'ICLOUD', 'APPLE COM BILL', 'MICROSOFT', 'CHATGPT', 'OPENAI', 'ANTHROPIC', 'CLAUDE', 'GLOBOPLAY', 'PARAMOUNT', 'CRUNCHYROLL', 'DEEZER', 'LINKEDIN', 'CANVA', 'ADOBE', 'DROPBOX', 'GITHUB', 'NOTION', 'TINDER', 'TELECINE', 'APPLE MUSIC'],
    cat_housing: ['ALUGUEL*', 'CONDOMINIO*', 'IPTU', 'IMOBILIARIA*', 'FINANCIAMENTO HABITACIONAL'],
    cat_bills: ['ENEL', 'NEOENERGIA', 'CELPE', 'COELBA', 'CEMIG', 'CPFL', 'LIGHT SA', 'ENERGISA', 'EQUATORIAL', 'COMPESA', 'SABESP', 'COPASA', 'SANEPAR', 'EMBASA', 'CAGECE', 'AGUA*', 'ENERGIA*', 'CLARO', 'VIVO', 'TIM', 'INTERNET*', 'TELEFON*', 'COMGAS', 'GAS NATURAL', 'TARIFA*', 'IOF', 'ANUIDADE', 'JUROS*', 'ENCARGOS', 'SEGURO*'],
    cat_shopping: ['MERCADO LIVRE', 'MERCADOLIVRE', 'AMAZON', 'SHEIN', 'SHOPEE', 'ALIEXPRESS', 'MAGAZINE LUIZA', 'MAGALU', 'AMERICANAS', 'CASAS BAHIA', 'RENNER', 'RIACHUELO', 'ZARA', 'NIKE', 'ADIDAS', 'CENTAURO', 'KABUM', 'PONTO FRIO', 'LEROY MERLIN', 'TELHANORTE', 'LOJA*', 'BOTICARIO', 'NATURA', 'SEPHORA', 'ARAMIS', 'DAFITI', 'NETSHOES', 'PETZ', 'COBASI', 'CAMICADO', 'TOK STOK', 'FAST SHOP', 'SAMSUNG'],
    cat_expense_other: ['MERCADO PAGO', 'MERCADOPAGO', 'PICPAY', 'SAQUE*'],
  },
  income: {
    cat_salary: ['SALARIO', 'FOLHA DE PAGAMENTO', 'FOLHA PAGAMENTO', 'PROVENTOS', 'ADIANTAMENTO SALARIAL', 'DECIMO TERCEIRO', '13 SALARIO', 'REMUNERACAO'],
    cat_yield: ['RENDIMENTO*', 'JUROS S CAPITAL', 'JCP', 'DIVIDENDO*', 'CDB', 'RDB', 'TESOURO DIRETO', 'LCI', 'LCA', 'RENTABILIDADE'],
    cat_refund: ['ESTORNO*', 'REEMBOLSO*', 'DEVOLUCAO', 'CASHBACK'],
    cat_freelance: ['FREELA*', 'HONORARIOS', 'PRESTACAO DE SERVICO*', 'SERVICOS PRESTADOS'],
  },
};
const BANK_CATEGORY = {
  RESTAURANTE: 'cat_food', SUPERMERCADO: 'cat_food', ALIMENTACAO: 'cat_food', TRANSPORTE: 'cat_transport', SAUDE: 'cat_health',
  EDUCACAO: 'cat_education', LAZER: 'cat_leisure', VIAGEM: 'cat_leisure', ENTRETENIMENTO: 'cat_leisure', VESTUARIO: 'cat_shopping',
  COMPRAS: 'cat_shopping', ASSINATURAS: 'cat_subscriptions',
};

const BUILTIN = [];
for (const [type, groups] of Object.entries(DICT)) {
  for (const [cat, kws] of Object.entries(groups)) {
    for (const kw of kws) {
      const prefix = kw.endsWith('*');
      const clean = kw.replace(/\*$/, '');
      BUILTIN.push({ type, cat, kw: clean, prefix, len: clean.length });
    }
  }
}
BUILTIN.sort((a, b) => b.len - a.len);

/**
 * Sugere a categoria. Ordem: regra APRENDIDA com suas correções → dicionário embutido →
 * categoria do banco (quando existe) → "Outros" (marcada como sem sugestão).
 * Retorna { categoryId, source: 'learned' | 'auto' | 'bank' | 'none', ruleId? }.
 */
export function suggestCategory(desc, type, { categories, rules = [], bankCategory = '' } = {}) {
  const usable = (id) => { const c = categories.find((x) => x.id === id); return !!c && !c.archived && c.type === type; };
  const joined = ` ${descTokens(desc).join(' ')} `;
  if (joined.trim()) {
    const hit = rules
      .filter((r) => r.type === type && usable(r.categoryId) && joined.includes(` ${r.key} `))
      .sort((a, b) => b.key.length - a.key.length || (b.hits || 0) - (a.hits || 0) || String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    if (hit) return { categoryId: hit.categoryId, source: 'learned', ruleId: hit.id };
  }
  const n = ` ${normalizeDesc(desc)} `;
  for (const e of BUILTIN) {
    if (e.type !== type || !usable(e.cat)) continue;
    if (e.prefix ? n.includes(` ${e.kw}`) : n.includes(` ${e.kw} `)) return { categoryId: e.cat, source: 'auto' };
  }
  if (type === 'expense' && bankCategory) {
    const id = BANK_CATEGORY[normalizeDesc(bankCategory).replace(/ /g, '')];
    if (id && usable(id)) return { categoryId: id, source: 'bank' };
  }
  const fallback = type === 'expense' ? 'cat_expense_other' : 'cat_income_other';
  if (usable(fallback)) return { categoryId: fallback, source: 'none' };
  const any = categories.find((c) => !c.archived && c.type === type);
  return { categoryId: any ? any.id : '', source: 'none' };
}

/* ===================== Revisão ===================== */

function deriveType(row, kind, invert) {
  let t;
  if (row.explicit) t = row.raw < 0 ? 'expense' : 'income';
  else if (kind === 'invoice') t = row.raw >= 0 ? 'expense' : 'income';
  else t = row.raw < 0 ? 'expense' : 'income';
  if (invert) t = t === 'expense' ? 'income' : 'expense';
  return t;
}

/**
 * Transforma as linhas lidas em linhas de REVISÃO, já com tipo, categoria sugerida e
 * proteção contra duplicatas. status: 'new' | 'duplicate' | 'maybe' | 'skip'.
 *  - duplicate: mesmo identificador do banco (FITID) ou mesma chave data+valor+descrição já importada
 *               (com contagem de ocorrências: dois cafés iguais no mesmo dia NÃO são confundidos);
 *  - maybe:     já existe um lançamento (digitado por você) com mesmo valor e data próxima (±3 dias);
 *  - skip:      pagamento de fatura (contar de novo duplicaria os gastos da fatura).
 */
export function buildReview(data, parsedRows, { kind = 'statement', invert = false, today = todayISO() } = {}) {
  const rules = data.categoryRules || [];
  const byKey = new Map();
  const byExt = new Map();
  for (const t of data.transactions) {
    if (t.importKey) byKey.set(t.importKey, t);
    if (t.externalId) byExt.set(t.externalId, t);
  }
  const matchedTx = new Set();
  const occ = new Map();

  const rows = parsedRows.map((p) => {
    const type = deriveType(p, kind, invert);
    const original = p.description || '';
    const description = (prettyDescription(original) || 'Lançamento importado').slice(0, 80);
    const amountCents = Math.abs(p.raw);
    const base = `${p.date}|${amountCents}|${normalizeDesc(original)}`;
    const n = (occ.get(base) || 0) + 1;
    occ.set(base, n);
    const importKey = `${hashString(base)}#${n}`;
    const sug = suggestCategory(original, type, { categories: data.categories, rules, bankCategory: p.bankCategory });
    const row = {
      id: p.id, line: p.line, date: p.date, type, type0: type, amountCents, originalDescription: original, description,
      categoryId: sug.categoryId, suggestion: sug, userCat: false, userDesc: false,
      importKey, externalId: p.externalId || null, paymentMethod: guessPaymentMethod(original, kind), bankCategory: p.bankCategory || '',
      status: 'new', reason: '', match: null, selected: true,
    };
    const exact = (row.externalId && byExt.get(row.externalId)) || byKey.get(importKey);
    if (exact) {
      matchedTx.add(exact.id);
      row.status = 'duplicate';
      row.reason = row.externalId && byExt.get(row.externalId) ? 'Já importado (mesmo identificador do banco).' : 'Já importado antes (mesma data, valor e descrição).';
      row.match = { id: exact.id, description: exact.description, date: exact.date };
    } else if (isInvoicePayment(original, kind)) {
      row.status = 'skip';
      row.reason = 'Pagamento de fatura de cartão: as compras já estão na fatura. Se você NÃO importar a fatura, marque para contar este gasto.';
    }
    row.selected = row.status === 'new';
    return row;
  });

  // Possíveis duplicatas de lançamentos digitados à mão (mesmo valor e data próxima)
  const pool = new Map();
  for (const t of data.transactions) {
    if (matchedTx.has(t.id)) continue;
    const k = `${t.type}|${t.amountCents}`;
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(t);
  }
  for (const row of rows) {
    if (row.status !== 'new') continue;
    const list = pool.get(`${row.type}|${row.amountCents}`);
    if (!list) continue;
    let best = null;
    let bestDiff = Infinity;
    for (const t of list) {
      if (matchedTx.has(t.id)) continue;
      const diff = Math.abs(diffDays(t.date, row.date));
      if (diff <= FUZZY_DAYS && diff < bestDiff) { best = t; bestDiff = diff; }
    }
    if (best) {
      matchedTx.add(best.id);
      row.status = 'maybe';
      row.selected = false;
      row.match = { id: best.id, description: best.description, date: best.date };
      row.reason = `Parece com “${best.description}” já lançado${bestDiff ? ` com ${bestDiff} dia(s) de diferença` : ' na mesma data'}. Marque só se for outro gasto.`;
    }
  }
  return rows;
}

/** Troca entrada/saída de UMA linha e refaz a sugestão de categoria. */
export function flipRowType(row, data) {
  const type = row.type === 'expense' ? 'income' : 'expense';
  const sug = suggestCategory(row.originalDescription, type, { categories: data.categories, rules: data.categoryRules || [], bankCategory: row.bankCategory });
  return { ...row, type, categoryId: sug.categoryId, suggestion: sug, userCat: false };
}

/**
 * Quando você corrige a categoria de uma linha, aplica o mesmo às outras linhas do mesmo
 * comerciante ainda não corrigidas. Muta `rows` e devolve quantas outras linhas mudaram.
 */
export function propagateCategory(rows, changed) {
  const key = learnKey(changed.originalDescription);
  if (!key) return 0;
  let n = 0;
  for (const r of rows) {
    if (r === changed || r.type !== changed.type || r.userCat || learnKey(r.originalDescription) !== key) continue;
    r.categoryId = changed.categoryId;
    r.userCat = true;
    n += 1;
  }
  return n;
}

/** Preserva suas edições ao recalcular a revisão (trocar tipo do documento, inverter etc.). */
export function carryEdits(newRows, oldRows) {
  const old = new Map(oldRows.map((r) => [r.id, r]));
  for (const r of newRows) {
    const o = old.get(r.id);
    if (!o) continue;
    if (o.userDesc) { r.description = o.description; r.userDesc = true; }
    if (o.userCat && o.type === r.type) { r.categoryId = o.categoryId; r.userCat = true; }
  }
  return newRows;
}

export function summarizeReview(rows) {
  const s = { total: rows.length, new: 0, duplicate: 0, maybe: 0, skip: 0, selected: 0, income: 0, expense: 0, impact: 0, noSuggestion: 0 };
  for (const r of rows) {
    s[r.status] += 1;
    if (r.suggestion?.source === 'none' && !r.userCat && (r.status === 'new' || r.status === 'maybe')) s.noSuggestion += 1;
    if (!r.selected) continue;
    s.selected += 1;
    if (r.type === 'income') s.income += r.amountCents; else s.expense += r.amountCents;
  }
  s.impact = s.income - s.expense;
  return s;
}

/* ===================== Aprender com as correções ===================== */

/**
 * Atualiza as regras com as linhas importadas:
 *  - você mudou a categoria → cria/atualiza a regra desse comerciante;
 *  - você manteve uma sugestão aprendida → reforça a regra (hits).
 * Sugestões do dicionário embutido que você aceitou não viram regra (já são automáticas).
 */
export function learnFromReview(rules, rows, now = new Date()) {
  const iso = now.toISOString();
  const out = rules.map((r) => ({ ...r }));
  let learned = 0;
  let updated = 0;
  for (const r of rows) {
    const key = learnKey(r.originalDescription);
    if (!key || !r.categoryId) continue;
    const idx = out.findIndex((x) => x.key === key && x.type === r.type);
    if (r.userCat) {
      if (idx < 0) { out.push({ id: uid('rul'), key, type: r.type, categoryId: r.categoryId, hits: 1, createdAt: iso, updatedAt: iso }); learned += 1; }
      else if (out[idx].categoryId === r.categoryId) { out[idx].hits = (out[idx].hits || 0) + 1; out[idx].updatedAt = iso; }
      else { out[idx] = { ...out[idx], categoryId: r.categoryId, hits: 1, updatedAt: iso }; updated += 1; }
    } else if (idx >= 0 && out[idx].categoryId === r.categoryId) {
      out[idx].hits = (out[idx].hits || 0) + 1;
      out[idx].updatedAt = iso;
    }
  }
  out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || (b.hits || 0) - (a.hits || 0));
  return { rules: out.slice(0, MAX_RULES), learned, updated };
}

/* ===================== Aplicar e desfazer ===================== */

/**
 * Cria os lançamentos das linhas marcadas, grava o lote no histórico e aprende as regras.
 * Não altera `data` (devolve uma cópia nova). Linhas inválidas são puladas e reportadas.
 */
export function applyImport(data, rows, info = {}, { now = new Date(), today = todayISO(now) } = {}) {
  const batchId = `imp_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const created = [];
  const createdRows = [];
  const skipped = [];
  for (const r of rows.filter((x) => x.selected)) {
    try {
      const tx = buildTransaction(data, {
        type: r.type,
        description: r.description || 'Lançamento importado',
        amountCents: r.amountCents,
        categoryId: r.categoryId,
        date: r.date,
        status: r.date > today ? 'pending' : 'paid',
        paymentMethod: r.paymentMethod,
        notes: r.userDesc && r.originalDescription ? `Original: ${r.originalDescription}`.slice(0, 500) : '',
        importId: batchId,
        importKey: r.importKey,
        externalId: r.externalId,
      }, { now, today });
      created.push(tx);
      createdRows.push(r);
    } catch (e) {
      skipped.push({ id: r.id, description: r.description, reason: e.message });
    }
  }
  if (!created.length) return { data, batch: null, created: [], skipped, rules: { learned: 0, updated: 0 } };

  const learn = learnFromReview(data.categoryRules || [], createdRows, now);
  let income = 0;
  let expense = 0;
  for (const t of created) { if (t.type === 'income') income += t.amountCents; else expense += t.amountCents; }
  const batch = {
    id: batchId, at: now.toISOString(), fileName: String(info.fileName || '').slice(0, 80), source: info.source || 'text',
    bank: String(info.bank || '').slice(0, 40), kind: info.kind === 'invoice' ? 'invoice' : 'statement',
    count: created.length, incomeCents: income, expenseCents: expense,
  };
  return {
    data: {
      ...data,
      transactions: [...data.transactions, ...created],
      categoryRules: learn.rules,
      imports: [batch, ...(data.imports || [])].slice(0, MAX_BATCHES),
    },
    batch, created, skipped, rules: { learned: learn.learned, updated: learn.updated },
  };
}

/** Desfaz um lote inteiro: remove só os lançamentos daquele lote. As regras aprendidas permanecem. */
export function undoImport(data, batchId) {
  const batch = (data.imports || []).find((b) => b.id === batchId) || null;
  const removedTx = data.transactions.filter((t) => t.importId === batchId);
  return {
    data: {
      ...data,
      transactions: data.transactions.filter((t) => t.importId !== batchId),
      imports: (data.imports || []).filter((b) => b.id !== batchId),
    },
    batch,
    removed: removedTx.length,
    edited: removedTx.filter((t) => t.updatedAt !== t.createdAt).length,
  };
}
