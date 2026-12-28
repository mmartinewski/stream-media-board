## Stream Media Board v0.43.0

### Destaques

- **Loop de clipes de vídeo:** cada clipe de vídeo pode ser configurado para tocar em loop. A opção **Loop video until stopped** está disponível no cadastro/edição completa do clipe e na edição simplificada de metadata (Media Board e telas de categorias/busca).
- **Reprodução contínua no browser source:** clipes com loop habilitado repetem continuamente, sem fade-out automático ao final. Eles só param com **Stop all** ou quando outro clipe é tocado no mesmo palco.
- **Compatível com clipes existentes:** a nova coluna `loop` é adicionada automaticamente com valor `0`, então os clipes já cadastrados continuam com a reprodução normal.

### Upgrade from v0.42.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). A migração do banco é automática e não é necessário reconfigurar clipes ou o OBS.
