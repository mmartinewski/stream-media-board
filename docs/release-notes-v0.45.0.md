## Stream Media Board v0.45.0

### Destaques

- **Nova navegação e shell:** sidebar fixa e recolhível no desktop, gaveta no mobile, menu agrupado em **Content**, **Live**, **Overlays** e **Integrations**, novos logos SMB e rolagem restrita à área de conteúdo com cabeçalhos sticky.
- **Base de inglês e i18n:** navegação, shell e as telas revisadas passam a usar inglês com i18next, catálogos por domínio e estrutura pronta para novos idiomas.
- **Revisão visual das primeiras telas:** **Panels**, **Checklists**, **OBS macros**, **Streamer.bot events** e **Cue sound** foram atualizadas com componentes compartilhados, estados de carregamento/vazio/erro consistentes e textos em inglês.

### Panels

- Lista redesenhada com busca, contagem, cartões, skeleton e estados vazios.
- Menu **⋯** no cartão com **Edit layout**, **Duplicate**, **Rename** e **Delete**.
- **Duplicate** cria o painel e todos os widgets no backend em uma transação e abre a cópia diretamente em modo de edição (`/panel/:id?edit=1`).
- **Rename** e **Delete** usam modais próprios com foco preso, `Escape`, backdrop, retorno de foco e confirmação de exclusão com `ConfirmDialog`.
- **Edit layout** abre o painel já em edição e limpa o parâmetro `edit` ao salvar ou cancelar.
- Seletores de **+ Clipe** e **+ GIF** agora usam a mesma busca de servidor das telas de consulta (categoria, tags etc.), em vez de filtrar apenas por título no cliente.
- Os seletores de **+ Macro**, **+ Clipe** e **+ GIF** focam a busca ao abrir; **+ Texto** abre o editor inline já focado.
- Edição de markdown ganhou barra própria com **Pronto**, esconde os controles sobrepostos do widget e encerra também por `Escape` ou clique fora.

### Checklists, OBS macros, Streamer.bot events e Cue sound

- **Checklists:** cartões com badge **On air**, busca, menu **⋯** com **Show/Hide on overlay** e exclusão via modal de confirmação.
- **OBS macros:** grade de cartões com busca, status de conexão AdvSS, editor traduzido e exclusão por modal de confirmação.
- **Streamer.bot events:** filtros por data e tipo, tabela paginada com botão **View** e detalhe do evento em modal com payload JSON.
- **Cue sound:** tela reorganizada em dois cartões (Browser Source no OBS e som/volume), com status de conexão, testes local/OBS e salvamento automático de volume.
- Componentes compartilhados extraídos para reutilização: `PageHeader`, `SearchField`, `EmptyState`, `ConfirmDialog`, `CardActionMenu`, `buttonClassName` e `PlusIcon`.

### Documentação

- `docs/ui-patterns.md`: padrões de modais, notificações, acessibilidade, CRUD e duplicação.
- `AGENTS.md`: diretrizes para futuras sessões de código.
- `docs/ui-review-backlog.md` e `docs/ui-review-questions.md`: itens adiados, dúvidas e próximas telas da revisão.
- `docs/i18n.md`: estrutura dos catálogos e como adicionar idiomas.

### Observações desta versão

- A revisão é incremental: **GIFs**, **Alert triggers**, **Twitch presets**, **Layout areas**, o editor de checklist, a tela de detalhe/edição de painel e as telas/formulários de clipes ainda não passaram pela revisão completa e podem continuar misturando português e inglês.
- A navegação agora usa os nomes em inglês; o restante do app segue funcionando com as rotas e dados existentes.

### Upgrade from v0.44.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). Não há migração de banco de dados. A base local, mídias e configurações existentes são preservadas.
