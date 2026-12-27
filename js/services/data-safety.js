/**
 * Segurança dos dados: backup manual, lembrete, armazenamento persistente
 * e uso do espaço. Os registros de "último backup" ficam fora dos dados
 * financeiros (chave própria do LocalStorage) para não gerar gravações extras.
 */
import { STORAGE_KEYS } from '../storage.js';
import { backupReminder, storageUsage, hasMeaningfulData } from '../core/safety.js';
import { buildBackup, backupFileName } from '../core/backup.js';
import { downloadFile } from '../ui/dom.js';

/** Total de caracteres usados no LocalStorage desta origem (o limite é compartilhado). */
export function localStorageChars(storage = globalThis.localStorage) {
  let total = 0;
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      total += k.length + (storage.getItem(k) || '').length;
    }
  } catch {
    return 0;
  }
  return total;
}

export function createDataSafety({ store, isDemo }) {
  const metaKey = isDemo ? STORAGE_KEYS.backupMetaDemo : STORAGE_KEYS.backupMetaReal;

  const readMeta = () => {
    try {
      return JSON.parse(localStorage.getItem(metaKey)) || {};
    } catch {
      return {};
    }
  };
  const writeMeta = (patch) => {
    const next = { ...readMeta(), ...patch };
    try { localStorage.setItem(metaKey, JSON.stringify(next)); } catch { /* sem espaço: ignora o registro auxiliar */ }
    return next;
  };

  return {
    readMeta,
    writeMeta,
    exportBackup(now = new Date()) {
      downloadFile(backupFileName(now, isDemo), JSON.stringify(buildBackup(store.get(), now), null, 2));
      writeMeta({ lastManual: now.toISOString() });
    },
    reminder(now = new Date()) {
      const d = store.get();
      const m = readMeta();
      return backupReminder({
        lastManual: m.lastManual, lastAuto: m.lastAuto, reminderDays: d.settings.backup.reminderDays,
        hasData: hasMeaningfulData(d), createdAt: d.meta?.createdAt, now,
      });
    },
    usage() {
      return storageUsage(localStorageChars());
    },
    async persistence() {
      if (!navigator.storage || !navigator.storage.persisted) return { supported: false, persisted: false };
      try {
        return { supported: true, persisted: await navigator.storage.persisted() };
      } catch {
        return { supported: false, persisted: false };
      }
    },
    async requestPersistence() {
      try { localStorage.setItem(STORAGE_KEYS.persistAsked, '1'); } catch { /* ignore */ }
      if (!navigator.storage || !navigator.storage.persist) return false;
      try {
        return await navigator.storage.persist();
      } catch {
        return false;
      }
    },
    persistAsked() {
      try { return localStorage.getItem(STORAGE_KEYS.persistAsked) === '1'; } catch { return true; }
    },
  };
}
