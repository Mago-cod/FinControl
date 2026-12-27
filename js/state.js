/**
 * Store central: mantém os dados em memória, persiste pelo adaptador
 * e notifica a interface. Em caso de falha ao salvar, a alteração é
 * revertida (nenhum dado "fantasma" fica na tela).
 */
import { createDefaultData, migrate } from './core/schema.js';

export function createStore(adapter) {
  let data = null;
  const listeners = new Set();

  const emit = (reason) => {
    for (const fn of listeners) fn(data, reason);
  };

  return {
    adapter,
    async init() {
      const loaded = await adapter.load();
      data = loaded ? migrate(loaded) : createDefaultData();
      return data;
    },
    get() {
      return data;
    },
    /** Substitui os dados e persiste. Recebe o novo objeto ou uma função (dados) => novosDados. */
    async commit(nextOrFn, reason = 'update') {
      const prev = data;
      const next = typeof nextOrFn === 'function' ? nextOrFn(data) : nextOrFn;
      const stamped = { ...next, meta: { ...next.meta, updatedAt: new Date().toISOString() } };
      data = stamped;
      try {
        await adapter.save(stamped);
      } catch (e) {
        data = prev;
        throw e;
      }
      emit(reason);
      return data;
    },
    /** Recarrega do armazenamento (ex.: alteração em outra aba). */
    async reload() {
      const loaded = await adapter.load();
      data = loaded ? migrate(loaded) : createDefaultData();
      emit('reload');
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
