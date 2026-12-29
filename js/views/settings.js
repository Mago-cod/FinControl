import { h, readFileAsText } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { pageHeader, button, iconButton, card, callout, categoryChip, progressBar, relativeDays } from './shared.js';
import { field, readForm, showErrors, switchField, segmented } from './forms.js';
import { buildFinanceForm } from './planning-widgets.js';
import { centsToInput, parseMoneyToCents, formatCents } from '../core/money.js';
import { isValidISODate, formatDateBR, formatDateTimeBR } from '../core/dates.js';
import { parseBackup, mergeData, MAX_BACKUP_BYTES } from '../core/backup.js';
import { addCategory, updateCategory, setCategoryArchived, deleteCategory, isCategoryInUse } from '../core/categories.js';
import { CATEGORY_COLORS, createDefaultData, BACKUP_REMINDER_OPTIONS, EXPENSE_KINDS } from '../core/schema.js';
import { kindOf, setCategoryKind } from '../core/planning.js';
import { generateRecurringTransactions } from '../core/recurrence.js';
import { ValidationError } from '../core/transactions.js';
import { sanitizeText } from '../core/validation.js';
import { formatSize, daysSince } from '../core/safety.js';

export const SHORTCUTS = [
  ['N', 'Nova transação'],
  ['I', 'Importar extrato ou fatura'],
  ['C', 'Cabe no bolso?'],
  ['/', 'Busca global'],
  ['1 a 7', 'Navegar entre as seções'],
  ['← / →', 'Mês anterior / seguinte (fora de campos de texto)'],
  ['?', 'Exibir atalhos'],
  ['Esc', 'Fechar janelas'],
];

function openCategoryForm(ctx, category = null, type = 'expense') {
  const formId = `cat-form-${Date.now()}`;
  const color = category?.color || CATEGORY_COLORS[ctx.data.categories.length % CATEGORY_COLORS.length];
  const colorInput = h('input', { type: 'color', class: 'color-input', name: 'color', value: color, id: 'cat-color' });
  const form = h('form', { class: 'form', id: formId, novalidate: true },
    category ? null : segmented('type', [{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }], type, { label: 'Tipo' }),
    h('div', { class: 'row', style: { 'align-items': 'flex-end', 'flex-wrap': 'nowrap' } },
      h('div', { style: { flex: '1' } }, field({ label: 'Nome', name: 'name', required: true, value: category?.name || '', attrs: { maxlength: '40' } })),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'cat-color' }, 'Cor'), colorInput)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    try {
      const r = category ? updateCategory(ctx.data, category.id, v) : addCategory(ctx.data, v);
      if (await ctx.save(r.data, { message: category ? 'Categoria atualizada.' : 'Categoria criada.' })) modal.close();
    } catch (err) {
      if (err instanceof ValidationError) showErrors(form, err.errors);
      else toast(err.message, { type: 'error' });
    }
  });
  const modal = openModal({ title: category ? 'Editar categoria' : 'Nova categoria', size: 'sm', body: form, actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Salvar', variant: 'primary', type: 'submit', form: formId }] });
}

async function importFlow(ctx, file) {
  if (!file) return;
  if (file.size > MAX_BACKUP_BYTES) { toast('Arquivo grande demais para um backup do FinControl.', { type: 'error' }); return; }
  let text;
  try { text = await readFileAsText(file); } catch (e) { toast(e.message, { type: 'error' }); return; }
  const parsed = parseBackup(text);
  if (!parsed.ok) { toast(`Importação cancelada: ${parsed.error}`, { type: 'error', duration: 7000 }); return; }
  const r = parsed.report;
  const formId = `import-${Date.now()}`;
  const form = h('form', { class: 'form', id: formId },
    h('dl', { class: 'detail-list' },
      h('dt', {}, 'Exportado em'), h('dd', {}, parsed.exportedAt ? formatDateBR(parsed.exportedAt.slice(0, 10)) : 'desconhecido'),
      h('dt', {}, 'Transações'), h('dd', {}, String(r.transactions.valid)),
      h('dt', {}, 'Orçamentos'), h('dd', {}, String(r.budgets.valid)),
      h('dt', {}, 'Metas'), h('dd', {}, String(r.goals.valid)),
      h('dt', {}, 'Recorrências'), h('dd', {}, String(r.recurrences.valid)),
      h('dt', {}, 'Categorias'), h('dd', {}, String(r.categories.valid)),
      h('dt', {}, 'Regras de categorização'), h('dd', {}, String(r.categoryRules?.valid ?? 0))),
    parsed.invalidTotal ? callout(`${parsed.invalidTotal} registro(s) inválido(s) serão ignorados.`, { type: 'warning', iconName: 'alert' }) : null,
    segmented('mode', [{ value: 'merge', label: 'Mesclar' }, { value: 'replace', label: 'Substituir tudo' }], 'merge', { label: 'Como importar?' }),
    h('p', { class: 'small muted' }, 'Mesclar: adiciona apenas o que não existe (registros duplicados são ignorados; suas configurações, inclusive renda e reserva, não mudam). Substituir: apaga os dados atuais e usa somente o backup.'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = readForm(form).mode;
    if (mode === 'replace') {
      const ok = await confirmDialog({ title: 'Substituir todos os dados?', message: 'Os dados atuais serão apagados e substituídos pelo backup. Recomendamos exportar um backup antes.', confirmLabel: 'Substituir', danger: true });
      if (!ok) return;
      const next = { ...parsed.data, meta: { ...createDefaultData().meta, ...parsed.data.meta } };
      if (await ctx.save(generateRecurringTransactions(next).data, { message: 'Backup restaurado.' })) modal.close();
    } else {
      const m = mergeData(ctx.data, parsed.data);
      const a = m.stats.added;
      if (await ctx.save(generateRecurringTransactions(m.data).data, { message: `Mesclagem concluída: ${a.transactions} transação(ões), ${a.budgets} orçamento(s), ${a.goals} meta(s), ${a.contributions} contribuição(ões) adicionadas; ${m.stats.skipped} duplicado(s) ignorado(s).` })) modal.close();
    }
  });
  const modal = openModal({ title: 'Importar backup', description: file.name, body: form, actions: [{ label: 'Cancelar', variant: 'ghost' }, { label: 'Importar', variant: 'primary', type: 'submit', form: formId, icon: 'upload' }] });
}

function statusItem({ state = '', iconName, title, text, actions = [], id = null }) {
  return h('div', { class: 'status-item', id },
    h('span', { class: `status-dot ${state}` }, icon(iconName, { size: 16 })),
    h('div', {},
      h('p', { class: 'status-title' }, title),
      h('div', { class: 'status-text' }, text),
      actions.filter(Boolean).length ? h('div', { class: 'status-actions' }, actions) : null));
}

/** Substitui um nó assíncrono, apenas se ele ainda estiver na tela. */
function fillAsync(placeholder, promise) {
  promise.then((node) => { if (placeholder.isConnected && node) placeholder.replaceWith(node); }).catch(() => {});
  return placeholder;
}

function dataSafetyCard(ctx, index) {
  const meta = ctx.safety.readMeta();
  const lastManualDays = daysSince(meta.lastManual);
  const usage = ctx.safety.usage();
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'import-file', onchange: (e) => { importFlow(ctx, e.target.files[0]); e.target.value = ''; } });

  const manual = statusItem({
    state: meta.lastManual && lastManualDays < Math.max(1, ctx.data.settings.backup.reminderDays || 30) ? 'ok' : 'warn',
    iconName: 'download',
    title: 'Backup manual (arquivo JSON)',
    text: meta.lastManual ? `Último backup: ${formatDateTimeBR(meta.lastManual)} (${relativeDays(lastManualDays)}).` : 'Nenhum backup exportado neste navegador ainda.',
    actions: [
      button('Exportar backup', { variant: 'primary', size: 'sm', iconName: 'download', onClick: () => ctx.exportBackup() }),
      h('label', { class: 'btn btn-secondary btn-sm', for: 'import-file', tabindex: '0', role: 'button', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } }, icon('upload'), 'Importar backup'),
      fileInput,
    ],
  });

  const reminderSelect = field({
    label: 'Lembrar de fazer backup', name: 'reminderDays',
    options: BACKUP_REMINDER_OPTIONS.map((d) => ({ value: d, label: d === 0 ? 'Nunca (desativado)' : `A cada ${d} dias` })),
    value: ctx.data.settings.backup.reminderDays,
    hint: 'O lembrete aparece na Visão Geral. Backups automáticos também contam.',
  });
  reminderSelect.querySelector('select').addEventListener('change', (e) => {
    ctx.save({ ...ctx.data, settings: { ...ctx.data.settings, backup: { ...ctx.data.settings.backup, reminderDays: Number(e.target.value) } } }, { message: 'Lembrete de backup atualizado.' });
  });

  // Backup automático (assíncrono)
  let auto;
  if (ctx.isDemo) {
    auto = statusItem({ iconName: 'folder', title: 'Backup automático em pasta', text: 'Indisponível no modo demonstração.' });
  } else if (!ctx.autoBackup || !ctx.autoBackup.supported) {
    auto = statusItem({ iconName: 'folder', title: 'Backup automático em pasta', text: 'Disponível no Chrome e no Edge para computador. Neste navegador, use o backup manual e o lembrete.' });
  } else {
    auto = fillAsync(statusItem({ iconName: 'folder', title: 'Backup automático em pasta', text: 'Verificando…' }), (async () => {
      const st = await ctx.autoBackup.status();
      const lastAuto = ctx.safety.readMeta().lastAuto;
      const tip = h('p', { class: 'xsmall faint', style: { 'margin-top': '4px' } }, 'Dica: escolha uma pasta sincronizada com OneDrive ou Google Drive para ter uma cópia fora deste computador.');
      if (!st.configured) {
        return statusItem({
          state: 'warn', iconName: 'folder', title: 'Backup automático em pasta',
          text: h('div', {}, 'Desativado. Quando ativo, cada alteração é salva automaticamente em uma pasta do seu computador, com uma cópia por dia.', tip),
          actions: [button('Ativar e escolher pasta', { variant: 'primary', size: 'sm', iconName: 'folder', onClick: async () => {
            try {
              await ctx.autoBackup.choose();
              toast('Backup automático ativado. Primeiro backup gravado na pasta escolhida.', { type: 'success' });
              ctx.rerender();
            } catch (e) {
              if (e && e.name === 'AbortError') return;
              toast(`Não foi possível ativar: ${e.message}`, { type: 'error' });
            }
          } })],
        });
      }
      if (st.permission !== 'granted') {
        return statusItem({
          state: 'bad', iconName: 'folder', title: 'Backup automático em pasta',
          text: `O navegador pediu uma nova autorização para gravar na pasta “${st.folder}”. Enquanto isso, os backups automáticos estão pausados.`,
          actions: [
            button('Autorizar novamente', { variant: 'primary', size: 'sm', iconName: 'shieldCheck', onClick: async () => {
              const ok = await ctx.autoBackup.reauthorize();
              toast(ok ? 'Backup automático retomado.' : 'Autorização não concedida.', { type: ok ? 'success' : 'warning' });
              ctx.rerender();
            } }),
            button('Desativar', { variant: 'ghost', size: 'sm', onClick: async () => { await ctx.autoBackup.disable(); ctx.rerender(); } }),
          ],
        });
      }
      return statusItem({
        state: 'ok', iconName: 'folder', title: 'Backup automático em pasta',
        text: h('div', {}, `Ativo na pasta “${st.folder}”. ${lastAuto ? `Último: ${formatDateTimeBR(lastAuto)}.` : ''}`, tip),
        actions: [
          button('Fazer backup agora', { variant: 'secondary', size: 'sm', iconName: 'refresh', onClick: async () => {
            try {
              await ctx.autoBackup.writeNow();
              toast('Backup gravado na pasta.', { type: 'success' });
              ctx.rerender();
            } catch (e) { toast(`Falha ao gravar: ${e.message}`, { type: 'error' }); }
          } }),
          button('Trocar pasta', { variant: 'ghost', size: 'sm', onClick: async () => {
            try { await ctx.autoBackup.choose(); toast('Pasta atualizada.', { type: 'success' }); ctx.rerender(); } catch (e) { if (e?.name !== 'AbortError') toast(e.message, { type: 'error' }); }
          } }),
          button('Desativar', { variant: 'ghost', size: 'sm', onClick: async () => {
            if (await confirmDialog({ title: 'Desativar backup automático?', message: 'Os arquivos já gravados na pasta não serão apagados.', confirmLabel: 'Desativar' })) {
              await ctx.autoBackup.disable();
              toast('Backup automático desativado.', { type: 'info' });
              ctx.rerender();
            }
          } }),
        ],
      });
    })());
  }

  const persist = fillAsync(statusItem({ iconName: 'database', title: 'Armazenamento persistente', text: 'Verificando…' }), (async () => {
    const p = await ctx.safety.persistence();
    if (!p.supported) return statusItem({ iconName: 'database', title: 'Armazenamento persistente', text: 'Este navegador não informa o status. Mantenha os backups em dia.' });
    if (p.persisted) return statusItem({ state: 'ok', iconName: 'database', title: 'Armazenamento persistente', text: 'Ativo: o navegador não apagará estes dados sozinho para liberar espaço. (Limpar os dados de navegação manualmente ainda apaga.)' });
    return statusItem({
      state: 'warn', iconName: 'database', title: 'Armazenamento persistente',
      text: 'Não ativo: se o disco ficar cheio, o navegador pode apagar dados de sites. Alguns navegadores só concedem a sites instalados ou muito usados.',
      actions: [button('Solicitar agora', { variant: 'secondary', size: 'sm', onClick: async () => {
        const ok = await ctx.safety.requestPersistence();
        toast(ok ? 'Armazenamento persistente ativado.' : 'O navegador não concedeu agora. Instalar o app costuma ajudar.', { type: ok ? 'success' : 'info', duration: 6000 });
        ctx.rerender();
      } })],
    });
  })());

  const space = statusItem({
    state: usage.level === 'ok' ? 'ok' : usage.level === 'warning' ? 'warn' : 'bad',
    iconName: 'database',
    title: 'Espaço utilizado',
    text: h('div', { class: 'stack', style: { gap: '6px' } },
      h('span', {}, `${formatSize(usage.chars)} de aproximadamente ${formatSize(usage.limit)} (${String(usage.pct).replace('.', ',')}%). Estimativa do limite do navegador.`),
      progressBar(usage.pct, { level: usage.level, label: `Espaço utilizado: ${usage.pct}%` }),
      usage.level !== 'ok' ? h('span', {}, 'Exporte um backup. Se chegar ao limite, novas alterações não poderão ser salvas.') : null),
  });

  return card({
    index, title: 'Segurança dos dados',
    subtitle: 'Seus dados ficam só neste navegador. Estas ferramentas ajudam a não perdê-los.',
    body: h('div', { class: 'stack' }, h('div', { class: 'status-list' }, manual, auto, persist, space), reminderSelect),
  });
}

function appCard(ctx, index) {
  const st = ctx.pwa.state();
  const site = ctx.site;
  let install;
  if (st.installed) install = statusItem({ state: 'ok', iconName: 'install', title: 'Aplicativo instalado', text: 'Você está usando o FinControl como aplicativo neste dispositivo.' });
  else if (st.canInstall) {
    install = statusItem({
      iconName: 'install', title: 'Instalar o FinControl', text: 'Abra como aplicativo, com ícone próprio e sem a barra do navegador.',
      actions: [button('Instalar aplicativo', { variant: 'primary', size: 'sm', iconName: 'install', onClick: async () => {
        const r = await ctx.pwa.install();
        if (r === 'accepted') toast('FinControl instalado!', { type: 'success' });
        ctx.rerender();
      } })],
    });
  } else {
    install = statusItem({
      iconName: 'install', title: 'Instalar o FinControl',
      text: h('ul', { style: { 'padding-left': '1.1rem', display: 'grid', gap: '2px' } },
        h('li', {}, 'Chrome/Edge (computador ou Android): menu ⋮ → “Instalar FinControl” ou ícone de instalação na barra de endereço.'),
        h('li', {}, 'iPhone/iPad (Safari): botão Compartilhar → “Adicionar à Tela de Início”.')),
    });
  }

  let offline;
  if (st.devDisabled) offline = statusItem({ iconName: 'info', title: 'Modo offline', text: 'Desativado em desenvolvimento local (localhost) para que suas edições apareçam imediatamente. Na versão publicada ele é ativado automaticamente.' });
  else if (st.swActive) offline = statusItem({ state: 'ok', iconName: 'checkCircle', title: 'Modo offline', text: 'Ativo: o app abre e funciona mesmo sem internet.' });
  else offline = statusItem({ iconName: 'info', title: 'Modo offline', text: 'Indisponível neste navegador ou ainda sendo ativado.' });

  const update = st.updateAvailable
    ? statusItem({ state: 'warn', iconName: 'refresh', title: 'Nova versão disponível', text: 'Atualize para receber as melhorias. Seus dados não são afetados.', actions: [button('Atualizar agora', { variant: 'primary', size: 'sm', iconName: 'refresh', onClick: () => ctx.pwa.applyUpdate() })] })
    : statusItem({
      iconName: 'refresh', title: `Versão ${ctx.version.APP_VERSION}`, text: `Publicada em ${formatDateBR(ctx.version.RELEASE_DATE)}.`,
      actions: st.swActive ? [button('Verificar atualizações', { variant: 'secondary', size: 'sm', onClick: async () => {
        const ok = await ctx.pwa.checkForUpdate();
        toast(ok ? 'Verificação concluída. Se houver uma nova versão, você será avisado.' : 'Não foi possível verificar agora.', { type: 'info' });
      } })] : [],
    });

  const feedbackHref = site.feedbackUrl || (site.feedbackEmail ? `mailto:${site.feedbackEmail}?subject=${encodeURIComponent('Feedback sobre o FinControl')}` : '');
  const links = h('nav', { class: 'link-list', 'aria-label': 'Links do FinControl' },
    h('a', { href: 'index.html' }, 'Página inicial'),
    h('a', { href: 'novidades.html' }, 'Novidades'),
    h('a', { href: 'privacidade.html' }, 'Privacidade'),
    h('a', { href: 'termos.html' }, 'Termos de uso'),
    feedbackHref ? h('a', { href: feedbackHref, target: '_blank', rel: 'noopener noreferrer' }, 'Enviar feedback') : null,
    site.repoUrl ? h('a', { href: site.repoUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Código-fonte') : null);

  return card({ index, title: 'Aplicativo', body: h('div', { class: 'stack' }, h('div', { class: 'status-list' }, install, offline, update), links) });
}

/** Regras de categorização aprendidas na importação de extratos. */
function rulesCard(ctx, index) {
  const data = ctx.data;
  const rules = [...(data.categoryRules || [])].sort((a, b) => (b.hits || 0) - (a.hits || 0) || a.key.localeCompare(b.key));
  const shown = rules.slice(0, 100);
  const removeRule = (rule) => ctx.save({ ...ctx.data, categoryRules: ctx.data.categoryRules.filter((r) => r.id !== rule.id) }, { message: 'Regra removida.', undoable: true });
  const body = rules.length
    ? h('div', { class: 'stack' },
      h('p', { class: 'small muted' }, 'Quando você corrige a categoria de um lançamento ao importar um extrato, o FinControl guarda a regra e a usa nas próximas importações. As regras ficam só neste aparelho e entram no backup.'),
      h('div', { class: 'list' }, shown.map((r) => {
        const cat = data.categories.find((c) => c.id === r.categoryId);
        return h('div', { class: 'list-item' },
          h('div', { class: 'list-item-main' },
            h('p', { class: 'list-item-title' }, r.key),
            h('p', { class: 'list-item-sub' }, `${r.type === 'income' ? 'Receita' : 'Despesa'} · aplicada ${r.hits || 1} ${(r.hits || 1) === 1 ? 'vez' : 'vezes'}`)),
          cat ? categoryChip(cat) : h('span', { class: 'badge badge-overdue' }, 'Categoria removida'),
          iconButton('trash', `Excluir a regra “${r.key}”`, () => removeRule(r), { danger: true }));
      })),
      rules.length > shown.length ? h('p', { class: 'xsmall muted' }, `Mostrando as ${shown.length} regras mais usadas de ${rules.length}.`) : null)
    : h('p', { class: 'small muted' }, 'Nenhuma regra ainda. Ao importar um extrato, corrija a categoria de um lançamento e o FinControl passa a lembrar dessa escolha.');
  return card({
    index, title: 'Categorização automática', subtitle: 'Regras aprendidas com as suas correções (importação de extratos).',
    actions: rules.length ? button('Limpar todas', { size: 'sm', variant: 'ghost', iconName: 'trash', onClick: async () => {
      if (await confirmDialog({ title: 'Apagar todas as regras?', message: `${rules.length} regra(s) aprendida(s) serão removidas. As sugestões padrão do aplicativo continuam funcionando e os lançamentos não mudam.`, confirmLabel: 'Apagar regras', danger: true })) {
        await ctx.save({ ...ctx.data, categoryRules: [] }, { message: 'Regras apagadas.', undoable: true });
      }
    } }) : null,
    body,
  });
}

export function renderSettings(ctx) {
  const data = ctx.data;
  const st = data.settings;
  const saveSettings = (patch, message = 'Preferência salva.') => ctx.save({ ...ctx.data, settings: { ...ctx.data.settings, ...patch } }, { message });

  const profile = h('form', { class: 'form', id: 'profile-form', novalidate: true },
    h('div', { class: 'form-grid' },
      field({ label: 'Seu nome', name: 'userName', value: st.userName, attrs: { maxlength: '40', autocomplete: 'given-name' }, hint: 'Usado apenas na saudação.' }),
      field({ label: 'Moeda padrão', name: 'currency', options: [{ value: 'BRL', label: 'Real brasileiro (R$)' }], value: 'BRL', hint: 'Nesta versão, apenas BRL.' }),
      field({ label: 'Saldo inicial', name: 'openingBalance', money: true, value: centsToInput(st.openingBalanceCents), hint: 'Valor que você já tinha antes de começar a registrar. Pode ser negativo (ex.: -150,00).' }),
      field({ label: 'Data do saldo inicial', name: 'openingBalanceDate', type: 'date', value: st.openingBalanceDate || '' })),
    h('div', {}, button('Salvar perfil', { variant: 'primary', type: 'submit', iconName: 'check' })));
  profile.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(profile);
    const cents = v.openingBalance.trim() === '' ? 0 : parseMoneyToCents(v.openingBalance);
    const errors = {};
    if (cents === null) errors.openingBalance = 'Valor inválido. Use o formato 1.234,56.';
    if (v.openingBalanceDate && !isValidISODate(v.openingBalanceDate)) errors.openingBalanceDate = 'Data inválida.';
    showErrors(profile, errors);
    if (Object.keys(errors).length) return;
    if (cents !== st.openingBalanceCents) {
      const ok = await confirmDialog({ title: 'Alterar saldo inicial?', message: `O saldo inicial passará de ${formatCents(st.openingBalanceCents)} para ${formatCents(cents)}, e todos os saldos serão recalculados.`, confirmLabel: 'Confirmar' });
      if (!ok) return;
    }
    await saveSettings({ userName: sanitizeText(v.userName, 40), openingBalanceCents: cents, openingBalanceDate: v.openingBalanceDate || null }, 'Perfil atualizado.');
  });

  const appearance = h('div', { class: 'stack' },
    segmented('theme', [{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Escuro' }, { value: 'auto', label: 'Automático' }], st.theme, {
      label: 'Tema', onChange: (e) => saveSettings({ theme: e.target.value }, 'Tema atualizado.'),
    }),
    switchField({ label: 'Reduzir animações', name: 'reduceMotion', checked: st.reduceMotion, hint: 'O app também respeita a configuração de movimento reduzido do sistema.', onChange: (e) => saveSettings({ reduceMotion: e.target.checked }) }));

  const alerts = h('form', { class: 'form', id: 'alerts-form', novalidate: true },
    switchField({ label: 'Alertas de orçamento', name: 'budgetAlerts', checked: st.notifications.budgetAlerts, hint: 'Notifica ao abrir o app quando um orçamento atinge o limite.' }),
    switchField({ label: 'Lembretes de vencimento', name: 'dueReminders', checked: st.notifications.dueReminders, hint: 'Mostra contas pendentes vencidas ou próximas do vencimento.' }),
    h('div', { class: 'form-grid' },
      field({ label: 'Antecedência (dias)', name: 'dueDaysAhead', type: 'number', value: st.notifications.dueDaysAhead, attrs: { min: '0', max: '30', step: '1' } }),
      field({ label: 'Nível “Atenção” (%)', name: 'attention', type: 'number', value: st.alertThresholds.attention, attrs: { min: '1', max: '99' } }),
      field({ label: 'Nível “Próximo do limite” (%)', name: 'near', type: 'number', value: st.alertThresholds.near, attrs: { min: '2', max: '99' } })),
    h('div', {}, button('Salvar alertas', { variant: 'primary', type: 'submit', iconName: 'check' })));
  alerts.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(alerts);
    const days = Number(v.dueDaysAhead);
    const att = Number(v.attention);
    const near = Number(v.near);
    const errors = {};
    if (!Number.isInteger(days) || days < 0 || days > 30) errors.dueDaysAhead = 'Informe de 0 a 30 dias.';
    if (!Number.isInteger(att) || att < 1 || att > 99) errors.attention = 'Informe um número inteiro de 1 a 99.';
    if (!Number.isInteger(near) || near <= att || near > 99) errors.near = 'Deve ser maior que o nível de atenção e no máximo 99.';
    showErrors(alerts, errors);
    if (Object.keys(errors).length) return;
    await saveSettings({ notifications: { budgetAlerts: v.budgetAlerts, dueReminders: v.dueReminders, dueDaysAhead: days }, alertThresholds: { attention: att, near } }, 'Alertas atualizados.');
  });

  /** Categoria: nome, (despesas) classificação necessidade/desejo, editar, arquivar e excluir. */
  const catList = (type) => h('div', { class: 'list' }, data.categories.filter((c) => c.type === type).map((c) => h('div', { class: 'list-item', 'data-cat': c.id },
    h('div', { class: 'list-item-main' }, categoryChip(c), c.archived ? h('span', { class: 'badge badge-neutral', style: { 'margin-left': '8px' } }, 'Arquivada') : null),
    type === 'expense'
      ? h('select', {
        class: 'select kind-select', name: `kind_${c.id}`, 'aria-label': `Classificação de ${c.name}: necessidade ou desejo`,
        onchange: (e) => ctx.save(setCategoryKind(ctx.data, c.id, e.target.value).data, { message: `“${c.name}” agora é ${e.target.value === 'need' ? 'necessidade' : 'desejo'}.` }),
      }, EXPENSE_KINDS.map((k) => h('option', { value: k.id, selected: kindOf(data, c.id) === k.id }, k.label)))
      : null,
    iconButton('edit', `Editar ${c.name}`, () => openCategoryForm(ctx, c)),
    iconButton(c.archived ? 'undo' : 'pause', c.archived ? `Reativar ${c.name}` : `Arquivar ${c.name}`, () => ctx.save(setCategoryArchived(ctx.data, c.id, !c.archived).data, { message: c.archived ? 'Categoria reativada.' : 'Categoria arquivada. Ela não aparecerá em novos lançamentos.' })),
    iconButton('trash', `Excluir ${c.name}`, async () => {
      if (isCategoryInUse(ctx.data, c.id)) { toast('Categoria em uso. Arquive-a para ocultá-la sem perder o histórico.', { type: 'warning' }); return; }
      if (await confirmDialog({ title: 'Excluir categoria?', message: `“${c.name}” será removida.`, confirmLabel: 'Excluir', danger: true })) await ctx.save(deleteCategory(ctx.data, c.id).data, { message: 'Categoria excluída.' });
    }, { danger: true }))));

  const danger = h('div', { class: 'stack' },
    callout('A exclusão remove permanentemente todos os dados deste navegador. Exporte um backup antes.', { type: 'danger', iconName: 'alert' }),
    h('div', {}, button(ctx.isDemo ? 'Redefinir demonstração' : 'Excluir todos os dados locais', { variant: 'danger', iconName: 'trash', onClick: async () => {
      const input = h('input', { class: 'input', 'aria-label': 'Digite EXCLUIR para confirmar', autocomplete: 'off' });
      const ok = await confirmDialog({ title: 'Excluir todos os dados?', danger: true, confirmLabel: 'Excluir definitivamente', message: 'Esta ação não pode ser desfeita. Digite EXCLUIR para confirmar.', details: input });
      if (!ok) return;
      if (input.value.trim().toUpperCase() !== 'EXCLUIR') { toast('Confirmação incorreta. Nada foi excluído.', { type: 'warning' }); return; }
      await ctx.resetAll();
    } })));

  const privacy = h('div', { class: 'stack small' },
    h('p', {}, 'O FinControl funciona inteiramente no seu navegador. Não há servidor, conta ou envio de dados.'),
    h('ul', { style: { 'padding-left': '1.1rem', display: 'grid', gap: '6px' } },
      h('li', {}, h('strong', {}, 'Onde ficam os dados: '), 'no armazenamento local (LocalStorage) deste navegador, neste dispositivo. Isso inclui a renda, o valor guardado e os percentuais que você informar.'),
      h('li', {}, h('strong', {}, 'Extratos e faturas importados: '), 'são lidos apenas neste aparelho. O arquivo não é enviado nem guardado; só os lançamentos que você confirmar são salvos.'),
      h('li', {}, h('strong', {}, 'Sem sincronização: '), 'outros dispositivos ou navegadores não veem seus dados.'),
      h('li', {}, h('strong', {}, 'Limpeza do navegador: '), 'limpar dados de navegação, usar janela anônima ou desinstalar o navegador pode apagar tudo.'),
      h('li', {}, h('strong', {}, 'Backups: '), 'são sua responsabilidade. Use o backup automático em pasta ou exporte o JSON com frequência.'),
      h('li', {}, h('strong', {}, 'Sem criptografia: '), 'o armazenamento local não é protegido por senha. Qualquer pessoa com acesso a este perfil do navegador pode ler os dados.'),
      h('li', {}, h('strong', {}, 'Não registre: '), 'senhas bancárias, tokens, números completos de cartão ou outras credenciais.')),
    h('p', {}, h('a', { href: 'privacidade.html', class: 'card-link' }, 'Ler a Política de Privacidade completa')));

  const shortcuts = h('dl', { class: 'detail-list' }, SHORTCUTS.flatMap(([k, v]) => [h('dt', {}, h('span', { class: 'kbd-key' }, k)), h('dd', {}, v)]));

  return h('div', { class: 'view-enter' },
    pageHeader({ eyebrow: 'Preferências', title: 'Configurações' }),
    h('div', { class: 'grid grid-2' },
      h('div', { class: 'stack' },
        card({ index: 0, title: 'Renda, reserva e regra 50/30/20', subtitle: 'Alimenta o Início, o semáforo, a reserva de emergência e o “Cabe no bolso?”. Tudo opcional.', body: buildFinanceForm(ctx, { submitLabel: 'Salvar renda e reserva' }), attrs: { id: 'finance-card' } }),
        dataSafetyCard(ctx, 1),
        card({ index: 2, title: 'Perfil', body: profile }),
        card({ index: 3, title: 'Aparência', body: appearance }),
        card({ index: 4, title: 'Alertas e notificações internas', body: alerts }),
        card({ index: 5, title: 'Atalhos de teclado', body: shortcuts })),
      h('div', { class: 'stack' },
        appCard(ctx, 0),
        card({ index: 1, title: 'Categorias', subtitle: 'Personalize nomes e cores. Em despesas, escolha se é necessidade (essencial) ou desejo (opcional): isso alimenta o semáforo 50/30/20.',
          actions: h('div', { class: 'row' }, button('Nova', { size: 'sm', iconName: 'plus', onClick: () => openCategoryForm(ctx) })),
          body: h('div', { class: 'stack' }, h('p', { class: 'eyebrow' }, 'Despesas'), catList('expense'), h('p', { class: 'eyebrow' }, 'Receitas'), catList('income')) }),
        rulesCard(ctx, 2),
        card({ index: 3, title: 'Modo demonstração', subtitle: 'Explore o app com dados fictícios, separados dos seus dados reais.',
          body: h('div', { class: 'stack' },
            h('p', { class: 'small muted' }, ctx.isDemo ? 'Você está no modo demonstração. Seus dados reais estão preservados.' : 'Seus dados reais não são alterados. Uma faixa indicará o modo enquanto estiver ativo.'),
            h('div', {}, button(ctx.isDemo ? 'Sair da demonstração' : 'Abrir demonstração', { variant: 'gold', iconName: 'sparkle', onClick: () => ctx.setDemo(!ctx.isDemo) }))) }),
        card({ index: 4, title: 'Privacidade', body: privacy }),
        card({ index: 5, title: 'Zona de risco', body: danger }))));
}
