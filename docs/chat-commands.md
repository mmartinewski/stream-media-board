# Chat commands, Channel Points, fila paga e Bits Power-ups

Cada clipe/GIF pode ter **no máximo um comando**, e cada comando pertence a uma única mídia. O comando vincula a mídia aos rewards de Channel Points e Bits Power-ups; **por regra de negócio atual, digitar o comando no chat não executa playback**. O fluxo futuro de clipe coringa terá uma regra própria baseada em crédito de reward/Power-up.

Na UI, a tela **Chat commands** é dividida nas abas **Commands**, **Pending redemptions**, **Recent activity** e **Settings** (estado em `?tab=`). A aba **Settings** concentra o status do listener de eventos Twitch, os rewards de Channel Points, os Bits Power-ups e o **Paid loop clip duration**; **New command** aparece apenas na aba **Commands**.

## Regras do comando

- Normalização: trim, minúsculas e prefixo `!` garantido. O valor final deve corresponder a `^![a-z0-9_]{1,40}$`.
- Unicidade global no SMB, sem diferenciar maiúsculas/minúsculas.
- Sugestões:
  - clipe: `!cl<clip_id>`. Na criação do clipe, se o comando estiver habilitado e o campo ficar vazio e sem edição manual, o backend gera `!cl<novo_id>` na mesma transação em que insere o clipe;
  - GIF: `!gif_<slug_do_titulo>`, com minúsculas, remoção de acentos, não alfanumérico convertido em `_`, colapso de `_` extras e truncamento para caber em 40 caracteres após `!`, incluindo o prefixo `gif_`.
- Comandos existentes preservam o nome atual; alterar o título da mídia não renomeia o comando.
- `enabled` controla se o comando está ativo para os rewards/Power-ups vinculados: desabilitar o comando também desabilita o reward e o Power-up remotos. Digitar o comando no chat não toca mídia, não enfileira e não consome crédito.

## Armazenamento e limpeza

- Tabela `chat_commands` criada por migração idempotente (`schema.sql` + `ensureChatCommandsSchema`).
- `CHECK` garante exatamente um alvo: `clip_id` **ou** `(gif_provider, gif_external_id)`.
- Índices únicos parciais garantem um comando por clipe e um por GIF; índice único em `command COLLATE NOCASE` garante unicidade do nome.
- Excluir clipe/GIF remove o comando vinculado. Exclusões de comando/mídia cancelam rewards/pendências antes de remover o reward remoto.
- Nenhuma mensagem de chat é assinada, processada ou persistida nesta fase.

## API administrativa

Todas as rotas exigem sessão + CSRF (default-deny existente):

- `GET /api/chat-commands?search=...`
- `POST /api/chat-commands` — cria para mídia existente sem comando
- `PATCH /api/chat-commands/:id` — altera comando e/ou `enabled`
- `DELETE /api/chat-commands/:id`
- `GET /api/chat-commands/media-options?kind=clip|gif&q=...` — mídias ainda sem comando, usando as mesmas buscas de clipes/GIFs das telas de consulta
- `GET /api/chat-commands/status` — estado do listener de eventos e escopos Twitch, sem tokens
- `GET/PUT /api/chat-commands/:id/icons` e `GET /api/chat-commands/icons/:commandId/:size`

Mutações de mídia aceitam `chat_command` opcional **na mesma transação** da gravação de metadados:

- criação/edição completa de clipe;
- `PATCH /api/clips/:id/metadata`;
- `PUT /api/media-search/cache/:provider/:external_id/metadata`;
- `POST /api/media-search/import`.

O payload é `{ "action": "save", "command": "!x", "enabled": true, "auto_generate": false }` ou `{ "action": "remove" }`. Em formulários multipart, o campo `chat_command` é enviado como JSON em string. Erros de formato/duplicidade retornam `400`/`409` com códigos estáveis (`invalid_chat_command`, `chat_command_conflict`, `chat_command_media_has_command`) e não deixam metadados salvos parcialmente.

## Listener Twitch

- Escopos obrigatórios atuais: `channel:manage:broadcast`, `channel:read:redemptions`, `channel:manage:redemptions`, `channel:manage:power_ups` e `bits:read`. `user:read:chat` não é mais exigido enquanto o playback livre pelo chat está desativado; o usuário atual que já concedeu o escopo continua com ele armazenado.
- Conexões antigas sem os escopos atuais aparecem com `missing_scopes` e precisam reconectar via device auth.
- O listener usa EventSub WebSocket de saída, com reconexão/backoff e keepalive, assinando somente:
  - `channel.channel_points_custom_reward_redemption.add` (versão 1);
  - `channel.custom_power_up_redemption.add` (versão 1).
- **`channel.chat.message` não é assinado nem processado.** `processChatCommandMessage` retorna `ignored` sem tocar mídia, enfileirar ou consumir crédito wildcard. Erros de eventos de rewards/Power-ups são logados sem derrubar o listener.
- O SMB não responde no chat; por isso não solicita `user:write:chat`.

## Exportação Markdown (oculta por enquanto)

- O botão **Copy Markdown** foi ocultado da tela enquanto comandos livres no chat estão desativados, para não divulgar comandos que não tocam mídia.
- O helper `buildChatCommandsMarkdown` e seus testes permanecem no código para reutilização futura na lista de comandos do clipe coringa.

## Channel Points

### Escopos e EventSub

- Escopos adicionais obrigatórios: `channel:read:redemptions` e `channel:manage:redemptions`.
- A conexão EventSub WebSocket assina `channel.channel_points_custom_reward_redemption.add`.
- No startup/reconexão e no botão **Re-sync with Twitch**, o SMB:
  - lista os Custom Rewards do canal com `only_manageable_rewards=false`;
  - cria/atualiza rewards gerenciados (`should_redemptions_skip_request_queue=false`, sem user input);
  - desabilita o reward remoto com `is_enabled=false` quando o reward ou o comando está desabilitado (não usamos `is_paused`);
  - conta o total real de rewards do canal para o contador `X/50` e lista rewards não gerenciados/desconhecidos;
  - sincroniza resgates `UNFULFILLED` sem cancelar nada automaticamente.
- Erros de limite/duplicidade/permissão ficam em `sync_state` (`error`, `unmanaged`, `missing`) e em `last_error`, sem apagar a configuração local. Um reward que sumiu do canal só é recriado quando está habilitado; rewards não gerenciáveis não são apagados/recriados silenciosamente.

### Configuração de rewards

- **Por comando/mídia:** bloco **Channel Points reward** nos mesmos formulários de mídia e nos diálogos de comando. Campos: Enable, Title (padrão = título da mídia truncado em 45, máx. 45), Description (`prompt` da Twitch, opcional, máx. 200 com contador), Cost (1–1.000.000.000, padrão 100), Require viewer to enter text (`is_user_input_required`), Skip reward requests queue (`should_redemptions_skip_request_queue`), Background color (seletor nativo, campo hex `#RRGGBB` opcional, paleta de 18 cores predefinidas agradáveis/variadas com estado selecionado e Clear; vazio mantém a cor atual/padrão da Twitch e não envia `background_color`), e **Cooldown & limits** com toggles/valores para cooldown global em minutos (1–10.080 min = 1–604.800 s), máximo por stream e máximo por usuário por stream (1–1.000.000). O reward só pode ser habilitado quando o comando existe; remover o comando remove o reward junto.
- O payload administrativo `channel_points_reward` aceita `description`, `background_color` (ou `null`), `is_user_input_required`, `should_redemptions_skip_request_queue`, `is_global_cooldown_enabled`, `global_cooldown_seconds`, `is_max_per_stream_enabled`, `max_per_stream`, `is_max_per_user_per_stream_enabled` e `max_per_user_per_stream`, além de `action/enabled/title/cost`. Campos omitidos em clientes antigos preservam o valor atual em updates. Os nomes canônicos são snake_case; aliases camelCase (`backgroundColor`, `isUserInputRequired`, etc.) também são aceitos para bundles antigos em cache. Erros de validação usam `invalid_reward_description`, `invalid_reward_background_color`, `invalid_reward_cooldown` e `invalid_reward_limit`.
- Persistência em `twitch_reward_configs`: colunas `description`, `background_color`, `is_user_input_required`, `should_redemptions_skip_request_queue`, `is_global_cooldown_enabled`, `global_cooldown_seconds`, `is_max_per_stream_enabled`, `max_per_stream`, `is_max_per_user_per_stream_enabled` e `max_per_user_per_stream`, adicionadas por migração idempotente (`ensureRewardColumn`). O sync Helix envia `prompt` e os demais campos no create/update; `background_color` só é enviado quando configurado.
- O campo **Reward icon** continua separado no utilitário de geração 28/56/112, pois a API Helix não faz upload de imagem.
- **Wildcard:** a seção **Wildcard Channel Points reward** está oculta na UI enquanto o fluxo de comandos no chat está desativado. Schema, serviços e endpoints permanecem dormentes para a futura feature de clipe coringa; nenhum reward remoto é alterado silenciosamente. O usuário atual não possui wildcard habilitado.
- Validação local/backend: título 1–45 caracteres, custo inteiro 1–1.000.000.000.
- Antes de remover comando, mídia ou reward, o SMB cancela todos os resgates `UNFULFILLED` via Twitch (`CANCELED`, com refund) e só então remove o reward remoto. Se a chamada Twitch falhar, a exclusão local é abortada e o erro é exibido.

### Créditos, fila e pendências

- `chat_reward_redemptions` guarda o espelho local dos resgates Channel Points (`UNFULFILLED`/`FULFILLED`/`CANCELED`) e snapshots de viewer, reward, comando e mídia.
- Um resgate de reward específico nasce `UNFULFILLED` com status local `Queued` e entra na fila paga global ao ser enfileirado; resgates que a Twitch entrega como `FULFILLED` também entram na fila e são concluídos sem update duplicado de status.
- Serviços de crédito wildcard continuam existindo para a feature futura, mas mensagens de chat não consomem crédito nesta fase.
- A seção **Pending redemptions** mostra somente Channel Points `UNFULFILLED`, com viewer, reward, tipo, comando/mídia, custo, horário e duração em `Intl`, status local e **Cancel & refund** com `ConfirmDialog`. Cancelar chama a Twitch e só atualiza a linha após sucesso; erro mantém a linha e o modal abertos.

### API

- `GET/PUT /api/chat-commands/rewards/settings`
- `POST /api/chat-commands/rewards/resync`
- `GET /api/chat-commands/redemptions/pending`
- `POST /api/chat-commands/redemptions/reconcile`
- `POST /api/chat-commands/redemptions/:id/cancel`
- Mutações de mídia e de comando aceitam `channel_points_reward` como `{action:'save', enabled, title, cost}` ou `{action:'remove'}`.

Todas exigem sessão + CSRF; nenhuma rota pública foi adicionada.

## Fila paga, trava e lifecycle

- Tabela persistente `paid_playback_queue` com lane (`lane_key` usada apenas para rotear o evento ao stage), mídia, comando, redemption local/Twitch, viewer, custo/moeda, status (`queued|playing|completed|failed|canceled`), token, timestamps, duração máxima, watchdog e `credit_released`.
- **Fila global serializada:** apenas **um item pago ativo no SMB inteiro**, independentemente do stage (`default`, green screen etc.). A ordenação é FIFO global por `redeemed_at` e depois `id`. Um índice único parcial (`idx_paid_queue_playing_single`) garante no banco que só pode existir uma linha `playing`; migração reconcilia linhas `playing` concorrentes antigas mantendo a mais antiga e marcando as demais como `failed` para cancelamento/refund no reconcile.
- **Worker:** só despacha o primeiro item `queued` global e apenas quando não há nenhum `playing`. Se o browser source da lane do primeiro item não estiver conectado, a fila aguarda na cabeça (FIFO estrito; não pula para outro palco). Após despachar um item, para; o próximo só inicia após `completed`, `failed`, timeout ou desconexão do browser source.
- **Trava global:** enquanto existir qualquer item pago `queued` ou `playing` (em qualquer lane), playback não pago retorna HTTP 409 `paid_queue_active` (“Paid queue active — clip not played.”) e **não** envia evento de stop ao clipe pago. Passam pelo `playbackCoordinator`: clipes manuais, GIFs manuais, alertas e triggers de alerta. Quando a fila paga está vazia, playback manual funciona normalmente e pode interromper/substituir clipes manuais no mesmo palco à vontade. O teste de mídia do browser source continua sendo rota de diagnóstico isolada.
- **Playback/ack:** eventos `play` da fila carregam `playbackToken` (32 bytes aleatórios em hex), `queueItemId` e, para clipe em loop, `maxDisplayDurationSec`. O browser source envia `POST /api/browser-source/playback/:token/started|completed|failed` (rota pública somente com token válido do item; não é sessão admin, não permite mutações administrativas).
- **Watchdog:** duração esperada (clipe natural, duração configurada de loop pago ou duração de GIF) + fade + 5 s de graça; sem browser source compatível/desconectado, item ativo falha e a fila segue. `completed`/`failed`/timeout sempre avançam a fila.
- **Fulfillment:** Channel Points específico fica `UNFULFILLED` até `completed`; então é `FULFILLED` via Twitch. Falha/timeout/Stop all antes de completar chama `CANCELED` (refund). Erro de API mantém a redemption pendente com erro e é reprocessado no reconcile. Resgate `FULFILLED` recebido da Twitch não gera update duplicado e não é reembolsado em falha.
- **Posições:** `GET /api/chat-commands/queue` retorna posições globais (0 para `playing`, 1..n para `queued`).
- **Stop all:** com fila paga ativa, `POST /api/clips/stop` sem `confirm_paid_stop:true` retorna 409 `paid_queue_active`; a UI mostra `ConfirmDialog`. Confirmado, cancela itens ativos, tenta refundar Channel Points e avisa que Bits não são reembolsáveis; qualquer falha de refund fica registrada para reconcile.
- **Paid loop clip duration:** label exato na tela **Chat commands**, segundos inteiros 1–300, default 10, persistido em `app_settings` (`chat_commands.paid_loop_clip_duration_seconds`), validado no backend. Aplicado somente a clipes em loop em item pago; lido ao iniciar cada item e enviado como `maxDisplayDurationSec`. O browser source mantém o loop até o timer, faz fade-out e só então envia `completed`.
- **Recent activity:** `chat_activity_log` (cap de 500 linhas) registra rewards recebidos e transições da fila; API `GET /api/chat-commands/activity` e seção **Recent activity** na tela.
- **Queue API:** `GET /api/chat-commands/queue` e `POST /api/chat-commands/queue/:id/cancel` (sessão + CSRF).

## Bits Power-ups

- Escopos adicionais: `channel:manage:power_ups` e `bits:read`. É necessário reconectar a Twitch para conceder esses escopos.
- API Beta de Custom Power-ups: `GET/POST/PATCH/DELETE /helix/bits/custom_power_ups` com `broadcaster_id`, `only_manageable_rewards=false` na listagem; criação/edição usam `title`, `bits`, `is_enabled`, `is_user_input_required:false`.
- Limites: até 50 Power-ups por canal (incluindo desabilitados); título 1–45 único case-insensitive; Bits 10–10.000. Erros 400/403/404 marcam `sync_state` (`error`/`unmanaged`/`missing`) e `last_error`, sem apagar a configuração.
- **Cadastro por comando/mídia:** bloco **Bits Power-up** (Enable, Title, Bits) nos formulários de mídia e diálogos de comando, ao lado do reward Channel Points. Título padrão = título da mídia (≤45), Bits padrão 100. Só habilita com comando existente; remover comando/mídia remove o Power-up.
- **Sync:** criar ao habilitar, atualizar título/Bits/enabled, desabilitar no remoto quando o comando/config está desabilitado, excluir antes de remover comando/mídia. O contador `Bits Power-ups: X/50` usa o total real do canal e avisa Power-ups desconhecidos/não gerenciáveis. Re-sync com Twitch sincroniza rewards Channel Points e Power-ups.
- **Sem reward coringa de Bits** e sem refund: Bits são gastos imediatamente na Twitch; o SMB não chama API de status para Power-ups. Resgates de Bits não entram em **Pending redemptions** (que é exclusiva de Channel Points).
- **EventSub:** `channel.custom_power_up_redemption.add` (versão 1, condition `broadcaster_user_id`) na mesma conexão WebSocket. O evento enfileira um item `currency='bits'` na **fila paga global**, com deduplicação por `redemption_id` (índice único parcial). Comando inexistente/desabilitado não enfileira e registra atividade com aviso de que Bits não são reembolsáveis.
- **Fila/lifecycle:** Power-up específico passa pela fila paga global e trava global; conclusão é local (sem fulfillment Twitch); falha/timeout/desconexão/Stop all apenas registram falha/cancelamento e histórico, sem refund. `Stop all` avisa que Bits Power-ups não são reembolsáveis.
- **Persistência:** configurações usam `twitch_reward_configs` com `currency='bits'`, `bits` e `cost=bits`; resumo de sync em `app_settings` (`chat_powerups.*`); itens de Bits na `paid_playback_queue` (`currency='bits'`, `redemption_local_id` nulo).
- **API:** `bits_power_up` opcional (`{action:'save',enabled,title,bits}`/`{action:'remove'}`) nas mesmas mutações de comando/mídia; `GET/PUT /api/chat-commands/rewards/settings` retorna também `bits_sync`; `POST /api/chat-commands/rewards/resync` sincroniza ambos.

## Reward icon generator (28/56/112)

- Na tela **Chat commands**, cada comando tem a ação **Reward icon**, que abre o utilitário de geração de ícones vinculados ao comando.
- Fluxo: arrastar/selecionar uma imagem (PNG/JPG/WebP/GIF até 15 MB) → ajustar o quadrado perfeito com arraste e zoom → gerar automaticamente os PNGs **28×28**, **56×56** e **112×112** no cliente → salvar no comando.
- Os PNGs gerados têm cantos arredondados com transparência, usando raio proporcional de **8 px em 112×112** (4 px em 56×56, 2 px em 28×28), próximo ao arredondamento usado pela Twitch.
- O encoder do cliente sempre gera **PNG** e mantém o arquivo abaixo do limite da Twitch (25 KB): se o PNG truecolor passar do alvo seguro de 20 KB, quantiza os canais RGB progressivamente (7→2 bits), preservando o alpha dos cantos arredondados, até caber. O backend também rejeita uploads acima de 25 KB (`command_icon_too_large`). Cada preview mostra o tamanho do arquivo em KB e destaca em vermelho se algum ícone antigo/linkado estiver acima do limite.
- Na primeira abertura de um comando sem ícones vinculados, o utilitário carrega automaticamente a thumbnail do clipe (ou o preview do GIF em cache) como imagem inicial; o usuário pode ajustar o enquadramento ou trocar por outra imagem antes de salvar.
- Os três PNGs ficam em `media/command-icons/command_<id>_<size>.png` e são registrados em `chat_command_icons` (1 conjunto por comando; FK cascade).
- `PUT /api/chat-commands/:id/icons` recebe multipart `icon_28`, `icon_56`, `icon_112`; o backend valida dimensões exatas e formato PNG com `sharp`, limite de 2 MB por arquivo. `GET /api/chat-commands/:id/icons` retorna metadados versionados e os DTOs de comando incluem `icons`; `GET /api/chat-commands/icons/:commandId/:size` serve o PNG (todas as rotas são administrativas, sessão + CSRF).
- Os previews gerados e os ícones vinculados são `<img draggable>`; no `dragstart` o SMB adiciona um `File` PNG ao `DataTransfer` (fallback `text/uri-list`), permitindo arrastar cada tamanho diretamente para o campo correspondente da Twitch. Também há link de download como alternativa.
- O diálogo aceita drop de uma nova imagem em qualquer ponto, inclusive quando já existe crop/ícones vinculados, com overlay visual. Arrastar ícones gerados para fora não ativa o drop interno.
- Ao excluir o comando/mídia, os arquivos de ícone são removidos; arquivos órfãos são limpos no startup.
- O cropper quadrado foi promovido para `frontend/src/components/ui/SquareImageCropper.tsx` e é reutilizado no formulário de clipe.

## Validação

```powershell
npm --workspace backend run typecheck
npm --workspace frontend run typecheck
npm run build:backend
npm run build:frontend
node scripts/security-smoke.mjs
node scripts/chat-commands-smoke.mjs
node scripts/channel-points-smoke.mjs
node scripts/paid-queue-smoke.mjs
node scripts/bits-powerups-smoke.mjs
node scripts/reward-icons-smoke.mjs
npx tsx scripts/chat-commands-helpers-smoke.ts
```

Os smoke tests usam AppData/banco temporários e playback/transporte falsos; não acessam nem alteram a Twitch real.
