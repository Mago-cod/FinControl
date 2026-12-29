/**
 * Roteador por hash (#/rota?param=valor). Funciona em hospedagem estática
 * (GitHub Pages / Cloudflare Pages) sem configuração de servidor.
 *
 * ROUTES: itens do menu lateral (atalhos de teclado 1 a 7).
 * HIDDEN_ROUTES: rotas que existem mas não têm item próprio no menu lateral
 * (Orçamentos e Metas ficam dentro de Planejar; "Mais" é o menu do celular).
 */
export const ROUTES = [
  { id: 'overview', label: 'Início', icon: 'overview', key: '1' },
  { id: 'transactions', label: 'Transações', icon: 'transactions', key: '2' },
  { id: 'plan', label: 'Planejar', icon: 'goals', key: '3' },
  { id: 'afford', label: 'Cabe no bolso?', icon: 'scale', key: '4' },
  { id: 'reports', label: 'Relatórios', icon: 'reports', key: '5' },
  { id: 'insights', label: 'Insights', icon: 'insights', key: '6' },
  { id: 'settings', label: 'Configurações', icon: 'settings', key: '7' },
];

export const HIDDEN_ROUTES = [
  { id: 'budgets', label: 'Orçamentos' },
  { id: 'goals', label: 'Metas' },
  { id: 'more', label: 'Mais' },
];

const ALL = [...ROUTES, ...HIDDEN_ROUTES];

export function routeLabel(id) {
  return ALL.find((r) => r.id === id)?.label || 'FinControl';
}

export function parseHash(hash = window.location.hash) {
  const clean = hash.replace(/^#\/?/, '');
  const [path, query = ''] = clean.split('?');
  const id = ALL.some((r) => r.id === path) ? path : 'overview';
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
