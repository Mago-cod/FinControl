import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { field, readForm, showErrors } from './forms.js';
import { button, callout } from './shared.js';
import { parseMoneyToCents, formatCents, MAX_CENTS } from '../core/money.js';
import { todayISO, currentMonthKey, formatMonthLabel } from '../core/dates.js';
import { sanitizeText, validateAmount } from '../core/validation.js';
import { addBudget } from '../core/budgets.js';
import { EXPENSE_KINDS, defaultKindFor, isExpenseKind } from '../core/schema.js';

/**
 * Onboarding em 6 etapas. Nenhum dado fictício é criado.
 * Os passos 2, 3 e 5 são opcionais.
 *  1 nome · 2 saldo inicial · 3 renda e guardado · 4 categorias (e necessidade × desejo) · 5 orçamento · 6 revisão
 */
export function renderOnboarding(ctx, root) {
  const state = {
    step: 0, name: '', opening: '', openingDate: todayISO(), income: '', saved: '', disabledCats: new Set(), kinds: {}, budgets: {},
  };
  const TOTAL = 6;

  /** Texto opcional → centavos | null (em branco) | undefined (inválido). */
  const optionalCents = (raw) => {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    const c = parseMoneyToCents(s);
    return c === null || c < 0 || c > MAX_CENTS ? undefined : c;
  };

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
      body = [title('Saldo inicial', 'Quanto você tem hoje na conta, para o dia a dia? Se preferir, deixe em branco e comece do zero.'),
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
      body = [title('Renda e reserva', 'Com a renda e o que você já guardou, o app mostra a sobra do mês, o semáforo 50/30/20 e a meta de reserva de emergência. Tudo opcional.'),
        h('div', { class: 'form-grid' },
          field({ label: 'Renda mensal', name: 'income', money: true, value: state.income, hint: 'Quanto entra por mês, líquido.' }),
          field({ label: 'Quanto você já tem guardado', name: 'saved', money: true, value: state.saved, hint: 'Reserva ou investimentos, separados do saldo da conta.' })),
        callout('É diferente do saldo: o saldo é o dinheiro da conta para o mês; o guardado é a sua reserva. Os valores ficam só neste aparelho.', { iconName: 'info' }),
        nav('Continuar', { skip: true })];
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readForm(form);
        const income = optionalCents(v.income);
        const saved = optionalCents(v.saved);
        const errors = {};
        if (income === undefined) errors.income = 'Valor inválido. Use o formato 1.234,56.';
        if (saved === undefined) errors.saved = 'Valor inválido. Use o formato 1.234,56.';
        showErrors(form, errors);
        if (Object.keys(errors).length) return;
        state.income = v.income; state.saved = v.saved; state.step += 1; draw();
      });
    } else if (state.step === 3) {
      const kindOf = (c) => (isExpenseKind(state.kinds[c.id]) ? state.kinds[c.id] : defaultKindFor(c.id));
      const expense = (c) => h('div', { class: 'kind-row' },
        h('label', { class: 'cat-option' }, h('input', { type: 'checkbox', name: `cat_${c.id}`, checked: !state.disabledCats.has(c.id) }), h('span', { class: 'chip-dot', style: { '--dot': c.color } }), c.name),
        h('select', { class: 'select kind-select', name: `kind_${c.id}`, 'aria-label': `Classificação de ${c.name}` },
          EXPENSE_KINDS.map((k) => h('option', { value: k.id, selected: kindOf(c) === k.id }, k.label))));
      const income = (c) => h('label', { class: 'cat-option' }, h('input', { type: 'checkbox', name: `cat_${c.id}`, checked: !state.disabledCats.has(c.id) }), h('span', { class: 'chip-dot', style: { '--dot': c.color } }), c.name);
      body = [title('Categorias', 'Desmarque as que não fazem sentido para você. Nas despesas, classifique cada uma como necessidade (essencial) ou desejo (opcional): isso alimenta o semáforo 50/30/20. Você pode mudar depois.'),
        h('p', { class: 'eyebrow' }, 'Despesas'), h('div', { class: 'kind-list' }, ctx.data.categories.filter((c) => c.type === 'expense').map(expense)),
        h('p', { class: 'eyebrow', style: { 'margin-top': 'var(--sp-4)' } }, 'Receitas'), h('div', { class: 'cat-picker' }, ctx.data.categories.filter((c) => c.type === 'income').map(income)),
        nav()];
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = readForm(form);
        state.disabledCats = new Set(ctx.data.categories.filter((c) => !v[`cat_${c.id}`]).map((c) => c.id));
        state.kinds = {};
        for (const c of ctx.data.categories.filter((x) => x.type === 'expense')) if (isExpenseKind(v[`kind_${c.id}`])) state.kinds[c.id] = v[`kind_${c.id}`];
        if (ctx.data.categories.filter((c) => c.type === 'expense' && !state.disabledCats.has(c.id)).length === 0) { toast('Mantenha ao menos uma categoria de despesa.', { type: 'warning' }); return; }
        if (ctx.data.categories.filter((c) => c.type === 'income' && !state.disabledCats.has(c.id)).length === 0) { toast('Mantenha ao menos uma categoria de receita.', { type: 'warning' }); return; }
        state.step += 1; draw();
      });
    } else if (state.step === 4) {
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
      const income = optionalCents(state.income);
      const saved = optionalCents(state.saved);
      const needs = ctx.data.categories.filter((c) => c.type === 'expense' && !state.disabledCats.has(c.id) && (state.kinds[c.id] || defaultKindFor(c.id)) === 'need').length;
      const wants = ctx.data.categories.filter((c) => c.type === 'expense' && !state.disabledCats.has(c.id)).length - needs;
      body = [title('Tudo pronto!', 'Revise e comece a registrar suas transações.'),
        h('dl', { class: 'detail-list' },
          h('dt', {}, 'Nome'), h('dd', {}, state.name || '—'),
          h('dt', {}, 'Saldo inicial'), h('dd', {}, formatCents(opening)),
          h('dt', {}, 'Renda mensal'), h('dd', {}, income ? formatCents(income) : 'não informada'),
          h('dt', {}, 'Já guardado'), h('dd', {}, saved ? formatCents(saved) : 'não informado'),
          h('dt', {}, 'Categorias de despesa'), h('dd', {}, `${needs} necessidade(s) · ${wants} desejo(s)`),
          h('dt', {}, 'Orçamentos'), h('dd', {}, String(Object.keys(state.budgets).length))),
        income ? callout(`Referência 50/30/20 sobre ${formatCents(income)}: necessidades ${formatCents(Math.round(income * 0.5))}, desejos ${formatCents(Math.round(income * 0.3))}, guardar ${formatCents(Math.round(income * 0.2))}. É só uma referência, ajustável em Configurações.`, { iconName: 'percent' }) : null,
        callout('Dica: em Configurações → Segurança dos dados você pode ativar o backup automático em uma pasta (Chrome/Edge) ou exportar backups manualmente.', { iconName: 'info' }),
        nav('Começar a usar')];
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        let next = {
          ...ctx.data,
          settings: {
            ...ctx.data.settings,
            userName: state.name,
            openingBalanceCents: opening,
            openingBalanceDate: state.openingDate,
            onboarded: true,
            finance: { ...ctx.data.settings.finance, monthlyIncomeCents: income && income > 0 ? income : null, savedCents: saved || 0 },
          },
          categories: ctx.data.categories.map((c) => ({
            ...c,
            archived: state.disabledCats.has(c.id),
            ...(c.type === 'expense' ? { kind: isExpenseKind(state.kinds[c.id]) ? state.kinds[c.id] : (isExpenseKind(c.kind) ? c.kind : defaultKindFor(c.id)) } : {}),
          })),
        };
        for (const [categoryId, raw] of Object.entries(state.budgets)) next = addBudget(next, { categoryId, limit: raw, month: currentMonthKey() }).data;
        if (await ctx.save(next, { message: 'Configuração concluída. Bom começo!' })) {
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
