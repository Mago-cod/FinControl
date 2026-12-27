import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { formatCents } from '../core/money.js';
import { statusLabel } from '../core/schema.js';
import { todayISO } from '../core/dates.js';

export function pageHeader({ eyebrow, title, subtitle, actions = [] }) {
  return h('header', { class: 'page-header' },
    h('div', {},
      eyebrow ? h('p', { class: 'eyebrow' }, eyebrow) : null,
      h('h1', { class: 'page-title', tabindex: '-1' }, title),
      subtitle ? h('p', { class: 'page-subtitle' }, subtitle) : null),
    actions.length ? h('div', { class: 'page-actions' }, actions) : null);
}

export function button(label, { variant = 'secondary', iconName = null, onClick, size = '', type = 'button', attrs = {} } = {}) {
  return h('button', { type, class: `btn btn-${variant} ${size ? `btn-${size}` : ''}`, onclick: onClick, ...attrs }, iconName ? icon(iconName) : null, label);
}

export function iconButton(iconName, label, onClick, { danger = false, disabled = false } = {}) {
  return h('button', { type: 'button', class: `icon-btn ${danger ? 'danger' : ''}`, 'aria-label': label, title: label, onclick: onClick, disabled }, icon(iconName));
}

export function card({ title, subtitle, actions = null, body, footer = null, cls = '', index = 0, attrs = {} }) {
  return h('section', { class: `card reveal ${cls}`, style: { '--i': String(index) }, ...attrs },
    title ? h('div', { class: 'card-header' },
      h('div', {}, h('h2', { class: 'card-title' }, title), subtitle ? h('p', { class: 'card-subtitle' }, subtitle) : null),
      actions) : null,
    body,
    footer ? h('div', { class: 'card-footer' }, footer) : null);
}

export function emptyState({ iconName = 'feather', title, text, action = null }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-icon' }, icon(iconName, { size: 26 })),
    h('p', { class: 'empty-title' }, title),
    text ? h('p', {}, text) : null,
    action);
}

export function categoryChip(category) {
  return h('span', { class: 'chip' },
    h('span', { class: 'chip-dot', style: { '--dot': category?.color || '#8C7B6B' } }),
    h('span', { class: 'chip-text' }, category?.name || 'Sem categoria'));
}

export function amountText(tx) {
  const signed = tx.type === 'income' ? tx.amountCents : -tx.amountCents;
  return h('span', { class: `amount amount-${tx.type}` }, formatCents(signed, { signed: true }));
}

export function statusBadge(tx, today = todayISO()) {
  if (tx.status === 'pending' && tx.date < today) return h('span', { class: 'badge badge-overdue' }, tx.type === 'expense' ? 'Vencida' : 'Atrasada');
  return h('span', { class: `badge badge-${tx.status}` }, statusLabel(tx));
}

export function progressBar(pct, { level = 'ok', pendingPct = 0, label = '' } = {}) {
  const v = Math.max(0, Math.min(100, pct));
  const p = Math.max(v, Math.min(100, pendingPct));
  const bar = h('div', { class: 'progress-bar' });
  const el = h('div', {
    class: 'progress', 'data-level': level, role: 'progressbar',
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(v)), 'aria-label': label || `${Math.round(pct)}%`,
  }, pendingPct > pct ? h('div', { class: 'progress-pending', style: { '--value': `${p}%` } }) : null, bar);
  bar.style.setProperty('--value', '0%');
  requestAnimationFrame(() => requestAnimationFrame(() => bar.style.setProperty('--value', `${v}%`)));
  return el;
}

export function callout(text, { type = 'info', iconName = 'info', title = null } = {}) {
  return h('div', { class: `callout callout-${type}`, role: type === 'danger' ? 'alert' : null },
    icon(iconName),
    h('div', {}, title ? h('strong', {}, title, ' ') : null, text));
}

/** "há 3 dias", "hoje", "ontem". */
export function relativeDays(days) {
  if (days === null || days === undefined) return '';
  if (days === 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}
