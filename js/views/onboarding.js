import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { field, readForm, showErrors } from './forms.js';
import { button, callout } from './shared.js';
import { parseMoneyToCents, formatCents } from '../core/money.js';
import { todayISO, currentMonthKey, formatMonthLabel } from '../core/dates.js';
import { sanitizeText, validateAmount } from '../core/validation.js';
import { addBudget } from '../core/budgets.js';

/**
 * Onboarding em 5 etapas. Nenhum dado fictício é criado.
 * Os passos 2 e 4 são opcionais.
 */
export function renderOnboarding(ctx, root) {
  const state = { step: 0, name: '', opening: '', openingDate: todayISO(), disabledCats: new Set(), budgets: {} };
  const TOTAL = 5;

  const draw = () => {
    const steps = h('div', { class: 'steps', 'aria-hidden': 'true' }, Array.from({ length: TOTAL }, (_, i) => h('span', { class: `step-dot ${i <= state.step ? 'done' : ''}` })));
    const title = (t, sub) => [h('p', { class: 'eyebrow' }, `Etapa ${state.step + 1} de ${TOTAL}`), h('h1', { class: 'page-title', tabindex: '-1', id: 'onb-title' }, t), sub ? h('p', { class: 'page-subtitle', style: { 'margin-bottom': 'var(--sp-5)' } }, sub) : null];
    let body;
    const form = h('form', { class: 'form', novalidate: true });
    const nav = (nextLabel = 'Continuar', { skip = false } = {}) => h('div', { class: 'row between', style: { 'margin-top': 'var(--sp-5)' } },
      state.step > 0 ? button('Voltar', { variant: 'ghost', iconName: 'chevronLeft', onClick: () => { state.step -= 1; draw(); } }) : h('span'),
      h('div', { class: 'row' },
        skip ? button('Pular', { variant: 'ghost', onClick: () => { state.step += 1; draw(); } }) : null,
        button(nextLabel, { variant: 'primary', type: 'submit', iconName: state.step === TOTAL - 1 ? 'check' : 'chevronRight' })));

    if (state.step === 0) {
      body = [title('Bem-vindo(a) ao FinControl', 'Um caderno financeiro elegante, privado e offline. Vamos configurar em poucos passos.'),
        field({ label: 'Como podemos chamar você?', name: 'name', value: state.name, attrs: { maxlength: '40', autocomplete: 'given-name' }, hint: 'Opcional. Usado apenas na saudação.' }),
        callout('Seus dados ficam somente neste navegador. Não há cadastro, login ou envio para servidores.', { iconName: 'shield' }),
        nav('Começar')];
      form.addEventListener('submit', (e) => { e.preventDefault(); state.name = sanitizeText(readForm(form).name, 40); state.step += 1; draw(); });
    } else if (state.step === 1) {
      body = [title('Saldo inicial', 'Quanto você tem hoje em conta? Se preferir, deixe em branco e comece do zero.'),
        h('div', { class: 'form-grid' },
          field({ label: 'Saldo atual', name: 'opening', money: true, value: state.opening, hint: 'Pode ser negativo (ex.: -200,00).' }),
          field({ label: 'Data de referência', name: 'openingDate', type: 'date', value: state.openingDate })),
        nav('Continuar', { skip: true })];
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readForm(form);
        if (v.opening.trim() && parseMoneyToCents(v.opening) === null) { showErrors(form, { opening: 'Valor inválido. Use o formato 1.234,56.' }); return; }
        state.opening = v.opening; state.openingDate = v.openingDate || todayISO(); state.step += 1; draw();
      });
    } else if (state.step === 2) {
      const opt = (c) => h('label', { class: 'cat-option' }, h('input', { type: 'checkbox', name: `cat_${c.id}`, checked: !state.disabledCats.has(c.id) }), h('span', { class: 'chip-dot', style: { '--dot': c.color } }), c.name);
      body = [title('Categorias', 'Desmarque as que não fazem sentido para você. Você pode criar e editar categorias depois.'),
        h('p', { class: 'eyebrow' }, 'Despesas'), h('div', { class: 'cat-picker' }, ctx.data.categories.filter((c) => c.type === 'expense').map(opt)),
        h('p', { class: 'eyebrow', style: { 'margin-top': 'var(--sp-4)' } }, 'Receitas'), h('div', { class: 'cat-picker' }, ctx.data.categories.filter((c) => c.type === 'income').map(opt)),
        nav()];
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readForm(form);
        state.disabledCats = new Set(ctx.data.categories.filter((c) => !v[`cat_${c.id}`]).map((c) => c.id));
        if (ctx.data.categories.filter((c) => c.type === 'expense' && !state.disabledCats.has(c.id)).length === 0) { toast('Mantenha ao menos uma categoria de despesa.', { type: 'warning' }); return; }
        if (ctx.data.categories.filter((c) => c.type === 'income' && !state.disabledCats.has(c.id)).length === 0) { toast('Mantenha ao menos uma categoria de receita.', { type: 'warning' }); return; }
        state.step += 1; draw();
      });
    } else if (state.step === 3) {
      const cats = ctx.data.categories.filter((c) => c.type === 'expense' && !state.disabledCats.has(c.id));
      body = [title('Orçamento inicial', `Opcional: defina limites para ${formatMonthLabel(currentMonthKey())}. Deixe em branco o que não quiser limitar.`),
        h('div', { class: 'form-grid' }, cats.map((c) => field({ label: c.name, name: `b_${c.id}`, money: true, value: state.budgets[c.id] || '' }))),
        nav('Continuar', { skip: true })];
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readForm(form);
        const errors = {};
        const budgets = {};
        for (const c of cats) {
          const raw = (v[`b_${c.id}`] || '').trim();
          if (!raw) continue;
          const r = validateAmount(raw, { label: 'Limite' });
          if (r.error) errors[`b_${c.id}`] = r.error; else budgets[c.id] = raw;
        }
        showErrors(form, errors);
        if (Object.keys(errors).length) return;
        state.budgets = budgets; state.step += 1; draw();
      });
    } else {
      const opening = state.opening.trim() ? parseMoneyToCents(state.opening) : 0;
      body = [title('Tudo pronto!', 'Revise e comece a registrar suas transações.'),
        h('dl', { class: 'detail-list' },
          h('dt', {}, 'Nome'), h('dd', {}, state.name || '—'),
          h('dt', {}, 'Saldo inicial'), h('dd', {}, formatCents(opening)),
          h('dt', {}, 'Categorias ativas'), h('dd', {}, String(ctx.data.categories.length - state.disabledCats.size)),
          h('dt', {}, 'Orçamentos'), h('dd', {}, String(Object.keys(state.budgets).length))),
        callout('Dica: em Configurações → Segurança dos dados você pode ativar o backup automático em uma pasta (Chrome/Edge) ou exportar backups manualmente.', { iconName: 'info' }),
        nav('Começar a usar')];
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        let next = {
          ...ctx.data,
          settings: { ...ctx.data.settings, userName: state.name, openingBalanceCents: opening, openingBalanceDate: state.openingDate, onboarded: true },
          categories: ctx.data.categories.map((c) => ({ ...c, archived: state.disabledCats.has(c.id) })),
        };
        for (const [categoryId, raw] of Object.entries(state.budgets)) next = addBudget(next, { categoryId, limit: raw, month: currentMonthKey() }).data;
        if (await ctx.save(next, { message: 'Configuração concluída. Bom começo!' })) {
          // Pede ao navegador para não apagar os dados automaticamente (pode não exibir nenhum aviso).
          ctx.safety.requestPersistence();
          ctx.finishOnboarding();
        }
      });
    }
    form.append(...body.flat());
    root.replaceChildren(h('main', { class: 'onboarding', id: 'main' },
      h('div', { class: 'card onboarding-card reveal' },
        h('div', { class: 'brand', style: { padding: '0 0 var(--sp-4)' } }, h('span', { class: 'brand-mark', style: { 'box-shadow': 'none' } }, 'F'), h('span', { class: 'brand-text' }, h('span', { class: 'brand-name' }, 'FinControl'), h('span', { class: 'brand-tag faint' }, 'Finanças com elegância'))),
        steps, form,
        state.step === 0 ? h('p', { class: 'small muted', style: { 'margin-top': 'var(--sp-4)', 'text-align': 'center' } }, 'Prefere explorar primeiro? ',
          h('button', { type: 'button', class: 'card-link', onclick: () => ctx.setDemo(true) }, icon('sparkle', { size: 14 }), 'Abrir modo demonstração')) : null)));
    root.querySelector('#onb-title')?.focus();
  };
  draw();
}
