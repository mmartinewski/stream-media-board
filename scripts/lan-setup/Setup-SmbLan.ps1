param(
  [string]$HostIp = '',
  [string]$Hostname = '',
  [int]$BackendPort = 3847,
  [string]$ClientSubnet = '',
  [string]$AllowedRemoteAddress = '',
  [string]$CaddyDir = '',
  [string]$TargetUser = '',
  [string]$ExtraCertExportPath = '',
  [switch]$NoScheduledTask,
  [switch]$SkipCaTrust,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'

function Write-Banner([string]$Text) {
  Write-Host ''
  Write-Host '============================================================' -ForegroundColor DarkCyan
  Write-Host "  $Text" -ForegroundColor Cyan
  Write-Host '============================================================' -ForegroundColor DarkCyan
}
function Write-Step([string]$Message) { Write-Host "`n==> $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "  [OK] $Message" -ForegroundColor Green }
function Write-Warn([string]$Message) { Write-Host "  [AVISO] $Message" -ForegroundColor Yellow }

# Runs a native executable without letting stderr logs become terminating errors
# under $ErrorActionPreference = 'Stop' (PowerShell 5.1 behavior).
function Invoke-Native([string]$FilePath, [string[]]$Arguments) {
  $oldPreference = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & $FilePath @Arguments 2>&1
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $oldPreference
  }
  return [pscustomobject]@{ ExitCode = $exitCode; Output = @($output) }
}

function Get-UserProfilePath([string]$UserName) {
  try {
    $sid = (New-Object System.Security.Principal.NTAccount($UserName)).Translate([System.Security.Principal.SecurityIdentifier]).Value
    $profile = Get-CimInstance Win32_UserProfile -Filter "SID='$sid'" -ErrorAction SilentlyContinue
    if ($profile -and $profile.LocalPath) { return $profile.LocalPath }
  } catch {
    # ignore and return null
  }
  return $null
}

function New-StartupShortcut([string]$ProfilePath, [string]$CaddyExe, [string]$Caddyfile, [string]$WorkingDir) {
  $startup = Join-Path $ProfilePath 'AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup'
  if (-not (Test-Path $startup)) {
    New-Item -ItemType Directory -Path $startup -Force | Out-Null
  }
  $shortcutPath = Join-Path $startup 'SMB Caddy.lnk'
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $CaddyExe
  $shortcut.Arguments = "run --config `"$Caddyfile`" --adapter caddyfile"
  $shortcut.WorkingDirectory = $WorkingDir
  $shortcut.WindowStyle = 7
  $shortcut.Save()
  return $shortcutPath
}

$invokerUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
if ([string]::IsNullOrWhiteSpace($TargetUser)) { $TargetUser = $invokerUser }

# Self-elevate to Administrator (needed for firewall rules, trust store and scheduled task).
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-TargetUser', "`"$TargetUser`"")
  foreach ($key in $PSBoundParameters.Keys) {
    if ($key -eq 'TargetUser') { continue }
    $value = $PSBoundParameters[$key]
    if ($value -is [switch]) {
      if ($value.IsPresent) { $argList += "-$key" }
    } else {
      $argList += "-$key"
      $argList += "`"$($value.ToString().Replace('"', '\"'))`""
    }
  }
  Write-Host 'Solicitando privilegios de administrador (UAC)...' -ForegroundColor Yellow
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argList | Out-Null
  exit 0
}

$failed = $false

try {
  $programData = if ($env:ProgramData) { $env:ProgramData } else { 'C:\ProgramData' }
  $baseDir = Join-Path $programData 'StreamMediaBoard'
  if ([string]::IsNullOrWhiteSpace($CaddyDir)) {
    $CaddyDir = Join-Path $baseDir 'Caddy'
  }
  $dataDir = Join-Path $CaddyDir 'data'
  $publicRoot = if ($env:PUBLIC) { $env:PUBLIC } else { 'C:\Users\Public' }
  $publicDesktop = Join-Path $publicRoot 'Desktop'
  $certExportScript = Join-Path $PSScriptRoot 'smb-caddy-root.crt'
  $certExportDesktop = Join-Path $publicDesktop 'smb-caddy-root.crt'
  $certExportProgramData = Join-Path $baseDir 'smb-caddy-root.crt'
  $infoFileProgramData = Join-Path $baseDir 'SMB-LAN-INFO.txt'
  $infoFileDesktop = Join-Path $publicDesktop 'SMB-LAN-INFO.txt'

  Write-Banner 'Stream Media Board - Setup de LAN / HTTPS'
  Write-Host 'Antes de continuar, confirme:' -ForegroundColor Yellow
  Write-Host '  1. O IP fixo do notebook ja esta configurado na placa de rede.'
  Write-Host '  2. O SMB esta FECHADO (o backend deve usar a porta 3847; o Caddy usa 8443).'
  Write-Host '  3. A pasta deste script esta na exclusao do antivirus (evita falso positivo).'
  Write-Host '  4. O caddy.exe esta junto deste script (extraia o zip completo).'

  if ($BackendPort -lt 1 -or $BackendPort -gt 65535) {
    throw "BackendPort invalido: $BackendPort"
  }

  Write-Step 'Verificando usuario alvo do Caddy'
  $targetProfilePath = Get-UserProfilePath $TargetUser
  if (-not $targetProfilePath) {
    throw "Usuario alvo nao encontrado: $TargetUser. Rode o script pelo seu usuario normal (sem abrir PowerShell como administrador) ou informe -TargetUser 'NOME-DO-PC\SeuUsuario'."
  }
  Write-Ok "Usuario alvo: $TargetUser ($targetProfilePath)"

  Write-Step 'Detectando e validando o IP da rede local'
  if ([string]::IsNullOrWhiteSpace($HostIp)) {
    $defaultRoute = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
      Sort-Object RouteMetric, InterfaceMetric |
      Select-Object -First 1
    if ($defaultRoute) {
      $candidate = Get-NetIPAddress -InterfaceIndex $defaultRoute.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -First 1
      if ($candidate) { $HostIp = $candidate.IPAddress }
    }
  }
  if ([string]::IsNullOrWhiteSpace($HostIp)) {
    throw 'Nao foi possivel detectar o IPv4 da placa de rede. Fixe o IP na placa e rode com -HostIp 192.168.100.111.'
  }
  $parsedIp = $null
  if (-not [System.Net.IPAddress]::TryParse($HostIp, [ref]$parsedIp) -or $parsedIp.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
    throw "HostIp invalido: $HostIp"
  }
  $isLocalIp = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -eq $HostIp } |
    Select-Object -First 1
  if (-not $isLocalIp) {
    throw "O IP $HostIp nao esta configurado nesta placa de rede. Antes de rodar o script, fixe o IP na placa (Configuracoes > Rede > IPv4) e rode novamente. O script nao altera o IP automaticamente."
  }
  Write-Ok "IP validado: $HostIp ($($isLocalIp.InterfaceAlias), mascara /$($isLocalIp.PrefixLength))"

  $hosts = @("$HostIp`:8443")
  $cleanHostname = ''
  if (-not [string]::IsNullOrWhiteSpace($Hostname)) {
    $cleanHostname = $Hostname.Trim().ToLowerInvariant()
    if ($cleanHostname -notmatch '^[a-z0-9][a-z0-9.-]*$') {
      throw "Hostname invalido: $Hostname (use apenas letras, numeros, ponto e hifen; ou omita para usar somente o IP)"
    }
    $hosts += "$cleanHostname`:8443"
  }

  Write-Step 'Verificando se o SMB esta fechado'
  $backendBusy = Get-NetTCPConnection -LocalPort $BackendPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($backendBusy) {
    $busyProc = Get-Process -Id $backendBusy.OwningProcess -ErrorAction SilentlyContinue
    $busyName = if ($busyProc) { $busyProc.ProcessName } else { 'desconhecido' }
    throw "A porta $BackendPort esta em uso por '$busyName' (PID $($backendBusy.OwningProcess)). Feche o SMB/outro programa e rode o script novamente."
  }
  Write-Ok "Porta $BackendPort livre."

  Write-Step 'Configurando SMB_ALLOWED_HOSTS (variavel de ambiente da maquina)'
  $allowedHostsValue = ($hosts | Select-Object -Unique) -join ','
  $setxResult = Invoke-Native 'setx.exe' @('SMB_ALLOWED_HOSTS', $allowedHostsValue, '/M')
  if ($setxResult.ExitCode -ne 0) {
    [Environment]::SetEnvironmentVariable('SMB_ALLOWED_HOSTS', $allowedHostsValue, 'Machine')
  }
  $env:SMB_ALLOWED_HOSTS = $allowedHostsValue
  Write-Ok "SMB_ALLOWED_HOSTS=$allowedHostsValue (Machine)"

  Write-Step 'Instalando/verificando Caddy'
  $localCaddy = Join-Path $PSScriptRoot 'caddy.exe'
  $caddyExe = Join-Path $CaddyDir 'caddy.exe'
  if (-not (Test-Path $caddyExe)) {
    if (-not (Test-Path $localCaddy)) {
      throw "caddy.exe nao encontrado na pasta do script ($PSScriptRoot). Extraia o zip completo do setup LAN e rode novamente."
    }
    New-Item -ItemType Directory -Path $CaddyDir -Force | Out-Null
    Copy-Item -Path $localCaddy -Destination $caddyExe -Force
    Write-Ok "Caddy copiado do pacote para $caddyExe"
  } else {
    Write-Ok "Caddy ja existe em $caddyExe"
  }
  New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
  # Caddy roda no usuario alvo (normal), entao o diretorio de dados precisa ser gravavel por ele.
  Invoke-Native 'icacls.exe' @($CaddyDir, '/grant', '*S-1-5-32-545:(OI)(CI)RX', '/T', '/Q') | Out-Null
  Invoke-Native 'icacls.exe' @($dataDir, '/grant', '*S-1-5-32-545:(OI)(CI)M', '/T', '/Q') | Out-Null
  $versionResult = Invoke-Native $caddyExe @('version')
  if ($versionResult.ExitCode -ne 0) {
    throw "Caddy nao executou corretamente: $($versionResult.Output -join ' ')"
  }
  Write-Ok "Caddy: $(@($versionResult.Output)[0])"

  Write-Step 'Gerando e validando Caddyfile'
  $caddyfile = Join-Path $CaddyDir 'Caddyfile'
  $dataDirForCaddy = ($dataDir -replace '\\', '/')
  $siteAddresses = ($hosts | Select-Object -Unique) -join ', '
  $caddyfileContent = @"
{
	auto_https disable_redirects
	skip_install_trust
	storage file_system "$dataDirForCaddy"
}

$siteAddresses {
	tls internal

	reverse_proxy 127.0.0.1:$BackendPort {
		flush_interval -1
	}
}
"@
  Set-Content -Path $caddyfile -Value $caddyfileContent -Encoding Ascii
  $fmtResult = Invoke-Native $caddyExe @('fmt', '--overwrite', $caddyfile)
  if ($fmtResult.ExitCode -ne 0) {
    throw "Falha ao formatar Caddyfile: $($fmtResult.Output -join ' ')"
  }
  $validateResult = Invoke-Native $caddyExe @('validate', '--config', $caddyfile, '--adapter', 'caddyfile')
  if ($validateResult.ExitCode -ne 0) {
    throw "Caddyfile invalido: $($validateResult.Output -join ' ')"
  }
  Write-Ok "Caddyfile: $caddyfile"
  Write-Ok "Enderecos: $siteAddresses"
  Write-Ok "CA/dados fixos em: $dataDir"

  Write-Step 'Parando Caddy antigo'
  if (Get-ScheduledTask -TaskName 'SMB Caddy' -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName 'SMB Caddy' -ErrorAction SilentlyContinue
  }
  Get-Process -Name 'caddy' -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 800

  $busy = Get-NetTCPConnection -LocalPort 8443 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($busy) {
    $busyProc = Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue
    $busyName = if ($busyProc) { $busyProc.ProcessName } else { 'desconhecido' }
    if ($busyName -ieq 'node') {
      throw "Porta 8443 esta em uso pelo SMB backend (node.exe PID $($busy.OwningProcess)). O backend SMB deve usar a porta 3847 e o Caddy usa 8443. Corrija o config.json do SMB, feche o SMB e rode o script novamente."
    }
    throw "Porta 8443 ja esta em uso por '$busyName' (PID $($busy.OwningProcess)). Feche esse programa e rode o script novamente."
  }

  Write-Step 'Iniciando Caddy'
  $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
  $taskUser = $TargetUser
  $sameUser = ($taskUser -ieq $currentUser)
  $taskCreated = $false
  if (-not $NoScheduledTask) {
    try {
      $action = New-ScheduledTaskAction -Execute $caddyExe -Argument "run --config `"$caddyfile`" --adapter caddyfile" -WorkingDirectory $CaddyDir
      $trigger = New-ScheduledTaskTrigger -AtLogOn -User $taskUser
      $taskPrincipal = New-ScheduledTaskPrincipal -UserId $taskUser -LogonType Interactive -RunLevel Limited
      $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
      Register-ScheduledTask -TaskName 'SMB Caddy' -Action $action -Trigger $trigger -Principal $taskPrincipal -Settings $settings -Force | Out-Null
      Start-ScheduledTask -TaskName 'SMB Caddy'
      $taskCreated = $true
      Write-Ok "Tarefa agendada 'SMB Caddy' criada para $taskUser (inicia no logon)."
    } catch {
      Write-Warn "Nao foi possivel criar/iniciar a tarefa agendada: $($_.Exception.Message)"
    }
  }

  $deadline = (Get-Date).AddSeconds(12)
  $listening = $null
  do {
    Start-Sleep -Milliseconds 400
    $listening = Get-NetTCPConnection -LocalPort 8443 -State Listen -ErrorAction SilentlyContinue
  } while (-not $listening -and (Get-Date) -lt $deadline)

  if (-not $listening -and -not $sameUser) {
    Write-Warn 'A tarefa agendada nao subiu o Caddy agora. Criando atalho de inicializacao para o usuario alvo e iniciando o Caddy nesta sessao...'
    try {
      if (Get-ScheduledTask -TaskName 'SMB Caddy' -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName 'SMB Caddy' -Confirm:$false -ErrorAction SilentlyContinue
      }
      $shortcutPath = New-StartupShortcut $targetProfilePath $caddyExe $caddyfile $CaddyDir
      Write-Ok "Atalho de inicializacao criado: $shortcutPath"
    } catch {
      Write-Warn "Nao foi possivel criar o atalho de inicializacao: $($_.Exception.Message)"
    }
  }

  if (-not $listening) {
    $caddyOutLog = Join-Path $CaddyDir 'caddy.out.log'
    $caddyErrLog = Join-Path $CaddyDir 'caddy.err.log'
    Remove-Item $caddyOutLog, $caddyErrLog -ErrorAction SilentlyContinue
    Start-Process -FilePath $caddyExe -ArgumentList @('run', '--config', "`"$caddyfile`"", '--adapter', 'caddyfile') -WorkingDirectory $CaddyDir -WindowStyle Hidden -RedirectStandardOutput $caddyOutLog -RedirectStandardError $caddyErrLog | Out-Null
    $deadline = (Get-Date).AddSeconds(8)
    do {
      Start-Sleep -Milliseconds 400
      $listening = Get-NetTCPConnection -LocalPort 8443 -State Listen -ErrorAction SilentlyContinue
    } while (-not $listening -and (Get-Date) -lt $deadline)
    if (-not $listening) {
      $logText = ''
      foreach ($logPath in @($caddyErrLog, $caddyOutLog)) {
        if (Test-Path $logPath) {
          $logText += ((Get-Content $logPath -ErrorAction SilentlyContinue | Select-Object -Last 12) -join "`n")
        }
      }
      throw "Caddy nao abriu a porta 8443. Verifique logs em $caddyErrLog. $logText"
    }
    Write-Warn 'Caddy foi iniciado manualmente nesta sessao.'
  }
  Write-Ok 'Caddy escutando na porta 8443.'

  Write-Step 'Exportando e instalando a CA raiz do Caddy'
  $rootCertPath = Join-Path $dataDir 'pki\authorities\local\root.crt'
  $deadline = (Get-Date).AddSeconds(15)
  while (-not (Test-Path $rootCertPath) -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 400
  }
  if (-not (Test-Path $rootCertPath)) {
    throw "Certificado raiz do Caddy nao encontrado em $rootCertPath"
  }
  $certTargets = @($certExportScript, $certExportDesktop, $certExportProgramData)
  if (-not [string]::IsNullOrWhiteSpace($ExtraCertExportPath)) { $certTargets += $ExtraCertExportPath }
  foreach ($target in $certTargets) {
    $dir = Split-Path -Parent $target
    if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    Copy-Item -Path $rootCertPath -Destination $target -Force
  }
  $certInfo = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $certExportProgramData
  foreach ($target in $certTargets) {
    Write-Ok "CA copiada para: $target"
  }
  Write-Ok "Subject: $($certInfo.Subject)"
  Write-Ok "Thumbprint: $($certInfo.Thumbprint)"
  Write-Ok "Valida ate: $($certInfo.NotAfter)"
  if (-not $SkipCaTrust) {
    $certResult = Invoke-Native 'certutil.exe' @('-addstore', '-f', 'Root', $certExportProgramData)
    if ($certResult.ExitCode -ne 0) {
      Write-Warn 'certutil retornou erro ao instalar a CA no LocalMachine Root. Instale manualmente se necessario.'
    } else {
      Write-Ok 'CA raiz confiada neste computador (LocalMachine Root).'
    }
  } else {
    Write-Warn 'Instalacao da CA neste computador ignorada (-SkipCaTrust).'
  }

  Write-Step 'Configurando regras de firewall'
  $ruleNames = @(
    'SMB HTTPS proxy (LAN authorized)',
    'SMB backend direct (block)',
    'SMB Vite dev direct (block)'
  )
  foreach ($name in $ruleNames) {
    Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
  }
  $remoteAddresses = @('LocalSubnet')
  if (-not [string]::IsNullOrWhiteSpace($ClientSubnet)) {
    $remoteAddresses += ($ClientSubnet -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  }
  if (-not [string]::IsNullOrWhiteSpace($AllowedRemoteAddress)) {
    $remoteAddresses = ($AllowedRemoteAddress -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  }
  $remoteAddresses = @($remoteAddresses | Select-Object -Unique)
  New-NetFirewallRule -DisplayName 'SMB HTTPS proxy (LAN authorized)' `
    -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow `
    -RemoteAddress $remoteAddresses -Profile Any | Out-Null
  New-NetFirewallRule -DisplayName 'SMB backend direct (block)' `
    -Direction Inbound -Protocol TCP -LocalPort $BackendPort -Action Block `
    -RemoteAddress Any -Profile Any | Out-Null
  New-NetFirewallRule -DisplayName 'SMB Vite dev direct (block)' `
    -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Block `
    -RemoteAddress Any -Profile Any | Out-Null
  Write-Ok "Porta 8443 permitida para: $($remoteAddresses -join ', ')"
  Write-Ok "Portas $BackendPort e 5173 bloqueadas para a LAN."

  Write-Step 'Verificando HTTPS e Host'
  $healthUrl = "https://${HostIp}:8443/api/health"
  try {
    $oldSecurityProtocol = [Net.ServicePointManager]::SecurityProtocol
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $webResponse = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 6
    [Net.ServicePointManager]::SecurityProtocol = $oldSecurityProtocol
    if ($webResponse.StatusCode -eq 200) {
      Write-Ok "$healthUrl respondeu 200 (HTTPS confiavel + backend OK)."
    } else {
      Write-Warn "Caddy respondeu HTTP $($webResponse.StatusCode) em $healthUrl."
    }
  } catch {
    $statusCode = $null
    if ($_.Exception.Response) {
      try { $statusCode = [int]$_.Exception.Response.StatusCode } catch { $statusCode = $null }
    }
    if ($statusCode -eq 502 -or $statusCode -eq 503) {
      Write-Ok "Caddy esta respondendo HTTPS, mas o backend SMB esta fechado (HTTP $statusCode). Abra o SMB e teste $healthUrl."
    } elseif ($statusCode -eq 403) {
      Write-Warn "Caddy respondeu 403 Forbidden. Feche e abra o SMB novamente para aplicar SMB_ALLOWED_HOSTS."
    } else {
      Write-Warn "Nao foi possivel validar $healthUrl sem ignorar certificado: $($_.Exception.Message)"
    }
  }

  $urls = @(
    "Admin/UI:  https://${HostIp}:8443",
    "OBS:       https://${HostIp}:8443/overlay/browser?mode=stage",
    "OBS verde: https://${HostIp}:8443/overlay/browser?mode=stage&category=green-screen",
    "OBS audio: https://${HostIp}:8443/overlay/browser?mode=audio",
    "Alertas:   https://${HostIp}:8443/overlay/alerts",
    "Cue:       https://${HostIp}:8443/overlay/cue"
  )
  if ($cleanHostname) {
    $urls += "Hostname:  https://${cleanHostname}:8443 (opcional; requer resolucao local nos dispositivos)"
  }

  $infoLines = @(
    'Stream Media Board - LAN / HTTPS',
    "Gerado em: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
    "IP: $HostIp",
    "SMB_ALLOWED_HOSTS: $allowedHostsValue",
    "Thumbprint da CA: $($certInfo.Thumbprint)",
    "CA copiada para:",
    ($certTargets | ForEach-Object { "  - $_" }),
    '',
    'URLs:',
    ($urls | ForEach-Object { "  $_" }),
    '',
    'Proximos passos:',
    '  1. Abra o SMB no notebook e crie/entre com a senha do admin.',
    '  2. Copie smb-caddy-root.crt da pasta do script para cada PC/celular/tablet que vai acessar.',
    '  3. No Windows cliente: execute Instalar-Certificado.cmd como administrador (ou certutil -addstore -f Root smb-caddy-root.crt).',
    '  4. Feche e reabra OBS e Chrome; no OBS use as URLs HTTPS acima e clique em Refresh.',
    '  5. Android: Configuracoes > Seguranca > Criptografia e credenciais > Instalar certificado > Certificado CA.',
    '  6. iOS: instale o perfil e ative confianca total em Ajustes > Geral > Sobre > Ajustes de Confianca de Certificados.',
    '',
    'Diagnostico:',
    "  502 = Caddy OK, backend SMB fechado. Abra o SMB e confirme a porta $BackendPort.",
    '  403 = Host nao permitido. Feche/reabra o SMB ou rode o script novamente.',
    '  Erro de certificado no cliente = instale a CA atual (thumbprint acima) nesse dispositivo.'
  )
  foreach ($infoFile in @($infoFileProgramData, $infoFileDesktop)) {
    $infoDir = Split-Path -Parent $infoFile
    if ($infoDir -and -not (Test-Path $infoDir)) { New-Item -ItemType Directory -Path $infoDir -Force | Out-Null }
    Set-Content -Path $infoFile -Value ($infoLines -join "`r`n") -Encoding UTF8
  }

  Write-Banner 'RESUMO DO SETUP LAN / HTTPS'
  Write-Host "IP do servidor:        $HostIp"
  Write-Host "SMB_ALLOWED_HOSTS:     $allowedHostsValue (Machine)"
  Write-Host "Caddyfile:             $caddyfile"
  Write-Host "Dados/CA do Caddy:     $dataDir"
  Write-Host "CA (arquivo principal): $certExportScript"
  Write-Host "Thumbprint da CA:      $($certInfo.Thumbprint)"
  Write-Host "Tarefa/atalho Caddy:   $(if ($taskCreated) { "tarefa 'SMB Caddy' para $taskUser" } else { 'atalho de inicializacao/manual' })"
  Write-Host "Firewall:              TCP 8443 liberado para $($remoteAddresses -join ', ')"
  Write-Host ''
  Write-Host 'URLs prontas:' -ForegroundColor Yellow
  foreach ($u in $urls) { Write-Host "  $u" }
  Write-Host ''
  Write-Host 'Proximos passos:' -ForegroundColor Yellow
  Write-Host '  1. Abra o SMB no notebook e crie/entre com a senha do admin.'
  Write-Host "  2. Copie $certExportScript para o PC do OBS/celulares/tablets."
  Write-Host '  3. Windows cliente (admin): execute Instalar-Certificado.cmd na pasta do certificado'
  Write-Host '     ou: certutil -addstore -f Root .\smb-caddy-root.crt'
  Write-Host '  4. Feche e reabra OBS/Chrome e clique em Refresh nas fontes OBS.'
  Write-Host '  5. Android/iOS: instale o smb-caddy-root.crt como CA raiz confiavel (detalhes no SMB-LAN-INFO.txt).'
  Write-Host "  6. Informacoes e diagnostico tambem foram salvos em: $infoFileDesktop"
  Write-Host ''
  Write-Host 'Importante: guarde a pasta do Caddy/CA do notebook; nao apague secrets.key nem o banco.' -ForegroundColor DarkGray
} catch {
  $failed = $true
  Write-Host "`n[ERRO] $($_.Exception.Message)" -ForegroundColor Red
}

if (-not $NoPause) {
  Write-Host ''
  Read-Host 'Pressione Enter para fechar' | Out-Null
}
if ($failed) { exit 1 }
