/**
 * Backup automático em uma pasta escolhida pelo usuário
 * (File System Access API — Chrome e Edge para computador).
 *
 * - A permissão de acesso à pasta é guardada no IndexedDB (o LocalStorage
 *   não consegue armazenar "handles" de arquivos).
 * - A cada alteração (com intervalo de 2,5 s) grava dois arquivos:
 *     fincontrol-backup-automatico.json   → sempre a versão mais recente
 *     fincontrol-backup-AAAA-MM-DD.json   → uma cópia por dia (histórico)
 * - Os navegadores pedem nova autorização após reiniciar; o app avisa.
 * - Dica: escolha uma pasta sincronizada (OneDrive, Google Drive) para ter
 *   uma cópia fora do computador, sem backend.
 */
import { buildBackup } from '../core/backup.js';
import { debounce } from '../ui/dom.js';

const DB_NAME = 'fincontrol-handles';
const STORE = 'handles';
const KEY = 'backup-dir';
export const LATEST_FILE = 'fincontrol-backup-automatico.json';

export function dailyFileName(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `fincontrol-backup-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export function isAutoBackupSupported() {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window && 'indexedDB' in window;
}

export function createAutoBackup({ getData, onWritten = null, onError = null }) {
  const supported = isAutoBackupSupported();
  let handle = null;
  let loaded = false;

  async function load() {
    if (loaded) return handle;
    loaded = true;
    if (!supported) return null;
    try {
      handle = (await idb('readonly', (s) => s.get(KEY))) || null;
    } catch {
      handle = null;
    }
    return handle;
  }

  async function permission(request = false) {
    if (!handle) return 'none';
    const opts = { mode: 'readwrite' };
    try {
      let p = typeof handle.queryPermission === 'function' ? await handle.queryPermission(opts) : 'granted';
      if (p !== 'granted' && request && typeof handle.requestPermission === 'function') p = await handle.requestPermission(opts);
      return p;
    } catch {
      return 'denied';
    }
  }

  async function writeNow(now = new Date()) {
    await load();
    if (!handle || (await permission(false)) !== 'granted') return false;
    const text = JSON.stringify(buildBackup(getData(), now), null, 2);
    for (const name of [LATEST_FILE, dailyFileName(now)]) {
      const fileHandle = await handle.getFileHandle(name, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(text);
      await writable.close();
    }
    if (onWritten) onWritten(now);
    return true;
  }

  const schedule = debounce(() => {
    writeNow().catch((e) => { if (onError) onError(e); });
  }, 2500);

  return {
    supported,
    async status() {
      if (!supported) return { supported: false };
      await load();
      if (!handle) return { supported: true, configured: false };
      return { supported: true, configured: true, folder: handle.name, permission: await permission(false) };
    },
    /** Abre o seletor de pasta (precisa de clique do usuário) e grava o primeiro backup. */
    async choose() {
      const picked = await window.showDirectoryPicker({ id: 'fincontrol-backup', mode: 'readwrite' });
      handle = picked;
      loaded = true;
      await idb('readwrite', (s) => s.put(picked, KEY));
      return writeNow();
    },
    /** Pede novamente a permissão (precisa de clique do usuário). */
    async reauthorize() {
      await load();
      const ok = (await permission(true)) === 'granted';
      if (ok) await writeNow();
      return ok;
    },
    writeNow,
    schedule,
    async disable() {
      handle = null;
      loaded = true;
      try { await idb('readwrite', (s) => s.delete(KEY)); } catch { /* ignore */ }
    },
  };
}
