import { h } from './dom.js';
import { icon } from './icons.js';

let container;

function ensureContainer() {
  if (!container) {
    container = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite', 'aria-relevant': 'additions' });
    document.body.append(container);
  }
  return container;
}

const ICONS = { success: 'checkCircle', error: 'alert', warning: 'alert', info: 'info' };

/**
 * Exibe uma notificação. Opcionalmente com ação (ex.: "Desfazer").
 * duration: 0 mantém a notificação até o usuário fechar.
 */
export function toast(message, { type = 'info', duration = 4200, action = null, id = null } = {}) {
  const root = ensureContainer();
  if (id) root.querySelector(`[data-toast-id="${id}"]`)?.remove();
  const close = () => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 260);
  };
  const el = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : null, 'data-toast-id': id },
    icon(ICONS[type] || 'info'),
    h('div', { class: 'toast-msg' }, message,
      action ? h('div', {}, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { action.onClick(); close(); } }, action.label)) : null),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fechar notificação', onclick: close }, icon('close', { size: 14 })),
  );
  root.append(el);
  while (root.children.length > 4) root.firstElementChild.remove();
  if (duration) setTimeout(close, action ? duration + 2500 : duration);
  return close;
}
