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

## Validação

```powershell
npm --workspace backend run typecheck
npm --workspace frontend run typecheck
npm run build:backend
npm run build:frontend
node scripts/security-smoke.mjs
node scripts/chat-commands-smoke.mjs
npx tsx scripts/chat-commands-helpers-smoke.ts
```

Os smoke tests usam AppData/banco temporários e playback/transporte falsos; não acessam nem alteram a Twitch real.
