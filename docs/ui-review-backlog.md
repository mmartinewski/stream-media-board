# Backlog da revisão de UX/UI

Itens adiados, decisões em aberto e ideias de produto levantadas durante a revisão incremental das telas. O objetivo é revisar este arquivo mais tarde sem perder contexto.

Status sugeridos: **Decisão pendente**, **A fazer**, **Ideia**, **Adiado**.

Documentos relacionados: [`docs/ui-patterns.md`](ui-patterns.md) (padrões já decididos e implementados), [`docs/i18n.md`](i18n.md) e [`AGENTS.md`](../AGENTS.md).

## 1. Decisões pendentes

### D1. Erros da API: mensagem crua ou códigos estáveis?

- **Status:** decisão pendente.
- **Contexto:** hoje o frontend exibe a mensagem retornada pelo backend (por exemplo, `Dashboard not found.`). Isso funciona bem enquanto a UI é só em inglês, mas não acompanha a preparação para outros idiomas.
- **Opções:**
  - Manter mensagens cruas da API por enquanto.
  - Passar a retornar códigos estáveis de erro (ex.: `error.code`) e traduzir no frontend com fallback para a mensagem crua.
- **Impacto:** backend, cliente de API, tratamento de erros em todas as telas e catálogos de i18n.
- **Quando decidir:** antes de adicionar o segundo idioma ou antes de revisar uma tela com muitos erros de formulário.

### D2. Nomes padrão de entidades no backend

- **Status:** decisão pendente.
- **Contexto:** a tela Panels já envia um nome padrão traduzido (`New panel`), mas o backend ainda tem fallbacks antigos em português, como `Novo painel` e `Painel` (por exemplo em `createControlDashboard`, `ensureControlDashboardSchema` e `ControlPanelPage`).
- **Opções:**
  - Formalizar que nomes padrão visíveis são definidos no cliente e traduzidos via i18n; normalizar os fallbacks do backend para valores neutros ou em inglês.
  - Manter os fallbacks atuais e considerar os nomes como dados internos.
- **Impacto:** criação de painéis, documentação, testes e possíveis dados já existentes.
- **Quando decidir:** antes de revisar a tela de detalhe/edição de painel ou ao adicionar outro idioma.

### D3. Testes automatizados para CRUD e modais

- **Status:** decisão pendente.
- **Contexto:** o frontend não tem runner de testes configurado. Hoje a validação é manual no navegador + typecheck + build. Os fluxos de Panels (rename, delete, duplicate, busca de seletores) foram testados manualmente com dados temporários.
- **Opções:**
  - Continuar com validação manual + typecheck/build durante a revisão visual.
  - Adicionar runner de testes de componente/API e exigir testes para fluxos de CRUD, modais e busca.
- **Impacto:** configuração de tooling, tempo por tela e confiabilidade das regressões.
- **Quando decidir:** antes de a revisão ganhar muitas telas com CRUD ou antes de outras pessoas passarem a contribuir no frontend.

### D4. Cadência de versão/release

- **Status:** decisão pendente.
- **Contexto:** já está decidido que cada tela/correção tem commit próprio e que nada é publicado sem aprovação. A dúvida é se cada tela aprovada gera um bump/release ou se agrupamos algumas telas relacionadas por versão.
- **Opções:**
  - Uma versão por tela aprovada.
  - Uma versão por bloco de telas relacionadas (por exemplo, todas as telas de consulta).
- **Quando decidir:** ao aprovar a primeira tela e antes do primeiro bump de versão.

## 2. Dívida técnica combinada para depois

- **Extrair modal de formulário curto compartilhado:** `ConfirmDialog` e `CardActionMenu` já foram extraídos para `frontend/src/components/ui/` e são usados por Panels e Checklists. `RenamePanelDialog` ainda é local a Panels; se outra tela precisar de um formulário curto em modal, extrair um componente compartilhado usando-o como referência.
- **Unificar notificações (toasts):** a tela Panels usa `TopCenterToast`, mas ainda existem implementações legadas em outras telas (por exemplo, `MediaToolbar`, `DashboardPage` e erros inline). Consolidar quando essas telas forem revisadas, sem criar novos toasts paralelos.
- **Remover `window.confirm`/`alert`/`prompt` restantes:** substituir por modais próprios conforme cada tela for revisada.
- **Barra de rolagem nativa clara:** com a rolagem interna do shell, a barra de rolagem do Windows/Chrome aparece clara no tema escuro. Avaliar `color-scheme: dark` ou estilo de scrollbar no shell.
- **Mensagem de painel vazio em modo de edição:** em `ControlPanelPage`, ao abrir um painel vazio já em edição, a mensagem ainda diz “Entre em Editar painel e adicione widgets”. Ajustar quando a tela de detalhe/edição de painel for revisada.
- **Passe de inglês nas telas ainda não revisadas:** navegação, shell, Panels, Checklists, OBS macros, Streamer.bot events, Cue sound, Alert triggers, Twitch presets, Checklist editor e ControlPanelPage já estão em inglês; GIFs, Layout areas e telas de clipes ainda podem misturar português e inglês. A estratégia atual é traduzir cada tela ao revisá-la; reavaliar se será necessário um passe global antes de fechar a revisão.
- **Filtros de Streamer.bot events:** hoje aplicam automaticamente ao mudar data/tipo e também pelo botão Apply; confirmar se deve permanecer assim.

## 3. Fila sugerida de telas

| Ordem | Tela | Observações |
| --- | --- | --- |
| — | **Panels (lista + ações)** | Revisada em `0.45.0`. |
| — | **Checklists (lista)** | Revisada em `0.45.0`. |
| — | **OBS macros + modal** | Revisada em `0.45.0`. |
| — | **Streamer.bot events** | Revisada em `0.45.0`. |
| — | **Cue sound** | Revisada em `0.45.0`. |
| 1 | **GIFs** | Galeria + configuração da integração; revisar também estados da busca. |
| 2 | **Alert triggers** | Lista de configuração; avaliar modal de seleção de mídia e ações por gatilho. |
| 3 | **Twitch presets** | Revisada (pendente de release): barra sticky, lista compacta com busca, editor agrupado, estados de carregamento/erro/vazio e confirmação de exclusão. |
| 4 | **Layout areas** | Editor de palco e preview ao vivo; revisar barra de ações e estados. |
| — | **Checklist editor** | Reestruturado (barra sticky, abas Content/Appearance/Behavior, preview em rail); pendente de release. |
| 6 | **Painel — detalhe/edição** (`ControlPanelPage`) | Aplicar padrões de edição e i18n; corrigir mensagem de painel vazio em edição. |
| 7 | **Clipes e formulários** | Media Board, categorias, favoritos, editor de clipes; são exceção deliberada ao template de consulta, mas devem usar tokens/componentes compartilhados. |

Perguntas específicas desta versão para revisar depois: [`docs/ui-review-questions.md`](ui-review-questions.md).

## 4. Ideias de produto adiadas

### Panels

- **Mini-preview automático do grid nos cartões:** mostraria um esquema dos widgets nas posições reais, coloridos por tipo, sem imagem armazenada. Foi descartado para a primeira passada; reavaliar depois de usar a tela com a base real de produção.
- **Fixar painéis no topo:** úteis quando a lista crescer; fixados primeiro, depois os demais.
- **Identidade do painel:** descrição curta, ícone e/ou cor por painel para diferenciar painéis parecidos.
- **Capa personalizada opcional:** só considerar se o mini-preview automático for adotado; a capa substituiria o preview e exigiria upload/corte.
- **Templates de painel:** criar a partir de um modelo (em branco, macros, clips etc.) em vez de começar sempre vazio.

### Outras telas e shell

- **Status ao vivo global na sidebar:** indicador de conexão de stage, cue sound, alertas e macros em um só lugar.
- **Checklists:** progresso (itens concluídos/total), duplicar lista e destaque mais claro do checklist no ar.
- **Alertas:** ativar/desativar gatilho sem apagar e mostrar o último evento recebido.
- **Twitch presets:** deixar explícito qual preset foi aplicado por último e oferecer histórico curto.
- **Ações destrutivas:** considerar **Desfazer** em vez de confirmação quando a operação permitir reverter com segurança (ex.: exclusão reversível). Não usar como desculpa para remover confirmações de ações irreversíveis.
- **Busca de painéis na lista:** hoje filtra localmente por nome; se a lista crescer muito ou ganhar mais metadados, avaliar busca no servidor.

## 5. O que já foi fechado nas telas revisadas

### Outras telas entregues em `0.45.0`

- **Checklists:** lista em inglês com busca, contagem, cartões, badge **On air**, botão visível **Show/Hide on overlay** e menu ⋯ com **Edit** e **Delete** (via `ConfirmDialog`); edição abre o editor existente.
- **OBS macros:** grade de cartões com busca local, estado de conexão AdvSS, criação/edição em modal traduzido, `ConfirmDialog` para exclusão e foco devolvido ao gatilho ao fechar.
- **Streamer.bot events:** cabeçalho sticky, filtros por data/tipo, tabela com paginação e botão **View**, estado vazio, detalhe em modal com payload JSON e foco preso/devolvido.
- **Cue sound:** dois cartões (OBS Browser Source e Sound and volume), URL/status de conexão, teste local e no OBS, volume com salvamento automático, tudo em inglês.

### Panels

Para evitar reabrir decisões já tomadas:

- Lista em inglês, com `PageHeader` sticky, busca com contagem, estados de carregamento/vazio/sem resultados.
- Cartões com menu **⋯**: **Edit layout**, **Duplicate**, **Rename**, **Delete**.
- **Duplicate** cria a cópia no backend (painel + widgets em transação) e abre a cópia direto em modo de edição (`/panel/:id?edit=1`).
- **Rename** usa modal próprio, com validação, foco inicial no campo, `Esc`/backdrop, foco preso e retorno de foco.
- **Delete** usa modal de confirmação (`alertdialog`), foco inicial em **Cancel**, botão vermelho `dangerSolid`, bloqueio do último painel e atualização após resposta do servidor.
- Toasts de sucesso/erro via `TopCenterToast`, com rótulo de fechar traduzido.
- Seletores de **+ Clipe** e **+ GIF** usam a mesma consulta de servidor das telas de consulta, com debounce, carregamento, erro e proteção contra respostas atrasadas.
- **+ Macro**, **+ Clipe** e **+ GIF** focam a busca ao abrir; **+ Texto** abre o editor inline já focado.
- Edição de markdown esconde os controles sobrepostos do widget e usa barra própria com **Pronto**, saindo também por `Esc` ou perda de foco.
- Documentação viva em `docs/ui-patterns.md`, `docs/i18n.md` e `AGENTS.md`.
