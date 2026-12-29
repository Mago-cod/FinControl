/**
 * Barra de navegação inferior do celular (visível só em telas estreitas, via CSS):
 * Início · Transações · [+] · Planejar · Mais.
 */
import { h } from './dom.js';
import { icon } from './icons.js';

const ITEMS = {
  overview: { label: 'Início', icon: 'overview', href: '#/overview', match: ['overview'] },
  transactions: { label: 'Transações', icon: 'transactions', href: '#/transactions', match: ['transactions'] },
  plan: { label: 'Planejar', icon: 'goals', href: '#/plan', match: ['plan', 'budgets', 'goals'] },
  more: { label: 'Mais', icon: 'menu', href: '#/more', match: ['more', 'reports', 'insights', 'settings', 'afford'] },
};

export function createBottomNav({ onAdd }) {
  const links = [];
  const make = (id) => {
    const it = ITEMS[id];
    const a = h('a', { class: 'bn-item', href: it.href, 'data-nav': id }, icon(it.icon, { size: 22 }), h('span', {}, it.label));
    links.push({ a, match: it.match });
    return a;
  };
  const el = h('nav', { class: 'bottom-nav', 'aria-label': 'Navegação principal (celular)' },
    make('overview'),
    make('transactions'),
    h('button', { type: 'button', class: 'bn-add', 'aria-label': 'Nova transação', onclick: onAdd }, icon('plus', { size: 26 })),
    make('plan'),
    make('more'));
  return {
    el,
    update(routeId) {
      for (const { a, match } of links) {
        if (match.includes(routeId)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      }
    },
  };
}
