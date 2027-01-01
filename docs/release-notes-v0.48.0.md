## Stream Media Board v0.48.0

### Destaques

- **Página Settings → LAN / HTTPS:** nova tela de ajuda dentro do SMB com status da conexão, URLs prontas para copiar (admin, OBS stage, green screen, audio, alerts, cue e Content panels), thumbprint/download da CA atual, passos para Windows/Android/iOS e troubleshooting (502, 403, certificado, porta em uso, clipe que não toca).
- **Setup de LAN mais simples e estável:** o zip `smb-lan-setup.zip` traz `Setup-SmbLan.ps1`, `Instalar-Certificado.cmd` e `caddy.exe`. O script valida o IP fixo antes de começar, guarda o Caddy/CA em caminho fixo (`C:\\ProgramData\\StreamMediaBoard\\Caddy`), configura `SMB_ALLOWED_HOSTS` em escopo de máquina, firewall (`LocalSubnet` + sub-rede de clientes), tarefa do Caddy para o usuário normal, instala a CA no notebook e gera `SMB-LAN-INFO.txt` com o resumo.
- **CA estável:** os dados/CA do Caddy ficam em `C:\\ProgramData\\StreamMediaBoard\\Caddy\\data`; rodar o setup novamente ou com outro usuário não gera uma CA diferente. O certificado é copiado para a pasta do script, Área de Trabalho Pública e `ProgramData`.

### Página de ajuda LAN

- Nova rota autenticada `GET /api/lan/status` retornando IPs LAN, `SMB_ALLOWED_HOSTS`, dados da CA (subject, thumbprint, validade, caminho) e Content panels.
- Nova rota autenticada `GET /api/lan/ca.crt` para baixar o `smb-caddy-root.crt` atual.
- Página `/settings/lan` no menu **Overlays → LAN / HTTPS**, com textos em inglês via i18next (namespace `lanHelp`).

### Setup LAN e documentação

- `Instalar-Certificado.cmd` para clientes Windows: instala o `smb-caddy-root.crt` que estiver ao lado como CA raiz confiável.
- Script atualizado com saída formatada, validação de pré-requisitos, fallback de atalho na Startup, checagem de HTTPS/Host (200/403/502) e diagnóstico claro.
- Guia curto no `README.txt` do zip; `docs/security.md`, `docs/Caddyfile.example` e `docs/i18n.md` atualizados para o fluxo simplificado usando somente IP.
- Smoke test de segurança ampliado para cobrir as rotas `/api/lan/*`.

### Upgrade from v0.47.0

- Instale o setup desta versão (ou use **Check for Updates**).
- A migração de banco/segredos não muda nesta versão.
- No notebook, rode o `Setup-SmbLan.ps1` atualizado (com o SMB fechado e o IP fixo já configurado). Como a CA passa a ficar no caminho fixo `C:\\ProgramData\\StreamMediaBoard\\Caddy\\data`, pode ser gerada uma CA nova nesta primeira execução; copie o `smb-caddy-root.crt` atualizado para os clientes (Windows: `Instalar-Certificado.cmd`) e reinicie OBS/Chrome. Depois disso a CA não muda mais entre execuções.
- Guarde `%APPDATA%\\LocalSoundboardServer\\database\\secrets.key` e o banco.
