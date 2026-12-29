# FinControl

**Controle financeiro pessoal com elegância e privacidade.**
Um caderno financeiro offline-first, feito com HTML, CSS e JavaScript puro, em que todos os dados ficam no seu navegador.

![Início do FinControl (modo demonstração, dados fictícios)](docs/screenshots/visao-geral.png)

> As capturas de tela usam o **modo demonstração**, com dados fictícios.

---

## Sumário

- [Objetivos](#objetivos)
- [Funcionalidades](#funcionalidades)
- [Planejamento: renda, 50/30/20, reserva e "Cabe no bolso?"](#planejamento-renda-503020-reserva-e-cabe-no-bolso)
- [Importação de extratos e faturas](#importação-de-extratos-e-faturas)
- [Tecnologias](#tecnologias)
- [Estrutura de arquivos](#estrutura-de-arquivos)
- [Como executar](#como-executar)
- [Testes](#testes)
- [Publicação](#publicação)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Arquitetura](#arquitetura)
- [Limitações conhecidas](#limitações-conhecidas)
- [Roadmap](#roadmap)
- [Licença](#licença)

## Objetivos

- Facilitar o registro diário de receitas e despesas, sem planilhas.
- Mostrar com clareza a diferença entre **saldo acumulado**, **sobra do mês**, **valores previstos** e **valores realizados**.
- Apoiar o planejamento com orçamentos, metas, reserva de emergência e uma referência 50/30/20.
- Preservar a privacidade: nenhum dado financeiro sai do dispositivo.

## Funcionalidades

**Início** — painel em cartões: **sobra do mês**, **falta pagar**, **atrasados** e **guardado**; lista de **vencimentos com "Marcar como pago"**; semáforo 50/30/20 e reserva de emergência resumidos; atalho para o "Cabe no bolso?"; últimas transações, insights do mês e números do mês (saldo disponível, receitas, despesas e resultado). Gráficos e comparação mensal ficam em Relatórios.

**Transações** — receitas e despesas com descrição, valor, categoria, data, forma de pagamento, status (realizado ou previsto) e observações. Adicionar, editar, duplicar, excluir com confirmação e **desfazer**, ver detalhes, pesquisar, filtrar, ordenar e paginar. Aviso contra lançamentos duplicados por engano. Calendário, recorrências e aba **Importar** (veja abaixo).

**Planejar** — três abas: *Resumo* (plano do mês, semáforo 50/30/20 e reserva de emergência), *Orçamentos* (limite mensal por categoria, alertas configuráveis, cópia do mês anterior) e *Metas* (valor, prazo, aportes e resgates, contribuição mensal necessária). Aportes **reservam** parte do saldo e não são contados como despesa.

**Cabe no bolso?** — simulador de compra (veja abaixo).

**Relatórios** — receitas × despesas, evolução do saldo, gastos por categoria, comparação mensal, maiores despesas, evolução de metas e acompanhamento de orçamentos; filtros por ano, mês, categoria e tipo; gráficos com legenda, tooltip e tabela acessível; exportação CSV e layout de impressão para PDF.

**Insights** — análises por regras determinísticas (não é inteligência artificial), sempre com o período analisado e a explicação do cálculo. Sem recomendações de investimento.

**Configurações** — renda, guardado, reserva e percentuais; perfil; tema claro/escuro/automático; categorias (com classificação necessidade/desejo); regras de categorização aprendidas; alertas; backup manual e automático; modo demonstração; privacidade.

**Celular** — barra inferior com **Início · Transações · + · Planejar · Mais** (Mais: Cabe no bolso?, Relatórios, Insights, Importar e Configurações). No computador, o menu lateral continua.

**Segurança dos dados** — backup manual em JSON e importação validada (mesclar ou substituir); backup automático em pasta (Chrome/Edge no computador); lembrete de backup; pedido de armazenamento persistente; aviso de espaço; tela de recuperação se os dados não puderem ser lidos.

**Aplicativo instalável (PWA)** — funciona offline após o primeiro acesso; novas versões são baixadas em segundo plano e só são aplicadas quando você clica em "Atualizar".

**Outros** — onboarding em seis etapas, modo demonstração separado dos dados reais, busca global, categorias personalizáveis, layout responsivo, navegação por teclado, suporte a leitores de tela e respeito a `prefers-reduced-motion`.

| Tecla | Ação |
|---|---|
| `N` | Nova transação |
| `I` | Importar extrato ou fatura |
| `C` | Cabe no bolso? |
| `/` | Busca global |
| `1` a `7` | Início, Transações, Planejar, Cabe no bolso?, Relatórios, Insights, Configurações |
| `←` / `→` | Mês anterior / seguinte |
| `?` | Exibir atalhos |
| `Esc` | Fechar janelas |

| Transações | Relatórios | Tema escuro |
|---|---|---|
| ![Transações](docs/screenshots/transactions.png) | ![Relatórios](docs/screenshots/reports.png) | ![Tema escuro](docs/screenshots/tema-escuro.png) |

## Planejamento: renda, 50/30/20, reserva e "Cabe no bolso?"

Tudo aqui é **opcional**, calculado no seu aparelho e apresentado como **referência de organização, não como recomendação financeira**.

**Renda e guardado.** Informe a renda mensal (líquida) e quanto já tem guardado, fora do saldo da conta: no onboarding ou em *Configurações → Renda, reserva e regra 50/30/20*. Sem renda informada, o app usa as receitas registradas no mês.

**Necessidade × desejo.** Cada categoria de despesa tem uma classificação. Padrão: Moradia, Alimentação, Transporte, Saúde, Educação e Contas são *necessidades*; Lazer, Assinaturas, Compras e Outros gastos são *desejos*; categorias criadas por você começam como *desejo*. Ajuste em Configurações → Categorias.

**Semáforo 50/30/20.** Compara, no mês selecionado, o que foi gasto (pago + pendente) em necessidades e desejos, e o que sobra para guardar, com os percentuais da renda (padrão 50/30/20, editáveis; precisam somar 100). Necessidades e desejos: verde até o alvo, amarelo até 20% acima, vermelho acima disso. Guardar: verde ao atingir o alvo, amarelo a partir da metade, vermelho abaixo. Cada nível aparece com **cor, ícone e texto**.

**Reserva de emergência.** Meta de 3 a 6 meses de necessidades. Necessidades mensais = média dos até 3 meses anteriores com despesas de necessidade (ou o mês atual; ou, sem histórico, a renda × percentual de necessidades). Já guardado = valor informado + aportes na meta de reserva. Sugestão mensal = faltante ÷ meses até o prazo (prazo da meta, ou hoje + prazo padrão), arredondada para cima. Um clique cria (ou atualiza) a meta *Reserva de emergência* em Metas.

**Plano do mês e "Cabe no bolso?"** — `Sobra = Entrada − Contas − Meta`. Entrada: renda informada (ou receitas do mês). Contas: despesas do mês, pagas + pendentes. Meta: o maior entre o que já foi guardado no mês e o que seria preciso guardar por mês (reserva + outras metas com prazo). O simulador usa a mesma conta, mostra cada linha, aceita parcelamento (só a parcela pesa no mês) e permite trocar os números para simular outro cenário. Veredito: *cabe*, *cabe, mas aperta* (sobra menos de 10% da entrada) ou *não cabe*. O que é digitado no simulador **não é salvo**.

**Cartões do Início.** *Atrasados*: despesas pendentes com data anterior a hoje (de qualquer mês). *Falta pagar*: despesas pendentes do mês de hoje em diante. *Guardado*: valor informado + total acumulado nas metas.

## Importação de extratos e faturas

Em **Transações → Importar** (ou tecla `I`) você traz os lançamentos do seu banco sem digitar:

1. **Escolha o arquivo** (OFX, CSV ou TXT) ou **cole o texto** do extrato/fatura.
2. **Revise antes de salvar.** Nada é gravado até você confirmar. Ajuste descrição, tipo e categoria, desmarque o que não quiser e veja o impacto no saldo.
3. **Importe.** Todos os lançamentos do arquivo entram em um *lote*, que pode ser desfeito inteiro depois (Importações anteriores) ou na hora, pelo aviso "Desfazer".

**Formatos e bancos.** OFX (v1 e v2), CSV e texto colado. As colunas são reconhecidas pelo nome (data, descrição/histórico/título, valor, débito/crédito, indicador D/C), com tolerância a cabeçalhos antes da tabela, separadores `;` `,` `tab`, aspas, acentos em Windows-1252 e valores como `R$ 1.234,56`, `-45.90` ou `(10,00)`. Há reconhecimento direto dos layouts de Nubank (conta e fatura) e identificação do banco por código no OFX (Nubank, Inter, Mercado Pago, PicPay, Santander, Caixa, Itaú, Bradesco, Banco do Brasil, C6 e outros). Para os demais, a tela de revisão permite corrigir qualquer coisa.

**Extrato × fatura.** O app detecta pelo cabeçalho e pelos sinais, mostra como tratou ("Tratar como") e você pode trocar ou usar *Inverter entradas e saídas*.

**Categorias que aprendem.** A sugestão vem de (1) regras aprendidas com as suas correções, (2) um dicionário embutido de comerciantes brasileiros e (3) a categoria do banco, quando existe. As regras ficam em *Configurações → Categorização automática* e entram no backup.

**Proteção contra lançamentos em dobro.** *Já importado* (mesmo identificador do banco ou mesma data + valor + descrição, com contagem de ocorrências); *possível duplicado* (lançamento digitado à mão com mesmo valor e data a até 3 dias); *pagamento de fatura* ignorado por padrão; confirmação ao marcar itens suspeitos.

**Arquivos lidos só no aparelho.** A leitura usa `FileReader`/`ArrayBuffer` e a política de segurança do site bloqueia conexões externas. O arquivo não é enviado nem guardado; só os lançamentos confirmados são salvos. Limites: 8 MB e 5.000 lançamentos por arquivo; PDF escaneado, imagens e `.xls/.xlsx` não são lidos.

## Tecnologias

- HTML5 semântico, CSS3 moderno (custom properties, grid, `color-mix`) e JavaScript ES Modules — **sem frameworks e sem dependências de execução**.
- LocalStorage para os dados; IndexedDB apenas para lembrar a pasta do backup automático.
- APIs nativas: `<dialog>`, `FileReader`, File System Access API, Storage API, Service Worker e Web App Manifest.
- Gráficos em SVG próprios, sem biblioteca externa.
- Fontes Playfair Display e DM Sans servidas localmente (SIL OFL 1.1).
- Node.js (opcional) apenas para executar testes e scripts de manutenção.

## Estrutura de arquivos

```
FinControl/
├── index.html              Página inicial pública
├── app.html                Aplicativo
├── privacidade.html        Política de Privacidade
├── termos.html             Termos de Uso
├── novidades.html          Histórico de versões
├── 404.html
├── manifest.webmanifest    Manifesto do PWA
├── sw.js                   Service worker (cache offline)
├── _headers                Cabeçalhos de segurança (Cloudflare Pages)
├── css/                    fonts, variables, reset, layout, components, import, planning,
│                           animations, responsive, print, site
├── js/
│   ├── app.js              Inicialização, layout (menu lateral e barra inferior), rotas, atalhos e avisos
│   ├── router.js           Roteamento por hash
│   ├── state.js            Store com commit atômico e assinaturas
│   ├── storage.js          Adaptadores de armazenamento
│   ├── version.js          Versão do app
│   ├── core/               Regras de negócio puras (sem DOM) — testáveis no Node
│   │   ├── planning.js         Necessidade/desejo, 50/30/20, reserva, plano do mês, "Cabe no bolso?"
│   │   ├── import-parsers.js   Leitura de OFX, CSV e texto colado
│   │   ├── import-engine.js    Revisão, categorias que aprendem, duplicatas, desfazer
│   │   └── (money, dates, ids, schema, validation, transactions, categories, budgets, goals,
│   │        recurrence, finance, insights-engine, backup, csv, demo, safety)
│   ├── services/           Backup, backup automático, PWA, interface de assistente
│   ├── ui/                 DOM seguro, ícones, modais, toasts, gráficos e barra inferior
│   └── views/              Telas (overview, plan, afford, more, planning-widgets, import, settings...)
├── assets/                 fonts/ (com OFL.txt), icons/, images/
├── docs/screenshots/       Capturas para o README
├── scripts/                build-sw.mjs e configure-site.mjs
└── tests/                  Testes (Node e navegador)
```

## Como executar

O app usa ES Modules, por isso **precisa ser aberto por um servidor** — abrir o `app.html` com duplo clique (`file://`) não funciona.

**VS Code + Live Server (recomendado)**
1. Abra a pasta `FinControl` no VS Code (*File → Open Folder*) e confie na pasta quando solicitado.
2. Instale a extensão **Live Server** (o VS Code sugere automaticamente).
3. Clique com o botão direito em `index.html` → **Open with Live Server**.

**Alternativas pelo terminal**
```bash
npx serve .              # Node.js
python -m http.server    # Python 3
```

> Em `localhost` o service worker fica desativado de propósito, para você sempre ver as alterações. Para testar o modo offline localmente, execute `localStorage.setItem('fincontrol.pwa.dev', '1')` no console e recarregue.

## Testes

**Regras financeiras, planejamento, importação e verificações do PWA (Node.js 18+):**
```bash
npm test        # ou: node tests/run-node.js
```
**No navegador:** com o servidor ativo, abra `/tests/index.html`.

A suíte cobre cadastro e edição, saldo (inclusive negativo), comparação mensal, orçamentos, metas sem contagem dupla, backup (substituir e mesclar), dados inválidos, centavos, recorrências, persistência, CSV seguro, lembretes de backup, integridade do cache offline, a importação de extratos (valores, datas, OFX, CSV de vários layouts, texto colado, categorias que aprendem, duplicatas, desfazer) e o **planejamento**: migração de dados antigos sem perda, classificação necessidade/desejo, backup com os campos novos (inclusive backups antigos e malformados), semáforo 50/30/20, reserva de emergência, plano do mês, "Cabe no bolso?" (parcelas, vereditos, entradas inválidas) e validação do formulário de renda.

Os testes automatizados **não** substituem um teste real com os seus arquivos e a sua rotina: os layouts dos bancos mudam com o tempo e os números do planejamento dependem das categorias que você classificou.

**Roteiro de teste manual sugerido:** concluir o onboarding (com renda e guardado) → classificar uma categoria → registrar receita e despesas → conferir os cartões do Início → marcar uma conta como paga → abrir Planejar, criar a meta de reserva e editar os percentuais → simular uma compra em *Cabe no bolso?* → importar um extrato → exportar backup → testar no celular (barra inferior).

## Publicação

Antes de publicar, informe a URL final (atualiza metatags de compartilhamento e a configuração):
```bash
node scripts/configure-site.mjs --url https://SEU-USUARIO.github.io/FinControl
```
Ao alterar arquivos ou a versão (`js/version.js`), atualize a lista do cache offline:
```bash
node scripts/build-sw.mjs
```

### GitHub
1. Crie um repositório (ex.: `FinControl`) em github.com → **New repository**.
2. Envie os arquivos pelo navegador (*Add file → Upload files*) ou pelo terminal:
   ```bash
   git init && git add . && git commit -m "FinControl v1.3.0"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/FinControl.git
   git push -u origin main
   ```
   O `.gitignore` impede o envio acidental de arquivos `fincontrol-backup*.json`.

### GitHub Pages
*Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save.* Em alguns minutos o site estará em `https://SEU-USUARIO.github.io/FinControl/`. O arquivo `.nojekyll` evita processamento desnecessário.

### Cloudflare Pages
*Workers & Pages → Create → Pages →* conecte o repositório do GitHub (ou faça upload direto da pasta). **Framework preset:** None · **Build command:** vazio · **Output directory:** `/`. O arquivo `_headers` aplica cabeçalhos de segurança adicionais.

## Privacidade e segurança

- **Onde ficam os dados:** no LocalStorage do navegador, neste dispositivo. Não há servidor, conta ou sincronização. Isso inclui renda, valor guardado e percentuais, se você os informar.
- **Extratos e faturas importados** são lidos apenas no aparelho; o arquivo não é enviado nem guardado.
- **Limpeza do navegador** pode apagar tudo. Backups são responsabilidade do usuário — use o backup automático ou exporte com frequência.
- **Armazenamento local não é criptografia** nem proteção por senha. Não existe login fictício: o app não finge uma segurança que não tem.
- **Não registre** senhas bancárias, tokens, credenciais ou números completos de cartão.
- **Defesas implementadas:** construção de DOM apenas com `textContent`/atributos (nenhum `innerHTML` com conteúdo do usuário); Content Security Policy restritiva sem scripts ou estilos inline e sem conexões externas; validação de todos os campos e de arquivos importados (estrutura, tipos, limites, IDs), inclusive dos campos de renda e reserva em backups; leitores de OFX/CSV que nunca lançam exceção por conteúdo malformado; CSV protegido contra injeção de fórmulas; confirmação para ações destrutivas; sem cookies, analytics ou recursos de terceiros.

## Arquitetura

```
views (telas) ──► ctx.save(next) ──► state.js (store) ──► storage.js (adaptador)
      ▲                                    │                     │
      └──────── subscribe/render ◄─────────┘          LocalStorage / Memória
core/ (regras puras: finanças, planejamento, validação, backup, recorrência, importação) — sem DOM
```

- **`core/`** contém toda a regra de negócio como funções puras que recebem e devolvem dados. Valores monetários são **inteiros em centavos**; a formatação `R$ 1.234,56` acontece só na interface.
- **Planejamento:** `planning.js` concentra as definições (entrada, contas, meta, sobra, atrasados, falta pagar, reserva, semáforo). Início, Planejar e "Cabe no bolso?" usam as mesmas funções, então os números sempre batem.
- **Importação:** `parseStatement()` → `buildReview()` → `applyImport()` → `undoImport()`.
- **`state.js`** aplica alterações de forma atômica: valida, persiste e só então publica; se a gravação falhar, nada muda em memória.
- **Versão dos dados:** `schemaVersion` continua em 1. As mudanças das versões 1.2 e 1.3 são *aditivas* (`categoryRules`, `imports`, `category.kind`, `settings.finance` e campos opcionais dos lançamentos importados). `migrate()` acrescenta o que falta, é idempotente e nunca apaga nada; backups antigos carregam normalmente e é possível voltar a uma versão anterior do app sem perder dados (ela ignora os campos novos).

**Evolução para backend (Fase 2):** basta implementar um `ApiStorageAdapter` com a mesma interface (`load`, `save`, `clear`) e escolhê-lo em `app.js`. As telas e as regras não mudam. O arquivo `services/assistant.js` define a interface para um assistente de IA futuro, que deverá chamar um backend ou função serverless — **nunca** colocar chaves de API no frontend.

## Limitações conhecidas

- Sem sincronização: celular e computador têm dados independentes (use exportar/importar).
- Uma única carteira e um único usuário: o app não divide contas entre pessoas.
- O semáforo e a reserva dependem da classificação das categorias e de dados suficientes; com poucos meses de histórico, a reserva usa estimativas (o app informa a base usada).
- A importação não lê PDF escaneado, imagens nem `.xls/.xlsx`; os layouts de CSV dos bancos variam e mudam, então sempre confira a revisão.
- Parcelamento de cartão: cada compra é registrada na data informada (não há projeção das parcelas futuras); o simulador só estima o peso da parcela.
- O backup automático em pasta funciona apenas no Chrome e Edge para computador.
- No Safari (iPhone/iPad), dados de sites não instalados podem ser removidos após um período sem uso; instale na Tela de Início e mantenha backups.
- Moeda única (BRL) e idioma português. Os dados não são criptografados no dispositivo.

## Roadmap

**Fase 1 — App pessoal offline-first** ✅ (esta versão)
HTML/CSS/JS, armazenamento local, dashboard, transações, recorrências, orçamentos, metas, relatórios, insights por regras, backup manual e automático, PWA, importação de extratos e faturas, renda e reserva, semáforo 50/30/20 e simulador "Cabe no bolso?".

**Fase 2 — Produto conectado** (planejada)
Backend e banco de dados, autenticação real, sincronização entre dispositivos, controle de acesso, criptografia, testes automatizados ampliados (incluindo E2E), monitoramento e política de privacidade revisada para coleta em servidor.

**Fase 3 — Produto comercial** (planejada)
Multiusuário (inclusive divisão de contas), infraestrutura escalável, recursos premium e assinatura, assistente com IA via backend, integração bancária autorizada (Open Finance), identidade de marca, avaliação de proteção de propriedade intelectual e adequação à LGPD.

## Licença

Código sob licença [MIT](LICENSE). Fontes sob SIL Open Font License 1.1 ([assets/fonts/OFL.txt](assets/fonts/OFL.txt)).
