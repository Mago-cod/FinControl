import { h } from '../ui/dom.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { field, segmented, readForm, showErrors, categoryOptions } from './forms.js';
import { callout } from './shared.js';
import { PAYMENT_METHODS, FREQUENCIES, paymentLabel, statusLabel, typeLabel } from '../core/schema.js';
import { centsToInput, formatCents } from '../core/money.js';
import { formatDateBR, todayISO } from '../core/dates.js';
import {
  addTransaction, updateTransaction, deleteTransaction, findDuplicate, duplicateDraft, markAsPaid, markAsPending, ValidationError,
} from '../core/transactions.js';
import { addRecurrence, updateRecurrence, generateRecurringTransactions, defaultHorizon } from '../core/recurrence.js';

function statusOptions(type) {
  return type === 'income'
    ? [{ value: 'paid', label: 'Recebido' }, { value: 'pending', label: 'A receber (previsto)' }]
    : [{ value: 'paid', label: 'Pago' }, { value: 'pending', label: 'Pendente (previsto)' }];
}

function fillSelect(select, options, value) {
  select.replaceChildren(...options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
}

/**
 * Formulário de transação.
 * mode: 'create' | 'edit' | 'duplicate'
 */
export function openTransactionForm(ctx, { tx = null, draft = null, type = 'expense', mode = tx ? 'edit' : 'create', date = null } = {}) {
  const data = ctx.data;
  const today = todayISO();
  const base = tx || draft || { type, date: date || today, status: (date || today) > today ? 'pending' : 'paid', paymentMethod: 'pix' };
  const currentType = base.type || type;
  const formId = `tx-form-${Date.now()}`;

  const catField = field({ label: 'Categoria', name: 'categoryId', required: true, options: categoryOptions(data.categories, currentType), value: base.categoryId });
  const statusField = field({ label: 'Status', name: 'status', options: statusOptions(currentType), value: base.status || 'paid', hint: 'Lançamentos previstos não alteram o saldo até serem marcados como pagos/recebidos.' });
  const catSelect = catField.querySelector('select');
  const statusSelect = statusField.querySelector('select');
  if (tx && !data.categories.find((c) => c.id === tx.categoryId && !c.archived)) {
    const c = data.categories.find((x) => x.id === tx.categoryId);
    if (c) catSelect.append(h('option', { value: c.id, selected: true }, `${c.name} (arquivada)`));
  }

  const onType = (e) => {
    const t = e.target.value;
    fillSelect(catSelect, categoryOptions(ctx.data.categories, t), null);
    fillSelect(statusSelect, statusOptions(t), statusSelect.value);
  };

  const dateField = field({ label: 'Data', name: 'date', type: 'date', required: true, value: base.date, attrs: { max: '2200-12-31', min: '1900-01-01' } });
  dateField.querySelector('input').addEventListener('change', (e) => {
    if (e.target.value > todayISO() && statusSelect.value === 'paid') {
      statusSelect.value = 'pending';
      toast('Data futura: o lançamento foi marcado como previsto.', { type: 'info', duration: 3000 });
    }
  });

  const form = h('form', { class: 'form', id: formId, novalidate: true },
    segmented('type', [{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }], currentType, { label: 'Tipo', onChange: onType }),
    h('div', { class: 'form-grid' },
      field({ label: 'Descrição', name: 'description', required: true, value: base.description || '', span: true, attrs: { maxlength: '80', autocomplete: 'off', placeholder: 'Ex.: Supermercado' } }),
      field({ label: 'Valor', name: 'amount', required: true, money: true, value: base.amountCents ? centsToInput(base.amountCents) : '' }),
      dateField,
      catField,
      field({ label: 'Forma de pagamento', name: 'paymentMethod', options: PAYMENT_METHODS.map((p) => ({ value: p.id, label: p.label })), value: base.paymentMethod || 'pix' }),
      h('div', { class: 'span-2' }, statusField),
      field({ label: 'Observações', name: 'notes', type: 'textarea', value: base.notes || '', span: true, attrs: { maxlength: '500' } }),
    ),
    tx?.recurrenceId ? callout('Esta transação foi gerada por uma recorrência. Alterá-la não muda a regra recorrente.', { iconName: 'repeat' }) : null,
  );

  let saving = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    const v = readForm(form);
    const input = { type: v.type, description: v.description, amount: v.amount, categoryId: v.categoryId, date: v.date, status: v.status, paymentMethod: v.paymentMethod, notes: v.notes };
    const submit = document.querySelector(`button[form="${formId}"]`);
    try {
      saving = true;
      if (submit) submit.disabled = true;
      let result;
      if (mode === 'edit') {
        result = updateTransaction(ctx.data, tx.id, input);
      } else {
        result = addTransaction(ctx.data, input);
        const dup = findDuplicate(ctx.data, result.tx);
        if (dup) {
          const ok = await confirmDialog({
            title: 'Possível lançamento duplicado',
            message: `Já existe “${dup.description}” de ${formatCents(dup.amountCents)} em ${formatDateBR(dup.date)}. Deseja salvar mesmo assim?`,
            confirmLabel: 'Salvar mesmo assim',
          });
          if (!ok) return;
        }
      }
      showErrors(form, {});
      const saved = await ctx.save(result.data, {
        message: mode === 'edit' ? 'Transação atualizada.' : `${typeLabel(result.tx.type)} registrada.`,
        highlight: result.tx.id,
      });
      if (saved) modal.close();
    } catch (err) {
      if (err instanceof ValidationError) showErrors(form, { ...err.errors });
      else toast(err.message, { type: 'error' });
    } finally {
      saving = false;
      if (submit) submit.disabled = false;
    }
  });

  const titles = { create: 'Nova transação', edit: 'Editar transação', duplicate: 'Duplicar transação' };
  const modal = openModal({
    title: titles[mode],
    description: mode === 'duplicate' ? 'Revise os dados da cópia antes de salvar.' : 'Valores em reais (R$). Campos com * são obrigatórios.',
    body: form,
    actions: [
      { label: 'Cancelar', variant: 'ghost' },
      { label: mode === 'edit' ? 'Salvar alterações' : 'Salvar transação', variant: 'primary', type: 'submit', form: formId, icon: 'check' },
    ],
  });
  setTimeout(() => form.querySelector('[name="description"]').focus(), 30);
  return modal;
}

export async function deleteTransactionFlow(ctx, tx) {
  const ok = await confirmDialog({
    title: 'Excluir transação?',
    message: `“${tx.description}” (${formatCents(tx.amountCents)} em ${formatDateBR(tx.date)}) será removida${tx.status === 'paid' ? ' e o saldo será recalculado' : ''}.`,
    confirmLabel: 'Excluir',
    danger: true,
    details: tx.recurrenceId ? h('p', { class: 'small muted' }, 'Esta ocorrência recorrente não será gerada novamente.') : null,
  });
  if (!ok) return false;
  const { data } = deleteTransaction(ctx.data, tx.id);
  return ctx.save(data, { message: 'Transação excluída.', undoable: true });
}

export async function togglePaidFlow(ctx, tx) {
  try {
    if (tx.status === 'paid') {
      const { data } = markAsPending(ctx.data, tx.id);
      return ctx.save(data, { message: `Marcada como ${tx.type === 'income' ? 'a receber' : 'pendente'}. O saldo foi recalculado.` });
    }
    let moveToToday = false;
    if (tx.date > todayISO()) {
      moveToToday = await confirmDialog({
        title: 'Data futura',
        message: `Esta transação está prevista para ${formatDateBR(tx.date)}. Para marcá-la como ${tx.type === 'income' ? 'recebida' : 'paga'}, a data será alterada para hoje.`,
        confirmLabel: 'Alterar data e confirmar',
      });
      if (!moveToToday) return false;
    }
    const { data } = markAsPaid(ctx.data, tx.id, { moveToToday });
    return ctx.save(data, { message: `${tx.type === 'income' ? 'Recebimento' : 'Pagamento'} registrado. Saldo atualizado.`, highlight: tx.id });
  } catch (e) {
    toast(e.message, { type: 'error' });
    return false;
  }
}

export function duplicateTransactionFlow(ctx, tx) {
  openTransactionForm(ctx, { draft: duplicateDraft(tx), mode: 'duplicate' });
}

export function openTransactionDetails(ctx, tx) {
  const cat = ctx.data.categories.find((c) => c.id === tx.categoryId);
  const rule = tx.recurrenceId ? ctx.data.recurrences.find((r) => r.id === tx.recurrenceId) : null;
  const fmtStamp = (iso) => (iso ? `${formatDateBR(iso.slice(0, 10))} às ${iso.slice(11, 16)}` : '—');
  const rows = [
    ['Tipo', typeLabel(tx.type)],
    ['Descrição', tx.description],
    ['Valor', formatCents(tx.amountCents)],
    ['Categoria', cat ? cat.name : '—'],
    ['Data', formatDateBR(tx.date)],
    ['Forma de pagamento', paymentLabel(tx.paymentMethod)],
    ['Status', statusLabel(tx)],
    ['Observações', tx.notes || '—'],
    ['Recorrência', rule ? `${rule.description} (${FREQUENCIES.find((f) => f.id === rule.frequency)?.label})` : tx.recurrenceId ? 'Regra removida' : 'Não'],
    [tx.type === 'income' ? 'Recebido em' : 'Pago em', tx.paidAt ? fmtStamp(tx.paidAt) : '—'],
    ['Criada em', fmtStamp(tx.createdAt)],
    ['Atualizada em', fmtStamp(tx.updatedAt)],
  ];
  const { close } = openModal({
    title: 'Detalhes da transação',
    body: h('dl', { class: 'detail-list' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
    actions: [
      { label: 'Excluir', variant: 'ghost', icon: 'trash', onClick: async (_, c) => { c(); await deleteTransactionFlow(ctx, tx); } },
      { label: 'Duplicar', variant: 'secondary', icon: 'copy', onClick: (_, c) => { c(); duplicateTransactionFlow(ctx, tx); } },
      { label: tx.status === 'paid' ? 'Marcar como previsto' : `Marcar como ${tx.type === 'income' ? 'recebido' : 'pago'}`, variant: 'secondary', icon: 'check', onClick: async (_, c) => { c(); await togglePaidFlow(ctx, tx); } },
      { label: 'Editar', variant: 'primary', icon: 'edit', onClick: (_, c) => { c(); openTransactionForm(ctx, { tx }); } },
    ],
  });
  return close;
}

/* ===================== Recorrências ===================== */
export function openRecurrenceForm(ctx, rule = null) {
  const data = ctx.data;
  const base = rule || { type: 'expense', frequency: 'monthly', startDate: todayISO(), paymentMethod: 'pix' };
  const formId = `rec-form-${Date.now()}`;
  const catField = field({ label: 'Categoria', name: 'categoryId', required: true, options: categoryOptions(data.categories, base.type), value: base.categoryId });
  const catSelect = catField.querySelector('select');
  const form = h('form', { class: 'form', id: formId, novalidate: true },
    segmented('type', [{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }], base.type, {
      label: 'Tipo', onChange: (e) => fillSelect(catSelect, categoryOptions(ctx.data.categories, e.target.value), null),
    }),
    h('div', { class: 'form-grid' },
      field({ label: 'Descrição', name: 'description', required: true, value: base.description || '', span: true, attrs: { maxlength: '80', placeholder: 'Ex.: Aluguel, Salário, Academia' } }),
      field({ label: 'Valor', name: 'amount', required: true, money: true, value: base.amountCents ? centsToInput(base.amountCents) : '' }),
      catField,
      field({ label: 'Frequência', name: 'frequency', options: FREQUENCIES.map((f) => ({ value: f.id, label: f.label })), value: base.frequency }),
      field({ label: 'Forma de pagamento', name: 'paymentMethod', options: PAYMENT_METHODS.map((p) => ({ value: p.id, label: p.label })), value: base.paymentMethod }),
      field({ label: 'Primeira ocorrência', name: 'startDate', type: 'date', required: true, value: base.startDate, hint: 'Para meses mais curtos, o dia é ajustado ao último dia do mês.' }),
      field({ label: 'Termina em (opcional)', name: 'endDate', type: 'date', value: base.endDate || '' }),
      field({ label: 'Observações', name: 'notes', type: 'textarea', value: base.notes || '', span: true, attrs: { maxlength: '500' } }),
    ),
    callout(`As ocorrências são criadas como PREVISTAS até ${formatDateBR(defaultHorizon())} e não alteram o saldo até você confirmar o pagamento. ${rule ? 'Ao salvar, previstos futuros ainda não pagos serão recriados com os novos dados; os já pagos não mudam.' : ''}`, { iconName: 'repeat' }),
  );
  let saving = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    const v = readForm(form);
    try {
      const r = rule ? updateRecurrence(ctx.data, rule.id, v) : addRecurrence(ctx.data, v);
      const g = generateRecurringTransactions(r.data);
      const ok = await ctx.save(g.data, { message: `Recorrência salva. ${g.created.length} lançamento(s) previsto(s) criado(s).` });
      if (ok) modal.close();
    } catch (err) {
      if (err instanceof ValidationError) showErrors(form, err.errors);
      else toast(err.message, { type: 'error' });
    } finally {
      saving = false;
    }
  });
  const modal = openModal({
    title: rule ? 'Editar recorrência' : 'Nova recorrência',
    description: 'Use para receitas e despesas que se repetem: salário, aluguel, assinaturas.',
    body: form,
    actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Salvar recorrência', variant: 'primary', type: 'submit', form: formId, icon: 'check' }],
  });
  return modal;
}
