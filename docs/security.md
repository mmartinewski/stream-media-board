# Segurança local e acesso pela LAN

Este documento descreve o bloco de segurança do Stream Media Board para o cenário de uso em LAN:

- O SMB roda na **máquina A** (PC de transmissão).
- O OBS/Streamer.bot roda na **máquina B** (outro PC da LAN) e acessa overlays e mídia via HTTPS pelo proxy local da máquina A.
- A UI administrativa é acessada em `http://127.0.0.1:3847` (ou `http://localhost:3847`) na máquina A, ou via proxy HTTPS na LAN.
- **Não** há exposição para internet, port forwarding, túnel externo ou Tailscale.

> Este bloco cobre autenticação local, sessão/cookie, CSRF, validação de `Host`/`Origin`, rate limit, bind restrito e cifragem dos segredos de integração. Chat commands, Channel Points, fila paga e Bits Power-ups reutilizam a mesma sessão + CSRF; playback livre pelo chat está desativado.

## 1. Bind restrito (backend e Vite)

- O backend escuta **`127.0.0.1`** por padrão (`SMB_HOST`, default `127.0.0.1`). Alterar `SMB_HOST` é uma decisão explícita e não recomendada; o acesso remoto deve passar pelo proxy HTTPS.
- O Vite de desenvolvimento escuta **`127.0.0.1`** por padrão. Para expor o dev server conscientemente, use `VITE_DEV_HOST` (por exemplo, `VITE_DEV_HOST=0.0.0.0`) — nunca deixe `host: true` fixo no repositório.
- Portas padrão: backend `3847`, Vite `5173`, proxy HTTPS `8443`.
- Resultado esperado:
  - `http://127.0.0.1:3847` e `http://localhost:3847` funcionam na máquina A.
  - `http://<IP-da-máquina-A>:3847` e `http://<IP-da-máquina-A>:5173` **falham** (connection refused/bloqueado).
  - `https://smb.home:8443` funciona a partir da máquina B e dispositivos admin autorizados.

Verifique o bind na máquina A:

```powershell
Get-NetTCPConnection -LocalPort 3847 -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess
# Deve mostrar LocalAddress 127.0.0.1
```

## 2. Proxy HTTPS local (Caddy + CA local/mkcert)

O certificado é gratuito e local. Escolha **uma** das opções:

### Opção A — `tls internal` do Caddy (recomendado)

1. Instale o `caddy.exe` na máquina A.
2. Use o exemplo [`docs/Caddyfile.example`](Caddyfile.example) (ou copie o bloco abaixo para o seu `Caddyfile`), ajustando o hostname/IP da máquina A:

```caddyfile
{
    auto_https disable_redirects
    skip_install_trust
}

smb.home:8443, 192.168.1.13:8443 {
    tls internal

    reverse_proxy 127.0.0.1:3847 {
        # SSE (browser source, alertas, painéis de conteúdo): sem buffering.
        flush_interval -1
    }
}
```

3. Rode o Caddy na máquina A (por exemplo, `caddy run --config Caddyfile` ou como serviço/tarefa agendada no boot).
4. Exporte a CA raiz gerada pelo Caddy (`%APPDATA%\Caddy\pki\authorities\local\root.crt`) e instale-a **manualmente** na máquina A (opcional para uso local), na **máquina B** e nos dispositivos admin:
   ```powershell
   certutil -addstore -f Root smb-caddy-root.crt
   ```
   No Windows, `certmgr.msc` mostra o store do usuário atual; se instalou como administrador, confira em `certlm.msc`. O certificado aparece como `Caddy Local Authority - 2026 ECC Root`.
5. Evite rodar `caddy trust` se o ambiente tiver `keytool`/Java problemático; a instalação manual do certificado acima é suficiente e deixa a porta 80 fechada.

O Caddy preserva o cabeçalho `Host` (`smb.home:8443` ou `192.168.1.13:8443`) ao encaminhar para o backend. Por isso, configure `SMB_ALLOWED_HOSTS` na máquina A com os mesmos nomes/IPs (veja a seção 4).

> No Windows, o `tls internal` do Caddy pode tentar instalar a CA automaticamente ao iniciar. Com `skip_install_trust` no bloco global, essa tentativa é desativada e o certificado é instalado manualmente conforme o passo 4.

### Opção B — `mkcert`

Na máquina A:

```powershell
mkcert -install
mkcert smb.home 192.168.1.13 localhost 127.0.0.1
```

Isso gera `smb.home+3.pem` e `smb.home+3-key.pem`. Aponte o Caddyfile para esses arquivos:

```caddyfile
smb.home:8443, 192.168.1.13:8443 {
    tls C:\certs\smb.home+3.pem C:\certs\smb.home+3-key.pem

    reverse_proxy 127.0.0.1:3847 {
        flush_interval -1
    }
}
```

Instale o `rootCA.pem` gerado pelo mkcert (`mkcert -CAROOT`) na máquina B e nos dispositivos admin, como CA raiz confiável.

### Confiar na CA na máquina B (Windows / CEF do OBS)

No Windows, o Chromium/CEF do OBS usa a store de certificados do Windows. Copie o certificado raiz para a máquina B e instale como Administrador:

```powershell
# Exemplo com o root.crt exportado do Caddy (ou rootCA.pem do mkcert)
certutil -addstore -f Root root.crt
```

Ou, para o usuário atual:

```powershell
certutil -user -addstore Root root.crt
```

Depois **reinicie o OBS**. Em dispositivos admin (celular/outro PC), instale a mesma CA raiz nas configurações de certificados/segurança do sistema ou navegador.

Valide o TLS na máquina B antes de configurar o OBS:

```powershell
curl.exe https://smb.home:8443/api/health
```

Se o OBS ainda recusar o certificado, confira se o certificado possui SAN para o nome/IP usado (inclusive quando usar IP) e se ele foi emitido pela CA instalada. Evite desabilitar a verificação de TLS no OBS.

## 3. Firewall do Windows na máquina A

As regras abaixo liberam **apenas a porta do proxy** para a máquina B e dispositivos admin, e bloqueiam acesso direto às portas internas do SMB/Vite. Execute em PowerShell **como Administrador** na máquina A (ajuste os IPs):

```powershell
# Libera o proxy HTTPS somente para a máquina B e dispositivos admin
New-NetFirewallRule `
  -DisplayName "SMB HTTPS proxy (LAN authorized)" `
  -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow `
  -RemoteAddress 192.168.1.50,192.168.1.20

# Bloqueia explicitamente acesso direto ao backend e ao Vite
New-NetFirewallRule `
  -DisplayName "SMB backend direct (block)" `
  -Direction Inbound -Protocol TCP -LocalPort 3847 -Action Block

New-NetFirewallRule `
  -DisplayName "SMB Vite dev direct (block)" `
  -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Block
```

Observações:

- O bind em `127.0.0.1` já impede conexões diretas pela LAN; as regras de bloqueio são defesa em profundidade.
- Não crie regra de entrada para `3847` ou `5173`; não faça **port forwarding** no roteador; **não use Tailscale**.
- Se a rede mudar, atualize `RemoteAddress` com os IPs autorizados.
- No backend, os eventos SSE enviam `Cache-Control: no-cache, no-transform` e `X-Accel-Buffering: no`; no Caddy, `flush_interval -1` evita buffering.

## 4. Host e Origin permitidos

Toda requisição passa por validação de `Host` (proteção contra DNS rebinding) e, em métodos mutantes (`POST`/`PUT`/`PATCH`/`DELETE`), validação de `Origin` quando o cabeçalho está presente.

Variáveis de ambiente na máquina A:

| Variável | Default | Uso |
| --- | --- | --- |
| `SMB_HOST` | `127.0.0.1` | Endereço de bind do backend. Mantenha o default. |
| `SMB_ALLOWED_HOSTS` | `localhost`, `127.0.0.1`, `[::1]` | Lista separada por vírgula, somada aos defaults. Ex.: `smb.home:8443,192.168.1.13:8443`. |
| `SMB_ALLOWED_ORIGINS` | vazio | Origens exatas extras, separadas por vírgula, se necessário. |
| `SMB_COOKIE_SECURE` | automático (`req.secure` via Caddy) | `1`/`0` para forçar cookie `Secure`. Normalmente não precisa. |

Exemplo persistente no Windows (novo terminal/app após aplicar):

```powershell
setx SMB_ALLOWED_HOSTS "smb.home:8443,192.168.1.13:8443"
```

Com `SMB_ALLOWED_HOSTS` acima, o backend aceita `Host: smb.home:8443` vindo do Caddy e o navegador na máquina B envia `Origin: https://smb.home:8443` nas mutações. Requisições com `Host` desconhecido ou `Origin` inválido recebem **403**. Não há CORS amplo nem `Access-Control-Allow-Origin: *`.

## 5. Autenticação local, sessão e CSRF

- Administrador único (sem multiusuário/roles).
- Primeiro acesso sem senha configurada mostra a tela de **setup** para criar a senha (mínimo 8 caracteres).
- Senha armazenada com **scrypt** + salt aleatório; nunca é retornada nem logada.
- Sessão:
  - token aleatório de 32 bytes; apenas o hash SHA-256 fica em `app_sessions`;
  - cookie `smb_session` com `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` quando HTTPS;
  - TTL deslizante de 7 dias, logout revoga a sessão.
- Rate limit em memória por IP: 5 tentativas falhas em 5 minutos para login/setup; depois disso, HTTP 429 com mensagem genérica.
- Endpoints: `GET /api/auth/session`, `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/auth/logout` e `POST /api/auth/password` (autenticado, troca a senha e revoga as demais sessões).
- Middleware **default-deny** em `/api/*`: todas as rotas administrativas e mutantes exigem sessão; mutações exigem `X-CSRF-Token` igual ao token da sessão. `Origin` e `Host` são validados antes.
- Exceções de CSRF: login, setup, callback legado do OAuth Twitch e webhooks externos. O logout, quando há sessão, também valida CSRF.
- Auditoria local básica em `security_audit_log` para setup, login falho/sucesso, logout, troca/redefinição de senha (sem segredos).

### Fronteira pública (OBS / browser source / webhooks)

Estas rotas ficam **sem login** nesta fase, porque o OBS/Streamer.bot não têm sessão administrativa; a proteção é o firewall da LAN + proxy HTTPS:

- Overlays e SSE: `/overlay/*` (frontend estático), `GET /api/browser-source/events`, `GET /api/stage-categories/by-key/:key`, `GET /api/alerts/events`, `GET /api/content-panels/by-key/:key`, `GET /api/content-panels/:key/events`.
- Mídia read-only usada por overlays: `GET /api/browser-source/media/:filename`, `GET /api/clips/:id/audio`, `GET /api/clips/:id/video`, `GET /api/thumbnails/*`, `GET /api/category-thumbnails/*`, `GET /api/media-search/cache/:provider/:id/media|preview`, `GET /api/content-items/:id/background`, `GET /api/content-fonts/:slug/font.css`, `GET /api/content-fonts/:slug/:filename`, `GET /api/todo-lists/thumbnails/:entityId`, `GET /api/todo-lists/:id/background`, `GET /api/cue`, `GET /api/cue/sound`.
- Saúde local: `GET /api/health`.
- Autenticação: `GET /api/auth/session`, `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/auth/logout`.
- Webhooks externos existentes: `POST /api/webhooks/twitch/events` e `POST /api/webhooks/streamerbot/events` continuam respondendo sem login. Eles ficam fora da autenticação nesta fase; melhoria futura: segredo/token por integração. As rotas de debug/leitura de webhooks são administrativas.
- Acknowledge de playback pago (Fase 1C): `POST /api/browser-source/playback/:token/started|completed|failed`. É público **somente** com token hexadecimal de 64 caracteres gerado por item da fila (`playbackToken`, 32 bytes aleatórios). Tokens desconhecidos retornam 404; fase inválida ou formato inválido não é allowlisted. A rota só altera o lifecycle do item correspondente (ack/falha e fulfillment/cancelamento da redemption vinculada), não expõe dados e não permite mutações administrativas. Tokens nunca são logados.
- WebSocket AdvSS `/ws/advss` continua fora do login (clientes recebem mensagens; o envio `POST /api/advss/send` é administrativo). Restrinja-o pela LAN/firewall.
- **Nunca** há mutação administrativa pública: qualquer `POST`/`PUT`/`PATCH`/`DELETE` fora das exceções acima exige sessão + CSRF.
- As Fases 1A/1B/1C/2 de chat commands, Channel Points, fila paga e Bits Power-ups não adicionam outras rotas públicas além do ack por token descrito acima: `/api/chat-commands*` (incluindo status, media-options, rewards/settings, resync, redemptions, queue, activity e icons) exige sessão e, em mutações, CSRF. Os PNGs de ícones de reward (`GET /api/chat-commands/icons/:commandId/:size`) também são administrativos; o drag para a Twitch usa um `File` criado no navegador a partir de um blob autenticado, sem tornar a rota pública. A sincronização com a Twitch é feita por chamadas Helix de saída e EventSub WebSocket; não há webhook de rewards.

## 6. OAuth Twitch e recuperação de senha

- Use **device auth** na UI (Twitch presets/Chat commands) para conectar a conta Twitch; funciona pela UI administrativa via proxy HTTPS.
- Escopos obrigatórios atuais: `channel:manage:broadcast`, `channel:read:redemptions`, `channel:manage:redemptions`, `channel:manage:power_ups` e `bits:read`. `user:read:chat` não é exigido enquanto o playback livre pelo chat está desativado. O status retorna apenas `granted_scopes`, `required_scopes` e `missing_required_scopes` (nunca tokens). Conexões antigas sem escopos registrados aparecem como incompletas e pedem reconexão.
- O listener usa **EventSub WebSocket de saída** para a Twitch (`channel.channel_points_custom_reward_redemption.add` e `channel.custom_power_up_redemption.add`), sem criar rota pública, webhook ou endpoint de entrada para esses eventos. `channel.chat.message` não é assinado nem processado: mensagens de chat não tocam mídia, não enfileiram e não consomem crédito wildcard. O processamento acontece em memória.
- A sincronização de Custom Power-ups usa Helix de saída (`/helix/bits/custom_power_ups`); nenhum segredo adicional é armazenado.
- O callback `GET /api/integrations/twitch/callback` continua existindo em `http://localhost:3847/...` apenas para uso local/legado. O Redirect URL cadastrado no Twitch Developer Console continua sendo `http://localhost:3847/api/integrations/twitch/callback` (ou a porta configurada).
- Recuperação de senha: não há e-mail/serviço externo. O reset é **local na máquina A**, exigindo acesso ao terminal/filesystem:

```powershell
# No repositório (dev):
npm --workspace backend run reset-password

# Ou usando o backend compilado:
npm run build:backend
node backend/dist/cli/resetPassword.js

# Alternativa não interativa (cuidado: fica no histórico/ambiente):
$env:SMB_RESET_PASSWORD = "nova-senha-forte"
node backend/dist/cli/resetPassword.js
Remove-Item Env:SMB_RESET_PASSWORD
```

O comando atualiza o hash scrypt, revoga **todas** as sessões e registra `password_reset_cli` na auditoria. No app instalado, execute o script equivalente com o `node.exe` empacotado apontando para o `backend/dist/cli/resetPassword.js` da instalação (ou rode a partir do repositório com o mesmo `APPDATA` do usuário que executa o SMB). Nunca compartilhe a senha em prompts/logs.

## 7. Setup LAN no Windows (script + zip + página de ajuda)

O pacote [`scripts/lan-setup`](../scripts/lan-setup) contém `Setup-SmbLan.ps1`, `Run-Setup.cmd`, `Instalar-Certificado.cmd` (cliente Windows), `Caddyfile.example.txt`, `README.txt` e, no zip gerado localmente (`release/smb-lan-setup.zip`), também `caddy.exe`. O script é não assinado e mexe em firewall/tarefa/certificado; alguns antivírus podem sinalizá-lo como falso positivo — adicione exclusão para a pasta extraída antes de executar (ou use os comandos manuais do guia).

Fluxo padrão (somente IP, sem hostname):

```powershell
# No notebook, pelo usuario normal (nao abrir PowerShell como administrador)
powershell -ExecutionPolicy Bypass -File .\Setup-SmbLan.ps1 -HostIp 192.168.100.111 -ClientSubnet 192.168.1.0/24
```

O script:
- valida que o IP fixo já está atribuído à placa (não altera o IP automaticamente) e que as portas `3847`/`8443` estão livres;
- usa o `caddy.exe` do pacote em `C:\ProgramData\StreamMediaBoard\Caddy` e guarda a CA/dados em `C:\ProgramData\StreamMediaBoard\Caddy\data` (caminho fixo: a CA não muda entre execuções/usuários);
- gera o `Caddyfile` com `auto_https disable_redirects`, `skip_install_trust`, `storage file_system`, `tls internal`, proxy `127.0.0.1:3847` e `flush_interval -1`;
- configura `SMB_ALLOWED_HOSTS` em escopo de máquina (`setx /M`);
- cria a tarefa `SMB Caddy` para o usuário normal (fallback: atalho na pasta Startup);
- configura o firewall (`8443` para `LocalSubnet` + `-ClientSubnet`; bloqueia `3847`/`5173`);
- copia `smb-caddy-root.crt` para a pasta do script, Área de Trabalho Pública e `C:\ProgramData\StreamMediaBoard`, instala no `LocalMachine Root` e valida HTTPS/Host;
- gera `SMB-LAN-INFO.txt` e imprime o resumo com URLs e thumbprint da CA.

Nos clientes Windows/OBS, copie `smb-caddy-root.crt` junto do `Instalar-Certificado.cmd` e execute como administrador (ou `certutil -addstore -f Root .\smb-caddy-root.crt`), depois feche/reabra OBS/navegador. Em Android/iOS, instale o mesmo arquivo como CA raiz confiável.

A página **Settings → LAN / HTTPS** (`/settings/lan`, autenticada) mostra status, URLs para copiar, thumbprint/download da CA (`GET /api/lan/ca.crt`), passos resumidos e troubleshooting (`GET /api/lan/status`). O backend lê a CA de `SMB_LAN_CA_FILE` (opcional) ou `C:\ProgramData\StreamMediaBoard\smb-caddy-root.crt`.

## 8. Segredos das integrações (Twitch/GIPHY)

- O `secretStore` cifra segredos com **AES-256-GCM** e guarda a chave mestra em `%APPDATA%\LocalSoundboardServer\database\secrets.key` (fallback local documentado). A pasta `%APPDATA%` é restrita ao perfil do usuário no Windows; no POSIX o arquivo é criado com permissão `0600`. Não gravamos texto puro no banco nem em logs.
- O fallback de arquivo de chave é intencional: o helper DPAPI via PowerShell foi evitado porque alguns antivírus/EDR sinalizam um processo Node abrindo PowerShell com código DPAPI como comportamento suspeito (falso positivo observado em teste). Se quiser DPAPI futuramente, prefira uma biblioteca nativa/assinada em vez de spawnar PowerShell.
- Valores cifrados usam o prefixo `enc:v1:` em `app_settings`: `client_secret`, `access_token`, `refresh_token`, `oauth_state`, `device_code` do Twitch e `api_key` do GIPHY.
- Na inicialização, segredos legados em texto puro são migrados de forma idempotente, com backup prévio `storage.db.pre-secrets-<timestamp>.bak` na pasta do banco (o backup deve receber a mesma proteção de ACL da pasta `%APPDATA%`).
- APIs de status retornam apenas flags (`client_id_configured`, `connected`, `granted_scopes`, `giphy_api_key_configured` etc.); tokens e segredos não são retornados nem logados. A reconexão/refresh do Twitch continua usando os valores decifrados internamente.

## 9. Checklist rápido de validação

```powershell
npm --workspace backend run typecheck
npm --workspace frontend run typecheck
npm run build

# Smoke test automatizado (usa AppData temporário e banco temporário; não toca dados reais)
node scripts/security-smoke.mjs
node scripts/chat-commands-smoke.mjs
node scripts/channel-points-smoke.mjs
node scripts/paid-queue-smoke.mjs
node scripts/bits-powerups-smoke.mjs
node scripts/reward-icons-smoke.mjs
```

Em execução local:

1. `GET /api/auth/session` retorna `{ configured: false, authenticated: false }` na primeira vez.
2. `POST /api/auth/setup` cria a senha e a sessão; depois `GET /api/clips` sem cookie retorna `401`.
3. Com cookie, `PUT /api/settings` sem `X-CSRF-Token` retorna `403`; com CSRF retorna `200`.
4. `Host` ou `Origin` inválidos retornam `403`.
5. Overlay/SSE/mídia e webhooks continuam respondendo sem cookie via proxy HTTPS; mutações não autenticadas não.
6. `storage.db` não contém `client_secret`/tokens em texto puro (`SELECT key, substr(value,1,8) FROM app_settings ...` mostra `enc:v1:`).

Testes que alterem dados locais devem usar registros temporários e limpar tudo ao final; nunca use o banco de produção como descartável.
