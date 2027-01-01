@echo off
setlocal
set "CERT=%~dp0smb-caddy-root.crt"
if not exist "%CERT%" (
  echo Arquivo smb-caddy-root.crt nao encontrado nesta pasta.
  echo Copie o smb-caddy-root.crt gerado no notebook para junto deste arquivo.
  pause
  exit /b 1
)
net session >nul 2>&1
if errorlevel 1 (
  echo Solicitando privilegios de administrador...
  powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b 0
)
certutil.exe -addstore -f Root "%CERT%"
if errorlevel 1 (
  echo Falha ao instalar o certificado.
  pause
  exit /b 1
)
echo.
echo Certificado instalado com sucesso.
echo Feche e reabra o OBS e o navegador para usar as URLs HTTPS do SMB.
timeout /t 6 >nul
exit /b 0
