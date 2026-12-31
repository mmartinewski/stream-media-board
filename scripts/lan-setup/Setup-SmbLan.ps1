param(
  [string]$HostIp = '',
  [string]$Hostname = 'smb.home',
  [int]$BackendPort = 3847,
  [string]$AllowedRemoteAddress = 'LocalSubnet',
  [string]$CaddyVersion = '2.11.9',
  [string]$CaddyDir = '',
  [string]$CertExportPath = '',
  [string]$TargetUser = '',
  [switch]$NoScheduledTask,
  [switch]$SkipCaTrust,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'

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
    # ignore and fall back
  }
  return $null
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

try {
  if ($BackendPort -lt 1 -or $BackendPort -gt 65535) {
    throw "BackendPort invalido: $BackendPort"
  }
  $targetProfilePath = Get-UserProfilePath $TargetUser
  if ($targetProfilePath) {
    Write-Ok "Usuario alvo do Caddy/SMB: $TargetUser ($targetProfilePath)"
  } else {
    Write-Warn "Nao foi possivel resolver o perfil do usuario alvo $TargetUser; usando o usuario elevado atual."
    $TargetUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $targetProfilePath = $env:USERPROFILE
  }
  if ([string]::IsNullOrWhiteSpace($CaddyDir)) {
    $targetLocalAppData = Join-Path $targetProfilePath 'AppData\Local'
    $CaddyDir = Join-Path $targetLocalAppData 'Programs\Caddy'
  }
  if ([string]::IsNullOrWhiteSpace($CertExportPath)) {
    $publicRoot = if ($env:PUBLIC) { $env:PUBLIC } else { 'C:\Users\Public' }
    $CertExportPath = Join-Path $publicRoot 'Desktop\smb-caddy-root.crt'
  }

  Write-Step 'Detectando o IP da rede local'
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
    throw 'Nao foi possivel detectar o IPv4 da rede local. Configure o IP fixo e rode novamente com -HostIp 192.168.1.xx'
  }
  $parsedIp = $null
  if (-not [System.Net.IPAddress]::TryParse($HostIp, [ref]$parsedIp) -or $parsedIp.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
    throw "HostIp invalido: $HostIp"
  }
  $isLocalIp = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -eq $HostIp } |
    Select-Object -First 1
  if (-not $isLocalIp) {
    Write-Warn "O IP $HostIp nao esta atribuido a nenhuma placa deste computador agora. Continue apenas se for o IP fixo que voce vai configurar."
  } else {
    Write-Ok "IP local detectado: $HostIp ($($isLocalIp.InterfaceAlias))"
  }

  $hosts = @("$HostIp`:8443")
  if (-not [string]::IsNullOrWhiteSpace($Hostname)) {
    $cleanHostname = $Hostname.Trim().ToLowerInvariant()
    if ($cleanHostname -notmatch '^[a-z0-9][a-z0-9.-]*$') {
      throw "Hostname invalido: $Hostname (use apenas letras, numeros, ponto e hifen; ou passe -Hostname '' para desativar)"
    }
    $hosts += "$cleanHostname`:8443"
  }

  Write-Step 'Configurando SMB_ALLOWED_HOSTS (variavel de ambiente da maquina)'
  $allowedHostsValue = ($hosts | Select-Object -Unique) -join ','
  $setxResult = Invoke-Native 'setx.exe' @('SMB_ALLOWED_HOSTS', $allowedHostsValue, '/M')
  if ($setxResult.ExitCode -ne 0) {
    [Environment]::SetEnvironmentVariable('SMB_ALLOWED_HOSTS', $allowedHostsValue, 'Machine')
  }
  $env:SMB_ALLOWED_HOSTS = $allowedHostsValue
  Write-Ok "SMB_ALLOWED_HOSTS=$allowedHostsValue (Machine)"
  $backendListening = Get-NetTCPConnection -LocalPort $BackendPort -State Listen -ErrorAction SilentlyContinue
  if ($backendListening) {
    Write-Warn "O SMB parece estar rodando na porta $BackendPort. Feche e abra o SMB novamente para ele ler o novo SMB_ALLOWED_HOSTS."
  }

  Write-Step 'Instalando Caddy (portatil)'
  New-Item -ItemType Directory -Path $CaddyDir -Force | Out-Null
  $caddyExe = Join-Path $CaddyDir 'caddy.exe'
  $localCaddy = Join-Path $PSScriptRoot 'caddy.exe'
  if (-not (Test-Path $caddyExe) -and (Test-Path $localCaddy)) {
    Copy-Item -Path $localCaddy -Destination $caddyExe -Force
    Write-Ok "Caddy copiado do pacote local para $caddyExe"
  } elseif (-not (Test-Path $caddyExe)) {
    $url = "https://github.com/caddyserver/caddy/releases/download/v$CaddyVersion/caddy_${CaddyVersion}_windows_amd64.zip"
    $zipPath = Join-Path $env:TEMP "caddy_${CaddyVersion}_windows_amd64.zip"
    Write-Host "  Baixando $url"
    Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing
    Expand-Archive -Path $zipPath -DestinationPath $CaddyDir -Force
    Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
  } else {
    Write-Ok "Caddy ja existe em $caddyExe"
  }
  if (-not (Test-Path $caddyExe)) {
    throw "Nao foi possivel encontrar/instalar caddy.exe em $caddyExe"
  }
  $versionResult = Invoke-Native $caddyExe @('version')
  if ($versionResult.ExitCode -ne 0) {
    throw "Caddy nao executou corretamente: $($versionResult.Output -join ' ')"
  }
  $caddyVersionOut = @($versionResult.Output)[0]
  Write-Ok "Caddy: $caddyVersionOut"

  Write-Step 'Gerando e validando Caddyfile'
  $caddyfile = Join-Path $CaddyDir 'Caddyfile'
  $siteAddresses = ($hosts | Select-Object -Unique) -join ', '
  $caddyfileContent = @"
{
	auto_https disable_redirects
	skip_install_trust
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

  Write-Step 'Parando Caddy antigo (se existir)'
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
      throw "Porta 8443 esta em uso pelo SMB backend (node.exe PID $($busy.OwningProcess)). O backend SMB deve usar a porta 3847 (config.json) e o Caddy usa 8443. Corrija o config.json do SMB, feche-o e rode o script novamente."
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
      Write-Ok "Tarefa agendada \"SMB Caddy\" criada para o usuario $taskUser (inicia no logon)."
    } catch {
      Write-Warn "Nao foi possivel criar a tarefa agendada: $($_.Exception.Message)."
    }
  }

  $deadline = (Get-Date).AddSeconds(12)
  $listening = $null
  do {
    Start-Sleep -Milliseconds 400
    $listening = Get-NetTCPConnection -LocalPort 8443 -State Listen -ErrorAction SilentlyContinue
  } while (-not $listening -and (Get-Date) -lt $deadline)

  if (-not $listening -and $taskCreated) {
    $taskInfo = Get-ScheduledTaskInfo -TaskName 'SMB Caddy' -ErrorAction SilentlyContinue
    Write-Warn "A tarefa agendada nao abriu a porta 8443 (LastTaskResult=$($taskInfo.LastTaskResult)). Tentando iniciar o Caddy manualmente..."
  }

  if (-not $listening -and -not $sameUser) {
    $taskInfo = Get-ScheduledTaskInfo -TaskName 'SMB Caddy' -ErrorAction SilentlyContinue
    throw "A tarefa agendada nao abriu a porta 8443 para o usuario ${taskUser} (LastTaskResult=$($taskInfo.LastTaskResult)). Faca logoff/logon nesse usuario ou execute o Caddy manualmente como ${taskUser}: `"$caddyExe`" run --config `"$caddyfile`" --adapter caddyfile"
  }

  if (-not $listening) {
    $caddyOutLog = Join-Path $CaddyDir 'caddy.out.log'
    $caddyErrLog = Join-Path $CaddyDir 'caddy.err.log'
    Remove-Item $caddyOutLog, $caddyErrLog -ErrorAction SilentlyContinue
    $manualProc = Start-Process -FilePath $caddyExe -ArgumentList @('run', '--config', "`"$caddyfile`"", '--adapter', 'caddyfile') -WorkingDirectory $CaddyDir -WindowStyle Hidden -RedirectStandardOutput $caddyOutLog -RedirectStandardError $caddyErrLog -PassThru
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
      $busy = Get-NetTCPConnection -LocalPort 8443 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
      $extra = ''
      if ($busy) {
        $busyProc = Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue
        $extra = " Porta ocupada por $($busyProc.ProcessName) (PID $($busy.OwningProcess))."
      }
      throw "Caddy nao abriu a porta 8443.$extra Verifique logs em $caddyErrLog. $logText"
    }
    Write-Warn 'Caddy foi iniciado manualmente (a tarefa agendada falhou nesta execucao; confira a tarefa "SMB Caddy" no proximo logon).'
  }
  Write-Ok 'Caddy escutando na porta 8443.'

  Write-Step 'Exportando e instalando a CA raiz do Caddy'
  $currentRootCertPath = Join-Path $env:APPDATA 'Caddy\pki\authorities\local\root.crt'
  $targetRootCertPath = if ($targetProfilePath) {
    Join-Path $targetProfilePath 'AppData\Roaming\Caddy\pki\authorities\local\root.crt'
  } else { $null }
  $rootCertPath = $null
  $deadline = (Get-Date).AddSeconds(15)
  while (-not $rootCertPath -and (Get-Date) -lt $deadline) {
    if ($targetRootCertPath -and (Test-Path $targetRootCertPath)) {
      $rootCertPath = $targetRootCertPath
    } elseif (Test-Path $currentRootCertPath) {
      $rootCertPath = $currentRootCertPath
    } else {
      Start-Sleep -Milliseconds 400
    }
  }
  if (-not $rootCertPath) {
    throw "Certificado raiz do Caddy nao encontrado em $targetRootCertPath / $currentRootCertPath"
  }
  $certDir = Split-Path -Parent $CertExportPath
  if ($certDir -and -not (Test-Path $certDir)) { New-Item -ItemType Directory -Path $certDir -Force | Out-Null }
  Copy-Item -Path $rootCertPath -Destination $CertExportPath -Force
  $certInfo = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $CertExportPath
  Write-Ok "Certificado exportado para: $CertExportPath"
  Write-Ok "Subject: $($certInfo.Subject)"
  Write-Ok "Thumbprint: $($certInfo.Thumbprint)"
  if (-not $SkipCaTrust) {
    $certResult = Invoke-Native 'certutil.exe' @('-addstore', '-f', 'Root', $CertExportPath)
    if ($certResult.ExitCode -ne 0) {
      Write-Warn 'certutil retornou erro ao instalar a CA no store LocalMachine Root. Instale manualmente se necessario.'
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
  $remoteAddresses = $AllowedRemoteAddress -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ }
  if ($remoteAddresses.Count -eq 0) { $remoteAddresses = @('LocalSubnet') }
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

  Write-Step 'Verificando HTTPS'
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
      Write-Warn "Caddy respondeu HTTPS (HTTP $statusCode), mas o backend SMB nao esta rodando. Abra o SMB e teste $healthUrl novamente."
    } else {
      Write-Warn "Nao foi possivel validar $healthUrl sem ignorar certificado: $($_.Exception.Message)"
      Write-Warn 'Confira se o SMB esta rodando, se a CA foi instalada e se o certificado inclui o IP usado.'
    }
  }

  Write-Host "`n================ RESUMO ================" -ForegroundColor Cyan
  Write-Host "IP usado:              $HostIp"
  Write-Host "Caddyfile:             $caddyfile"
  Write-Host "SMB_ALLOWED_HOSTS:     $allowedHostsValue"
  Write-Host "CA exportada:          $CertExportPath"
  Write-Host "Tarefa Caddy:          $(if ($taskCreated) { 'SMB Caddy (AtLogOn)' } else { 'nao criada' })"
  Write-Host "Firewall:              TCP 8443 permitido para $($remoteAddresses -join ', ')"
  Write-Host "`nURLs:"
  Write-Host "  Admin/UI:  https://${HostIp}:8443"
  if (-not [string]::IsNullOrWhiteSpace($Hostname)) {
    Write-Host "  Hostname:  https://$cleanHostname`:8443 (requer resolucao local desse nome nos dispositivos)"
  }
  Write-Host "  OBS:       https://${HostIp}:8443/overlay/browser?mode=stage"
  Write-Host "  OBS verde: https://${HostIp}:8443/overlay/browser?mode=stage&category=green-screen"
  Write-Host "  OBS audio: https://${HostIp}:8443/overlay/browser?mode=audio"
  Write-Host "`nProximos passos:"
  Write-Host "  1. Se o SMB ja estava aberto, feche e abra novamente para aplicar SMB_ALLOWED_HOSTS."
  Write-Host "  2. Copie $CertExportPath para o computador B/celulares/tablets e confie nele."
  Write-Host "     Windows admin: certutil -addstore -f Root smb-caddy-root.crt"
  Write-Host "  3. No OBS do outro PC, use as URLs HTTPS acima e reinicie o OBS se necessario."
  Write-Host "  4. Confirme que o IP fixo do notebook esta configurado na placa de rede."
  Write-Host "========================================`n" -ForegroundColor Cyan
} catch {
  Write-Host "`n[ERRO] $($_.Exception.Message)" -ForegroundColor Red
  if (-not $NoPause) { $global:LASTEXITCODE = 1 }
  else { exit 1 }
}

if (-not $NoPause) {
  Write-Host ''
  Read-Host 'Pressione Enter para fechar' | Out-Null
}
