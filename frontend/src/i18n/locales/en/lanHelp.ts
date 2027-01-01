const lanHelp = {
  title: 'LAN / HTTPS help',
  description:
    'Check the LAN setup status, copy OBS/admin URLs, and follow the steps to trust the local certificate on each device.',
  loading: 'Loading LAN help…',
  loadErrorTitle: 'Could not load LAN status',
  retry: 'Try again',
  refresh: 'Refresh',
  copied: 'Copied to clipboard.',
  copyFailed: 'Could not copy to the clipboard.',
  sections: {
    status: 'Current setup',
    urls: 'URLs for OBS and admin',
    certificate: 'Certificate authority (CA)',
    steps: 'Setup steps',
    troubleshooting: 'Troubleshooting',
  },
  status: {
    connection: 'Current connection',
    https: 'HTTPS (secure)',
    http: 'HTTP (local only)',
    httpWarning: 'You are using local HTTP. Devices on the LAN must use the HTTPS URL below.',
    lanIps: 'Server LAN IP',
    noLanIp: 'No LAN IPv4 detected. Check the network adapter.',
    allowedHosts: 'Allowed hosts (SMB_ALLOWED_HOSTS)',
    allowedHostsEmpty: 'Not configured. Re-run the LAN setup script and reopen SMB.',
  },
  ca: {
    available: 'Certificate file found',
    missing: 'Certificate file not found',
    missingHint:
      'Run the LAN setup script on the server computer to generate and export the CA certificate.',
    subject: 'Subject',
    thumbprint: 'Thumbprint',
    expires: 'Valid until',
    path: 'Server file path',
    download: 'Download smb-caddy-root.crt',
    copyPath: 'Copy path',
    copyThumbprint: 'Copy thumbprint',
  },
  urls: {
    copy: 'Copy',
    admin: 'Admin UI',
    obsStage: 'OBS — Stage (default category)',
    obsGreen: 'OBS — Stage (green screen)',
    obsAudio: 'OBS — Audio',
    obsAlerts: 'OBS — Alerts',
    obsCue: 'OBS — Cue sound',
    contentPanels: 'Content panels',
  },
  steps: {
    serverTitle: '1. On the server computer (SMB)',
    server1: 'Fix the server IP on the network adapter and install the new SMB version.',
    server2:
      'Close SMB, extract the LAN setup zip, add an antivirus exclusion for that folder, and run Setup-SmbLan.ps1 as your normal user.',
    server3: 'Open SMB again and create the admin password on first access.',
    windowsTitle: '2. On Windows computers (OBS PC / admin)',
    windows1:
      'Copy smb-caddy-root.crt from the server (Public Desktop or the setup folder).',
    windows2:
      'Run Instalar-Certificado.cmd as administrator, or run the command below.',
    windows3: 'Close and reopen OBS and the browser, then refresh the Browser Source.',
    commandLabel: 'Windows command',
    mobileTitle: '3. On Android and iOS',
    android:
      'Android: Settings → Security → Encryption & credentials → Install certificate → CA certificate → select smb-caddy-root.crt.',
    ios: 'iOS: install the profile, then Settings → General → About → Certificate Trust Settings → enable full trust for the Caddy root.',
  },
  troubleshooting: {
    gatewayTitle: '502 Bad Gateway',
    gatewayBody:
      'Caddy is running, but the SMB backend is not. Open SMB and confirm it is listening on 127.0.0.1:3847.',
    forbiddenTitle: '403 Forbidden',
    forbiddenBody:
      'The Host header is not allowed. Re-run the LAN setup script and reopen SMB so SMB_ALLOWED_HOSTS is applied.',
    certTitle: '“Your connection is not private” / OBS blank',
    certBody:
      'Install the current smb-caddy-root.crt on that device, then restart OBS or the browser. Old certificates do not work after the server CA changes.',
    noSourceTitle: 'Clip does not play in OBS',
    noSourceBody:
      'Check the OBS Browser Source URL, the stage category (green-screen clips need category=green-screen), and refresh the source.',
    portTitle: 'Port 8443 already in use',
    portBody:
      'Stop the other program. The SMB backend must use 3847 and Caddy uses 8443.',
  },
} as const;

export default lanHelp;
