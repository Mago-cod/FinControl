/**
 * Utilitários monetários.
 * Regra do projeto: todo valor é armazenado em CENTAVOS INTEIROS.
 * A conversão para texto acontece apenas na interface.
 */

export const MAX_CENTS = 99_999_999_999; // R$ 999.999.999,99

/**
 * Converte texto digitado (pt-BR ou formato com ponto decimal) em centavos.
 * Aceita: "1234,56", "1.234,56", "R$ 1.234,56", "1234.56", "1234", "0,5".
 * Retorna null quando a entrada é inválida.
 */
export function parseMoneyToCents(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  if (typeof input !== 'string') return null;

  let s = input.trim().replace(/\s|\u00A0/g, '').replace(/^R\$/i, '');
  if (!s) return null;

  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s)) return null;

  let intPart;
  let decPart = '';
  const lastComma = s.lastIndexOf(',');

  if (lastComma > -1) {
    // Vírgula é o separador decimal (padrão brasileiro)
    intPart = s.slice(0, lastComma);
    decPart = s.slice(lastComma + 1);
    if (decPart.includes('.') || intPart.includes(',')) return null;
    if (intPart.includes('.')) {
      const groups = intPart.split('.');
      if (groups.slice(1).some((g) => g.length !== 3)) return null;
      intPart = groups.join('');
    }
  } else if (s.includes('.')) {
    const parts = s.split('.');
    if (parts.length === 2 && parts[1].length <= 2) {
      intPart = parts[0];
      decPart = parts[1];
    } else {
      if (parts.slice(1).some((p) => p.length !== 3)) return null;
      intPart = parts.join('');
    }
  } else {
    intPart = s;
  }

  if (intPart === '') intPart = '0';
  if (!/^\d+$/.test(intPart)) return null;
  if (decPart !== '' && !/^\d{1,2}$/.test(decPart)) return null;
  if (decPart.length === 1) decPart += '0';

  const cents = Number(intPart) * 100 + Number(decPart || '0');
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

/** Formata centavos como "R$ 1.234,56" (ou "-R$ 1.234,56"). */
export function formatCents(cents, { signed = false } = {}) {
  if (!Number.isFinite(cents)) return 'R$ 0,00';
  const value = Math.round(cents);
  const abs = Math.abs(value);
  const int = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, '0');
  const intStr = String(int).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  let sign = '';
  if (value < 0) sign = '-';
  else if (signed && value > 0) sign = '+';
  return `${sign}R$ ${intStr},${dec}`;
}

/** Formato curto para eixos de gráficos: "R$ 1,2 mil". */
export function formatCentsCompact(cents) {
  const v = cents / 100;
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toFixed(1).replace('.', ',')} mi`;
  if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toFixed(1).replace('.', ',')} mil`;
  return `${sign}R$ ${Math.round(abs)}`;
}

/** Valor para preencher campos de formulário: 123456 -> "1234,56". */
export function centsToInput(cents) {
  if (!Number.isFinite(cents)) return '';
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/** Valor numérico para CSV no padrão brasileiro, sem símbolo: "1234,56". */
export function centsToPlain(cents) {
  return centsToInput(cents);
}

/** Soma segura de centavos. */
export function sumCents(list, pick = (x) => x) {
  let total = 0;
  for (const item of list) total += pick(item);
  return total;
}

/** Percentual (0–100+) com 1 casa; null quando a base é zero ou negativa. */
export function percent(part, total) {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return null;
  return Math.round((part / total) * 1000) / 10;
}

export function formatPercent(value, { signed = false } = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  const str = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1).replace('.', ',');
  const sign = rounded < 0 ? '-' : signed && rounded > 0 ? '+' : '';
  return `${sign}${str}%`;
}
