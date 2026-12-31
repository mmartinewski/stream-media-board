Stream Media Board - Setup de acesso LAN via HTTPS local (Caddy + firewall + CA)
===============================================================================

Este pacote prepara o computador que roda o SMB (maquina A / notebook) para
expor a interface administrativa e os overlays por HTTPS na LAN, mantendo o
backend escutando somente em 127.0.0.1:3847.

O que o script faz:
- Detecta (ou usa -HostIp) o IPv4 da rede local.
- Define SMB_ALLOWED_HOSTS no escopo da MAQUINA (Machine), valendo para todos os
  usuarios do Windows (IP:8443 e, opcionalmente, smb.home:8443).
- Copia o Caddy portatil do pacote (caddy.exe) para o perfil do usuario alvo:
  %LOCALAPPDATA%\Programs\Caddy\caddy.exe
  Se o caddy.exe nao estiver junto do zip, baixa a versao portatil do GitHub.
- Gera o Caddyfile com:
    auto_https disable_redirects
    skip_install_trust
    tls internal
    reverse_proxy 127.0.0.1:3847 { flush_interval -1 }
- Cria a tarefa agendada "SMB Caddy" para o usuario original que iniciou o
  script (mesmo quando o UAC eleva com outra conta administradora), iniciando
  no logon desse usuario. Pode ser desativada com -NoScheduledTask.
- Exporta a CA raiz do Caddy para C:\Users\Public\Desktop\smb-caddy-root.crt e
  instala essa CA no store LocalMachine Root deste computador.
- Cria as regras de firewall:
    SMB HTTPS proxy (LAN authorized)  -> libera TCP 8443 para LocalSubnet
    SMB backend direct (block)        -> bloqueia TCP 3847 na LAN
    SMB Vite dev direct (block)       -> bloqueia TCP 5173 na LAN
- Valida o Caddyfile e testa https://<IP>:8443/api/health.

Requisitos:
- Windows 10/11, PowerShell 5.1+.
- Internet no momento do setup (para baixar o Caddy na primeira vez).
- Execute o script pelo seu usuario normal (nao abra um PowerShell elevado de
  outra conta antes); o script pede elevacao via UAC e preserva o usuario
  original para a tarefa do Caddy. Se necessario, use -TargetUser "PC\Usuario".
- SMB instalado no computador (backend em 127.0.0.1:3847, ou ajuste -BackendPort).
- Recomendado: IP fixo configurado na placa de rede antes de rodar.
- O SMB backend precisa estar na porta 3847; quem usa a 8443 e o Caddy.

Como usar:
1. Configure o IP fixo do notebook na placa de rede (ex.: 192.168.1.13).
2. Feche o SMB se ele estiver aberto.
3. Extraia este zip em qualquer pasta.
4. Execute Run-Setup.cmd (duplo clique) ou, no PowerShell como administrador:
     powershell -ExecutionPolicy Bypass -File .\Setup-SmbLan.ps1 -HostIp 192.168.1.13
   Se o IP for omitido, o script tenta detectar o IPv4 da placa com rota padrao.
5. O script exporta smb-caddy-root.crt na Area de Trabalho.
6. Abra o SMB novamente (para herdar SMB_ALLOWED_HOSTS).

Parametros opcionais:
  -HostIp 192.168.1.13          IP fixo do notebook (recomendado informar)
  -Hostname smb.home            Hostname extra aceito (use "" para desativar)
  -BackendPort 3847             Porta local do backend SMB
  -AllowedRemoteAddress LocalSubnet
                                Escopo do firewall para 8443
                                (ex.: "192.168.1.17,192.168.1.20")
  -CaddyVersion 2.11.9          Versao do Caddy baixada
  -CaddyDir C:\caminho          Pasta do Caddy
  -CertExportPath C:\...\crt    Onde exportar o certificado raiz
  -NoScheduledTask              Nao cria a tarefa agendada (inicia so agora)
  -SkipCaTrust                  Nao instala a CA neste computador
  -NoPause                      Nao aguarda Enter ao final

Confiando na CA nos outros dispositivos:
- Windows (computador B/OBS), como administrador:
    certutil -addstore -f Root smb-caddy-root.crt
  Depois feche e reabra o OBS/navegador.
- Android: Configuracoes -> Seguranca -> Criptografia e credenciais ->
  Instalar certificado -> Certificado CA -> escolher smb-caddy-root.crt.
- iPhone/iPad: abrir/instalar o perfil, depois Ajustes -> Geral -> Sobre ->
  Ajustes de Confianca de Certificados -> habilitar confianca total na CA.
- Confira em certlm.msc (Computador Local) ou certmgr.msc (Usuario Atual):
  Autoridades de Certificacao Raiz Confiaveis -> Certificados ->
  "Caddy Local Authority - 2026 ECC Root".

URLs depois do setup:
  Admin/UI:  https://<IP>:8443
  OBS:       https://<IP>:8443/overlay/browser?mode=stage
  OBS verde: https://<IP>:8443/overlay/browser?mode=stage&category=green-screen
  OBS audio: https://<IP>:8443/overlay/browser?mode=audio

Cenario com mesh/outra sub-rede (ex.: notebook em 192.168.100.x e clientes em
192.168.1.x):
- Se o roteador da mesh ja roteia/NATeia para a rede do notebook, os clientes
  da mesh conseguem acessar o notebook pelo IP dele. Teste de um PC da mesh:
    ping 192.168.100.111
    Test-NetConnection 192.168.100.111 -Port 8443
- Nesse caso rode o setup no notebook com o IP dele:
    .\Setup-SmbLan.ps1 -HostIp 192.168.100.111 -AllowedRemoteAddress "LocalSubnet,192.168.1.0/24"
  (LocalSubnet cobre o IP WAN/NAT do roteador da mesh; a sub-rede 192.168.1.0/24
  cobre o caso de roteamento sem NAT. Ajuste conforme a sua rede.)
- Os clientes usam https://192.168.100.111:8443 e confiam na CA exportada.
- Se o notebook iniciar conexoes para a mesh, pode ser necessario roteamento
  adicional/port forwarding; para o SMB como servidor isso nao e necessario.

Manutencao:
- Se o IP do notebook mudar, rode novamente:
    .\Setup-SmbLan.ps1 -HostIp <novo-ip>
  (ou prefira manter IP fixo na placa para nao precisar mudar nada).
- Nao apague %APPDATA%\Caddy (contem a CA/chave) nem
  %APPDATA%\LocalSoundboardServer\database\secrets.key (chave dos segredos).
  Se o Caddy for reinstalado com dados limpos, uma nova CA sera gerada e
  precisara ser reinstalada nos dispositivos.
- O firewall usa LocalSubnet por padrao, entao nao precisa atualizar regra a
  cada mudanca de IP de celulares/tablets na mesma rede.
- Para ver o Caddy: Get-ScheduledTask -TaskName "SMB Caddy"
- Para parar o Caddy manualmente: Stop-ScheduledTask -TaskName "SMB Caddy"
- Para remover as regras: Get-NetFirewallRule -DisplayName "SMB *" | Remove-NetFirewallRule
- Teste local no notebook: https://<IP>:8443/api/health (deve responder ok)
- Teste bloqueio direto: http://<IP>:3847/api/health deve falhar.
