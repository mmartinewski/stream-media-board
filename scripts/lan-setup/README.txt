Stream Media Board - Setup LAN / HTTPS (guia curto)
====================================================

Este pacote configura o notebook (servidor) para acessar o SMB por HTTPS na LAN
usando Caddy + CA local. O script NAO altera o IP da placa; fixe o IP antes.

ATENCAO ANTIVIRUS
-----------------
Setup-SmbLan.ps1 e um script PowerShell administrativo nao assinado (mexe em
firewall, tarefa de logon e certificado). Adicione uma exclusao no antivirus
para a pasta onde este zip foi extraido antes de rodar. Se preferir, use o guia
manual em docs/security.md no repositorio.

ANTES DE RODAR (no notebook)
----------------------------
1. Fixe o IP do notebook na placa de rede (ex.: 192.168.100.111 /24, gateway
   192.168.100.254). Anote o IP.
2. Instale a versao nova do SMB e FECHE o SMB.
3. Extraia o zip completo (deve conter Setup-SmbLan.ps1, caddy.exe, etc.).
4. Adicione a pasta extraida na exclusao do antivirus.

PASSO A PASSO
-------------
1. Abra o PowerShell NORMAL (nao "Executar como administrador") pelo seu usuario
   do dia a dia, entre na pasta extraida e rode (troque o IP se necessario):

   powershell -ExecutionPolicy Bypass -File .\Setup-SmbLan.ps1 -HostIp 192.168.100.111 -ClientSubnet 192.168.1.0/24

   - Se o seu usuario normal for diferente ou voce estiver em um PowerShell
     elevado, passe -TargetUser "$env:USERDOMAIN\$env:USERNAME" (com o valor real!).
   - Aceite o UAC quando solicitado.
   - O script valida o IP, instala o Caddy em C:\ProgramData\StreamMediaBoard\Caddy,
     gera o Caddyfile, cria a tarefa "SMB Caddy" para o seu usuario, define
     SMB_ALLOWED_HOSTS em escopo de maquina, configura o firewall, gera/instala
     a CA raiz e valida HTTPS.
   - A CA/dados do Caddy ficam em caminho fixo, entao rodar de novo nao troca a
     CA nem quebra os dispositivos ja configurados.
   - Ele gera SMB-LAN-INFO.txt na Area de Trabalho Publica e copia
     smb-caddy-root.crt para a pasta do script, Area de Trabalho Publica e
     C:\ProgramData\StreamMediaBoard.

2. Abra o SMB novamente. No primeiro acesso crie a senha do admin.

3. Em cada dispositivo que vai acessar o notebook (PC do OBS, celulares, tablets):
   - Copie smb-caddy-root.crt (da pasta do script ou C:\Users\Public\Desktop).
   - Windows: execute Instalar-Certificado.cmd como administrador (ele instala o
     smb-caddy-root.crt que estiver ao lado) ou rode:
       certutil -addstore -f Root .\smb-caddy-root.crt
     Depois feche e reabra OBS/Chrome.
   - Android: Configuracoes > Seguranca > Criptografia e credenciais >
     Instalar certificado > Certificado CA > selecione smb-caddy-root.crt.
   - iOS: instale o perfil e depois Ajustes > Geral > Sobre > Ajustes de
     Confianca de Certificados > habilite confianca total para a CA do Caddy.

4. No OBS use as URLs HTTPS geradas (tambem no SMB-LAN-INFO.txt):
     https://192.168.100.111:8443/overlay/browser?mode=stage
     https://192.168.100.111:8443/overlay/browser?mode=stage&category=green-screen
     https://192.168.100.111:8443/overlay/browser?mode=audio
   Clique com botao direito na fonte > Refresh.

5. A pagina Settings > LAN / HTTPS dentro do SMB mostra status, URLs para copiar,
   thumbprint da CA, download do certificado e passos/diagnostico.

PARAMETROS DO SCRIPT
--------------------
  -HostIp 192.168.100.111      IP fixo ja configurado na placa (obrigatorio)
  -ClientSubnet 192.168.1.0/24 Sub-rede dos clientes (opcional; soma-se a LocalSubnet)
  -Hostname smb.home           Opcional; padrao e usar somente o IP
  -BackendPort 3847            Porta local do SMB (nao use 8443)
  -TargetUser "PC\Usuario"     Usuario normal dono da tarefa do Caddy
  -CaddyDir C:\...\Caddy       Pasta do Caddy (padrao C:\ProgramData\StreamMediaBoard\Caddy)
  -NoScheduledTask             Nao cria tarefa de logon
  -SkipCaTrust                 Nao instala a CA neste computador
  -NoPause                     Nao aguarda Enter no final

DIAGNOSTICO RAPIDO
------------------
- 502 Bad Gateway: Caddy OK, SMB backend fechado. Abra o SMB e confirme a porta 3847.
- 403 Forbidden: Host nao permitido. Feche/reabra o SMB (SMB_ALLOWED_HOSTS em Machine)
  ou rode o script novamente.
- "Sua conexao nao e particular"/OBS em branco: falta instalar a CA ATUAL do
  notebook (thumbprint mostrado pelo script) no dispositivo. Depois reabra OBS/Chrome.
- Clipe verde nao toca: use ?mode=stage&category=green-screen no OBS.
- Porta 8443 em uso: outro programa esta ocupando; o SMB backend deve ficar em 3847.

Manutencao:
- Nao apague C:\ProgramData\StreamMediaBoard\Caddy (contem a CA/chaves) nem
  %APPDATA%\LocalSoundboardServer\database\secrets.key.
- Se o IP do notebook mudar, rode o script novamente com o novo -HostIp.
- Para parar o Caddy: Stop-ScheduledTask -TaskName "SMB Caddy"
- Para remover regras: Get-NetFirewallRule -DisplayName "SMB *" | Remove-NetFirewallRule
