import { h } from './dom.js';
import { icon } from './icons.js';

/**
 * Modal acessível baseado no <dialog> nativo (foco preso, Esc, aria-modal).
 * openModal({ title, description, body, actions, size, onClose })
 * actions: [{ label, variant, type, onClick, form }]
 */
export function openModal({ title, description = '', body, actions = [], size = '', onClose = null }) {
  const titleId = `m-title-${Math.random().toString(36).slice(2, 8)}`;
  const descId = description ? `${titleId}-d` : null;
  const opener = document.activeElement;
  const dialog = h('dialog', { class: `modal ${size ? `modal-${size}` : ''}`, 'aria-labelledby': titleId, 'aria-describedby': descId });

  const close = (result) => {
    if (!dialog.open) return;
    dialog.close();
    dialog.remove();
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    if (onClose) onClose(result);
  };

  const footer = actions.length
    ? h('div', { class: 'modal-footer' }, actions.map((a) =>
      h('button', {
        type: a.type || 'button',
        class: `btn btn-${a.variant || 'secondary'}`,
        form: a.form || null,
        'data-autofocus': a.autofocus ? '' : null,
        onclick: a.onClick ? (e) => a.onClick(e, close) : a.type === 'submit' ? null : () => close(),
      }, a.icon ? icon(a.icon) : null, a.label)))
    : null;

  dialog.append(h('div', { class: 'modal-inner' },
    h('div', { class: 'modal-header' },
      h('div', {}, h('h2', { class: 'modal-title', id: titleId }, title), description ? h('p', { class: 'modal-desc', id: descId }, description) : null),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fechar', onclick: () => close() }, icon('close'))),
    h('div', { class: 'modal-body' }, body),
    footer,
  ));

  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('mousedown', (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) close();
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  const auto = dialog.querySelector('[data-autofocus]') || dialog.querySelector('.modal-body input:not([type=hidden]):not([disabled]), .modal-body select, .modal-body textarea, .modal-body button');
  if (auto) auto.focus();
  return { dialog, close };
}

/** Confirmação para ações destrutivas. Retorna Promise<boolean>. */
export function confirmDialog({ title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false, details = null }) {
  return new Promise((resolve) => {
    let decided = false;
    openModal({
      title,
      size: 'sm',
      body: h('div', { class: 'stack' }, h('p', {}, message), details),
      actions: [
        { label: cancelLabel, variant: 'ghost', autofocus: true, onClick: (_, close) => { decided = true; resolve(false); close(); } },
        { label: confirmLabel, variant: danger ? 'danger' : 'primary', onClick: (_, close) => { decided = true; resolve(true); close(); } },
      ],
      onClose: () => { if (!decided) resolve(false); },
    });
  });
}

export function isModalOpen() {
  return !!document.querySelector('dialog[open]');
}
