/**
 * Construtores de campos de formulário acessíveis (label + hint + erro).
 */
import { h } from '../ui/dom.js';

let seq = 0;
const nextId = (name) => `f-${name}-${(seq += 1)}`;

export function field({ label, name, type = 'text', value = '', required = false, hint = '', options = null, attrs = {}, span = false, money = false, rows = 3 }) {
  const id = nextId(name);
  const hintId = hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  const describedBy = [hintId, errId].filter(Boolean).join(' ');
  let control;
  if (options) {
    control = h('select', { class: 'select', id, name, required, 'aria-describedby': describedBy, ...attrs },
      options.map((o) => (o.group
        ? h('optgroup', { label: o.group }, o.options.map((x) => h('option', { value: x.value, selected: String(x.value) === String(value) }, x.label)))
        : h('option', { value: o.value, selected: String(o.value) === String(value), disabled: o.disabled }, o.label))));
  } else if (type === 'textarea') {
    control = h('textarea', { class: 'textarea', id, name, rows, 'aria-describedby': describedBy, ...attrs });
    control.value = value ?? '';
  } else {
    control = h('input', { class: 'input', id, name, type, value: value ?? '', required, 'aria-describedby': describedBy, ...attrs });
  }
  if (money) {
    control.setAttribute('inputmode', 'decimal');
    control.setAttribute('autocomplete', 'off');
    control.setAttribute('placeholder', '0,00');
  }
  return h('div', { class: `field ${span ? 'span-2' : ''}`, 'data-field': name },
    h('label', { class: 'field-label', for: id }, label, required ? h('span', { class: 'req', 'aria-hidden': 'true' }, '*') : null),
    money ? h('div', { class: 'input-money' }, control) : control,
    hint ? h('p', { class: 'field-hint', id: hintId }, hint) : null,
    h('p', { class: 'field-error', id: errId, 'aria-live': 'polite' }));
}

export function segmented(name, options, value, { label, onChange = null } = {}) {
  return h('div', { class: 'field', 'data-field': name },
    label ? h('span', { class: 'field-label', id: `${name}-seg-label` }, label) : null,
    h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': label ? `${name}-seg-label` : null },
      options.map((o) => h('label', {},
        h('input', { type: 'radio', name, value: o.value, checked: o.value === value, onchange: onChange }),
        h('span', {}, o.label)))),
    h('p', { class: 'field-error', 'aria-live': 'polite' }));
}

export function switchField({ label, name, checked, hint = '', onChange = null }) {
  const id = nextId(name);
  return h('div', {},
    h('label', { class: 'switch', for: id },
      h('span', {}, h('span', { class: 'field-label' }, label), hint ? h('span', { class: 'field-hint', style: { display: 'block' } }, hint) : null),
      h('input', { type: 'checkbox', id, name, role: 'switch', checked, onchange: onChange })));
}

export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; } else if (el.type === 'checkbox') out[el.name] = el.checked;
    else out[el.name] = el.value;
  }
  return out;
}

/** Mapeia erros de validação aos campos. */
export function showErrors(form, errors = {}) {
  form.querySelectorAll('[data-field]').forEach((wrap) => {
    const key = wrap.dataset.field;
    const err = errors[key] || '';
    const p = wrap.querySelector('.field-error');
    if (p) p.textContent = err;
    wrap.querySelectorAll('input, select, textarea').forEach((c) => {
      if (err) c.setAttribute('aria-invalid', 'true'); else c.removeAttribute('aria-invalid');
    });
  });
  const firstKey = Object.keys(errors)[0];
  if (firstKey) {
    const ctl = form.querySelector(`[data-field="${firstKey}"] input:not([type=radio]), [data-field="${firstKey}"] select, [data-field="${firstKey}"] textarea, [data-field="${firstKey}"] input`);
    if (ctl) ctl.focus();
  }
}

export function categoryOptions(categories, type, { includeAll = false, allLabel = 'Todas' } = {}) {
  const list = categories.filter((c) => !c.archived && (!type || c.type === type));
  const opts = list.map((c) => ({ value: c.id, label: c.name }));
  if (!type) {
    const inc = list.filter((c) => c.type === 'income').map((c) => ({ value: c.id, label: c.name }));
    const exp = list.filter((c) => c.type === 'expense').map((c) => ({ value: c.id, label: c.name }));
    return [...(includeAll ? [{ value: 'all', label: allLabel }] : []), { group: 'Despesas', options: exp }, { group: 'Receitas', options: inc }];
  }
  return includeAll ? [{ value: 'all', label: allLabel }, ...opts] : opts;
}
