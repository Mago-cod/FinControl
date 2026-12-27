/**
 * PWA: registro do service worker, aviso de nova versão e instalação.
 *
 * Em desenvolvimento (localhost / 127.0.0.1) o service worker fica DESATIVADO
 * por padrão, para que suas edições no código apareçam imediatamente.
 * Para testar o modo offline localmente, rode no console do navegador:
 *   localStorage.setItem('fincontrol.pwa.dev', '1')   e recarregue.
 */
import { STORAGE_KEYS } from '../storage.js';

let registration = null;
let deferredPrompt = null;
let userRequestedUpdate = false;
let initialized = false;
const listeners = new Set();

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isDevHost() {
  return ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}

export function swEnabled() {
  if (!('serviceWorker' in navigator) || window.location.protocol === 'file:') return false;
  if (isDevHost()) {
    try { return localStorage.getItem(STORAGE_KEYS.pwaDev) === '1'; } catch { return false; }
  }
  return true;
}

export function pwaState() {
  return {
    swSupported: 'serviceWorker' in navigator,
    swActive: !!registration,
    devDisabled: isDevHost() && !swEnabled(),
    updateAvailable: !!(registration && registration.waiting && navigator.serviceWorker.controller),
    canInstall: !!deferredPrompt,
    installed: isStandalone(),
  };
}

function emit() {
  for (const fn of listeners) fn(pwaState());
}

export function onPWAChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function initPWA({ onUpdate = null } = {}) {
  if (initialized) return;
  initialized = true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit();
  });
  if (!('serviceWorker' in navigator)) return;

  if (!swEnabled()) {
    // Desenvolvimento: remove service workers antigos para não servir arquivos desatualizados.
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    } catch { /* ignore */ }
    emit();
    return;
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (userRequestedUpdate) window.location.reload();
  });

  try {
    registration = await navigator.serviceWorker.register('sw.js');
  } catch (e) {
    console.warn('Service worker não registrado:', e);
    emit();
    return;
  }

  const notify = () => {
    emit();
    if (onUpdate) onUpdate();
  };
  if (registration.waiting && navigator.serviceWorker.controller) notify();
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) notify();
    });
  });
  setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
  emit();
}

/** Procura uma nova versão no servidor. O aviso aparece via onUpdate quando ela terminar de baixar. */
export async function checkForUpdate() {
  if (!registration) return false;
  try {
    await registration.update();
  } catch {
    return false;
  }
  return true;
}

/** Ativa a nova versão (o app recarrega em seguida). */
export function applyUpdate() {
  if (registration && registration.waiting) {
    userRequestedUpdate = true;
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  }
  return false;
}

export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  emit();
  return outcome;
}
