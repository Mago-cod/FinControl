/**
 * Regras puras de segurança dos dados: lembrete de backup e uso do armazenamento.
 */

/** Limite aproximado do LocalStorage por origem, em caracteres (estimativa conservadora). */
export const LOCAL_STORAGE_SOFT_LIMIT = 5_000_000;

const DAY = 86_400_000;

export function daysSince(isoTimestamp, now = new Date()) {
  if (!isoTimestamp) return null;
  const t = Date.parse(isoTimestamp);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / DAY));
}

/** Data do backup mais recente entre o manual e o automático. */
export function latestBackup(lastManual, lastAuto) {
  const list = [lastManual, lastAuto].filter((x) => x && !Number.isNaN(Date.parse(x)));
  if (!list.length) return null;
  return list.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

/**
 * Decide se o lembrete de backup deve aparecer.
 * - Desativado quando reminderDays = 0 ou quando ainda não há dados.
 * - Sem nenhum backup: lembra a partir do segundo dia de uso.
 */
export function backupReminder({ lastManual = null, lastAuto = null, reminderDays = 7, hasData = false, createdAt = null, now = new Date() } = {}) {
  const last = latestBackup(lastManual, lastAuto);
  const days = daysSince(last, now);
  if (!reminderDays || !hasData) return { due: false, last, days };
  if (!last) {
    const age = daysSince(createdAt, now) ?? 0;
    return { due: age >= 1, last: null, days: null };
  }
  return { due: days >= reminderDays, last, days };
}

/** Uso estimado do LocalStorage. */
export function storageUsage(chars, limit = LOCAL_STORAGE_SOFT_LIMIT) {
  const used = Math.max(0, chars || 0);
  const pct = Math.min(100, Math.round((used / limit) * 1000) / 10);
  let level = 'ok';
  if (pct >= 90) level = 'critical';
  else if (pct >= 70) level = 'warning';
  return { chars: used, limit, pct, level };
}

/** "1,23 MB" / "456 KB" a partir de um número de bytes/caracteres. */
export function formatSize(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace('.', ',')} MB`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} KB`;
  return `${n} B`;
}

export function hasMeaningfulData(data) {
  return !!data && (data.transactions.length > 0 || data.goals.length > 0 || data.budgets.length > 0);
}
