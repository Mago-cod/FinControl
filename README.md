# FinControl

**Controle financeiro pessoal com elegância e privacidade.**
Um caderno financeiro offline-first, feito com HTML, CSS e JavaScript puro, em que todos os dados ficam no seu navegador.

![Visão Geral do FinControl (modo demonstração, dados fictícios)](docs/screenshots/visao-geral.png)

> As capturas de tela usam o **modo demonstração**, com dados fictícios.

---

## Sumário

- [Objetivos](#objetivos)
- [Funcionalidades](#funcionalidades)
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
- Mostrar com clareza a diferença entre **saldo acumulado**, **resultado do mês**, **valores previstos** e **valores realizados**.
- Apoiar o planejamento com orçamentos por categoria e metas de economia.
- Preservar a privacidade: nenhum dado financeiro sai do dispositivo.

## Funcionalidades

**Visão Geral** — saudação, seletor de mês/ano, seis indicadores (saldo disponível, receitas, despesas, resultado mensal, renda comprometida e valor destinado às metas), gráfico de receitas e despesas dos últimos seis meses, distribuição por categoria, últimas transações, progresso de orçamentos e metas, contas próximas do vencimento e insights do mês.

**Transações** — receitas e despesas com descrição, valor, categoria, data, forma de pagamento, status (realizado ou previsto) e observações. Adicionar, editar, duplicar, excluir com confirmação e **desfazer**, ver detalhes, pesquisar, filtrar por período/categoria/tipo/status, ordenar por coluna e paginar. Aviso contra lançamentos duplicados por engano.

**Recorrências** — receitas e despesas semanais, mensais ou anuais que geram lançamentos *previstos*, sem duplicação. Previstos não alteram o saldo até serem marcados como pagos/recebidos.

**Orçamentos** — limite mensal por categoria, com valor planejado, utilizado, restante, percentual e barra de progresso. Alertas configuráveis (padrão: 70%, 90%, 100% e excedido) e cópia dos orçamentos do mês anterior.

**Metas** — valor desejado, prazo, status, histórico de aportes e resgates, valor restante e contribuição mensal necessária. Aportes **reservam** parte do saldo e não são contados como despesa; aportes "fora do app" não alteram o saldo.

**Relatórios** — receitas × despesas, evolução do saldo, gastos por categoria, comparação mensal, maiores despesas, evolução de metas e acompanhamento de orçamentos. Filtros por ano, mês, categoria e tipo; gráficos com legenda, tooltip e tabela acessível; exportação CSV (padrão brasileiro) e layout de impressão para PDF.

**Insights** — análises por regras determinísticas (não é inteligência artificial), sempre com o período analisado e a explicação do cálculo, separando fatos de sugestões. Sem recomendações de investimento.

**Segurança dos dados (v1.1)**
- Backup manual em JSON e importação validada, com opção de **mesclar** (ignora duplicatas) ou **substituir**.
- **Backup automático em pasta** (Chrome/Edge no computador): uma cópia sempre atualizada e um arquivo por dia.
- Lembrete de backup configurável, pedido de armazenamento persistente ao navegador e aviso de espaço.
- Tela de recuperação caso os dados não possam ser lidos (permite baixar o conteúdo bruto).

**Aplicativo instalável (PWA)** — funciona offline após o primeiro acesso; novas versões são baixadas em segundo plano e só são aplicadas quando você clica em "Atualizar".

**Outros** — onboarding em cinco etapas (nada obrigatório), modo demonstração separado dos dados reais, tema claro/escuro/automático, busca global, atalhos de teclado (`?` lista todos), categorias personalizáveis, layout responsivo, navegação por teclado, suporte a leitores de tela e respeito a `prefers-reduced-motion`.

| Transações | Relatórios | Tema escuro |
|---|---|---|
| ![Transações](docs/screenshots/transactions.png) | ![Relatórios](docs/screenshots/reports.png) | ![Tema escuro](docs/screenshots/tema-escuro.png) |

## Tecnologias

- HTML5 semântico, CSS3 moderno (custom properties, grid, `color-mix`) e JavaScript ES Modules — **sem frameworks e sem dependências de execução**.
- LocalStorage para os dados; IndexedDB apenas para lembrar a pasta do backup automático.
- APIs nativas: `<dialog>`, File System Access API, Storage API, Service Worker e Web App Manifest.
- Gráficos em SVG próprios, sem biblioteca externa.
- Fontes Playfair Display e DM Sans servidas localmente (SIL OFL 1.1).
- Node.js (opcional) apenas para executar testes e scripts de manutenção.

**Por que LocalStorage?** O volume de dados de uma pessoa é pequeno (milhares de transações cabem em poucos MB), a API é síncrona e simples, e o acesso fica isolado na camada `storage.js`. Trocar por IndexedDB ou por uma API remota exige mudar apenas o adaptador (veja [Arquitetura](#arquitetura)).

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
├── css/                    fonts, variables, reset, layout, components,
│                           animations, responsive, print, site
├── js/
│   ├── app.js              Inicialização, layout, rotas, atalhos e avisos
│   ├── router.js           Roteamento por hash
│   ├── state.js            Store com commit atômico e assinaturas
│   ├── storage.js          Adaptadores de armazenamento
│   ├── version.js          Versão do app
│   ├── site-config.js      URL pública e canais de contato
│   ├── site.js             Script das páginas públicas
│   ├── boot-check.js       Aviso quando aberto via file://
│   ├── core/               Regras de negócio puras (sem DOM) — testáveis no Node
│   ├── services/           Backup, backup automático, PWA, interface de assistente
│   ├── ui/                 DOM seguro, ícones, modais, toasts e gráficos
│   └── views/              Telas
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

**Regras financeiras e verificações do PWA (Node.js 18+):**
```bash
npm test        # ou: node tests/run-node.js
```
**No navegador:** com o servidor ativo, abra `/tests/index.html`.

A suíte cobre cadastro e edição de receitas/despesas, exclusão, cálculo de saldo (inclusive negativo), comparação mensal, limites de orçamento, progresso de metas sem contagem dupla, exportação e importação de backup (substituir e mesclar), dados inválidos, centavos, recorrências sem duplicação, persistência após recarregar, CSV seguro contra fórmulas, lembretes de backup e integridade do cache offline.

**Roteiro de teste manual sugerido:** concluir o onboarding → registrar uma receita e uma despesa → editar, duplicar e excluir (e desfazer) → criar um orçamento e ultrapassá-lo → criar uma meta e fazer um aporte → mudar o mês → exportar backup → importar em uma janela anônima → alternar o tema → testar no celular.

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
   git init && git add . && git commit -m "FinControl v1.1.0"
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

- **Onde ficam os dados:** no LocalStorage do navegador, neste dispositivo. Não há servidor, conta ou sincronização.
- **Limpeza do navegador** pode apagar tudo. Backups são responsabilidade do usuário — use o backup automático ou exporte com frequência.
- **Armazenamento local não é criptografia** nem proteção por senha. Não existe login fictício: o app não finge uma segurança que não tem.
- **Não registre** senhas bancárias, tokens, credenciais ou números completos de cartão.
- **Defesas implementadas:** construção de DOM apenas com `textContent`/atributos (nenhum `innerHTML` com conteúdo do usuário); Content Security Policy restritiva sem scripts ou estilos inline; validação de todos os campos e de arquivos importados (estrutura, tipos, limites, IDs); CSV protegido contra injeção de fórmulas; confirmação para ações destrutivas; sem cookies, analytics ou recursos de terceiros.

## Arquitetura

```
views (telas) ──► ctx.save(next) ──► state.js (store) ──► storage.js (adaptador)
      ▲                                    │                     │
      └──────── subscribe/render ◄─────────┘          LocalStorage / Memória
core/ (regras puras: finanças, validação, backup, recorrência) — sem DOM
```

- **`core/`** contém toda a regra de negócio como funções puras que recebem e devolvem dados. Valores monetários são **inteiros em centavos**; a formatação `R$ 1.234,56` acontece só na interface.
- **`state.js`** aplica alterações de forma atômica: valida, persiste e só então publica; se a gravação falhar, nada muda em memória.
- **`storage.js`** define a interface de adaptador (`load`, `save`, `clear`).

**Evolução para backend (Fase 2):** basta implementar um `ApiStorageAdapter` com a mesma interface (`load` → `GET /api/data`, `save` → `PUT /api/data` ou operações por entidade) e escolhê-lo em `app.js`. As telas e as regras não mudam. Os dados já são versionados (`schemaVersion`) e usam IDs únicos com prefixo (`tx_`, `bud_`, `goal_`...), prontos para sincronização. O arquivo `services/assistant.js` define a interface para um assistente de IA futuro, que deverá chamar um backend ou função serverless — **nunca** colocar chaves de API no frontend.

## Limitações conhecidas

- Sem sincronização: celular e computador têm dados independentes (use exportar/importar).
- O backup automático em pasta funciona apenas no Chrome e Edge para computador; após reiniciar o navegador, ele pode pedir nova autorização.
- No Safari (iPhone/iPad), dados de sites não instalados podem ser removidos após um período sem uso; instale na Tela de Início e mantenha backups.
- Moeda única (BRL) e idioma português.
- Os dados não são criptografados no dispositivo.

## Roadmap

**Fase 1 — App pessoal offline-first** ✅ (esta versão)
HTML/CSS/JS, armazenamento local, dashboard, transações, recorrências, orçamentos, metas, relatórios, insights por regras, backup manual e automático, PWA.

**Fase 2 — Produto conectado** (planejada)
Backend e banco de dados, autenticação real, sincronização entre dispositivos, controle de acesso, criptografia, testes automatizados ampliados (incluindo E2E), monitoramento e política de privacidade revisada para coleta em servidor.

**Fase 3 — Produto comercial** (planejada)
Multiusuário, infraestrutura escalável, recursos premium e assinatura, assistente com IA via backend, integração bancária autorizada (Open Finance), identidade de marca, avaliação de proteção de propriedade intelectual e adequação à LGPD.

## Licença

Código sob licença [MIT](LICENSE). Fontes sob SIL Open Font License 1.1 ([assets/fonts/OFL.txt](assets/fonts/OFL.txt)).
