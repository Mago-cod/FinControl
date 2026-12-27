/**
 * Roteador por hash (#/rota?param=valor). Funciona em hospedagem estática
 * (GitHub Pages / Cloudflare Pages) sem configuração de servidor.
 */
export const ROUTES = [
  { id: 'overview', label: 'Visão Geral', icon: 'overview', key: '1' },
  { id: 'transactions', label: 'Transações', icon: 'transactions', key: '2' },
  { id: 'budgets', label: 'Orçamentos', icon: 'budgets', key: '3' },
  { id: 'goals', label: 'Metas', icon: 'goals', key: '4' },
  { id: 'reports', label: 'Relatórios', icon: 'reports', key: '5' },
  { id: 'insights', label: 'Insights', icon: 'insights', key: '6' },
  { id: 'settings', label: 'Configurações', icon: 'settings', key: '7' },
];

export function parseHash(hash = window.location.hash) {
  const clean = hash.replace(/^#\/?/, '');
  const [path, query = ''] = clean.split('?');
  const id = ROUTES.some((r) => r.id === path) ? path : 'overview';
  const params = Object.fromEntries(new URLSearchParams(query));
  return { id, params };
}

export function buildHash(id, params = {}) {
  const q = new URLSearchParams(params).toString();
  return `#/${id}${q ? `?${q}` : ''}`;
}

export function onRouteChange(fn) {
  window.addEventListener('hashchange', () => fn(parseHash()));
}
