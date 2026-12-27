/**
 * Camada de persistência.
 *
 * DECISÃO TÉCNICA: LocalStorage.
 * - O volume esperado (milhares de transações) cabe com folga no limite
 *   de ~5 MB por origem (cada transação ocupa ~300 bytes em JSON).
 * - A gravação é atômica (um único JSON), o que simplifica versionamento,
 *   backup e restauração.
 * - A interface deste módulo é ASSÍNCRONA (Promises), portanto pode ser
 *   trocada por IndexedDB ou por uma API REST sem alterar o restante do app.
 *
 * Para trocar o armazenamento, implemente um adaptador com os métodos
 * load(), save(data), clear() e registre-o em app.js.
 */

export class StorageError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'StorageError';
    this.cause = cause;
  }
}

export const STORAGE_KEYS = {
  real: 'fincontrol.data.v1',
  demo: 'fincontrol.demo.v1',
  mode: 'fincontrol.mode',
  backupMetaReal: 'fincontrol.backup.meta',
  backupMetaDemo: 'fincontrol.demo.backup.meta',
  persistAsked: 'fincontrol.persist.asked',
  pwaDev: 'fincontrol.pwa.dev',
};

export class LocalStorageAdapter {
  constructor(key, storage = globalThis.localStorage) {
    this.key = key;
    this.storage = storage;
  }

  async load() {
    let text;
    try {
      text = this.storage.getItem(this.key);
    } catch (e) {
      throw new StorageError('Não foi possível acessar o armazenamento do navegador.', e);
    }
    if (text === null) return null;
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new StorageError('Os dados salvos estão corrompidos.', e);
    }
  }

  async save(data) {
    try {
      this.storage.setItem(this.key, JSON.stringify(data));
    } catch (e) {
      const quota = e && (e.name === 'QuotaExceededError' || e.code === 22);
      throw new StorageError(quota ? 'Espaço de armazenamento do navegador esgotado. Exporte um backup e libere espaço.' : 'Não foi possível salvar os dados.', e);
    }
  }

  async clear() {
    this.storage.removeItem(this.key);
  }

  /** Conteúdo bruto atual (cópia de segurança e cálculo de uso). */
  readRaw() {
    try {
      return this.storage.getItem(this.key);
    } catch {
      return null;
    }
  }
}

/** Adaptador em memória: usado nos testes e quando o LocalStorage não está disponível. */
export class MemoryStorageAdapter {
  constructor(initial = null) {
    this.value = initial ? JSON.stringify(initial) : null;
  }

  async load() {
    return this.value ? JSON.parse(this.value) : null;
  }

  async save(data) {
    this.value = JSON.stringify(data);
  }

  async clear() {
    this.value = null;
  }

  readRaw() {
    return this.value;
  }
}

export function isLocalStorageAvailable(storage = globalThis.localStorage) {
  try {
    const k = '__fincontrol_test__';
    storage.setItem(k, '1');
    storage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}
