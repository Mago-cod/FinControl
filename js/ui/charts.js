/**
 * Gráficos SVG leves, sem bibliotecas externas.
 * - Responsivos (redesenhados pelo ResizeObserver com a largura real).
 * - Tooltips por mouse, toque e teclado (elementos focáveis).
 * - Alternativa acessível: tabela de dados em <details>.
 */
import { h, s, prefersReducedMotion } from './dom.js';
import { formatCents, formatCentsCompact } from '../core/money.js';

const observers = new Set();

/** Libera observadores dos gráficos da tela anterior. */
export function disposeCharts() {
  for (const ro of observers) ro.disconnect();
  observers.clear();
}

function niceMax(v) {
  if (v <= 0) return 100;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

function bindTooltips(svgNode, tip, wrap) {
  const show = (el, x, y) => {
    tip.textContent = el.getAttribute('data-tip');
    const r = wrap.getBoundingClientRect();
    let left = x - r.left;
    left = Math.max(60, Math.min(r.width - 60, left));
    tip.style.setProperty('left', `${left}px`);
    tip.style.setProperty('top', `${y - r.top}px`);
    tip.classList.add('visible');
  };
  const hide = () => tip.classList.remove('visible');
  svgNode.querySelectorAll('[data-tip]').forEach((el) => {
    el.addEventListener('pointermove', (e) => show(el, e.clientX, e.clientY));
    el.addEventListener('pointerleave', hide);
    el.addEventListener('focus', () => {
      const b = el.getBoundingClientRect();
      show(el, b.left + b.width / 2, b.top);
    });
    el.addEventListener('blur', hide);
  });
}

function legend(items) {
  return h('div', { class: 'legend', 'aria-hidden': 'true' }, items.map((it) =>
    h('span', { class: 'legend-item' }, h('span', { class: 'legend-swatch', style: { '--sw': it.color } }), it.name)));
}

export function dataTable(caption, headers, rows) {
  return h('details', { class: 'data-table' },
    h('summary', {}, 'Ver dados em tabela'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table table-simple' },
      h('caption', { class: 'sr-only' }, caption),
      h('thead', {}, h('tr', {}, headers.map((x, i) => h('th', { scope: 'col', class: i ? 'text-right' : '' }, h('span', {}, x))))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => (i ? h('td', { class: 'text-right num' }, c) : h('th', { scope: 'row' }, h('span', {}, c)))))))),
    ));
}

function frame(draw, { ariaLabel, minWidth = 280 }) {
  const canvas = h('div', { class: 'chart-canvas' });
  const tip = h('div', { class: 'chart-tip', 'aria-hidden': 'true' });
  const wrap = h('div', { class: 'chart', role: 'group', 'aria-label': ariaLabel }, canvas, tip);
  let first = !prefersReducedMotion();
  let lastW = 0;
  const render = (w) => {
    const width = Math.max(minWidth, Math.floor(w));
    if (Math.abs(width - lastW) < 6) return;
    lastW = width;
    const node = draw(width, first);
    first = false;
    canvas.replaceChildren(node);
    bindTooltips(node, tip, wrap);
  };
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) if (e.contentRect.width > 0) render(e.contentRect.width);
    });
    ro.observe(canvas);
    observers.add(ro);
  } else {
    requestAnimationFrame(() => render(canvas.clientWidth || 600));
  }
  return wrap;
}

/** Barras agrupadas. series: [{ name, color, values: [centavos] }] */
export function barChart({ labels, series, height = 260, ariaLabel = 'Gráfico de barras', format = formatCents, tableCaption = '' }) {
  const draw = (W, animate) => {
    const pad = { t: 14, r: 8, b: 30, l: 62 };
    const iw = W - pad.l - pad.r;
    const ih = height - pad.t - pad.b;
    const max = niceMax(Math.max(0, ...series.flatMap((x) => x.values)));
    const y = (v) => pad.t + ih - (v / max) * ih;
    const gw = iw / labels.length;
    const bw = Math.min(26, (gw * 0.72) / series.length);
    const svgNode = s('svg', { viewBox: `0 0 ${W} ${height}`, role: 'presentation' });
    for (let i = 0; i <= 4; i += 1) {
      const v = (max / 4) * i;
      svgNode.append(s('line', { class: i === 0 ? 'zero-line' : 'grid-line', x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }));
      svgNode.append(s('text', { class: 'axis-label', x: pad.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, formatCentsCompact(v)));
    }
    const every = Math.ceil(labels.length / Math.max(1, Math.floor(iw / 54)));
    labels.forEach((lab, i) => {
      const gx = pad.l + gw * i + (gw - bw * series.length) / 2;
      series.forEach((se, k) => {
        const v = se.values[i] || 0;
        const hgt = Math.max(v > 0 ? 2 : 0, (v / max) * ih);
        const tipText = `${lab} · ${se.name}: ${format(v)}`;
        svgNode.append(s('rect', {
          x: gx + k * bw, y: pad.t + ih - hgt, width: Math.max(2, bw - 3), height: hgt, rx: 3, fill: se.color,
          class: animate ? 'bar-anim' : null, style: animate ? { '--i': String(i) } : null,
          tabindex: '0', 'data-tip': tipText, role: 'img', 'aria-label': tipText,
        }));
      });
      if (i % every === 0) svgNode.append(s('text', { class: 'axis-label', x: pad.l + gw * i + gw / 2, y: height - 8, 'text-anchor': 'middle' }, lab));
    });
    return svgNode;
  };
  return h('figure', { class: 'chart-figure' },
    frame(draw, { ariaLabel }),
    legend(series),
    dataTable(tableCaption || ariaLabel, ['Período', ...series.map((x) => x.name)], labels.map((l, i) => [l, ...series.map((x) => format(x.values[i] || 0))])),
  );
}

/** Linhas. Suporta valores negativos. */
export function lineChart({ labels, series, height = 240, ariaLabel = 'Gráfico de linhas', format = formatCents, tableCaption = '' }) {
  const draw = (W, animate) => {
    const pad = { t: 14, r: 14, b: 30, l: 62 };
    const iw = W - pad.l - pad.r;
    const ih = height - pad.t - pad.b;
    const all = series.flatMap((x) => x.values);
    const rawMax = Math.max(0, ...all);
    const rawMin = Math.min(0, ...all);
    const span = niceMax(Math.max(1, rawMax - rawMin));
    const max = rawMax > 0 ? niceMax(rawMax) : 0;
    const min = rawMin < 0 ? -niceMax(-rawMin) : 0;
    const range = max - min || span;
    const y = (v) => pad.t + ih - ((v - min) / range) * ih;
    const x = (i) => pad.l + (labels.length === 1 ? iw / 2 : (iw / (labels.length - 1)) * i);
    const svgNode = s('svg', { viewBox: `0 0 ${W} ${height}`, role: 'presentation' });
    for (let i = 0; i <= 4; i += 1) {
      const v = min + (range / 4) * i;
      svgNode.append(s('line', { class: 'grid-line', x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }));
      svgNode.append(s('text', { class: 'axis-label', x: pad.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, formatCentsCompact(v)));
    }
    if (min < 0) svgNode.append(s('line', { class: 'zero-line', x1: pad.l, x2: W - pad.r, y1: y(0), y2: y(0) }));
    const every = Math.ceil(labels.length / Math.max(1, Math.floor(iw / 54)));
    labels.forEach((lab, i) => {
      if (i % every === 0) svgNode.append(s('text', { class: 'axis-label', x: x(i), y: height - 8, 'text-anchor': 'middle' }, lab));
    });
    series.forEach((se) => {
      const d = se.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
      if (se.area !== false && series.length === 1) {
        const area = `${d} L${x(se.values.length - 1).toFixed(1)},${y(Math.max(min, 0)).toFixed(1)} L${x(0).toFixed(1)},${y(Math.max(min, 0)).toFixed(1)} Z`;
        svgNode.append(s('path', { d: area, fill: se.color, opacity: '0.12', class: animate ? 'fade-in' : null }));
      }
      svgNode.append(s('path', { d, fill: 'none', stroke: se.color, 'stroke-width': 2.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', pathLength: animate ? '1' : null, class: animate ? 'line-anim' : null }));
      se.values.forEach((v, i) => {
        const tipText = `${labels[i]} · ${se.name}: ${format(v)}`;
        svgNode.append(s('circle', { cx: x(i), cy: y(v), r: 4.5, fill: 'var(--surface)', stroke: se.color, 'stroke-width': 2, tabindex: '0', 'data-tip': tipText, role: 'img', 'aria-label': tipText, class: animate ? 'fade-in' : null }));
      });
    });
    return svgNode;
  };
  return h('figure', { class: 'chart-figure' },
    frame(draw, { ariaLabel }),
    legend(series),
    dataTable(tableCaption || ariaLabel, ['Período', ...series.map((x) => x.name)], labels.map((l, i) => [l, ...series.map((x) => format(x.values[i] || 0))])),
  );
}

/** Rosca (donut). items: [{ label, value, color }] */
export function donutChart({ items, centerLabel = 'Total', ariaLabel = 'Distribuição', format = formatCents }) {
  const total = items.reduce((sum, it) => sum + it.value, 0);
  const pctText = (v) => (total ? `${((v / total) * 100).toFixed(1).replace('.', ',')}%` : '0%');
  const size = 200;
  const r = 72;
  const C = 2 * Math.PI * r;
  const animate = !prefersReducedMotion();
  const svgNode = s('svg', { viewBox: `0 0 ${size} ${size}`, role: 'presentation', width: size, height: size });
  svgNode.append(s('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'var(--surface-sunken)', 'stroke-width': 22 }));
  let offset = 0;
  const segs = [];
  items.forEach((it) => {
    const len = total > 0 ? (it.value / total) * C : 0;
    const gap = items.length > 1 ? Math.min(2, len / 3) : 0;
    const dash = `${Math.max(0, len - gap)} ${C - Math.max(0, len - gap)}`;
    const tipText = `${it.label}: ${format(it.value)} (${pctText(it.value)})`;
    const seg = s('circle', {
      cx: size / 2, cy: size / 2, r, fill: 'none', stroke: it.color, 'stroke-width': 22,
      'stroke-dasharray': animate ? `0 ${C}` : dash,
      'stroke-dashoffset': String(-offset), transform: `rotate(-90 ${size / 2} ${size / 2})`,
      class: 'donut-seg', tabindex: '0', 'data-tip': tipText, role: 'img', 'aria-label': tipText,
    });
    segs.push([seg, dash]);
    svgNode.append(seg);
    offset += len;
  });
  svgNode.append(s('text', { x: size / 2, y: size / 2 - 6, 'text-anchor': 'middle', class: 'donut-center-label' }, centerLabel));
  svgNode.append(s('text', { x: size / 2, y: size / 2 + 16, 'text-anchor': 'middle', class: 'donut-center-value' }, formatCentsCompact(total)));
  if (animate) requestAnimationFrame(() => requestAnimationFrame(() => segs.forEach(([seg, dash]) => seg.setAttribute('stroke-dasharray', dash))));

  const tip = h('div', { class: 'chart-tip', 'aria-hidden': 'true' });
  const wrap = h('div', { class: 'chart', role: 'group', 'aria-label': ariaLabel }, svgNode, tip);
  bindTooltips(svgNode, tip, wrap);
  return h('figure', { class: 'chart-figure' },
    h('div', { class: 'donut-wrap' }, wrap,
      h('ul', { class: 'donut-legend', role: 'list' }, items.map((it) => h('li', {},
        h('span', { class: 'chip' }, h('span', { class: 'chip-dot', style: { '--dot': it.color } }), h('span', { class: 'chip-text' }, it.label)),
        h('span', { class: 'legend-values' },
          h('span', { class: 'amount small' }, format(it.value)),
          h('span', { class: 'muted xsmall num' }, pctText(it.value))))))),
    dataTable(ariaLabel, ['Categoria', 'Valor', 'Percentual'], items.map((it) => [it.label, format(it.value), pctText(it.value)])),
  );
}

/** Anel de progresso (metas). */
export function progressRing(pct, { size = 84, stroke = 8, color = 'var(--primary)' } = {}) {
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const target = (clamped / 100) * C;
  const animate = !prefersReducedMotion();
  const arc = s('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: color, 'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-dasharray': `${animate ? 0 : target} ${C}`, class: 'donut-seg' });
  if (animate) requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute('stroke-dasharray', `${target} ${C}`)));
  return s('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, 'aria-hidden': 'true' },
    s('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'var(--surface-sunken)', 'stroke-width': stroke }),
    arc);
}
