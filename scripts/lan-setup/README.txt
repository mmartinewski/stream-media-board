Stream Media Board - Setup de HTTPS na LAN (script + guia manual)
=================================================================

ATENCAO (antivirus): o script Setup-SmbLan.ps1 e um script PowerShell sem
assinatura que configura firewall, tarefa agendada e certificado. Alguns
antivirus (Kaspersky, por exemplo) podem sinaliza-lo como falso positivo,
especialmente por ele ser executado elevado. Se isso acontecer, adicione uma
exclusao para a pasta onde o zip foi extraido (ex.: ...\setup smb\smb-lan-setup)
no antivirus antes de rodar. O codigo e aberto e esta no repositorio em
scripts/lan-setup/Setup-SmbLan.ps1. Se preferir nao usar o script, ignore esta
primeira parte e siga o guia manual nas secoes seguintes.

USO RAPIDO DO SCRIPT (no notebook):
1. Feche o SMB.
2. Extraia o zip (ele ja inclui caddy.exe, entao nao precisa baixar nada).
3. Rode pelo seu usuario normal (nao abra PowerShell elevado de outra conta):
     powershell -ExecutionPolicy Bypass -File .\Setup-SmbLan.ps1 -HostIp 192.168.100.111 -AllowedRemoteAddress "LocalSubnet,192.168.1.0/24"
   (ou clique com botao direito em Run-Setup.cmd e escolha Executar como
   administrador; o UAC pode pedir a senha de outra conta admin)
4. O script:
   - copia o caddy.exe do pacote para %LOCALAPPDATA%\Programs\Caddy do seu usuario;
   - gera o Caddyfile;
   - cria a tarefa "SMB Caddy" para o SEU usuario normal (o usuario original
     que iniciou o script, mesmo que o UAC eleve com outra conta);
   - define SMB_ALLOWED_HOSTS no escopo da maquina (vale para todos os usuarios);
   - exporta a CA para C:\Users\Public\Desktop\smb-caddy-root.crt e instala no
     LocalMachine Root;
   - cria as regras de firewall (8443 para LocalSubnet/192.168.1.0/24 e bloqueia
     3847/5173);
   - valida https://<IP>:8443/api/health.
5. Abra o SMB novamente.
6. Copie smb-caddy-root.crt para o computador B/celulares/tablets e confie nele.
   Importante: se o Caddy gerar uma CA nova neste notebook, use ESTE certificado
   novo nos dispositivos (confira o thumbprint mostrado pelo script).

Parametros opcionais do script:
  -HostIp 192.168.100.111
  -Hostname smb.home              (use "" para desativar o hostname extra)
  -BackendPort 3847               (o SMB backend fica em 3847; Caddy em 8443)
  -AllowedRemoteAddress "LocalSubnet,192.168.1.0/24"
  -TargetUser "$env:USERDOMAIN\$env:USERNAME"   (opcional; so use o valor real, nunca o texto NOME-DO-PC)
  -NoScheduledTask                (nao cria tarefa; inicia o Caddy manualmente)
  -SkipCaTrust                    (nao instala a CA neste computador)
  -NoPause

--------------------------------------------------------------------------------

GUIA MANUAL (alternativa, sem executar o .ps1)
Rode os comandos manualmente no notebook (maquina A), em um PowerShell como
Administrador, quando indicado.

Visao geral:
- SMB backend escuta em 127.0.0.1:3847 (NAO mude para 8443).
- Caddy escuta em 0.0.0.0:8443 e faz proxy HTTPS para 127.0.0.1:3847.
- Clientes na LAN/mesh acessam https://<IP-do-notebook>:8443 e confiam na CA
  raiz gerada pelo Caddy.

1) IP fixo e SMB
----------------
- Fixe o IPv4 na placa de rede do notebook (ex.: 192.168.100.111 /24,
  gateway 192.168.100.254).
- Instale a versao nova do SMB e feche-o enquanto configura o Caddy.
- Garanta que o SMB use a porta padrao 3847 (se existir config\config.json,
  use "port": 3847 ou remova a linha).

2) Caddy
--------
- Baixe o Caddy para Windows em https://caddyserver.com/download (ou
  https://github.com/caddyserver/caddy/releases; arquivo
  caddy_<versao>_windows_amd64.zip) e extraia para:
    %LOCALAPPDATA%\Programs\Caddy\
  Deve existir caddy.exe nessa pasta.
  Alternativa: instale via winget (CaddyServer.Caddy) e aponte os caminhos
  abaixo para o caddy.exe instalado.

- Crie o arquivo %LOCALAPPDATA%\Programs\Caddy\Caddyfile com o conteudo abaixo
  (ajuste IP/hostname e porta do backend se necessario):

  {
      auto_https disable_redirects
      skip_install_trust
  }

  192.168.100.111:8443, smb.home:8443 {
      tls internal

      reverse_proxy 127.0.0.1:3847 {
          flush_interval -1
      }
  }

- Valide (PowerShell normal ou admin):
    & "$env:LOCALAPPDATA\Programs\Caddy\caddy.exe" validate --config "$env:LOCALAPPDATA\Programs\Caddy\Caddyfile" --adapter caddyfile

- Teste manualmente antes de criar a inicializacao automatica:
    & "$env:LOCALAPPDATA\Programs\Caddy\caddy.exe" run --config "$env:LOCALAPPDATA\Programs\Caddy\Caddyfile" --adapter caddyfile
  (Ctrl+C para parar depois de testar; deve mostrar "server running" na 8443.)

3) Inicio automatico do Caddy (no logon do SEU usuario)
-------------------------------------------------------
No notebook o SMB roda no seu usuario normal (ex.: PC\Marcos Pessoal), mesmo
que o UAC peca a senha de outra conta admin (ex.: PC\mmart). Registre a tarefa
para o usuario normal (troque o usuario abaixo pelo seu):

  $taskUser = "NOME-DO-PC\SeuUsuario"
  $caddyDir = "$env:LOCALAPPDATA\Programs\Caddy"
  $action = New-ScheduledTaskAction -Execute "$caddyDir\caddy.exe" -Argument "run --config `"$caddyDir\Caddyfile`" --adapter caddyfile" -WorkingDirectory $caddyDir
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $taskUser
  $principal = New-ScheduledTaskPrincipal -UserId $taskUser -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  Register-ScheduledTask -TaskName "SMB Caddy" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force
  Start-ScheduledTask -TaskName "SMB Caddy"

- Confira: Get-ScheduledTask -TaskName "SMB Caddy"; Get-NetTCPConnection -LocalPort 8443 -State Listen
- Alternativa simples: crie um atalho de caddy.exe com esses argumentos na
  pasta shell:startup do seu usuario (sem privilegios de admin).

4) SMB_ALLOWED_HOSTS (variavel de ambiente da maquina)
------------------------------------------------------
Em PowerShell como Administrador:

  setx SMB_ALLOWED_HOSTS "192.168.100.111:8443,smb.home:8443" /M

Feche e abra o SMB depois (ou faca logoff/logon) para ele herdar o valor.

5) Firewall do Windows (PowerShell como Administrador)
-----------------------------------------------------
  Get-NetFirewallRule -DisplayName "SMB *" -ErrorAction SilentlyContinue | Remove-NetFirewallRule

  New-NetFirewallRule -DisplayName "SMB HTTPS proxy (LAN authorized)" `
    -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow `
    -RemoteAddress LocalSubnet,192.168.1.0/24 -Profile Any

  New-NetFirewallRule -DisplayName "SMB backend direct (block)" `
    -Direction Inbound -Protocol TCP -LocalPort 3847 -Action Block `
    -RemoteAddress Any -Profile Any

  New-NetFirewallRule -DisplayName "SMB Vite dev direct (block)" `
    -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Block `
    -RemoteAddress Any -Profile Any

Notas:
- LocalSubnet cobre clientes NATeados pelo roteador da mesh (fonte 192.168.100.x);
  192.168.1.0/24 cobre roteamento sem NAT. Ajuste conforme sua rede.
- Se quiser restringir, troque por IPs fixos: -RemoteAddress "192.168.1.17,192.168.1.20"

6) Exportar e confiar na CA raiz do Caddy
-----------------------------------------
No notebook (PowerShell como Administrador), depois do Caddy ter iniciado ao
menos uma vez:

  $rootCert = Join-Path $env:APPDATA "Caddy\pki\authorities\local\root.crt"
  # Se o Caddy estiver rodando no usuario normal, use o path desse usuario:
  # C:\Users\<Usuario>\AppData\Roaming\Caddy\pki\authorities\local\root.crt
  Copy-Item $rootCert "$env:PUBLIC\Desktop\smb-caddy-root.crt" -Force
  certutil -addstore -f Root "$env:PUBLIC\Desktop\smb-caddy-root.crt"
  (New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 "$env:PUBLIC\Desktop\smb-caddy-root.crt") | Format-List Subject,Thumbprint,NotAfter

O certificado aparece como:
  CN=Caddy Local Authority - 2026 ECC Root
Confira em certlm.msc (Computador Local) ou certmgr.msc (Usuario Atual) em
Autoridades de Certificacao Raiz Confiaveis -> Certificados.

7) Confiar na CA nos outros dispositivos
-----------------------------------------
Copie smb-caddy-root.crt para o computador B e para celulares/tablets:
- Windows (admin): certutil -addstore -f Root smb-caddy-root.crt
  Depois feche/reabra OBS e navegador.
- Android: Configuracoes -> Seguranca -> Criptografia e credenciais ->
  Instalar certificado -> Certificado CA.
- iPhone/iPad: instalar perfil; depois Ajustes -> Geral -> Sobre ->
  Ajustes de Confianca de Certificados -> habilitar confianca total.

8) Testes
---------
No notebook:
  Test-NetConnection 192.168.100.111 -Port 8443
  curl.exe -k https://192.168.100.111:8443/api/health

Em um PC da mesh (ex.: 192.168.1.13):
  ping 192.168.100.111
  Test-NetConnection 192.168.100.111 -Port 8443
  Test-NetConnection 192.168.100.111 -Port 3847   # deve ser False

URLs:
  Admin/UI:  https://192.168.100.111:8443
  OBS:       https://192.168.100.111:8443/overlay/browser?mode=stage
  OBS verde: https://192.168.100.111:8443/overlay/browser?mode=stage&category=green-screen
  OBS audio: https://192.168.100.111:8443/overlay/browser?mode=audio

Manutencao:
- Nao apague %APPDATA%\Caddy do usuario que roda o Caddy (contem CA/chaves) nem
  %APPDATA%\LocalSoundboardServer\database\secrets.key.
- Se o IP do notebook mudar, atualize o Caddyfile, a tarefa/atalho, o
  SMB_ALLOWED_HOSTS e as regras de firewall; ou mantenha IP fixo na placa.
- Para parar o Caddy: Stop-ScheduledTask -TaskName "SMB Caddy"
- Para remover regras: Get-NetFirewallRule -DisplayName "SMB *" | Remove-NetFirewallRule
