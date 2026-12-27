/** Gera IDs únicos (UUID v4 quando disponível). */
export function uid(prefix = '') {
  let id;
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    id = globalThis.crypto.randomUUID();
  } else {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return prefix ? `${prefix}_${id}` : id;
}
