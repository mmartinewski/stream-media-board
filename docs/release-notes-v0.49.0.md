## Stream Media Board v0.49.0

### Destaques

- **Chat commands + Channel Points + Bits Power-ups:** clipes e GIFs agora podem ser vinculados a comandos e rewards de Channel Points e Bits Power-ups gerenciados pelo SMB, com sincronização com a Twitch, fila paga, pendências, histórico e configurações em abas na tela **Chat commands**.
- **Fila paga global:** rewards e Power-ups tocam **um por vez no SMB inteiro**, mesmo entre palcos diferentes (default, green screen etc.), em FIFO global. Enquanto houver item pago na fila, playback manual/alerts são bloqueados; com a fila vazia, o playback manual continua livre para interromper clipes manuais.
- **Rewards completos no SMB:** novo bloco **Channel Points reward** com descrição (prompt), texto obrigatório do viewer, cor de fundo com paleta de 18 presets, skip reward requests queue, cooldown global (minutos) e limites por stream e por usuário por stream.
- **Utilitário Reward icon:** gera os três PNGs da Twitch (28×28, 56×56, 112×112) a partir de uma imagem arrastada, com crop quadrado/zoom, thumbnail do clipe como imagem inicial, cantos arredondados transparentes, compressão automática para caber no limite de 25 KB da Twitch e arraste direto para os campos de ícone do painel da Twitch.
- **Abas na tela Chat commands:** **Commands**, **Pending redemptions**, **Recent activity** e **Settings**, reduzindo a poluição visual e mantendo o estado da aba na URL (`?tab=`).

### Channel Points e Bits Power-ups

- Rewards específicos por comando e Bits Power-ups sincronizam criação/edição/desabilitação/exclusão com a API Helix, respeitando os limites de 50 rewards e 50 Power-ups do canal.
- Novos campos de reward: `description`/`prompt` (até 200), `background_color` (`#RRGGBB`, vazio preserva a cor atual da Twitch), `is_user_input_required`, `should_redemptions_skip_request_queue`, cooldown global (1–604.800 s) e limites por stream/usuário (1–1.000.000).
- Resgates `UNFULFILLED` e `FULFILLED` (auto-fulfilled) entram na fila paga; fulfillment/cancelamento/reembolso só ocorre após os ACKs do browser source, com watchdog e reconciliação.
- Bits Power-ups entram na mesma fila global; conclusão é local e não há refund/API de status de Power-up.
- Configurável **Paid loop clip duration** (1–300 s) para loops pagos, mantendo loops manuais livres.

### Ícones de reward e Twitch

- Ícones vinculados ao comando ficam em `media/command-icons` e são servidos de forma autenticada; o diálogo aceita arrastar uma nova imagem em qualquer ponto.
- Cantos arredondados: 8 px em 112×112, 4 px em 56×56 e 2 px em 28×28; saída sempre PNG com alpha.
- Compressão automática no cliente quando necessário para ficar abaixo do limite de 25 KB da Twitch (alvo seguro de 20 KB), com quantização progressiva de RGB preservando a transparência; o preview mostra o tamanho em KB.
- O backend valida formato PNG, dimensões exatas e limite de 25 KB por arquivo.

### Correções e ajustes de UX

- Playback livre por comandos no chat foi **desativado** por regra de negócio: `channel.chat.message` não é mais assinado/processado, comandos não tocam mídia sem reward/Power-up e `user:read:chat` deixou de ser escopo obrigatório. Copy Markdown e a seção Wildcard ficaram ocultos até a futura feature de clipe coringa.
- Modal de edição de comando agora rola apenas a área de conteúdo, mantendo título e botões sempre visíveis.
- Toast de sucesso ao atualizar **Pending redemptions** foi removido; erros continuam gerando toast.
- Corrigido o contrato de payload dos novos campos de reward (snake_case no frontend/backend, com aliases camelCase aceitos para bundles em cache), garantindo que cor de fundo, descrição, cooldown e limites persistam e sejam aplicados na Twitch.
- Corrigidos resgates entregues pela Twitch como `FULFILLED`, compatibilidade com bancos legados (`chat_commands.media_source`) e sincronização do listener apenas para eventos de redemptions/Power-ups.

### Upgrade from v0.48.0

- Instale o setup desta versão (ou use **Check for Updates**).
- As migrações de banco são automáticas e idempotentes: criam/atualizam tabelas de rewards, fila paga, ícones de comando, histórico e novas colunas de configuração de rewards; filas antigas com múltiplos itens `playing` por lane são reconciliadas para a fila global.
- Se a conta Twitch ainda não tiver os escopos de Channel Points/Power-ups, reconecte pelo SMB. `user:read:chat` não é mais necessário para o fluxo atual.
- Ícones de reward já salvos permanecem como estão; regenere e salve pelo utilitário **Reward icon** para obter os novos PNGs com cantos arredondados e compressão abaixo do limite da Twitch.
- Guarde `%APPDATA%\LocalSoundboardServer\database\secrets.key` e o banco.
