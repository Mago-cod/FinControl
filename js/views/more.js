import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { pageHeader } from './shared.js';

/** Menu "Mais" (celular): Cabe no bolso?, relatórios, insights, importar extrato e configurações. */
export function renderMore(ctx) {
  const items = [
    { icon: 'scale', label: 'Cabe no bolso?', text: 'Simule uma compra antes de fazer.', go: () => ctx.navigate('afford') },
    { icon: 'reports', label: 'Relatórios', text: 'Gráficos, comparação mensal e exportação em CSV.', go: () => ctx.navigate('reports') },
    { icon: 'insights', label: 'Insights', text: 'Análises do mês, com a origem de cada cálculo.', go: () => ctx.navigate('insights') },
    { icon: 'upload', label: 'Importar extrato ou fatura', text: 'OFX, CSV ou texto colado, com revisão antes de salvar.', go: () => { ctx.ui.tx.tab = 'import'; ctx.navigate('transactions'); } },
    { icon: 'settings', label: 'Configurações', text: 'Renda e reserva, categorias, backup, tema e privacidade.', go: () => ctx.navigate('settings') },
  ];
  return h('div', { class: 'view-enter' },
    pageHeader({ eyebrow: 'Atalhos', title: 'Mais', subtitle: 'Tudo o que não cabe na barra inferior.' }),
    h('div', { class: 'more-list' }, items.map((it) => h('button', { type: 'button', class: 'more-item', onclick: it.go },
      h('span', { class: 'more-icon' }, icon(it.icon, { size: 20 })),
      h('span', { class: 'more-text' }, h('strong', {}, it.label), h('span', { class: 'small muted' }, it.text)),
      icon('chevronRight', { size: 18 })))));
}
