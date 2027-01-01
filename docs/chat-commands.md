# Chat commands em mídia

A Fase 1A transforma clipes e GIFs em comandos de chat da Twitch. Cada mídia pode ter **no máximo um comando**, e cada comando pertence a uma única mídia.

## Regras do comando

- Normalização: trim, minúsculas e prefixo `!` garantido. O valor final deve corresponder a `^![a-z0-9_]{1,40}$`.
- Unicidade global no SMB, sem diferenciar maiúsculas/minúsculas.
- Sugestões:
  - clipe: `!cl<clip_id>`. Na criação do clipe, se o comando estiver habilitado e o campo ficar vazio e sem edição manual, o backend gera `!cl<novo_id>` na mesma transação em que insere o clipe;
  - GIF: `!gif_<slug_do_titulo>`, com minúsculas, remoção de acentos, não alfanumérico convertido em `_`, colapso de `_` extras e truncamento para caber em 40 caracteres após `!`, incluindo o prefixo `gif_`.
- Comandos existentes preservam o nome atual; alterar o título da mídia não renomeia o comando.
- `enabled` desliga o disparo sem remover o comando nem a mídia.

## Armazenamento e limpeza

- Tabela `chat_commands` criada por migração idempotente (`schema.sql` + `ensureChatCommandsSchema`).
- `CHECK` garante exatamente um alvo: `clip_id` **ou** `(gif_provider, gif_external_id)`.
- Índices únicos parciais garantem um comando por clipe e um por GIF; índice único em `command COLLATE NOCASE` garante unicidade do nome.
- Excluir clipe/GIF remove o comando vinculado. O caminho de exclusão de clipe já está isolado em `deleteClipRecordWithDependents`, para a Fase 1B cancelar rewards/pendências antes da exclusão.
- Nenhuma mensagem comum do chat é persistida. O listener processa mensagens em memória e mantém apenas uma deduplicação limitada por `message_id`.

## API administrativa

Todas as rotas exigem sessão + CSRF (default-deny existente):

- `GET /api/chat-commands?search=...`
- `POST /api/chat-commands` — cria para mídia existente sem comando
- `PATCH /api/chat-commands/:id` — altera comando e/ou `enabled`
- `DELETE /api/chat-commands/:id`
- `GET /api/chat-commands/media-options?kind=clip|gif&q=...` — mídias ainda sem comando, usando as mesmas buscas de clipes/GIFs das telas de consulta
- `GET /api/chat-commands/status` — estado do listener e escopos Twitch, sem tokens

Mutações de mídia aceitam `chat_command` opcional **na mesma transação** da gravação de metadados:

- criação/edição completa de clipe;
- `PATCH /api/clips/:id/metadata`;
- `PUT /api/media-search/cache/:provider/:external_id/metadata`;
- `POST /api/media-search/import`.

O payload é `{ "action": "save", "command": "!x", "enabled": true, "auto_generate": false }` ou `{ "action": "remove" }`. Em formulários multipart, o campo `chat_command` é enviado como JSON em string. Erros de formato/duplicidade retornam `400`/`409` com códigos estáveis (`invalid_chat_command`, `chat_command_conflict`, `chat_command_media_has_command`) e não deixam metadados salvos parcialmente.

## Listener Twitch

- A conexão passa a exigir o escopo `user:read:chat`, além de `channel:manage:broadcast`. Conexões antigas sem escopos registrados aparecem com `missing_required_scopes` e precisam reconectar via device auth.
- O listener usa EventSub WebSocket de saída (`channel.chat.message`), com reconexão/backoff e keepalive. Não cria rota pública nem endpoint de entrada.
- O processador extrai o primeiro token da mensagem, normaliza para minúsculas, busca apenas comandos habilitados e ignora mensagens comuns, comandos desconhecidos/desabilitados e mídia inexistente. Erros de playback são logados sem derrubar o listener.
- A reprodução usa os serviços atuais de clipe (`playClipById`) e GIF (`playMediaSearchById`). A Fase 1C substitui essa chamada pelo `playbackCoordinator` com fila/trava por lane.
- O SMB não responde no chat; por isso não solicita `user:write:chat`.

## Exportação Markdown

A tela **Chat commands** gera um Markdown editável para colar no painel do chat:

```markdown
## Chat commands

- !cl1 - Risada do Chaves
- !gif_risada - Risada
```

- Somente comandos `enabled`, ordenados alfabeticamente.
- Heading `## Chat commands` vem do i18n; cada linha usa ` - ` e o título da mídia com quebras de linha normalizadas.
- Sem backticks ou code inline.
- O modal reutiliza `ShortFormDialog` (foco preso, `Escape`/Cancelar fecham) e o helper de clipboard existente.

## Channel Points (Fase 1B)

### Escopos e EventSub

- Escopos adicionais obrigatórios: `channel:read:redemptions` e `channel:manage:redemptions`.
- A mesma conexão EventSub WebSocket também assina `channel.channel_points_custom_reward_redemption.add`.
- Conexões sem os novos escopos aparecem como `missing_scopes` e precisam reconectar via device auth.
- No startup/reconexão e no botão **Re-sync with Twitch**, o SMB:
  - lista os Custom Rewards do canal com `only_manageable_rewards=false`;
  - cria/atualiza rewards gerenciados (`should_redemptions_skip_request_queue=false`, sem user input);
  - desabilita o reward remoto com `is_enabled=false` quando o reward ou o comando está desabilitado (não usamos `is_paused`);
  - conta o total real de rewards do canal para o contador `X/50` e lista rewards não gerenciados/desconhecidos;
  - sincroniza resgates `UNFULFILLED` sem cancelar nada automaticamente.
- Erros de limite/duplicidade/permissão ficam em `sync_state` (`error`, `unmanaged`, `missing`) e em `last_error`, sem apagar a configuração local. Um reward que sumiu do canal só é recriado quando está habilitado; rewards não gerenciáveis não são apagados/recriados silenciosamente.

### Configuração de rewards

- **Por comando/mídia:** bloco **Channel Points reward** (Enable, Title, Cost) nos mesmos formulários de mídia e nos diálogos de comando. Título padrão = título da mídia (truncado em 45), custo padrão 100. O reward só pode ser habilitado quando o comando existe; remover o comando remove o reward junto.
- **Wildcard:** reward genérico configurado na tela **Chat commands**. Sem user input; cada resgate cria um crédito pendente do usuário.
- Validação local/backend: título 1–45 caracteres, custo inteiro 1–1.000.000.000.
- Antes de remover comando, mídia ou reward, o SMB cancela todos os resgates `UNFULFILLED` via Twitch (`CANCELED`, com refund) e só então remove o reward remoto. Se a chamada Twitch falhar, a exclusão local é abortada e o erro é exibido.

### Créditos, fila e pendências

- `chat_reward_redemptions` guarda o espelho local dos resgates Channel Points (`UNFULFILLED`/`FULFILLED`/`CANCELED`) e snapshots de viewer, reward, comando e mídia.
- Um resgate de reward específico nasce `UNFULFILLED` com status local `Queued`; um resgate wildcard nasce `Waiting for command` e funciona como crédito FIFO por viewer.
- Serviços de crédito já implementados e testados:
  - comando elegível toca normalmente e **não** consome crédito;
  - bloqueio `not_eligible`/`rate_limited` consome o crédito mais antigo do viewer via `reserveWildcardCreditForBlockedCommand`, mantendo `UNFULFILLED`;
  - falha antes de iniciar devolve o crédito à fila via `releaseWildcardCreditReservation`;
  - créditos não expiram nem são cancelados automaticamente.
- A criação real da fila paga, o disparo/ack de playback e o `FULFILLED` somente após `completed` pertencem à Fase 1C. Na 1B os resgates ficam registrados e pendentes para a fila/lifecycle entrarem sem perda de dados.
- A seção **Pending redemptions** mostra somente Channel Points `UNFULFILLED`, com viewer, reward, tipo, comando/mídia, custo, horário e duração em `Intl`, status local e **Cancel & refund** com `ConfirmDialog`. Cancelar chama a Twitch e só atualiza a linha após sucesso; erro mantém a linha e o modal abertos.

### API

- `GET/PUT /api/chat-commands/rewards/settings`
- `POST /api/chat-commands/rewards/resync`
- `GET /api/chat-commands/redemptions/pending`
- `POST /api/chat-commands/redemptions/reconcile`
- `POST /api/chat-commands/redemptions/:id/cancel`
- Mutações de mídia e de comando aceitam `channel_points_reward` como `{action:'save', enabled, title, cost}` ou `{action:'remove'}`.

Todas exigem sessão + CSRF; nenhuma rota pública foi adicionada.

## Fila paga, trava e lifecycle (Fase 1C)

- Tabela persistente `paid_playback_queue` com lane (`lane_key`), mídia, comando, redemption local/Twitch, viewer, custo/moeda, status (`queued|playing|completed|failed|canceled`), token, timestamps, duração máxima, watchdog e `credit_released`.
- **Lanes por stage:** vídeo usa a stage category do clipe; áudio, GIFs e vídeos da categoria default usam a lane default. Ordem FIFO por `redeemed_at`/`id`; um item ativo por lane (índice único parcial); lanes diferentes podem tocar em paralelo.
- **Trava:** enquanto uma lane tem item `queued` ou `playing`, playback não pago naquela lane é bloqueado com HTTP 409 `paid_queue_active` (“Paid queue active — clip not played.”). Passam pelo `playbackCoordinator`: clipes manuais, GIFs, comandos de chat, alertas e triggers de teste de alerta. O teste de mídia do browser source continua sendo uma rota de diagnóstico isolada.
- **Fila e browser source:** o worker só inicia um item quando há browser source compatível conectado para o evento; caso contrário a lane fica pausada. Enquanto a fila está ativa, comandos de chat não pagos na lane bloqueada podem consumir um crédito wildcard FIFO do viewer e entrar na fila paga; sem crédito, o comando é bloqueado. O comando elegível em lane livre toca normalmente e não consome crédito.
- **Playback/ack:** eventos `play` da fila carregam `playbackToken` (32 bytes aleatórios em hex), `queueItemId` e, para clipe em loop, `maxDisplayDurationSec`. O browser source envia `POST /api/browser-source/playback/:token/started|completed|failed` (rota pública somente com token válido do item; não é sessão admin, não permite mutações administrativas).
- **Watchdog:** duração esperada (clipe natural, duração configurada de loop pago ou duração de GIF) + fade + 5 s de graça; sem browser source compatível/desconectado, item ativo falha e a lane pausa. `completed`/`failed`/timeout sempre avançam a fila.
- **Fulfillment:** Channel Points específico/wildcard consumido fica `UNFULFILLED` até `completed`; então é `FULFILLED` via Twitch. Falha/timeout/Stop all antes de completar chama `CANCELED` (refund). Erro de API mantém a redemption pendente com erro e é reprocessado no reconcile. Crédito wildcard que falha antes do dispatch é devolvido à fila (`waiting_for_command`).
- **Stop all:** com fila paga ativa, `POST /api/clips/stop` sem `confirm_paid_stop:true` retorna 409 `paid_queue_active`; a UI mostra `ConfirmDialog`. Confirmado, cancela itens ativos, tenta refundar Channel Points e avisa que Bits (Fase 2) não são reembolsáveis; qualquer falha de refund fica registrada para reconcile.
- **Paid loop clip duration:** label exato na tela **Chat commands**, segundos inteiros 1–300, default 10, persistido em `app_settings` (`chat_commands.paid_loop_clip_duration_seconds`), validado no backend. Aplicado somente a clipes em loop em item pago; lido ao iniciar cada item e enviado como `maxDisplayDurationSec`. O browser source mantém o loop até o timer, faz fade-out e só então envia `completed`.
- **Recent activity:** `chat_activity_log` (cap de 500 linhas) registra comandos (played/queued/blocked/failed), rewards recebidos e transições da fila; API `GET /api/chat-commands/activity` e seção **Recent activity** na tela.
- **Queue API:** `GET /api/chat-commands/queue` e `POST /api/chat-commands/queue/:id/cancel` (sessão + CSRF).

## Bits Power-ups (Fase 2)

- Escopos adicionais: `channel:manage:power_ups` e `bits:read` (além dos escopos anteriores). É necessário reconectar a Twitch.
- API Beta de Custom Power-ups: `GET/POST/PATCH/DELETE /helix/bits/custom_power_ups` com `broadcaster_id`, `only_manageable_rewards=false` na listagem; criação/edição usam `title`, `bits`, `is_enabled`, `is_user_input_required:false`.
- Limites: até 50 Power-ups por canal (incluindo desabilitados); título 1–45 único case-insensitive; Bits 10–10.000. Erros 400/403/404 marcam `sync_state` (`error`/`unmanaged`/`missing`) e `last_error`, sem apagar a configuração.
- **Cadastro por comando/mídia:** bloco **Bits Power-up** (Enable, Title, Bits) nos formulários de mídia e diálogos de comando, ao lado do reward Channel Points. Título padrão = título da mídia (≤45), Bits padrão 100. Só habilita com comando existente; remover comando/mídia remove o Power-up.
- **Sync:** criar ao habilitar, atualizar título/Bits/enabled, desabilitar no remoto quando o comando/config está desabilitado, excluir antes de remover comando/mídia. O contador `Bits Power-ups: X/50` usa o total real do canal e avisa Power-ups desconhecidos/não gerenciáveis. Re-sync com Twitch sincroniza rewards Channel Points e Power-ups.
- **Sem reward coringa de Bits** e sem refund: Bits são gastos imediatamente na Twitch; o SMB não chama API de status para Power-ups. Resgates de Bits não entram em **Pending redemptions** (que é exclusiva de Channel Points).
- **EventSub:** `channel.custom_power_up_redemption.add` (versão 1, condition `broadcaster_user_id`) na mesma conexão WebSocket. O evento enfileira um item `currency='bits'` na fila paga por lane, com deduplicação por `redemption_id` (índice único parcial). Comando inexistente/desabilitado não enfileira e registra atividade com aviso de que Bits não são reembolsáveis.
- **Fila/lifecycle:** Power-up específico passa pela fila paga e trava de lane; conclusão é local (sem fulfillment Twitch); falha/timeout/desconexão/Stop all apenas registram falha/cancelamento e histórico, sem refund. `Stop all` avisa que Bits Power-ups não são reembolsáveis.
- **Persistência:** configurações usam `twitch_reward_configs` com `currency='bits'`, `bits` e `cost=bits`; resumo de sync em `app_settings` (`chat_powerups.*`); itens de Bits na `paid_playback_queue` (`currency='bits'`, `redemption_local_id` nulo).
- **API:** `bits_power_up` opcional (`{action:'save',enabled,title,bits}`/`{action:'remove'}`) nas mesmas mutações de comando/mídia; `GET/PUT /api/chat-commands/rewards/settings` retorna também `bits_sync`; `POST /api/chat-commands/rewards/resync` sincroniza ambos.

## Reward icon generator (28/56/112)

- Na tela **Chat commands**, cada comando tem a ação **Reward icon**, que abre o utilitário de geração de ícones vinculados ao comando.
- Fluxo: arrastar/selecionar uma imagem (PNG/JPG/WebP/GIF até 15 MB) → ajustar o quadrado perfeito com arraste e zoom → gerar automaticamente os PNGs **28×28**, **56×56** e **112×112** no cliente → salvar no comando.
- Na primeira abertura de um comando sem ícones vinculados, o utilitário carrega automaticamente a thumbnail do clipe (ou o preview do GIF em cache) como imagem inicial; o usuário pode ajustar o enquadramento ou trocar por outra imagem antes de salvar.
- Os três PNGs ficam em `media/command-icons/command_<id>_<size>.png` e são registrados em `chat_command_icons` (1 conjunto por comando; FK cascade).
- `PUT /api/chat-commands/:id/icons` recebe multipart `icon_28`, `icon_56`, `icon_112`; o backend valida dimensões exatas e formato PNG com `sharp`, limite de 2 MB por arquivo. `GET /api/chat-commands/:id/icons` retorna metadados versionados e os DTOs de comando incluem `icons`; `GET /api/chat-commands/icons/:commandId/:size` serve o PNG (todas as rotas são administrativas, sessão + CSRF).
- Os previews gerados e os ícones vinculados são `<img draggable>`; no `dragstart` o SMB adiciona um `File` PNG ao `DataTransfer` (fallback `text/uri-list`), permitindo arrastar cada tamanho diretamente para o campo correspondente da Twitch. Também há link de download como alternativa.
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
