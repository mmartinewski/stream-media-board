## Stream Media Board v0.47.0

### Destaques

- **Segurança local e na LAN:** nova autenticação de administrador único com senha local, sessão por cookie `HttpOnly`/`SameSite=Strict`, CSRF, rate limit e validação de `Host`/`Origin`.
- **Backend restrito a loopback:** o Express agora escuta em `127.0.0.1` por padrão (`SMB_HOST` apenas por env) e o servidor de desenvolvimento Vite também fica em loopback (`VITE_DEV_HOST` opt-in).
- **Proxy HTTPS documentado:** guia completo em `docs/security.md` e exemplo `docs/Caddyfile.example` com Caddy + CA local (ou mkcert), firewall Windows, confiança da CA no OBS/dispositivos e recuperação de senha local.
- **Segredos de integração cifrados:** credenciais Twitch (`client_secret`, access/refresh token, OAuth state, device code) e API key do GIPHY passam a ser gravadas com AES-256-GCM (`enc:v1:`) com migração idempotente e backup do banco.
- **Guia de setup LAN:** `scripts/lan-setup` (e zip em `release/smb-lan-setup.zip`) com comandos manuais para Caddy, `SMB_ALLOWED_HOSTS`, tarefa de logon, CA raiz e regras de firewall.

### Autenticação e sessão

- Primeiro acesso exige criar a senha do administrador (mínimo 8 caracteres, hash `scrypt` com salt).
- Endpoints `/api/auth/session`, `/setup`, `/login`, `/logout` e `/password`; login/setup com limite de 5 tentativas falhas por IP em 5 minutos.
- Sessão com token aleatório de 32 bytes (apenas hash SHA-256 no banco), expiração deslizante de 7 dias e logout que revoga a sessão.
- Tela de setup/login em inglês via i18next (namespace `auth`), guarda de rotas e botão de logout no sidebar/menu mobile.
- Recuperação de senha local por CLI (`npm --workspace backend run reset-password`), que também revoga todas as sessões.

### Proteção da API

- Middleware default-deny em `/api/*`: rotas administrativas exigem sessão; mutações exigem `X-CSRF-Token`.
- Exceções explícitas read-only para overlays/SSE/mídia do OBS, health, login/setup, callback legado do OAuth Twitch e webhooks existentes.
- `Host` fora de `SMB_ALLOWED_HOSTS` e `Origin` inválido em mutações retornam `403`.
- SSE com `Cache-Control: no-cache, no-transform` e `X-Accel-Buffering: no`.
- Corrigida a rota pública `GET /api/stage-categories/by-key/:key` usada pelo overlay de palco do OBS.

### Documentação e operação

- `docs/security.md` com Caddy/mkcert, CA na máquina B/OBS/dispositivos, firewall Windows, OAuth por device auth, reset de senha e fronteira pública.
- `docs/Caddyfile.example` com `auto_https disable_redirects`, `skip_install_trust` e `flush_interval -1`.
- README e documentos de overlay/alertas/AdvSS atualizados para acesso LAN via proxy HTTPS, sem expor `3847`/`5173`.
- Adicionado `scripts/security-smoke.mjs` (`npm run test:security`).

### Upgrade from v0.46.0

- Instale o setup desta versão (ou use **Check for Updates**).
- No primeiro acesso à UI será solicitado criar a senha do administrador local.
- A migração de segredos Twitch/GIPHY para `enc:v1:` é automática e cria um backup `storage.db.pre-secrets-*.bak` antes de alterar o banco. Guarde também o arquivo `secrets.key` gerado em `%APPDATA%\LocalSoundboardServer\database`; sem ele os valores cifrados não podem ser decifrados.
- Para acessar de outros computadores/celulares/tablets, configure o proxy HTTPS local (Caddy/mkcert), `SMB_ALLOWED_HOSTS`, firewall e confie na CA raiz nos dispositivos, conforme `docs/security.md`. O acesso direto pela LAN às portas `3847`/`5173` não é mais exposto.
- Nesta versão ainda não estão incluídos rewards/Power-ups.
