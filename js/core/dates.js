/**
 * Datas são armazenadas como strings ISO locais "AAAA-MM-DD" (sem fuso),
 * e meses como "AAAA-MM". Isso evita deslocamentos causados por fuso horário.
 */

export const MONTH_NAMES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
export const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const pad = (n) => String(n).padStart(2, '0');

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO(now = new Date()) {
  return toISODate(now);
}

export function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 1900 || y > 2200 || m < 1 || m > 12) return false;
  return d >= 1 && d <= daysInMonth(y, m);
}

export function isValidMonthKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  const [y, m] = value.split('-').map(Number);
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12;
}

export function parseISO(value) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function monthKeyOf(isoDate) {
  return isoDate.slice(0, 7);
}

export function currentMonthKey(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

export function addMonths(monthKey, n) {
  const [y, m] = monthKey.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export function monthDiff(fromKey, toKey) {
  const [y1, m1] = fromKey.split('-').map(Number);
  const [y2, m2] = toKey.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

export function monthRange(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return { start: `${monthKey}-01`, end: `${monthKey}-${pad(daysInMonth(y, m))}` };
}

export function addDays(isoDate, n) {
  const d = parseISO(isoDate);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** Diferença em dias (b - a). */
export function diffDays(a, b) {
  const ms = parseISO(b).getTime() - parseISO(a).getTime();
  return Math.round(ms / 86_400_000);
}

export function formatDateBR(isoDate) {
  if (!isValidISODate(isoDate)) return '—';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

/** Data e hora a partir de um timestamp ISO completo: "27/12/2026 às 18:30". */
export function formatDateTimeBR(isoTimestamp) {
  if (!isoTimestamp) return '—';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '—';
  return `${formatDateBR(toISODate(d))} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatMonthLabel(monthKey, { short = false } = {}) {
  const [y, m] = monthKey.split('-').map(Number);
  if (short) return `${MONTH_SHORT[m - 1]}/${String(y).slice(2)}`;
  return `${MONTH_NAMES[m - 1]} de ${y}`;
}

export function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

export function formatLongDate(now = new Date()) {
  return `${capitalize(WEEKDAYS[now.getDay()])}, ${now.getDate()} de ${MONTH_NAMES[now.getMonth()]} de ${now.getFullYear()}`;
}

export function weekdayOf(isoDate) {
  return parseISO(isoDate).getDay();
}

/** Lista de meses (inclusive) de from até to. */
export function monthsBetween(fromKey, toKey) {
  const out = [];
  const n = monthDiff(fromKey, toKey);
  for (let i = 0; i <= n; i += 1) out.push(addMonths(fromKey, i));
  return out;
}
