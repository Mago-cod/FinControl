/**
 * Importar extrato ou fatura (aba "Importar" em Transações).
 *
 * Fluxo: escolher arquivo / colar texto → REVISAR (nada é salvo ainda) → importar → desfazer.
 * Os arquivos são lidos SOMENTE neste aparelho (FileReader/ArrayBuffer): o conteúdo vive apenas
 * na memória desta aba e é descartado ao terminar. Só os lançamentos confirmados são gravados.
 */
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { confirmDialog } from '../ui/modal.js';
import { button, card, callout, emptyState } from './shared.js';
import { field, categoryOptions } from './forms.js';
import { formatCents } from '../core/money.js';
import { formatDateBR, formatDateTimeBR } from '../core/dates.js';
import { parseStatement, decodeBytes } from '../core/import-parsers.js';
import {
  buildReview, applyImport, undoImport, flipRowType, propagateCategory, carryEdits, summarizeReview,
} from '../core/import-engine.js';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const PAGE_SIZE = 50;

const KIND_OPTIONS = [
  { value: 'auto', label: 'Detectar automaticamente' },
  { value: 'statement', label: 'Extrato de conta (saída = valor negativo)' },
  { value: 'invoice', label: 'Fatura de cartão (compra = valor positivo)' },
];
const FILTERS = [
  { value: 'all', label: 'Todos' },
  { value: 'new', label: 'Novos' },
  { value: 'duplicate', label: 'Já importados' },
  { value: 'maybe', label: 'Possíveis duplicados' },
  { value: 'skip', label: 'Pagamentos de fatura (ignorados)' },
  { value: 'nocat', label: 'Sem categoria sugerida' },
];
const SUGGESTION_LABEL = { learned: 'Aprendida com suas correções', auto: 'Sugerida', bank: 'Sugerida (categoria do banco)', none: 'Sem sugestão: confira' };

function fresh() {
  return {
    step: 'input', text: '', kindChoice: 'auto', fileName: '', fileText: '', error: '', parsed: null, rows: [],
    kind: 'statement', invert: false, filter: 'all', page: 1, result: null, busy: false,
  };
}

function getState(ctx) {
  if (!ctx.ui.imp) ctx.ui.imp = fresh();
  return ctx.ui.imp;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const sizeLabel = (b) => (b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/* ===================== Entrada: arquivo ou texto colado ===================== */

function inputView(ctx, st, draw) {
  const data = ctx.data;

  const analyze = () => {
    const text = st.fileText || st.text;
    if (!text.trim()) { st.error = 'Escolha um arquivo ou cole o texto do extrato.'; draw(); return; }
    const parsed = parseStatement(text, { fileName: st.fileName, kind: st.kindChoice });
    if (!parsed.ok) { st.error = parsed.error; draw(); return; }
    st.parsed = parsed;
    st.kind = parsed.meta.kind;
    st.invert = false;
    st.rows = buildReview(ctx.data, parsed.rows, { kind: st.kind, invert: false });
    st.filter = 'all';
    st.page = 1;
    st.error = '';
    st.result = null;
    st.step = 'review';
    draw();
    window.scrollTo({ top: 0 });
  };

  const handleFile = async (file) => {
    if (!file) return;
    const ext = (/\.([a-z0-9]+)$/i.exec(file.name) || [])[1]?.toLowerCase() || '';
    st.error = '';
    if (ext === 'pdf') { st.error = 'PDF não é lido diretamente. Exporte em OFX ou CSV, ou abra o PDF, copie o texto e cole na caixa abaixo.'; draw(); return; }
    if (['xls', 'xlsx', 'ods', 'zip', 'png', 'jpg', 'jpeg'].includes(ext)) { st.error = 'Este tipo de arquivo não é suportado. Salve a planilha como CSV (ou exporte em OFX) e tente de novo.'; draw(); return; }
    if (file.size > MAX_FILE_BYTES) { st.error = `O arquivo tem ${sizeLabel(file.size)} (limite de ${sizeLabel(MAX_FILE_BYTES)}). Exporte um período menor.`; draw(); return; }
    try {
      const buffer = await file.arrayBuffer();
      st.fileText = decodeBytes(buffer);
      st.fileName = file.name;
      st.fileSize = file.size;
    } catch {
      st.error = 'Não foi possível ler o arquivo neste aparelho. Tente novamente ou cole o texto.';
      draw();
      return;
    }
    analyze();
  };

  const fileInput = h('input', {
    type: 'file', class: 'sr-only', id: 'imp-file', accept: '.ofx,.qfx,.csv,.tsv,.txt,text/csv,text/plain,application/x-ofx',
    onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; handleFile(f); },
  });
  const drop = h('label', {
    class: 'imp-drop', for: 'imp-file',
    ondragover: (e) => { e.preventDefault(); drop.classList.add('is-over'); },
    ondragleave: () => drop.classList.remove('is-over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('is-over'); handleFile(e.dataTransfer.files[0]); },
  },
  fileInput,
  icon('upload', { size: 26 }),
  h('span', { class: 'imp-drop-title' }, 'Escolher arquivo (OFX, CSV ou TXT)'),
  h('span', { class: 'imp-drop-sub' }, 'ou arraste o arquivo para cá'));

  const textarea = h('textarea', {
    class: 'textarea', id: 'imp-text', rows: 7, 'aria-describedby': 'imp-text-hint', spellcheck: 'false',
    placeholder: '28/12  SUPERMERCADO BOM PREÇO  -45,90\n27/12  UBER *TRIP  -23,50\n26/12  PIX RECEBIDO FULANO  +150,00',
    oninput: (e) => { st.text = e.target.value; },
  });
  textarea.value = st.text;

  const kindField = field({ label: 'Tipo do documento', name: 'kindChoice', options: KIND_OPTIONS, value: st.kindChoice, hint: 'Só importa para arquivos que não informam entrada/saída (OFX informa). Você poderá trocar na revisão.' });
  kindField.querySelector('select').addEventListener('change', (e) => { st.kindChoice = e.target.value; });

  const resultBox = (() => {
    const r = st.result;
    if (!r || !(data.imports || []).some((b) => b.id === r.batchId)) return null;
    return callout(
      h('div', { class: 'stack', style: { gap: '8px' } },
        h('span', {}, `${plural(r.count, 'lançamento importado', 'lançamentos importados')} de “${r.fileName}”.`,
          r.learned || r.updated ? ` ${plural(r.learned + r.updated, 'regra de categoria aprendida', 'regras de categoria aprendidas')}.` : '',
          r.skipped ? ` ${plural(r.skipped, 'linha foi pulada', 'linhas foram puladas')} por dados inválidos.` : ''),
        h('div', { class: 'row' },
          button('Ver lançamentos importados', { variant: 'primary', size: 'sm', onClick: () => { ctx.ui.tx.tab = 'list'; Object.assign(ctx.ui.tx, { period: 'all', search: '', type: 'all', status: 'all', categoryId: 'all', page: 1, sortKey: 'date', sortDir: 'desc' }); ctx.rerender(); } }),
          button('Desfazer esta importação', { variant: 'ghost', size: 'sm', iconName: 'undo', onClick: () => undoFlow(ctx, st, r.batchId) }))),
      { type: 'success', iconName: 'checkCircle', title: 'Importação concluída.' });
  })();

  const help = h('details', { class: 'imp-help' },
    h('summary', {}, 'Como exportar do meu banco?'),
    h('div', { class: 'stack small', style: { 'margin-top': '10px' } },
      h('p', {}, 'No aplicativo ou internet banking, procure por ', h('strong', {}, 'Extrato'), ' (conta) ou ', h('strong', {}, 'Fatura'), ' (cartão) e depois por ', h('strong', {}, 'Exportar'), ', ', h('strong', {}, 'Baixar'), ' ou ', h('strong', {}, 'Compartilhar'), '. Os nomes e a posição mudam de banco para banco e de versão para versão.'),
      h('ul', { class: 'imp-help-list' },
        h('li', {}, h('strong', {}, 'OFX'), ': o melhor formato. Cada lançamento tem um identificador único, o que torna a proteção contra duplicatas muito mais confiável.'),
        h('li', {}, h('strong', {}, 'CSV'), ': funciona com Nubank, Inter, Mercado Pago, PicPay, Santander, Caixa e outros. As colunas são reconhecidas pelo nome (data, descrição, valor, débito/crédito); se o banco usar nomes diferentes, confira na revisão.'),
        h('li', {}, h('strong', {}, 'Texto colado'), ': copie as linhas do extrato ou da fatura e cole. Serve também para PDFs com texto selecionável (copie e cole).'),
        h('li', {}, h('strong', {}, 'Não suportado'), ': PDF escaneado, imagens e planilhas .xls/.xlsx (salve como CSV).')),
      h('p', {}, 'Faturas de cartão em CSV costumam trazer compras com valor positivo e pagamentos negativos; extratos de conta, o contrário. O FinControl detecta e mostra como tratou, e você pode trocar ou inverter na revisão.')));

  const history = historyCard(ctx, st);

  return h('div', { class: 'stack' },
    callout(h('span', {}, h('strong', {}, 'Seus arquivos não saem do aparelho. '), 'A leitura acontece aqui no navegador e o app não envia nada pela internet (a política de segurança do site bloqueia conexões externas). O arquivo em si não é guardado: só os lançamentos que você confirmar.'), { iconName: 'shieldCheck' }),
    resultBox,
    card({
      title: 'Importar extrato ou fatura',
      subtitle: 'Inter, Mercado Pago, Nubank, PicPay, Santander, Caixa e outros bancos — OFX, CSV ou texto colado.',
      body: h('div', { class: 'stack' },
        drop,
        st.fileName ? h('div', { class: 'imp-file' }, icon('check', { size: 16 }), h('span', {}, h('strong', {}, st.fileName), st.fileSize ? ` · ${sizeLabel(st.fileSize)}` : ''),
          button('Remover', { variant: 'ghost', size: 'sm', onClick: () => { st.fileName = ''; st.fileText = ''; st.fileSize = 0; draw(); } })) : null,
        h('div', { class: 'field' },
          h('label', { class: 'field-label', for: 'imp-text' }, 'Ou cole o texto do extrato/fatura'),
          textarea,
          h('p', { class: 'field-hint', id: 'imp-text-hint' }, 'Uma linha por lançamento (data, descrição e valor). Se houver um arquivo escolhido, ele tem prioridade.')),
        kindField,
        st.error ? callout(st.error, { type: 'danger', iconName: 'alert' }) : null,
        h('div', { class: 'row' },
          button('Analisar e revisar', { variant: 'primary', iconName: 'search', onClick: analyze }),
          button('Limpar', { variant: 'ghost', onClick: () => { Object.assign(st, fresh(), { result: st.result }); draw(); } })),
        help),
    }),
    history);
}

/* ===================== Histórico e desfazer ===================== */

function historyCard(ctx) {
  const list = [...(ctx.data.imports || [])].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20);
  const body = list.length
    ? h('div', { class: 'list' }, list.map((b) => {
      const alive = ctx.data.transactions.filter((t) => t.importId === b.id).length;
      return h('div', { class: 'list-item' },
        h('span', { class: 'tx-icon income' }, icon('upload')),
        h('div', { class: 'list-item-main' },
          h('p', { class: 'list-item-title' }, b.fileName || 'Texto colado'),
          h('p', { class: 'list-item-sub' }, `${formatDateTimeBR(b.at)} · ${b.bank ? `${b.bank} · ` : ''}${b.kind === 'invoice' ? 'Fatura' : 'Extrato'} · ${plural(b.count, 'lançamento', 'lançamentos')}${alive !== b.count ? ` (${alive} ainda existem)` : ''}`),
          h('p', { class: 'list-item-sub' }, `Entradas ${formatCents(b.incomeCents)} · Saídas ${formatCents(b.expenseCents)}`)),
        button('Desfazer importação', { variant: 'ghost', size: 'sm', iconName: 'undo', onClick: () => undoFlow(ctx, ctx.ui.imp, b.id) }));
    }))
    : emptyState({ iconName: 'history', title: 'Nenhuma importação ainda', text: 'Depois de importar, você poderá desfazer o lote inteiro por aqui.' });
  return card({ title: 'Importações anteriores', subtitle: 'Desfazer remove somente os lançamentos daquele arquivo. Regras de categoria aprendidas permanecem.', body });
}

async function undoFlow(ctx, st, batchId) {
  const batch = (ctx.data.imports || []).find((b) => b.id === batchId);
  if (!batch) return;
  const preview = undoImport(ctx.data, batchId);
  const ok = await confirmDialog({
    title: 'Desfazer esta importação?', danger: true, confirmLabel: 'Desfazer importação',
    message: `${plural(preview.removed, 'lançamento será removido', 'lançamentos serão removidos')} (“${batch.fileName || 'Texto colado'}”).${preview.edited ? ` ${plural(preview.edited, 'deles foi editado', 'deles foram editados')} depois de importar e também será removido.` : ''} Lançamentos que você criou à mão não são afetados.`,
  });
  if (!ok) return;
  const saved = await ctx.save(preview.data, { message: `Importação desfeita: ${plural(preview.removed, 'lançamento removido', 'lançamentos removidos')}.` });
  if (saved && st.result && st.result.batchId === batchId) st.result = null;
  ctx.rerender();
}

/* ===================== Revisão ===================== */

function reviewView(ctx, st, draw) {
  const parsed = st.parsed;
  const meta = parsed.meta;
  const rowsCount = st.rows.length;

  const rebuild = () => {
    st.rows = carryEdits(buildReview(ctx.data, parsed.rows, { kind: st.kind, invert: st.invert }), st.rows);
    st.page = 1;
    draw();
  };

  const listEl = h('div', { class: 'imp-list', role: 'list', 'aria-label': 'Lançamentos para revisar' });
  const pagerEl = h('div', {});
  const summaryEl = h('div', { 'aria-live': 'polite' });
  const footerEl = h('div', { class: 'imp-footer' });

  const filtered = () => st.rows.filter((r) => {
    switch (st.filter) {
      case 'new': return r.status === 'new';
      case 'duplicate': return r.status === 'duplicate';
      case 'maybe': return r.status === 'maybe';
      case 'skip': return r.status === 'skip';
      case 'nocat': return r.suggestion?.source === 'none' && !r.userCat;
      default: return true;
    }
  });

  const renderSummary = () => {
    const s = summarizeReview(st.rows);
    summaryEl.replaceChildren(h('div', { class: 'summary-strip' },
      h('div', {}, h('span', {}, 'Lidos'), h('strong', {}, String(s.total))),
      h('div', {}, h('span', {}, 'Novos'), h('strong', {}, String(s.new))),
      h('div', {}, h('span', {}, 'Já importados'), h('strong', {}, String(s.duplicate))),
      h('div', {}, h('span', {}, 'Possíveis duplicados'), h('strong', {}, String(s.maybe))),
      h('div', {}, h('span', {}, 'Ignorados'), h('strong', {}, String(s.skip))),
      s.noSuggestion ? h('div', {}, h('span', {}, 'Sem categoria sugerida'), h('strong', {}, String(s.noSuggestion))) : null));
    footerEl.replaceChildren(
      h('div', { class: 'imp-footer-info' },
        h('strong', {}, `${plural(s.selected, 'lançamento selecionado', 'lançamentos selecionados')}`),
        h('span', { class: 'small muted' }, `Entradas ${formatCents(s.income)} · Saídas ${formatCents(s.expense)} · Impacto no saldo `, h('strong', { class: s.impact < 0 ? 'amount-expense' : 'amount-income' }, formatCents(s.impact, { signed: true })))),
      h('div', { class: 'row' },
        button('Cancelar', { variant: 'ghost', onClick: () => { Object.assign(st, fresh()); draw(); } }),
        button(s.selected ? `Importar ${plural(s.selected, 'lançamento', 'lançamentos')}` : 'Nada selecionado', { variant: 'primary', iconName: 'check', attrs: { disabled: !s.selected || st.busy, id: 'imp-confirm' }, onClick: doImport })));
  };

  const renderRow = (row) => {
    let el;
    const swap = () => { const n = renderRow(row); el.replaceWith(n); };
    const initialDesc = row.description;
    const cats = categoryOptions(ctx.data.categories, row.type);
    if (!cats.some((c) => c.value === row.categoryId)) {
      const c = ctx.data.categories.find((x) => x.id === row.categoryId);
      if (c) cats.push({ value: c.id, label: c.name });
    }
    const check = h('input', {
      type: 'checkbox', checked: row.selected, 'aria-label': `Importar “${row.description}”`,
      onchange: (e) => { row.selected = e.target.checked; el.classList.toggle('is-off', !row.selected); renderSummary(); },
    });
    const desc = h('input', {
      class: 'input imp-desc', value: row.description, maxlength: '80', 'aria-label': `Descrição do lançamento de ${formatDateBR(row.date)}`,
      onchange: (e) => { const v = e.target.value; if (v.trim() !== initialDesc) row.userDesc = true; row.description = v; },
    });
    const typeSel = h('select', {
      class: 'select imp-type-sel', 'aria-label': 'Tipo do lançamento',
      onchange: () => { Object.assign(row, flipRowType(row, ctx.data)); swap(); renderSummary(); },
    }, h('option', { value: 'expense', selected: row.type === 'expense' }, 'Despesa'), h('option', { value: 'income', selected: row.type === 'income' }, 'Receita'));
    const catSel = h('select', {
      class: 'select', 'aria-label': 'Categoria',
      onchange: (e) => {
        row.categoryId = e.target.value; row.userCat = true;
        const n = propagateCategory(st.rows, row);
        if (n) { toast(`Aplicado também a ${plural(n, 'lançamento parecido', 'lançamentos parecidos')}.`, { type: 'info', duration: 3500 }); renderList(); } else swap();
      },
    }, cats.map((c) => h('option', { value: c.value, selected: c.value === row.categoryId }, c.label)));
    const suggestionText = row.userCat ? 'Escolhida por você: será aprendida' : SUGGESTION_LABEL[row.suggestion?.source] || '';
    const badge = row.status === 'duplicate' ? h('span', { class: 'badge badge-neutral' }, 'Já importado')
      : row.status === 'maybe' ? h('span', { class: 'badge badge-pending' }, 'Possível duplicado')
        : row.status === 'skip' ? h('span', { class: 'badge badge-neutral' }, 'Pagamento de fatura') : null;

    el = h('div', { class: `imp-row ${row.selected ? '' : 'is-off'}`, role: 'listitem', 'data-status': row.status, 'data-id': row.id },
      h('label', { class: 'imp-check' }, check),
      h('div', { class: 'imp-date num' }, formatDateBR(row.date)),
      h('div', { class: 'imp-main' }, desc,
        badge || row.reason ? h('div', { class: 'imp-meta' }, badge, row.reason ? h('span', { class: 'xsmall muted' }, row.reason) : null) : null),
      h('div', { class: 'imp-type' }, typeSel),
      h('div', { class: 'imp-cat' }, catSel, h('span', { class: `xsmall ${row.suggestion?.source === 'none' && !row.userCat ? 'imp-warn' : 'muted'}` }, suggestionText)),
      h('div', { class: 'imp-amount' }, h('span', { class: `amount amount-${row.type}` }, formatCents(row.type === 'income' ? row.amountCents : -row.amountCents, { signed: true }))));
    return el;
  };

  const renderList = () => {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (st.page > pages) st.page = pages;
    const slice = list.slice((st.page - 1) * PAGE_SIZE, st.page * PAGE_SIZE);
    listEl.replaceChildren(
      h('div', { class: 'imp-head', 'aria-hidden': 'true' }, h('span', {}, ''), h('span', {}, 'Data'), h('span', {}, 'Descrição'), h('span', {}, 'Tipo'), h('span', {}, 'Categoria'), h('span', { class: 'text-right' }, 'Valor')),
      ...(slice.length ? slice.map(renderRow) : [h('p', { class: 'small muted', style: { padding: '16px' } }, 'Nenhum lançamento neste filtro.')]));
    pagerEl.replaceChildren(...(pages > 1 ? [h('nav', { class: 'pagination', 'aria-label': 'Paginação da revisão' },
      h('span', {}, `Mostrando ${(st.page - 1) * PAGE_SIZE + 1}–${Math.min(st.page * PAGE_SIZE, list.length)} de ${list.length}`),
      h('div', { class: 'row' },
        button('Anterior', { variant: 'secondary', size: 'sm', iconName: 'chevronLeft', attrs: { disabled: st.page <= 1 }, onClick: () => { st.page -= 1; renderList(); } }),
        h('span', { 'aria-current': 'page' }, `Página ${st.page} de ${pages}`),
        button('Próxima', { variant: 'secondary', size: 'sm', attrs: { disabled: st.page >= pages }, onClick: () => { st.page += 1; renderList(); } })))] : []));
  };

  async function doImport() {
    const selected = st.rows.filter((r) => r.selected);
    if (!selected.length || st.busy) return;
    const risky = selected.filter((r) => r.status !== 'new');
    if (risky.length) {
      const ok = await confirmDialog({
        title: 'Importar lançamentos suspeitos?', confirmLabel: 'Importar mesmo assim',
        message: `${plural(risky.length, 'lançamento marcado parece já existir ou é pagamento de fatura', 'lançamentos marcados parecem já existir ou são pagamentos de fatura')}. Importar assim pode contar o mesmo dinheiro duas vezes. Deseja continuar?`,
      });
      if (!ok) return;
    }
    const fileName = st.fileName || 'Texto colado';
    const res = applyImport(ctx.data, st.rows, { fileName, source: parsed.format, bank: meta.bank, kind: st.kind });
    if (!res.batch) { toast('Nenhum lançamento válido para importar. Confira as categorias e as datas.', { type: 'error' }); return; }
    st.busy = true;
    const learnedTotal = res.rules.learned + res.rules.updated;
    const saved = await ctx.save(res.data, {
      message: `${plural(res.created.length, 'lançamento importado', 'lançamentos importados')}.${learnedTotal ? ` ${plural(learnedTotal, 'regra de categoria aprendida', 'regras de categoria aprendidas')}.` : ''}${res.skipped.length ? ` ${plural(res.skipped.length, 'linha pulada', 'linhas puladas')}.` : ''}`,
      undoable: true,
    });
    st.busy = false;
    if (!saved) return;
    const result = { batchId: res.batch.id, count: res.created.length, skipped: res.skipped.length, learned: res.rules.learned, updated: res.rules.updated, fileName };
    Object.assign(st, fresh(), { result });
    ctx.rerender();
    window.scrollTo({ top: 0 });
  }

  /* controles */
  const controls = [];
  if (meta.allExplicit) {
    controls.push(h('p', { class: 'small muted' }, 'Este arquivo informa o que é entrada e o que é saída. Se algo estiver ao contrário, use “Inverter entradas e saídas”.'));
  } else {
    const kindField = field({
      label: 'Tratar como', name: 'kind',
      options: KIND_OPTIONS.slice(1), value: st.kind,
      hint: meta.kindAuto ? 'Detectado automaticamente. Troque se as despesas aparecerem como receitas.' : 'Escolhido por você.',
    });
    kindField.querySelector('select').addEventListener('change', (e) => { st.kindChoice = e.target.value; st.kind = e.target.value; rebuild(); });
    controls.push(kindField);
  }
  const filterField = field({ label: 'Mostrar', name: 'filter', options: FILTERS, value: st.filter });
  filterField.querySelector('select').addEventListener('change', (e) => { st.filter = e.target.value; st.page = 1; renderList(); });

  const info = h('div', { class: 'imp-info' },
    h('span', { class: 'badge badge-neutral badge-plain' }, parsed.format === 'ofx' ? 'OFX' : parsed.format === 'csv' ? 'CSV' : 'Texto colado'),
    meta.bank ? h('span', { class: 'badge badge-paid badge-plain' }, meta.bank) : null,
    h('span', { class: 'small' }, h('strong', {}, st.fileName || 'Texto colado'), ` · ${plural(rowsCount, 'lançamento lido', 'lançamentos lidos')}`, meta.period ? ` · de ${formatDateBR(meta.period.from)} a ${formatDateBR(meta.period.to)}` : ''),
    meta.ignored ? h('span', { class: 'xsmall muted' }, `${plural(meta.ignored, 'linha ignorada', 'linhas ignoradas')} (cabeçalhos, saldos ou sem valor)`) : null);

  renderSummary();
  renderList();

  return h('div', { class: 'stack' },
    callout('Nada foi salvo ainda. Revise, ajuste descrição e categoria, desmarque o que não quiser e só então importe. Depois você poderá desfazer o lote inteiro.', { iconName: 'info', title: 'Revisão antes de salvar.' }),
    card({
      title: 'Revisar lançamentos',
      actions: button('Escolher outro arquivo', { variant: 'ghost', size: 'sm', iconName: 'chevronLeft', onClick: () => { Object.assign(st, fresh()); draw(); } }),
      body: h('div', { class: 'stack' },
        info,
        meta.warnings && meta.warnings.length ? callout(h('ul', {}, meta.warnings.map((w) => h('li', {}, w))), { type: 'warning', iconName: 'alert', title: 'Atenção:' }) : null,
        h('div', { class: 'toolbar imp-toolbar' },
          ...controls,
          filterField,
          h('div', { class: 'field imp-actions' }, h('span', { class: 'field-label', 'aria-hidden': 'true' }, '\u00A0'),
            h('div', { class: 'row' },
              button('Inverter entradas e saídas', { variant: st.invert ? 'gold' : 'secondary', size: 'sm', iconName: 'refresh', attrs: { 'aria-pressed': String(st.invert) }, onClick: () => { st.invert = !st.invert; rebuild(); } }),
              button('Marcar novos', { variant: 'ghost', size: 'sm', onClick: () => { st.rows.forEach((r) => { r.selected = r.status === 'new'; }); renderList(); renderSummary(); } }),
              button('Desmarcar todos', { variant: 'ghost', size: 'sm', onClick: () => { st.rows.forEach((r) => { r.selected = false; }); renderList(); renderSummary(); } })))),
        summaryEl,
        listEl,
        pagerEl,
        footerEl),
    }));
}

export function renderImportTab(ctx) {
  const st = getState(ctx);
  const root = h('div', { class: 'import' });
  const draw = () => { root.replaceChildren(st.step === 'review' && st.parsed ? reviewView(ctx, st, draw) : inputView(ctx, st, draw)); };
  draw();
  return root;
}
