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

## Validação

```powershell
npm --workspace backend run typecheck
npm --workspace frontend run typecheck
npm run build:backend
npm run build:frontend
node scripts/security-smoke.mjs
node scripts/chat-commands-smoke.mjs
node scripts/channel-points-smoke.mjs
npx tsx scripts/chat-commands-helpers-smoke.ts
```

Os smoke tests usam AppData/banco temporários e playback/transporte falsos; não acessam nem alteram a Twitch real.
