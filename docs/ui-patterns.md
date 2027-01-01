# Padrões de UI da revisão incremental

Este documento registra decisões de UX/UI tomadas durante a revisão tela a tela. A tela **Panels** (`frontend/src/pages/ControlDashboardsListPage.tsx` e `ControlPanelPage.tsx`) é a primeira referência implementada.

Toda nova tela revisada deve seguir estes padrões. Quando uma tela introduzir um padrão reutilizável novo, documente aqui antes de replicá-lo em outras telas.

Itens adiados, ideias e decisões ainda em aberto ficam em [`docs/ui-review-backlog.md`](ui-review-backlog.md); eles não fazem parte destas regras até serem aprovados. Perguntas acumuladas para a revisão do usuário ficam em [`docs/ui-review-questions.md`](ui-review-questions.md).

## Fluxo de trabalho

- Revisar **uma tela por vez**, commitando cada tela ou correção separadamente.
- Não fazer bump de versão nem publicar release sem aprovação explícita do usuário.
- Antes de criar um componente, procurar um equivalente existente. Reutilize, promova o existente para compartilhado ou adapte; só crie algo novo quando não houver base reaproveitável.
- Não reescrever telas ainda não revisadas. Mudanças em componentes compartilhados devem preservar o comportamento das demais telas.
- Textos novos de UI ficam em inglês e passam pelo i18next; veja [`docs/i18n.md`](i18n.md). Não adicionar strings visíveis hardcoded em telas revisadas.
- Quando uma tela introduzir um padrão reutilizável novo (modal, notificação, ação de cartão, fluxo de CRUD etc.), atualizar este documento no mesmo commit.
- Validar com typecheck e build. Em testes que criam ou alteram registros, usar dados temporários e removê-los ao final.

## Base visual e componentes

Componentes e utilitários compartilhados em `frontend/src/components/ui/`:

| Peça | Uso |
| --- | --- |
| `PAGE_CONTENT_CLASS` (`pageLayout.ts`) | Largura padrão de páginas de consulta e edição: `mx-auto w-full max-w-5xl`. |
| `PageHeader` | Cabeçalho sticky de páginas comuns. Assume que o `<main>` do shell tem `py-4` e `px-3 sm:px-4`; não usar em telas com `MediaToolbar`. |
| `SearchField` | Campo de busca com ícone, botão de limpar e rótulos acessíveis. |
| `EmptyState` | Estado vazio ou sem resultados, com ícone, título, descrição e ação opcional. |
| `ConfirmDialog` | Modal de confirmação destrutiva reutilizável (foco em Cancel, `alertdialog`, `dangerSolid`, estado ocupado). |
| `ShortFormDialog` | Modal de formulário curto reutilizável (foco no primeiro campo, `Enter` envia, estado ocupado, ações Cancel/Save). |
| `SearchableSelect` | Seletor único com busca local por rótulo (ignora acentos), menu em portal, teclado e estado sem resultados. |
| `Tabs` | Abas de seção em pill (`role="tablist"`/`tab`, `aria-selected`, setas/Home/End com roving tabindex), usadas em **Content panels** e **Chat commands** com estado persistido em `?tab=`. |
| `CardActionMenu` | Menu **⋯** de ações de cartão com links, botões, separador, item perigoso, teclado e foco. |
| `icons.tsx` | Ícones de UI compartilhados (ex.: `PlusIcon`). |
| `buttonClassName` (`buttonStyles.ts`) | Classes de botão por variante e tamanho. |

Variantes de botão em `buttonStyles.ts`:

- `primary`: ação principal da tela (indigo `accent-strong` com texto branco).
- `secondary`: ação neutra, contorno e fundo `bg-bg-soft`.
- `ghost`: ação terciária sem borda.
- `danger`: ação destrutiva textual, para menus e linhas de cartão.
- `dangerSolid`: confirmação destrutiva preenchida em vermelho, para modais.

Cores de destaque: `accent` continua sendo a cor de identidade; `accent.strong` é usado em preenchimentos com texto branco e `accent.highlight` em ícones/destaques sobre fundo escuro. Não usar `text-white` sobre `accent` padrão em texto pequeno.

Cabeçalhos de seção, cartões e superfícies seguem o padrão da tela Panels: `bg-bg-soft`, bordas `border-surface/60`, cantos `rounded-xl` para cartões e `rounded-lg` para controles.

Não introduzir uma paleta, conjunto de sombras ou componente paralelo (outro toast, outro botão primário, outro modal) por tela. Se faltar uma variação, estenda o helper/componente existente. Ícones devem ser reaproveitados dos módulos já existentes antes de desenhar novos SVGs.

## Modais

Telas revisadas **não usam `window.confirm`, `window.alert` ou `window.prompt`**. Confirmações e formulários curtos usam um modal próprio.

### Estrutura e acessibilidade

- Renderizar via `createPortal(..., document.body)`.
- Overlay `fixed inset-0 z-[80] flex items-center justify-center p-4`, com backdrop `bg-black/70`.
- O backdrop é um botão `aria-hidden="true"`, `tabIndex={-1}`, desabilitado durante operações assíncronas. `Escape`, clique no backdrop e o botão Cancelar fecham o modal quando não há operação em andamento.
- Painel: `flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-surface/70 bg-bg-soft shadow-2xl`. O título/descrição ficam fixos no topo (`shrink-0`), apenas a área de conteúdo central rola (`min-h-0 flex-1 overflow-y-auto`) e o rodapé de ações fica fixo embaixo (`shrink-0`, borda superior).
- Modal de formulário: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`.
- Modal de confirmação destrutiva: `role="alertdialog"`, `aria-modal="true"`, `aria-labelledby` e `aria-describedby`.
- Prender o foco dentro do modal (Tab e Shift+Tab circulam pelos controles habilitados).
- Definir foco inicial explícito:
  - formulário: primeiro campo, com texto selecionado;
  - confirmação destrutiva: botão **Cancel**;
- Ao fechar por Cancelar/Escape/backdrop, devolver o foco ao elemento que abriu o modal.
- Enquanto a operação assíncrona roda, desabilitar os botões e mostrar o rótulo de progresso (`Saving…`, `Deleting…`).
- Em erro da API, manter o modal aberto, reabilitar os controles e mostrar o erro via toast. Em sucesso, fechar o modal e atualizar a tela apenas com a resposta do servidor.

### Modal de formulário curto

Referência: `RenamePanelDialog` em `ControlDashboardsListPage.tsx`.

- Título, descrição curta, campo com `<label>`, ações **Cancel** e **Salvar** alinhadas à direita.
- `Enter` envia o formulário.
- Salvar fica desabilitado com valor vazio ou durante o salvamento.
- Se o valor não mudou, fechar sem chamar a API.

### Modal de confirmação destrutiva

Referência: `frontend/src/components/ui/ConfirmDialog.tsx`, usado por Panels e Checklists.

- Título em forma de pergunta (`Delete panel?`, `Delete checklist?`) e descrição com o nome do item e aviso de irreversibilidade.
- Ação destrutiva com variante `dangerSolid` e rótulo explícito (`Delete`, não apenas “OK”).
- Foco inicial em **Cancel**.
- Se o item não puder ser excluído (por exemplo, último painel), a ação já fica desabilitada no menu com explicação, e a API também rejeita a operação.

### Formulários curtos

Para novos modais, usar `ShortFormDialog` em `frontend/src/components/ui/ShortFormDialog.tsx`: ele aplica a estrutura acima, prende o foco, envia com `Enter`, mantém o modal aberto em erro e desabilita as ações durante a operação. `RenamePanelDialog` em `ControlDashboardsListPage.tsx` continua local à página Panels como referência histórica; não criar uma terceira cópia local.

## Notificações (toasts)

- Usar `useTopCenterToast` (`frontend/src/components/TopCenterToast.tsx`) para feedback de sucesso e erro nas telas revisadas.
- O toast aparece no topo central, tem `role="alert"`, fecha sozinho em 3,5 s e possui botão de fechar com rótulo traduzido em `common.actions.closeNotification`.
- Erros de API são exibidos por um helper `showError`, com a mensagem retornada pela API.
- Usar toast de sucesso quando a pessoa permanece na mesma tela (por exemplo, após renomear).
- Quando a ação navega para outra tela (criar painel, duplicar e abrir em edição), **não** disparar toast na tela que será desmontada; o estado da navegação é o feedback.
- Não criar um novo componente de toast por tela. Existem implementações legadas em outras telas; a consolidação global acontece quando essas telas forem revisadas.

## Estados, erros e atualização de dados

- Toda tela que carrega dados deve tratar explicitamente: carregando, vazio, busca sem resultados (quando houver busca) e erro.
- Estados de carregamento usam `role="status"` com texto para leitores de tela (skeleton ou mensagem).
- Ações assíncronas desabilitam o controle durante a requisição e exibem rótulo de progresso; evitar duplo envio.
- Não fazer atualização otimista em create, update, duplicate ou delete. A lista/estado local só muda depois da resposta do servidor, usando os dados retornados por ela.
- Em erro de API, o estado atual permanece intacto, o erro é exibido via toast e, se houver modal aberto, ele continua aberto para nova tentativa.
- Textos de erro técnicos retornados pela API são exibidos como vieram. Traduzi-los exige códigos de erro estáveis na API e está fora do escopo atual.

## Idioma e formatação

- Namespace de tradução por domínio de tela (`panels`, futuramente `checklists`, `gifs` etc.); textos realmente compartilhados ficam em `common`, `nav` ou `shell`.
- Usar interpolação (`{{name}}`) e nunca concatenar fragmentos traduzidos.
- Pluralização via chaves `_one` / `_other` do i18next; não montar “1 item / 2 itens” manualmente.
- Datas, horas e números usam `Intl` com o idioma ativo (`i18n.resolvedLanguage || i18n.language`), não `toLocaleString()` sem locale.
- Conteúdo do usuário (nomes de painéis, clipes, categorias etc.) não é traduzido.

## Acessibilidade e teclado

- Botões somente com ícone precisam de `aria-label`; usar `title` quando o ícone não for óbvio.
- Links de navegação usam `aria-current="page"`; o shell já fornece skip link e move o foco para `<main>` na troca de rota.
- Modais, menus e seletores seguem as regras de foco e teclado deste documento (foco inicial, foco preso, `Escape` e devolução de foco).
- Campos de formulário têm `<label>` ou `aria-label`; controles desabilitados devem ter motivo claro (texto de ajuda ou `title`).

## Ações de cartão e CRUD

Padrão usado nos cartões de Panels:

- Ação principal visível: **Open** (link para a tela de detalhe) ou **Edit**, conforme a entidade.
- Ações secundárias ficam no menu **⋯** (`frontend/src/components/ui/CardActionMenu.tsx`), com `aria-haspopup="menu"`, `aria-expanded`, `role="menu"` e itens `role="menuitem"`.
- Em Panels, a ordem é **Edit layout**, **Duplicate**, **Rename**, separador, **Delete**; em Checklists, **Show/Hide on overlay** fica visível no cartão e o menu contém **Edit**, separador, **Delete**.
- O menu foca o primeiro item habilitado ao abrir; ↑/↓ percorrem itens habilitados; `Escape` fecha e devolve o foco ao gatilho; clique fora fecha.
- O menu é renderizado em portal com posicionamento fixo, reposicionando ao rolar/redimensionar e abrindo para cima quando não cabe abaixo. Assim ele não é cortado por listas ou containers com rolagem interna.
- `Delete` fica separado visualmente e desabilitado quando a regra de negócio impede a exclusão.
- O callback `onSelect` recebe o botão gatilho, permitindo que o modal aberto em seguida devolva o foco a ele ao cancelar.

### Create

- A tela de lista usa nome padrão traduzido (`panels.defaultName`) e envia `POST /api/control-dashboard`.
- Após criar, navega para `/panel/:id`. Não manter cópia local antes da confirmação do servidor.

### Read

- Lista carregada de `GET /api/control-dashboard`.
- Estados distintos: carregando (skeleton com `role="status"` e texto para leitores de tela), vazio, busca sem resultados e lista.
- Contagem de resultados em `aria-live="polite"`; usar pluralização do i18next (`count_one` / `count_other`).
- Datas formatadas com `Intl.DateTimeFormat` no idioma ativo.

### Update / Rename

- Rename usa `PATCH /api/control-dashboard/:id` com `{ name }`.
- A lista só é atualizada depois da resposta do servidor, substituindo os campos do item pelo retorno da API.
- Toast de sucesso: `Panel renamed to "…".`.
- Renomear para o mesmo nome não faz requisição.

### Delete

- Sempre confirmar por modal.
- Enviar `DELETE /api/control-dashboard/:id` somente após a confirmação.
- Remover o item da lista após sucesso.
- O backend recusa excluir o último painel; a UI também desabilita a ação e explica a regra.

### Duplicate

- Sempre duplicar no servidor com `POST /api/control-dashboard/:id/duplicate`; não recriar widgets no cliente.
- O repositório `duplicateControlDashboard` copia painel e widgets numa transação usando `INSERT ... SELECT`, preservando grid, referências, markdown e ordem.
- O nome pode ser enviado pelo cliente. Panels gera nomes traduzidos e únicos no cliente com `panels.duplicate.name` / `panels.duplicate.numberedName`, comparando nomes sem diferenciar maiúsculas/minúsculas (`Name (copy)`, `Name (copy 2)`, …). Se nenhum nome for enviado, o backend usa `"<nome> (copy)"`.
- Depois de duplicar, abrir imediatamente a cópia em modo de edição: `/panel/:id?edit=1`. Por envolver navegação, não mostrar toast da tela de lista.

### Modo de edição por URL

- `ControlPanelPage` lê `?edit=1` para iniciar em modo de edição.
- O botão **Edit layout** do cartão e o fluxo de **Duplicate** usam essa URL.
- Ao salvar ou cancelar a edição, o parâmetro `edit` é removido com `replace`; ao ativar a edição manualmente, ele é adicionado. Assim o estado sobrevive a um refresh e não fica preso após sair da edição.

### Consistência de dados

- Atualizações de lista usam a resposta do servidor; não fazer atualização otimista em create, rename, duplicate ou delete.
- Erros de API não alteram a lista local e são exibidos via toast (e mantêm o modal aberto quando houver modal).

## Seletores, busca e foco

- Ao abrir um modal seletor (`+ Macro`, `+ Clipe`, `+ GIF`), o campo de busca recebe foco automaticamente.
- A busca de seletores usa o mesmo critério da tela de consulta correspondente:
  - **Clipes:** `fetchGlobalSearchClips` (`GET /api/clips?search=...`), que pesquisa título, categoria e tags — nunca filtrar apenas por título no cliente.
  - **GIFs salvos:** `api.searchMedia({ q, local: true, limit: 200 })`, mesma busca local da tela de GIFs.
- Buscas de seletores são feitas no servidor, com debounce (200 ms para clipes, 300 ms para GIFs) e proteção contra respostas fora de ordem; exibem carregamento, erro e vazio.
- Regra geral: se o seletor adiciona um tipo de item que já tem tela de consulta, ele deve reutilizar a mesma consulta/helper dessa tela, e não uma aproximação local. Se não houver tela de consulta equivalente (por exemplo, macros), o filtro local por nome/descrição é aceitável.
### Seletor pesquisável de opções

Para escolher um item de um cadastro que pode crescer (por exemplo, conteúdo da Content library), usar `SearchableSelect` em vez de um `<select>` nativo:

- O gatilho mostra o rótulo selecionado e abre um menu em portal com campo de busca focado.
- A busca é local, por rótulo, sem diferenciar maiúsculas ou acentos; opções que não correspondem somem e há estado “No content found.”.
- `↑`/`↓` percorrem resultados, `Enter` seleciona, `Escape` fecha o menu sem fechar um modal pai e devolve o foco ao gatilho; clique fora fecha.
- O menu reposiciona ao rolar/redimensionar e abre para cima quando não cabe abaixo.
- O componente só dispara `onChange`; a tela continua responsável por atualizar o estado apenas com a resposta do servidor quando a ação for assíncrona.
- Textos de placeholder, busca, lista e vazio chegam por props traduzidas; o componente não contém strings visíveis.

- `+ Texto` não abre modal: cria o widget de markdown já em modo de edição, com o `textarea` focado.
- Durante a edição de um texto markdown, esconder os controles sobrepostos do widget (arrastar, remover e redimensionar) e usar uma barra própria em fluxo com **Pronto**. A edição termina por **Pronto**, `Escape` ou perda de foco para fora do widget. No modo de edição com o markdown renderizado, reservar espaço no topo para o conteúdo não ficar sob os controles.

## Editores complexos com preview

Referência: editor de checklist.

- Barra de comando sticky com voltar, título, estado (ex.: On air), estado de salvamento, ações de overlays e Salvar. Salvar fica desabilitado quando não há alterações pendentes.
- Abas principais por intenção, sem abas aninhadas: **Content**, **Appearance** e **Behavior**. Content é a aba padrão.
- Conteúdo/identidade ficam em Content; aparência visual é agrupada em cartões (Background, Typography & colors, Panel layout, Transitions); timers e regras de exibição ficam em Behavior.
- Preview em destaque na área principal (esquerda/centro), sticky, com as configurações como inspector à direita (380px) em telas largas (`xl+`). Fica recolhido por padrão em Content e aberto em Appearance/Behavior; em Content ou em telas menores, o botão Preview abre o preview em modal amplo (16:9).
- Trocar de aba volta a rolagem para o topo.

## Chat commands em mídia

Referência: `frontend/src/components/chatCommands/ChatCommandFields.tsx` e `frontend/src/pages/ChatCommandsPage.tsx`.

- Cada clipe/GIF tem no máximo um comando. O editor compartilhado aparece nos formulários de clipe (criação/edição e modal de metadata) e de GIF (modal de metadata e novo GIF).
- Sem comando existente, a opção **Create chat command** começa desmarcada. Ao marcar, o campo **Command** é preenchido com a sugestão enquanto a pessoa não editar manualmente o valor; alterar o título depois não renomeia um comando já existente.
- O checkbox **Enabled** explica que digitar o comando no chat não toca mídia e que desabilitá-lo também desabilita os rewards/Power-ups vinculados.
- A sugestão de clipe usa `!cl<id>`; na criação o ID ainda não existe, então o campo fica vazio com ajuda explícita e o backend gera o comando ao salvar.
- Erros de validação/duplicidade aparecem inline no próprio bloco, com o formulário/modal aberto. O backend retorna códigos estáveis (`chat_command_conflict`, `invalid_chat_command` etc.).
- **Remove command** dentro de formulários usa `ConfirmDialog` e fica pendente até **Save**, com aviso e **Undo**; cancelar o formulário não remove o comando. Na lista da tela **Chat commands**, a remoção é imediata após confirmação.
- A tela **Chat commands** usa `PageHeader`, `SearchField`, `EmptyState`, `ConfirmDialog`, `ShortFormDialog`, `buttonClassName` e `useTopCenterToast`, com estados de carregando, vazio, sem resultados e erro. Toggle de enabled, edição e remoção só alteram a lista após a resposta do servidor.
- O seletor de mídia para **New command** busca no servidor via `media-options`, reutilizando as consultas de clipes e GIFs, e mostra somente mídias sem comando.
- A tela **Chat commands** é dividida nas abas **Commands** (busca, contagem e lista), **Pending redemptions**, **Recent activity** e **Settings** (status do listener Twitch, Channel Points rewards, Bits Power-ups e Paid loop clip duration), nessa ordem; a aba ativa fica em `?tab=` e ações primárias de comando (New command) aparecem somente na aba Commands.
- **Copy Markdown** está oculto enquanto comandos livres no chat estão desativados.
- O status do listener de eventos Twitch fica no topo da tela, com aviso de reconexão quando faltam escopos; o device auth é compartilhado com Twitch presets via `useTwitchDeviceAuth` e `TwitchDeviceAuthPanel`.

## Channel Points rewards e pendências

Referência: `frontend/src/components/chatCommands/ChannelPointsRewardFields.tsx` e a tela `ChatCommandsPage`.

- O bloco **Channel Points reward** usa o mesmo componente nos formulários de mídia e nos diálogos de comando (a seção wildcard global está oculta enquanto o chat livre está desativado). Campos: Enable, Title (max 45, default = título da mídia enquanto não editado), Description (max 200 com contador), Cost (inteiro 1–1.000.000.000, default 100), Require viewer to enter text, Background color (seletor + hex opcional + paleta de 18 presets com `aria-pressed`/anel de seleção + Clear), Skip reward requests queue e **Cooldown & limits** (cooldown em minutos 1–10.080, máximo por stream e máximo por usuário por stream 1–1.000.000, cada um com toggle próprio). Modais com formulários longos rolam dentro de `max-h-[90vh]`.
- Sem comando disponível, o bloco explica que é necessário criar um comando e não permite habilitar. Se o comando for marcado para remoção, avisa que o reward será removido ao salvar.
- O estado de sincronização do reward existente aparece inline (`Synced`, `Pending sync`, erro, não gerenciável ou ausente). Erros de validação/sync usam `last_error` da API e mantêm o formulário/modal aberto.
- A seção global **Channel Points rewards** mostra contador `X/50` (ou `—/50` antes do primeiro sync), último sync com `Intl.DateTimeFormat`, erro de sync, aviso de rewards não gerenciados/desconhecidos e botão **Re-sync with Twitch**. O botão assíncrono mostra progresso e só atualiza o estado com a resposta do servidor.
- **Pending redemptions** lista somente Channel Points `UNFULFILLED`, com estados de carregando/vazio/erro, horário e duração formatados com `Intl`, status local e ação única **Cancel & refund**. A ação usa `ConfirmDialog`; em erro o modal e a linha permanecem, com toast. O botão **Refresh** reconcilia com a Twitch sem cancelar automaticamente nada.
- Datas/horas e durações usam `Intl.DateTimeFormat`/`Intl.NumberFormat` no idioma ativo; nenhum texto novo é hardcoded.

## Fila paga, duração de loop e Stop all

- A tela **Chat commands** inclui o campo **Paid loop clip duration** (label exato) com unidade em segundos, ajuda de range 1–300 e botão de salvar próprio; validação e mensagem de erro ficam inline, e o valor só muda com a resposta do servidor.
- **Recent activity** aparece como seção na mesma tela, com carregando/vazio/erro, Refresh e horário em `Intl.DateTimeFormat`.
- O botão **Stop all** do MediaToolbar trata `paid_queue_active` (409) abrindo `ConfirmDialog`; confirmar reenvia com `confirm_paid_stop` e o toast final inclui avisos de itens não reembolsáveis (Bits).
- O browser source não tem UI administrativa: ele apenas envia os acks de playback com o token recebido e, em loop pago, aplica `maxDisplayDurationSec` com fade antes do `completed`.

## Bits Power-ups

- O bloco **Bits Power-up** (`BitsPowerUpFields`) reutiliza o mesmo padrão visual do reward Channel Points nos formulários de mídia e diálogos de comando: Enable, Title (default = título da mídia, máx. 45) e Bits (10–10.000, default 100), com aviso explícito de que Bits gastos não são reembolsáveis.
- Sem comando disponível o bloco explica que é necessário criar um comando; remover o comando remove o Power-up ao salvar. O status de sync aparece inline com as mesmas variações de `sync_state`.
- A tela **Chat commands** tem a seção **Bits Power-ups** com contador `Bits Power-ups: X/50`, último sync/erro, aviso de Power-ups desconhecidos/não gerenciáveis e o mesmo botão **Re-sync with Twitch** dos rewards.
- Power-ups de Bits não aparecem em **Pending redemptions**; resultados aparecem em **Recent activity** e itens em andamento na fila paga.

## Reward icon generator / drag para Twitch

- A ação **Reward icon** no cartão de comando abre `RewardIconGenerator`, um diálogo amplo com foco preso, `Escape`/backdrop/Cancelar fechando (exceto durante salvamento).
- O cropper quadrado é o componente compartilhado `SquareImageCropper` (arraste do quadrado + zoom; também usado no thumbnail de clipe). Sem ícones vinculados, a thumbnail do clipe (ou preview do GIF) é a imagem inicial; a origem pode ser trocada por dropzone clicável/teclado, seletor de arquivo ou arrastando um novo arquivo para qualquer ponto do diálogo (com overlay de drop), inclusive quando já existe imagem/crop aberto. Arrastar os ícones gerados para fora não ativa o drop interno.
- Os três tamanhos (28×28, 56×56, 112×112) são gerados no canvas do cliente com cantos arredondados transparentes (8 px em 112, 4 px em 56, 2 px em 28), sempre em PNG e com compressão/quantização automática para ficar abaixo do limite de 25 KB da Twitch (alvo seguro 20 KB), preservando o alpha. São exibidos centralizados em molduras quadradas iguais com o tamanho real e podem ser arrastados diretamente para a Twitch: no `dragstart` um `File` PNG é adicionado ao `DataTransfer`; se o navegador não aceitar, usa-se URL como fallback; há link de download.
- Depois de salvar no comando, o cartão mostra o ícone 28×28 e a ação **Reward icon** reabre os ícones vinculados prontos para arrastar; mensagens de erro de arquivo/dimensão/salvamento ficam inline e o diálogo permanece aberto em erro.

## Checklist overlay timers

- `max_display_seconds` controls the checklist panel when shown manually or already visible; `0`/empty means it stays until manual Hide.
- `auto_show_on_item_update` controls whether an item toggle may open the overlay preview. `auto_show_preview_scope` has two modes:
  - `full`: shows the normal checklist; only items in visible columns and visible groups trigger it.
  - `changed_group`: shows only a transient copy of the group containing the toggled item, even if its column or group is hidden. Visibility settings are never changed in the database. Hidden columns/groups still stay hidden in manual Show and normal full syncs. The preview panel uses `panel_width_percent / total columns` so the group occupies roughly one column width of the full checklist, and ignores `panel_fill_height` so the group keeps its natural content height.
- `auto_show_display_seconds` (default 5, range 1–300) controls the timeout when the overlay opens because of an item toggle. It is independent from `max_display_seconds`.
- If the checklist is already visible manually, item toggles only sync/highlight items visible in the normal checklist and keep the checklist timeout; they do not switch to spotlight. A new item toggle while an item preview is open replaces the preview content and restarts the preview timeout.
- During an item preview, unrelated syncs are ignored so the full checklist cannot replace a spotlight preview mid-flight.
- In the checklist editor, these item-triggered behaviors live in the dedicated **Item behavior** tab, separate from Display → Panel. The editor preview is local and unaffected by overlay timers.

## Checklist para a próxima tela

1. Ler este documento e [`docs/i18n.md`](i18n.md).
2. Identificar componentes e padrões já existentes antes de criar novos.
3. Criar/atualizar o namespace de tradução da tela, sem strings hardcoded.
4. Reutilizar `PageHeader`, `SearchField`, `EmptyState` e `buttonClassName` quando aplicável.
5. Usar modal próprio para confirmações e `TopCenterToast` para feedback.
6. Em operações assíncronas, refletir estados de carregamento/erro e não atualizar estado antes da resposta do servidor.
7. Testar desktop e mobile, teclado/foco e ações destrutivas.
8. Atualizar este documento se a tela introduzir um padrão reutilizável novo.
9. Commitar a tela separadamente, sem bump de versão até aprovação.
